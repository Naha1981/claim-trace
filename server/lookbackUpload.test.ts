import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import ExcelJS from 'exceljs';
import { leakageRoutes, lookbackUploadLimitBytes } from './retrospectiveLeakage';
import { syntheticSixMonthCsv } from '../src/lib/engine/syntheticSixMonth';

// F-3: a 12-month look-back file is bigger than the old 6 MB JSON preview cap. POST /upload takes the raw
// file body and reads it with the same ingest, analysis and review code as the other routes.

async function withServer(env: Record<string, string | undefined>, run: (base: string) => Promise<void>) {
  const saved = process.env.LOOKBACK_MAX_UPLOAD_MB;
  if (env.LOOKBACK_MAX_UPLOAD_MB === undefined) delete process.env.LOOKBACK_MAX_UPLOAD_MB;
  else process.env.LOOKBACK_MAX_UPLOAD_MB = env.LOOKBACK_MAX_UPLOAD_MB;
  const app = express();
  app.use(express.json({ limit: '8mb' }));
  app.use('/leakage', leakageRoutes());
  if (saved === undefined) delete process.env.LOOKBACK_MAX_UPLOAD_MB; else process.env.LOOKBACK_MAX_UPLOAD_MB = saved;
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  try { await run(`http://127.0.0.1:${(server.address() as { port: number }).port}`); }
  finally { await new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve()))); }
}

test('upload limit defaults to 50 MB, can be raised, and is capped at 250 MB', () => {
  assert.equal(lookbackUploadLimitBytes({}), 50 * 1024 * 1024);
  assert.equal(lookbackUploadLimitBytes({ LOOKBACK_MAX_UPLOAD_MB: '120' }), 120 * 1024 * 1024);
  assert.equal(lookbackUploadLimitBytes({ LOOKBACK_MAX_UPLOAD_MB: '9999' }), 250 * 1024 * 1024);
  assert.equal(lookbackUploadLimitBytes({ LOOKBACK_MAX_UPLOAD_MB: 'nope' }), 50 * 1024 * 1024);
});

test('a CSV above the old 6 MB cap is read in full through POST /upload', { timeout: 120_000 }, () => withServer({}, async (base) => {
  const csv = syntheticSixMonthCsv(20261130, 30000);
  assert.ok(csv.length > 6_000_000, `fixture should exceed the old cap, got ${csv.length}`);
  const dataRows = csv.split('\n').filter((l) => l.trim() !== '').length - 1;
  // The old JSON route still refuses it, which is why the new route exists.
  const old = await fetch(base + '/leakage/analyse', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ csv, file_name: 'SYN-big.csv' }) });
  assert.equal(old.status, 413);
  const res = await fetch(base + '/leakage/upload', { method: 'POST', headers: { 'content-type': 'text/csv; charset=utf-8', 'x-file-name': encodeURIComponent('SYN 12-month book.csv') }, body: csv });
  assert.equal(res.status, 200);
  const body = await res.json() as { file_name: string; format: string; ingest_report: { rows_read?: number; rows_imported?: number }; summary: { claims_analysed: number }; review: unknown };
  assert.equal(body.file_name, 'SYN 12-month book.csv');
  assert.equal(body.format, 'csv');
  assert.ok(body.review);
  assert.ok(body.summary.claims_analysed > 30000);
  assert.ok(body.summary.claims_analysed <= dataRows);
}));

test('Excel workbooks go as raw bytes through POST /upload', () => withServer({}, async (base) => {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('SYNTHETIC');
  sheet.addRow(['claim_ref', 'insured_id', 'amount_zar', 'claim_date', 'status']);
  sheet.addRow(['SYN-X1', 'SYN-L1', 12000, '2026-06-10', 'paid']);
  sheet.addRow(['SYN-X2', 'SYN-L2', 8000, '2026-06-11', 'paid']);
  const bytes = Buffer.from(await book.xlsx.writeBuffer());
  const res = await fetch(base + '/leakage/upload', { method: 'POST', headers: { 'content-type': 'application/octet-stream', 'x-file-name': 'SYN.xlsx' }, body: bytes });
  assert.equal(res.status, 200);
  const body = await res.json() as { format: string; summary: { claims_analysed: number } };
  assert.equal(body.format, 'xlsx');
  assert.equal(body.summary.claims_analysed, 2);
}));

test('POST /upload refuses files over the limit with guidance, and empty or unknown files', () => withServer({ LOOKBACK_MAX_UPLOAD_MB: '1' }, async (base) => {
  const big = 'claim_ref,amount_zar\n' + 'SYN-1,100\n'.repeat(150_000);
  const tooBig = await fetch(base + '/leakage/upload', { method: 'POST', headers: { 'content-type': 'text/csv', 'x-file-name': 'big.csv' }, body: big });
  assert.equal(tooBig.status, 413);
  const err = await tooBig.json() as { error: string; code: string };
  assert.equal(err.code, 'FILE_TOO_LARGE');
  assert.match(err.error, /Split the file by month/);
  const empty = await fetch(base + '/leakage/upload', { method: 'POST', headers: { 'content-type': 'text/csv', 'x-file-name': 'e.csv' }, body: '' });
  assert.equal(empty.status, 400);
  const odd = await fetch(base + '/leakage/upload', { method: 'POST', headers: { 'content-type': 'application/pdf', 'x-file-name': 'claims.pdf' }, body: '%PDF-1.4' });
  assert.equal(odd.status, 400);
}));
