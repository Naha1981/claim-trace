import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  REFERENCE_RATES, WORKFLOWS, ALL_FIELDS, CHARGEABLE_FIELDS, costOf, rateFor, routeLookup, minimiseFields, workflowOf,
  parseInvoiceCsv, reconcileInvoice, summariseSavings, successMetrics, verifyLedgerChain, formatRand,
  type LedgerRow, type RateEntry,
} from './verificationCosts';
import { bookPolicy, sweepCandidates, simulatedResult, routeSweepHit, syntheticSaId } from './verificationBook';
import { saIdChecksumValid } from './docForensics';

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const ON = '2026-12-01';

test('PRD proof point: a sweep at nine fields costs R9, death only costs R1 (89% less)', () => {
  const batch = rateFor(REFERENCE_RATES, 'dha_ovs', 'batch', ON)!;
  assert.equal(CHARGEABLE_FIELDS.length, 9);
  assert.equal(costOf(batch, ALL_FIELDS), 900);
  assert.equal(costOf(batch, ['id_number', 'death_status']), 100, 'the ID number itself is free');
  assert.equal(Math.round((1 - 100 / 900) * 100), 89);
  assert.equal(costOf(rateFor(REFERENCE_RATES, 'dha_ovs', 'realtime', ON)!, ALL_FIELDS), 1000);
});

test('live claim decisions go real-time; everything else is queued for batch', () => {
  const live = routeLookup({ workflow: 'claim_check', live_claim: true, on: ON, card: REFERENCE_RATES });
  assert.equal(live.tier, 'realtime'); assert.equal(live.provider_id, 'dha_ovs'); assert.equal(live.cost_cents, 1000);
  const backlog = routeLookup({ workflow: 'claim_check', live_claim: false, on: ON, card: REFERENCE_RATES });
  assert.equal(backlog.tier, 'batch'); assert.equal(backlog.cost_cents, 400, 'four chargeable fields at R1');
  assert.equal(backlog.baseline.cost_cents, 1000);
  assert.equal(backlog.levers.tier_shift_cents + backlog.levers.field_minimisation_cents, 600);
  const sweep = routeLookup({ workflow: 'book_sweep', live_claim: true, on: ON, card: REFERENCE_RATES });
  assert.equal(sweep.tier, 'batch', 'a sweep is never real-time, even if flagged live');
  assert.deepEqual(sweep.levers, { tier_shift_cents: 0, field_minimisation_cents: 800 });
});

test('router skips providers that are not connected, lack the tier or lack a field', () => {
  const d = routeLookup({ workflow: 'beneficiary_tracing', on: ON, card: REFERENCE_RATES });
  const opt = (id: string) => d.options.find((o) => o.provider_id === id)!;
  assert.equal(opt('experian').eligible, false); assert.equal(opt('experian').reason, 'Not connected');
  assert.equal(opt('intermediary_b').eligible, false); assert.match(opt('intermediary_b').reason, /batch/);
  assert.equal(opt('intermediary_a').eligible, true);
  assert.equal(d.provider_id, 'dha_ovs', 'cheapest eligible wins');
});

test('a signed contract rate beats the reference price, only inside its effective dates', () => {
  const card: RateEntry[] = [...REFERENCE_RATES, { rate_id: 'C-1', provider_id: 'intermediary_a', tier: 'batch', per_request_cents: 0, per_field_cents: 60, effective_from: '2026-11-01', effective_to: '2026-12-31', source: 'contract', contract_ref: 'MSA-2026-11' }];
  assert.equal(rateFor(card, 'intermediary_a', 'batch', '2026-12-15')!.rate_id, 'C-1');
  assert.equal(rateFor(card, 'intermediary_a', 'batch', '2027-01-02')!.rate_id, 'ILL-A-BATCH');
  const d = routeLookup({ workflow: 'book_sweep', on: '2026-12-15', card });
  assert.equal(d.provider_id, 'intermediary_a'); assert.equal(d.cost_cents, 60); assert.equal(d.rate_source, 'contract');
});

