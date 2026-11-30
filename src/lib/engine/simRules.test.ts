import test from 'node:test'; import assert from 'node:assert/strict';
import * as S from './simRules';
test('SIM timing rules fire at the 72h, 168h and 30 day boundaries', () => {
  const base = { swapAt: '2026-10-01T10:00:00Z', bankChangeAt: '2026-10-04T10:00:00Z', claimAt: '2026-10-08T10:00:00Z', simAgeDays: 29, numbersIn90Days: 2, sharedNumber: false };
  const r = S.simRules(base); assert.deepEqual(r.map(x => x.fired), [true, true, true, true, false]);
  const r2 = S.simRules({ ...base, bankChangeAt: '2026-10-04T10:00:01Z', claimAt: '2026-10-08T10:00:01Z', simAgeDays: 30, numbersIn90Days: 1 });
  assert.deepEqual(r2.map(x => x.fired), [false, false, false, false, false]);
});
test('mule rules and RICA match', () => {
  assert.deepEqual(S.muleRules({ accountAgeDays: 89, creditsLast30Days: 5, distinctPayers: 3, paidOutWithin48h: true }).map(x => x.fired), [true, true, true, true]);
  assert.deepEqual(S.muleRules({ accountAgeDays: 90, creditsLast30Days: 4, distinctPayers: 2, paidOutWithin48h: false }).map(x => x.fired), [false, false, false, false]);
  assert.equal(S.ricaMatch('A  Dlamini', 'a dlamini', '12 Main Rd', '12 main rd').addrMatch, true);
  assert.equal(S.ricaMatch('A Dlamini', 'B Dlamini', '1 X St', '2 Y St').nameMatch, false);
});
