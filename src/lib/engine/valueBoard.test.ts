import test from 'node:test'; import assert from 'node:assert/strict';
import * as V from './valueBoard';
test('metrics stay separate and only signed, evidenced entries bill', () => {
  const t = V.totals(V.SAMPLE);
  assert.equal(t.saved, 117000); assert.equal(t.found, 45000); assert.equal(t.recovered, 201500); assert.equal(t.flagged, 80000); assert.equal(t.cleared, 25000); assert.equal(t.protected, 572000);
  assert.equal(t.financeApproved, 117000 + 30000 + 201500);
  assert.equal(V.fee(V.SAMPLE[0]), 17550); assert.equal(V.fee(V.SAMPLE[1]), 2250); assert.equal(V.fee(V.SAMPLE[2]), 15112.5);
  assert.equal(V.fee(V.SAMPLE[3]), 0); assert.equal(V.fee(V.SAMPLE[4]), 0); assert.equal(V.fee(V.SAMPLE[6]), 0);
  assert.equal(t.fees, 34912.5);
  assert.deepEqual(V.WORKSPACE_FIGURES, { protected: 572000, saved: 117000, recovered: 201500 }, 'same rand figures as the Value screen');
});
test('recovered without bank match is not billable; sign-off flow', () => {
  const e = { ...V.SAMPLE[2], bankMatched: false }; assert.equal(V.billable(e), false);
  let es = V.signOff(V.SAMPLE, 'V4', 'finance', ''); assert.equal(V.billable(es[3]), false);
  es = V.signOff(es, 'V4', 'finance', 'sipho@sample-insurer-a.test'); assert.equal(V.billable(es[3]), false);
  es = V.signOff(es, 'V4', 'finance', 'sipho@sample-insurer-a.test'); assert.equal(es[3].signers.length, 1);
  es = V.signOff(es, 'V4', 'finance', 'finance@sample-insurer-a.test'); assert.equal(V.billable(es[3]), true);
  es = V.signOff(V.SAMPLE, 'V5', 'finance', 'a@x'); assert.equal(V.billable(es[4]), false);
});
test('PPR clock skips weekends and holidays', () => {
  assert.equal(V.addBusinessDays(new Date('2026-11-27T00:00:00Z'), 2).toISOString().slice(0, 10), '2026-12-01');
  assert.equal(V.addBusinessDays(new Date('2026-11-27T00:00:00Z'), 2, ['2026-11-30']).toISOString().slice(0, 10), '2026-12-02');
  assert.equal(V.addBusinessDays(new Date('2026-12-15T00:00:00Z'), 2).toISOString().slice(0, 10), '2026-12-18');
  assert.equal(V.addBusinessDays(new Date('2026-12-24T00:00:00Z'), 2).toISOString().slice(0, 10), '2026-12-29');
  assert.equal(V.pprStatus('2026-11-24', '2026-11-30').state, 'overdue');
  assert.equal(V.pprStatus('2026-11-27', '2026-11-30').state, 'on track');
});
