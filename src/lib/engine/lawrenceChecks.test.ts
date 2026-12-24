import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from './lawrenceChecks';
test('planted claim, agent and provider are leads with evidence and innocent explanations', () => {
  for (const s of [L.scoreClaim(), L.scoreAgent(), L.scoreProvider()]) {
    assert.ok(s.score >= 30 && s.hits.length >= 3 && s.hits.every((h) => /^EV-/.test(h.evidence_id)));
    assert.ok(s.innocent.length >= 3); assert.match(s.human_action, /person|reviewer|lead|manager/i);
    assert.doesNotMatch(JSON.stringify(s), /\b(fraudster|guilty|criminal|committed fraud)\b/i);
  }
  assert.equal(L.scoreClaim().id, 'CLM-2026-00887'); assert.equal(L.scoreAgent().id, 'AGT-001'); assert.equal(L.scoreProvider().id, 'PRV-001');
});
test('a missing address match is not scored', () => { assert.ok(!L.scoreClaim().hits.some((h) => /address/i.test(h.rule))); assert.ok(!L.scoreProvider().hits.some((h) => /address/i.test(h.rule))); });
test('bank statement forensics', () => {
  const [a, b, c] = L.SAMPLE_STATEMENTS.map(L.checkStatement);
  assert.ok(a.every((f) => f.result === 'ok'));
  assert.ok(b.filter((f) => f.result === 'lead').length === 4 || b.filter((f) => f.result === 'lead').length >= 3);
  assert.equal(b.find((f) => f.check === 'Balance math')!.result, 'lead');
  assert.equal(c.find((f) => f.check === 'Branch code')!.result, 'data gap');
  assert.equal(c.find((f) => f.check === 'PDF producer')!.result, 'data gap');
});
test('sha256 is real', async () => { assert.equal(await L.sha256Hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'); });
test('class A/B/C/D and no double counting', () => {
  const t = L.classTotals(L.SAMPLE_CANDS);
  assert.equal(t.class_a, 85000); assert.equal(t.class_b, 40000); assert.equal(t.class_c, 150000); assert.equal(t.class_d, 15000);
  assert.equal(t.fee, 85000 * 0.15 + 40000 * 0.075, 'Step 8 (D7): rows carry the fee — 15% of creditable');
  assert.equal(t.rows[1].duplicate_of_earlier_row, true); assert.equal(t.rows[1].fee, 0);
});
test('ledger: approval, reversal, freeze', () => {
  let l = L.newLedger();
  l = L.addEntry(l, { id: 'E1', month: '2026-10', label: 'x', cls: 'A', amount: 1000 });
  assert.throws(() => L.setStatus(l, 'E1', 'approved'), /APPROVER_REQUIRED/);
  l = L.setStatus(l, 'E1', 'pending'); l = L.setStatus(l, 'E1', 'approved', 'Finance Lead');
  assert.equal(L.fee(l), 150);
  l = L.reverse(l, 'E1', 'Finance Lead', 'Wrong claim', '2026-10');
  assert.equal(L.fee(l), 0); assert.throws(() => L.reverse(l, 'E1', 'F', 'again', '2026-10'), /ONLY_APPROVED/);
  l = L.freeze(l, '2026-10', 'Finance Lead');
  assert.throws(() => L.addEntry(l, { id: 'E2', month: '2026-10', label: 'late', cls: 'B', amount: 5 }), /MONTH_FROZEN/);
  assert.ok(l.audit.length === 5);
});
