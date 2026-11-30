import test from 'node:test';
import assert from 'node:assert/strict';
import { analysePack, crossPackLeads, toCents, type Doc } from './rules';
import { ledgerView, feeFromVerified, leadToLedgerInput, evidenceDrafts } from './ledgerBridge';

const f = (label: string, value: string) => ({ label, value, page: 1 });
type O = Record<string, string>;
function pack(o: { c?: O; p?: O; s?: O } = {}): Doc[] {
  const c = { 'Claim reference': 'DEMO-CLM-001', 'Policy reference': 'DEMO-POL-001', 'Insured reference': 'DEMO-PERSON-A', 'Beneficiary reference': 'DEMO-BEN-A', 'Requested amount ZAR': 'R25 000.00', 'Claim date': '2026-10-20', 'Bank reference': 'DEMO-BANK-A', ...o.c };
  const p = { 'Claim reference': 'DEMO-CLM-001', 'Policy reference': 'DEMO-POL-001', 'Paid amount ZAR': '25000.00', 'Payment date': '2026-10-22', 'Bank reference': 'DEMO-BANK-A', 'Payment reference': 'DEMO-PAY-001', ...o.p };
  const s = { 'Policy reference': 'DEMO-POL-001', 'Insured reference': 'DEMO-PERSON-A', 'Beneficiary reference': 'DEMO-BEN-A', 'Benefit amount ZAR': '25000.00', 'Inception date': '2026-06-01', ...o.s };
  const mk = (name: string, x: O): Doc => ({ name, sha256: 'h-' + name, fields: Object.entries(x).filter(([, v]) => v !== '').map(([k, v]) => f(k, v)) });
  return [mk('claim-form.pdf', c), mk('payment-advice.pdf', p), mk('policy-schedule.pdf', s)];
}

test('toCents is strict', () => {
  assert.equal(toCents('R25 000.00'), 2500000);
  assert.equal(toCents('25,000.5'), 2500050);
  assert.equal(toCents('0.07'), 7);
  for (const bad of ['', 'abc', '-5', '1.234', '12e3', undefined]) assert.equal(toCents(bad as string | undefined), null);
});
test('clean pack gives no leads and nothing unassessed', () => {
  const r = analysePack(pack());
  assert.deepEqual(r.leads, []);
  assert.deepEqual(r.not_assessed, []);
});
test('bank mismatch lead has evidence, benign explanation, next check, no accusation', () => {
  const [l] = analysePack(pack({ p: { 'Bank reference': 'DEMO-BANK-B' } })).leads;
  assert.equal(l.rule, 'bank_reference_differs');
  assert.equal(l.sources.length, 2);
  assert.ok(l.benign_explanation && l.next_check);
  assert.equal(l.status, 'lead_pending_human_review');
  assert.doesNotMatch(JSON.stringify(l), /\b(fraudster|stole|criminal|guilty|theft)\b/i);
  assert.equal(l.amount_at_stake_cents, 2500000);
});
test('amount rules', () => {
  assert.equal(analysePack(pack({ p: { 'Paid amount ZAR': '26000.00' } })).leads.map((l) => l.rule).sort().join(), 'paid_exceeds_benefit,paid_exceeds_requested');
  assert.deepEqual(analysePack(pack({ p: { 'Paid amount ZAR': '20000.00' } })).leads, []);
  assert.equal(analysePack(pack({ p: { 'Paid amount ZAR': '26000.00' } })).leads[0].amount_at_stake_cents, 100000);
});
test('reference mismatches and dates', () => {
  assert.ok(analysePack(pack({ p: { 'Claim reference': 'DEMO-CLM-999' } })).leads.some((l) => l.rule === 'claim_reference_differs'));
  assert.ok(analysePack(pack({ s: { 'Policy reference': 'DEMO-POL-9' } })).leads.some((l) => l.rule === 'policy_reference_differs'));
  assert.ok(analysePack(pack({ p: { 'Payment date': '2026-10-01' } })).leads.some((l) => l.rule === 'paid_before_claim'));
  assert.ok(analysePack(pack({ s: { 'Inception date': '2026-11-01' } })).leads.some((l) => l.rule === 'claim_before_inception'));
});
test('missing or unreadable fields never create a lead; they are listed as not assessed', () => {
  const r = analysePack(pack({ p: { 'Bank reference': '', 'Paid amount ZAR': 'twenty five thousand' } }));
  assert.deepEqual(r.leads, []);
  assert.ok(r.not_assessed.length >= 2);
  assert.deepEqual(analysePack([]).leads, []);
  assert.deepEqual(analysePack(pack({ p: { 'Payment date': 'yesterday' } })).leads, []);
});
test('cross-pack payment reference reuse', () => {
  const a = pack(); const b = pack({ c: { 'Claim reference': 'DEMO-CLM-002' }, p: { 'Claim reference': 'DEMO-CLM-002' } });
  assert.equal(crossPackLeads([{ id: 'A', docs: a }, { id: 'B', docs: b }]).length, 1);
  const c = pack({ c: { 'Claim reference': 'DEMO-CLM-002' }, p: { 'Claim reference': 'DEMO-CLM-002', 'Payment reference': 'DEMO-PAY-002' } });
  assert.equal(crossPackLeads([{ id: 'A', docs: a }, { id: 'C', docs: c }]).length, 0);
  assert.equal(crossPackLeads([{ id: 'A', docs: a }, { id: 'A2', docs: a }]).length, 0);
});
test('real ledger engine: leads never count as money', () => {
  const leads = analysePack(pack({ p: { 'Bank reference': 'DEMO-BANK-B', 'Paid amount ZAR': '26000.00' } })).leads;
  assert.ok(leads.length >= 2);
  for (const v of ledgerView(leads, '2026-10-22')) {
    assert.equal(v.counted_cents, 0);
    assert.equal(v.display_label, 'lead only, not counted as money');
    assert.equal(v.evaluation.is_counted_rand_value, false);
    assert.equal(v.evaluation.live_protected + v.evaluation.net_cash_recovered, 0);
  }
});
test('fee: 15% only when the existing engine counts verified cash', () => {
  const [l] = analysePack(pack({ p: { 'Bank reference': 'DEMO-BANK-B' } })).leads;
  const base = { ...leadToLedgerInput(l, '2026-10-22'), basis: 'Live' as const, human_confirmed: true, flagged_before_payout: true };
  assert.equal(feeFromVerified(base, 'RCPT-1').fee_cents, 0);
  const rec = { ...base, bank_reconciled: true };
  assert.equal(feeFromVerified(rec, 'RCPT-1').fee_cents, 0);
  const one = { ...rec, forensics_signoff: true };
  assert.equal(feeFromVerified(one, 'RCPT-1').fee_cents, 0);
  const both = { ...one, finance_signoff: true };
  assert.equal(feeFromVerified(both, '').fee_cents, 0);
  const ok = feeFromVerified(both, 'RCPT-1');
  assert.equal(ok.verified_cents > 0, true);
  assert.equal(ok.fee_cents, Math.round(ok.verified_cents * 0.15));
  assert.equal(feeFromVerified({ ...both, basis: 'Backtest' }, 'RCPT-1').fee_cents, 0);
});
test('evidence drafts carry hashes and are never tagged as verified fact', () => {
  const d = evidenceDrafts(pack(), 'DEMO-CLM-001');
  assert.equal(d.length, 3);
  assert.ok(d.every((e) => e.sha256_content.startsWith('h-') && e.evidence_tag !== ('Verified Fact' as string) && e.original_stored === false));
});
