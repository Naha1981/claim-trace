import test from 'node:test';
import assert from 'node:assert/strict';
import { bytesToBase64, countCsvRows, decodeCsvBytes, isCsvName, isExcelName } from './readUpload';

const enc = (s: string) => new TextEncoder().encode(s);

test('UTF-8 CSV text survives (accents, Rand sign, Zulu name)', () => {
  const csv = 'claim_id,claimant,amount\nC1,Sipho Dlamini,R1 200\nC2,Thandeka Nkosi (Pietermaritzburg),"R2,500"\nC3,José Müller,3 000\n';
  assert.equal(decodeCsvBytes(enc(csv)), csv);
  assert.equal(countCsvRows(csv), 3);
});

test('a byte-order mark is dropped', () => {
  const bytes = new Uint8Array([0xef, 0xbb, 0xbf, ...enc('a,b\n1,2\n')]);
  assert.equal(decodeCsvBytes(bytes), 'a,b\n1,2\n');
});

test('twelve data rows with CRLF and a trailing blank line count as 12', () => {
  const rows = Array.from({ length: 12 }, (_, i) => `C${i + 1},${i * 100}`);
  assert.equal(countCsvRows(['id,amount', ...rows].join('\r\n') + '\r\n\r\n'), 12);
});

test('base64 round-trips binary and large input', () => {
  const big = new Uint8Array(100000).map((_, i) => i % 256);
  assert.equal(Buffer.from(bytesToBase64(big), 'base64').equals(Buffer.from(big)), true);
});

test('file name routing', () => {
  assert.equal(isCsvName('six-month.CSV'), true);
  assert.equal(isCsvName('x.csv.pdf'), false);
  assert.equal(isExcelName('a.xlsm'), true);
});
