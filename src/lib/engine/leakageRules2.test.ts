import test from 'node:test';
import assert from 'node:assert/strict';
import { ingestCsvText, mapHeaders } from './claimsFileIngest';
import { parseCsv, analyseRows, NAME_ONLY_MAX_SHARE } from './leakageEngine';
import { buildSizedBook as bookForNames } from './patternLab';
import { scoreClaim as tierForNames } from './riskTiering';

const HEAD = 'claim_ref,insured_id,amount_zar,claim_date,report_date,status';
const base = (n: number, amt: number, claim: string, rep: string) => `SYN-T-${n},SYN-ID-${n},${amt},${claim},${rep},paid`;
const run = (lines: string[]) => analyseRows(ingestCsvText([HEAD, ...lines].join('\n'), 't.csv', parseCsv).rows);

test('amount outlier flags one claim far above the median and no clean claim', () => {
  const lines = Array.from({ length: 9 }, (_, i) => base(i + 1, 30000 + i * 500, '2026-03-10', '2026-03-12'));
  lines.push(base(10, 450000, '2026-03-11', '2026-03-12'));
  const a = run(lines);
  const f = a.findings.filter((x) => x.rule === 'Amount far above typical claim');
  assert.equal(f.length, 1);
  assert.deepEqual(f[0].claim_refs, ['SYN-T-10']);
});

test('amount outlier stays silent on small files and on normal spread', () => {
  const small = run(Array.from({ length: 5 }, (_, i) => base(i + 1, i === 4 ? 900000 : 30000, '2026-03-10', '2026-03-12')));
  assert.equal(small.findings.filter((x) => x.rule === 'Amount far above typical claim').length, 0);
  const spread = run(Array.from({ length: 10 }, (_, i) => base(i + 1, 30000 + i * 3000, '2026-03-10', '2026-03-12')));
  assert.equal(spread.findings.filter((x) => x.rule === 'Amount far above typical claim').length, 0);
});

test('late reporting flags a claim reported over 180 days after the event only', () => {
  const a = run([base(1, 30000, '2026-02-01', '2027-04-15'), base(2, 30000, '2026-02-01', '2026-07-20'), base(3, 30000, '2026-02-01', '2026-02-05'), base(4, 30000, '2026-02-01', '')]);
  const f = a.findings.filter((x) => x.rule === 'Claim reported long after the event');
  assert.equal(f.length, 1);
  assert.deepEqual(f[0].claim_refs, ['SYN-T-1']);
});

test('report date column is recognised under common names and not confused with other dates', () => {
  const m = mapHeaders(['Claim No', 'Date of Death', 'Date Reported', 'Reported By']);
  assert.equal(m.matched.report_date, 'Date Reported');
  // Step 3: "Date of Death" is its own field now, never read as the claim date.
  assert.equal(m.matched.date_of_death, 'Date of Death');
  assert.equal(m.matched.claim_date, undefined);
});

// ---------------- Name-only beneficiary match (look-back fix) ----------------

test('beneficiary names that repeat across most unrelated claims are not used, and the reason is shown', () => {
  // The pattern-lab book draws names from 16 first names and 20 surnames, so nearly every name repeats.
  const { rows } = bookForNames({ claims: 1000, seed: 1 });
  const out = analyseRows(rows);
  assert.equal(out.findings.filter((f) => f.rule === 'Beneficiary across unrelated lives').length, 0, 'no name-only lead');
  const note = out.checks_not_used.find((c) => c.rule === 'Beneficiary across unrelated lives');
  assert.ok(note, 'the check that was not used is listed');
  assert.match(note!.reason, /a name alone does not tell people apart/);
  assert.match(note!.reason, /\d+%/);
  // Before the fix every claim in this book was High, because every claim shared a name with another life.
  const byRef = new Map<string, typeof out.findings>();
  for (const f of out.findings) for (const r of f.claim_refs) byRef.set(r, [...(byRef.get(r) ?? []), f]);
  const high = rows.filter((r) => tierForNames(byRef.get(r.claim_ref) ?? [], [r]).tier === 'High').length;
  assert.ok(high < rows.length * 0.2, `${high} of ${rows.length} claims High`);
});

test('a distinctive beneficiary name on two unrelated lives is still found', () => {
  const base = (i: number) => ({ claim_ref: `SYN-N-${i}`, policy_ref: `SYN-NP-${i}`, insured_id: `SYN-NI-${i}`, insured_name: `Fictional life ${i}`, claimant_name: `Fictional claimant ${i}`, beneficiary_name: `Fictional beneficiary ${i}`, bank_account: `SYN-NA-${i}`, household: `SYN-NH-${i}`, amount_zar: '10000', claim_date: '2026-06-01', policy_inception_date: '2020-01-01', status: 'paid' });
  const rows = Array.from({ length: 40 }, (_, i) => base(i));
  rows[3].beneficiary_name = 'Fictional beneficiary SHARED';
  rows[17].beneficiary_name = 'Fictional beneficiary SHARED';
  const out = analyseRows(rows as never);
  const f = out.findings.filter((x) => x.rule === 'Beneficiary across unrelated lives');
  assert.equal(f.length, 1);
  assert.deepEqual([...f[0].claim_refs].sort(), ['SYN-N-17', 'SYN-N-3']);
  assert.equal(out.checks_not_used.length, 0);
  assert.ok(NAME_ONLY_MAX_SHARE > 0.05 && NAME_ONLY_MAX_SHARE < 0.5);
});