test('field minimiser keeps only declared fields and reports the rest', () => {
  const wf = workflowOf('book_sweep')!;
  const m = minimiseFields(wf, ['death_status', 'surname', 'marital_status', 'nonsense']);
  assert.deepEqual(m.fields, ['id_number', 'death_status']);
  assert.deepEqual(m.removed, ['surname', 'marital_status', 'nonsense']);
  const d = routeLookup({ workflow: 'book_sweep', requested_fields: ['death_status', 'surname'], on: ON, card: REFERENCE_RATES });
  assert.deepEqual(d.removed_fields, ['surname']); assert.equal(d.cost_cents, 100);
  for (const w of WORKFLOWS) assert(w.fields.includes('id_number'), w.id);
});

test('shadow mode runs the old pattern and only records what routing would have saved', () => {
  const d = routeLookup({ workflow: 'book_sweep', on: ON, card: REFERENCE_RATES, mode: 'shadow' });
  assert.equal(d.cost_cents, 900); assert.equal(d.fields.length, 10); assert.equal(d.levers.field_minimisation_cents, 800);
});

function row(p: Partial<LedgerRow>): LedgerRow {
  return { seq: 0, at: '2026-12-01T00:00:00Z', tenant: 't', event: 'charged', request_key: 'k', hashed_id: 'h', workflow: 'book_sweep', fields: ['id_number', 'death_status'], tier: 'batch', provider_id: 'dha_ovs', fee_cents: 100, baseline_cents: 900, tier_shift_cents: 0, field_min_cents: 800, dedupe_cents: 0, invalid_cents: 0, mode: 'active', batch_ref: 'B1', claim_ref: '', reason_code: 'BOOK_SWEEP_ALIVE_STATUS', invoice_ref: '', actor: 'a', prev_hash: '', hash: '', ...p };
}

test('invoice reconciliation: match within 2%, flag variance, flag extra inputs as possible double billing', () => {
  const rows = [row({ batch_ref: 'B1' }), row({ batch_ref: 'B1' }), row({ batch_ref: 'B2' }), row({ batch_ref: 'B3' }), row({ batch_ref: 'B4' })];
  const csv = 'invoice_ref,provider_id,batch_ref,inputs_billed,amount_rands,payment_ref\nINV-1,dha_ovs,B1,2,2,PAY-1\nINV-1,dha_ovs,B2,1,1.5,PAY-1\nINV-1,dha_ovs,B3,2,2,PAY-1\nINV-1,dha_ovs,B9,1,1,\n';
  const parsed = parseInvoiceCsv(csv); assert.deepEqual(parsed.errors, []);
  const { matches, not_invoiced } = reconcileInvoice(parsed.lines, rows);
  assert.deepEqual(matches.map((m) => m.status), ['matched', 'variance', 'possible_double_billing', 'not_in_ledger']);
  assert.equal(matches[1].variance_pct, 50);
  assert.deepEqual(not_invoiced.map((n) => n.batch_ref), ['B4']);
});

test('three savings tiers: verified needs a matched AND paid invoice line; net subtracts fees', () => {
  const rows = [row({ batch_ref: 'B1' }), row({ batch_ref: 'B1' }), row({ batch_ref: 'B2' }), row({ event: 'blocked_duplicate', fee_cents: 0, baseline_cents: 0, field_min_cents: 0, dedupe_cents: 100 }), row({ event: 'blocked_invalid_id', fee_cents: 0, baseline_cents: 0, field_min_cents: 0, invalid_cents: 900 }), row({ mode: 'shadow', fee_cents: 900 })];
  const { matches } = reconcileInvoice(parseInvoiceCsv('invoice_ref,provider_id,batch_ref,inputs_billed,amount_rands,payment_ref\nI,dha_ovs,B1,2,2,P\nI,dha_ovs,B2,1,1,\n').lines, rows);
  const s = summariseSavings(rows, matches, { gain_share_pct: 20, min_platform_fee_cents: 100, monthly_operating_cents: 50 });
  assert.equal(s.estimated_cents, 3 * 800 + 100 + 900);
  assert.equal(s.verified_cents, 1600, 'B2 is unpaid, so only B1 counts');
  assert.equal(s.fees.claimtrace_cents, 320); assert.equal(s.net_cents, 1600 - 320 - 50);
  assert.equal(s.shadow_would_save_cents, 800);
  assert.deepEqual(s.by_lever, { tier_shift: 0, field_minimisation: 2400, dedupe: 100, invalid_id: 900 });
  const m = successMetrics(rows, matches, s);
  assert.equal(m.lookups_charged, 3); assert.equal(m.batch_share_pct, 100); assert.equal(m.duplicates_avoided, 1); assert.equal(m.invalid_ids_stopped, 1);
  assert.equal(m.cost_per_verification_cents, 100); assert.equal(m.baseline_per_verification_cents, 900);
  assert.equal(m.reconciliation_variance_pct, 0);
  assert.equal(summariseSavings(rows, []).verified_ratio_pct, null, 'no ratio before any invoice');
});

