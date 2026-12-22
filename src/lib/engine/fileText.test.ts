import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeClaimsBytes, detectDelimiter } from './fileText';
import { ingestCsvText } from './claimsFileIngest';
import { parseCsv } from './leakageEngine';

const csv = 'Claim Number,Deceased Name,Claim Amount,Date of Claim\nC1,José Müller,"R 12 500,00",09/04/2026\nC2,Ann Bee,"1.250,00",2026/04/10\n';

test('delimiters: comma, semicolon, tab and pipe, quotes respected', () => {
  assert.equal(detectDelimiter('a,b,c\n1,2,3'), ',');
  assert.equal(detectDelimiter('a;b;c\n'), ';');
  assert.equal(detectDelimiter('a\tb\tc'), '\t');
  assert.equal(detectDelimiter('a|b|c'), '|');
  assert.equal(detectDelimiter('"x;y";b,c\n'), ',');
  assert.equal(detectDelimiter('\uFEFFa;b'), ';');
});

test('encodings: UTF-8 with BOM, Windows-1252 and UTF-16 all read the same names', () => {
  const bom = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(csv, 'utf8')]);
  assert.equal(decodeClaimsBytes(bom).text, csv);
  const cp = decodeClaimsBytes(Buffer.from(csv, 'latin1'));
  assert.equal(cp.encoding, 'windows-1252');
  assert.equal(cp.text, csv);
  const u16 = decodeClaimsBytes(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(csv, 'utf16le')]));
  assert.equal(u16.encoding, 'utf-16le');
  assert.equal(u16.text, csv);
});

test('a semicolon Windows-1252 export reads names and rands correctly', () => {
  const semi = csv.replace(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/g, ';');
  const { rows } = ingestCsvText(decodeClaimsBytes(Buffer.from(semi, 'latin1')).text, 'x.csv', parseCsv);
  assert.deepEqual(rows.map((r) => [r.insured_name, r.amount_zar, r.claim_date]), [['José Müller', '12500', '2026-04-09'], ['Ann Bee', '1250', '2026-04-10']]);
});

test('an amount that could mean two values is left blank and reported, never guessed', () => {
  const { rows, report } = ingestCsvText('Claim No,Amount\nA,"1.500"\nB,"(500)"\nC,"R 1 250,50"\n', 'y.csv', parseCsv);
  assert.deepEqual(rows.map((r) => r.amount_zar), ['', '-500', '1250.5']);
  assert.equal(report.amounts_not_understood, 1);
  assert.ok(report.warnings.some((w) => /could not be read safely/.test(w)));
});

test('intake refuses claims with unclear or missing amounts instead of storing R0', async () => {
  const { rowsToRecords } = await import('../../../server/uploadStore');
  const { rows, report } = ingestCsvText('Claim No,Amount\nA,"1.500"\nB,"1 500,50"\nC,\n', 'z.csv', parseCsv);
  const out = rowsToRecords(rows, new Set(), '2026-12-11T00:00:00.000Z');
  assert.deepEqual(out.claims.map((c) => [c.claim_id, c.claim_amount]), [['B', 1500.5]]);
  assert.equal(report.rows_missing_amount, 2, 'the unreadable and missing amounts are both unknown');
  assert.ok(report.warnings.some((warning) => /unknown, not zero/.test(warning)));
  assert.deepEqual(out.skipped, [
    { claim_ref: 'A', reason: 'Amount "1.500" is unclear. Write it as 1500,50 or 1500.50.', row: 2 },
    { claim_ref: 'C', reason: 'Amount is missing. It is unknown, not zero, so this claim was not added. Check the source file or confirmed column mapping.', row: 4 },
  ]);
});
