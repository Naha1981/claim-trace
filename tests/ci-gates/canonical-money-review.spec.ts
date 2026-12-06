// Proposed design counterexamples only. No DB, migration, bank source or approval.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadModel, validateFixtures } from '../../scripts/canonical-schema.mjs';
import { approvalSnapshot } from '../../scripts/canonical-approval-review.mjs';
const model = loadModel();
const load = (): any => JSON.parse(fs.readFileSync('docs/delivery/canonical/synthetic-fixtures.json', 'utf8'));
const id = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
function otherClaim(f: any) { const c = { ...f.rows.claims[0], id: id(900001), claim_ref: 'SYN-other-claim' }; f.rows.claims.push(c); return c; }
function reversal(f: any, n: number, amount = '10000', original = f.rows.payment_events[0]) {
  const r = { ...original, id: id(n), event_kind: 'reversal', source_event_key: `SYN-reversal-${n}`, reverses_id: original.id, amount_minor: amount };
  f.rows.payment_events.push(r); return r;
}
function reject(f: any, pattern: RegExp) { const before = JSON.stringify(f); assert.match(validateFixtures(model, f).join(';'), pattern); assert.equal(JSON.stringify(f), before); }

test('design review preserves base fixtures, split settled principal and bounded partial compensations without mutation', () => {
  const f = load(); const original = f.rows.payment_events[0]; original.amount_minor = '70000';
  f.rows.payment_events.push({ ...original, id: id(900002), source_event_key: 'SYN-second-settlement', amount_minor: '30000' });
  reversal(f, 900003, '10000'); reversal(f, 900004, '20000');
  const before = JSON.stringify(f); assert.deepEqual(validateFixtures(model, f), []); assert.equal(JSON.stringify(f), before);
});
test('a loss cannot use an unsettled payment instruction as evidenced paid principal', () => {
  const f = load(); f.rows.payment_events[0].event_kind = 'instruction'; reject(f, /loss requires settled payment/);
});
test('a loss cannot use a compensation event as a second paid principal', () => {
  const f = load(); const r = reversal(f, 900010); f.rows.loss_allocations[0].payment_event_id = r.id; f.rows.loss_allocations[0].incorrect_minor = '1000';
  reject(f, /loss requires settled payment/);
});
test('receipt allocation must connect to the same claim through the settled loss and recovery case', () => {
  const f = load(); f.rows.payment_events[0].claim_id = otherClaim(f).id; reject(f, /receipt allocation claim mismatch/);
});
test('receipt allocation cannot convert between currencies even when each incoming record is internally consistent', () => {
  const f = load(); const receipt = f.rows.recovery_receipts[0];
  f.rows.transaction_identities.find((t: any) => t.id === receipt.transaction_id && t.insurer_id === receipt.insurer_id).currency = 'USD';
  receipt.currency = 'USD'; f.rows.bank_transactions[0].currency = 'USD'; reject(f, /receipt allocation currency mismatch/);
});
test('recovery case and investigation must identify the same claim, not merely the same insurer', () => {
  const f = load(); const inv = { ...f.rows.investigations[0], id: id(900020), claim_id: otherClaim(f).id };
  f.rows.investigations.push(inv); f.rows.recovery_cases[0].investigation_id = inv.id; reject(f, /recovery investigation claim mismatch/);
});
test('cleared reconciliation requires the same canonical incoming identity, not matching currency and amount alone', () => {
  const f = load(); const receipt = f.rows.recovery_receipts[0]; const tx = f.rows.transaction_identities.find((t: any) => t.id === receipt.transaction_id && t.insurer_id === receipt.insurer_id);
  f.rows.transaction_identities.push({ ...tx, id: id(900030), canonical_reference: 'SYN-different-incoming-economic-identity' });
  f.rows.bank_transactions[0].transaction_id = id(900030); reject(f, /cleared bank\/receipt identity mismatch/);
});
test('payment compensation must name a distinct settled original; missing, self, instruction and reversal targets fail', () => {
  for (const target of ['missing', 'self', 'instruction', 'reversal']) {
    const f = load(); const r = reversal(f, 900040);
    if (target === 'missing') r.reverses_id = null;
    if (target === 'self') r.reverses_id = r.id;
    if (target === 'instruction') f.rows.payment_events[0].event_kind = 'instruction';
    if (target === 'reversal') { const earlier = reversal(f, 900041); r.reverses_id = earlier.id; }
    reject(f, /reversal requires distinct settled original/);
  }
});
test('payment compensation cannot name another claim or canonical outgoing transaction in the same insurer', () => {
  for (const field of ['claim_id', 'transaction_id']) {
    const f = load(); const r = reversal(f, 900050);
    if (field === 'claim_id') r.claim_id = otherClaim(f).id;
    else { const tx = f.rows.transaction_identities.find((t: any) => t.id === r.transaction_id && t.insurer_id === r.insurer_id); f.rows.transaction_identities.push({ ...tx, id: id(900051), canonical_reference: 'SYN-another-outgoing' }); r.transaction_id = id(900051); }
    reject(f, /reversal original identity\/claim\/currency mismatch/);
  }
});
test('settlements and instructions cannot masquerade as reversals through an original pointer', () => {
  for (const kind of ['settled', 'instruction']) { const f = load(); f.rows.payment_events[0].event_kind = kind; f.rows.payment_events[0].reverses_id = f.rows.payment_events[0].id; reject(f, /non-reversal cannot reference original/); }
});
test('combined partial compensations cannot exceed their original principal, including exact BIGINT arithmetic', () => {
  const f = load(); reversal(f, 900060, '60000'); reversal(f, 900061, '40001'); reject(f, /reversals exceed original settlement/);
  // Keep the fully compensated BIGINT example separate from the base loss /
  // recovery rows: this check does not approve outstanding-loss netting policy.
  const g = load(); const big = '9007199254740993'; const base = g.rows.payment_events[0];
  const tx = g.rows.transaction_identities.find((t: any) => t.id === base.transaction_id && t.insurer_id === base.insurer_id);
  g.rows.transaction_identities.push({ ...tx, id: id(900064), canonical_reference: 'SYN-BIGINT-without-loss', principal_minor: big });
  const original = { ...base, id: id(900065), transaction_id: id(900064), amount_minor: big, source_event_key: 'SYN-BIGINT-without-loss' }; g.rows.payment_events.push(original);
  reversal(g, 900062, '9007199254740992', original); reversal(g, 900063, '1', original); assert.deepEqual(validateFixtures(model, g), []);
  g.rows.payment_events.find((p: any) => p.id === id(900063)).amount_minor = '2'; reject(g, /reversals exceed original settlement/);
});

