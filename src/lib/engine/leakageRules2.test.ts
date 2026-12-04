import test from 'node:test';
import assert from 'node:assert/strict';
import { ingestCsvText, mapHeaders } from './claimsFileIngest';
import { parseCsv, analyseRows } from './leakageEngine';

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
  assert.equal(m.matched.claim_date, 'Date of Death');
});