test('ledger chain detects an edited, removed or reordered row', () => {
  const rows: LedgerRow[] = []; let prev = '0'.repeat(64);
  for (let i = 1; i <= 3; i++) { const r = row({ seq: i, request_key: 'k' + i }); const { hash: _h, prev_hash: _p, ...rest } = r; const h = sha(prev + JSON.stringify(rest)); rows.push({ ...r, prev_hash: prev, hash: h }); prev = h; }
  assert.equal(verifyLedgerChain(rows, sha).ok, true);
  assert.equal(verifyLedgerChain([rows[0], { ...rows[1], fee_cents: 1 }, rows[2]], sha).broken_at, 2);
  assert.equal(verifyLedgerChain([rows[0], rows[2]], sha).ok, false);
  assert.equal(verifyLedgerChain([rows[1], rows[0], rows[2]], sha).ok, false);
});

test('invoice CSV parser names missing columns and bad lines', () => {
  assert.match(parseInvoiceCsv('invoice_ref,provider_id\nA,B').errors[0], /batch_ref/);
  assert.match(parseInvoiceCsv('invoice_ref,provider_id,batch_ref,inputs_billed,amount_rands\nA,B,C,-1,2').errors[0], /Line 2/);
  assert.equal(formatRand(123456), 'R 1 234.56'); assert.equal(formatRand(800000000), 'R 8 000 000'); assert.equal(formatRand(-5), '-R 0.05');
});

test('fictional book is seeded, checksum-valid apart from planted typos, funeral first', () => {
  assert.deepEqual(bookPolicy(5), bookPolicy(5));
  let invalid = 0; for (let i = 0; i < 4000; i++) if (!saIdChecksumValid(bookPolicy(i).id_number)) invalid++;
  assert(invalid > 0 && invalid < 40, `planted typos: ${invalid}`);
  const c = sweepCandidates({ portfolio: 'all', limit: 3000 });
  assert.equal(c.length, 3000); assert.equal(c[0].product, 'funeral');
  assert(c.every((p) => p.in_force));
  assert(sweepCandidates({ portfolio: 'funeral', limit: 500 }).every((p) => p.product === 'funeral'));
  let r = 0.5; const id = syntheticSaId(() => (r = (r * 9301 + 49297) % 233280 / 233280)); assert(saIdChecksumValid(id));
});

test('simulated provider is deterministic and hits route to a review queue, never a decision', () => {
  const h = sha('x'); assert.deepEqual(simulatedResult(h, 'book_sweep', ['death_status']), simulatedResult(h, 'book_sweep', ['death_status']));
  let dead = 0; for (let i = 0; i < 2000; i++) if (simulatedResult(sha('p' + i), 'book_sweep', ['death_status']).death_status === 'deceased') dead++;
  assert(dead > 10 && dead < 60, `sweep deceased rate ${dead}/2000`);
  const withDate = simulatedResult('f'.repeat(64), 'claim_check', ['death_status', 'date_of_death']);
  assert.equal(withDate.death_status, 'deceased'); assert.match(withDate.date_of_death!, /^2026-\d\d-\d\d$/);
  assert.equal(simulatedResult('f'.repeat(64), 'claim_check', ['death_status']).date_of_death, undefined, 'unrequested fields are never returned');
  assert.equal(routeSweepHit({ ...bookPolicy(1), has_open_claim: false, premium_collecting: true }).queue, 'premium_after_death');
  assert.equal(routeSweepHit({ ...bookPolicy(1), has_open_claim: false, premium_collecting: false }).queue, 'beneficiary_tracing');
  assert.equal(routeSweepHit({ ...bookPolicy(1), has_open_claim: true }).queue, 'claims_review');
});