test('an unmatched proposed bank candidate is retained as proposed, never accepted as cleared cash', () => {
  const f = load(); const receipt = f.rows.recovery_receipts[0]; const tx = f.rows.transaction_identities.find((t: any) => t.id === receipt.transaction_id && t.insurer_id === receipt.insurer_id);
  f.rows.transaction_identities.push({ ...tx, id: id(900070), canonical_reference: 'SYN-unresolved-bank-candidate' });
  // Author a separate synthetic candidate + exact candidate approval. Do not
  // alter the bank row/approval behind the existing cleared reconciliation.
  f.rows.bank_transactions.push({ ...f.rows.bank_transactions[0], id: id(900071), transaction_id: id(900070), bank_line_locator: 'SYN-unresolved-bank-line' });
  const candidate = { ...f.rows.reconciliations[0], id: id(900072), bank_transaction_id: id(900071), approval_id: id(900073), amount_minor: '1000', status: 'proposed' }; f.rows.reconciliations.push(candidate);
  const a = { ...f.rows.approvals[0], id: id(900073), target_kind: 'reconciliations', target_id: candidate.id }; f.rows.approvals.push(a);
  a.target_sha256 = approvalSnapshot(model, f, a).sha256; assert.deepEqual(validateFixtures(model, f), []);
  candidate.status = 'cleared'; reject(f, /cleared bank\/receipt identity mismatch/);
});
test('omitted nullable original pointer on ordinary settlement remains equivalent to null', () => {
  const f = load(); delete f.rows.payment_events[0].reverses_id; assert.deepEqual(validateFixtures(model, f), []);
});
test('a compensation cap is per original settlement, not just a larger shared transaction principal', () => {
  const f = load(); const original = f.rows.payment_events[0]; original.amount_minor = '70000';
  f.rows.payment_events.push({ ...original, id: id(900080), source_event_key: 'SYN-second-settlement', amount_minor: '30000' });
  reversal(f, 900081, '70001'); reject(f, /reversals exceed original settlement/);
});
test('a foreign insurer original reference remains a scoped FK error, never a compensation match', () => {
  const f = load(); const r = reversal(f, 900090); r.reverses_id = f.rows.payment_events[1].id; reject(f, /scoped foreign key payment_events/);
});
