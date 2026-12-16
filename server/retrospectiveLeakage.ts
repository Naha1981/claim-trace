import express from 'express';
import { funeralLeakageSample, payoutQueueSample } from '../src/lib/engine/funeralLeakageSample';
import { screenBeforePayout } from '../src/lib/engine/prePayout';
import { cleanThresholds } from '../src/lib/engine/riskTiering';
import { analyseLeakage, analyseRows, demoCsv, parseCsv } from '../src/lib/engine/leakageEngine';
import { ingestCsvText } from '../src/lib/engine/claimsFileIngest';
import { buildSixMonthReview } from '../src/lib/engine/sixMonthReview';
import { syntheticSixMonthCsv } from '../src/lib/engine/syntheticSixMonth';
import { analyseInWorker, LeakageJobError } from './leakageJob';
import { collisionRulesForRows } from '../src/lib/engine/collisionRules';
import { collisionSampleCsv } from '../src/lib/engine/collisionRulesSample';
import { strictBase64, BAD_BASE64 } from './strictBase64';

// Retrospective claims-file leakage review routes.
// Read-only and in-memory: an uploaded file is analysed and discarded. Nothing
// is stored, shared or actioned. Every finding is a lead for a human
// investigator. CSV and Excel (.xlsx) insurer exports are accepted; messy
// column names, gaps and duplicate rows are handled by claimsFileIngest.

export * from '../src/lib/engine/leakageEngine';
export * from '../src/lib/engine/sixMonthReview';

const MAX_CSV_CHARS = 6_000_000;
const MAX_FILE_BASE64_CHARS = 14_000_000; // about 10 MB decoded

// Large look-back files (12 months, 100,000+ rows) go to POST /upload as the raw
// file body, not JSON text or base64. Measured: 95,500 rows (24 MB) take about
// 10 s and peak near 750 MB of heap, so the default cap is 50 MB (about 200,000
// rows). LOOKBACK_MAX_UPLOAD_MB raises it, up to 250 MB, on a host with the RAM.
export function lookbackUploadLimitBytes(env: NodeJS.ProcessEnv = process.env): number {
  const mb = Number(env.LOOKBACK_MAX_UPLOAD_MB);
  const chosen = Number.isFinite(mb) && mb > 0 ? Math.min(mb, 250) : 50;
  return Math.round(chosen * 1024 * 1024);
}
let largeUploadBusy = false;

function sendJobError(res: express.Response, e: unknown, fallback: string) {
  if (e instanceof LeakageJobError) return res.status(e.status).json({ error: e.message, code: e.code });
  console.error('[leakage]', e);
  return res.status(400).json({ error: fallback, code: 'UNREADABLE' });
}

export function leakageRoutes() {
  const r = express.Router();

  r.get('/demo', (_req, res) => {
    res.json({ file_name: 'sample-6-month-claims.csv', synthetic: true, ...analyseLeakage(demoCsv()) });
  });

  // Synthetic six-month book (about 2,000 fictional life and funeral claims with
  // known planted patterns). It goes through the same ingest path as an upload.
  r.get('/six-month-demo', (_req, res) => {
    const fileName = 'synthetic-six-month-claims.csv';
    const { rows, report } = ingestCsvText(syntheticSixMonthCsv(), fileName, parseCsv);
    const analysis = analyseRows(rows);
    res.json({
      file_name: fileName,
      synthetic: true,
      format: 'csv',
      ingest_report: report,
      ...analysis,
      review: buildSixMonthReview(rows, { analysis, ingest: report, synthetic: true }),
      network: collisionRulesForRows(rows),
    });
  });

  // Fictional funeral book with leakage and the claim-form checks a claims team
  // misses under a 48-hour deadline. Same ingest and analysis path as an upload.
  r.get('/funeral-sample', (_req, res) => {
    const fileName = 'fictional-funeral-book-with-leakage.csv';
    const { rows, report } = ingestCsvText(funeralLeakageSample().csv, fileName, parseCsv);
    const analysis = analyseRows(rows);
    res.json({ file_name: fileName, synthetic: true, format: 'csv', ingest_report: report, ...analysis, review: buildSixMonthReview(rows, { analysis, ingest: report, synthetic: true }), network: collisionRulesForRows(rows) });
  });

  // Fictional book for the collision rules (Fraud Network Phase 2): one planted
  // pattern and one innocent control per rule. Same ingest path as an upload.
  r.get('/network-sample', (_req, res) => {
    const fileName = 'synthetic-claim-network-book.csv';
    const { rows, report } = ingestCsvText(collisionSampleCsv(), fileName, parseCsv);
    const analysis = analyseRows(rows);
    res.json({ file_name: fileName, synthetic: true, format: 'csv', ingest_report: report, ...analysis, review: buildSixMonthReview(rows, { analysis, ingest: report, synthetic: true }), network: collisionRulesForRows(rows) });
  });

  // Screening before payout. Open claims are checked against the whole file
  // and returned in the order a person should work them, with the 48-hour
  // clock. Read-only and in memory, like every route here.
  r.post('/screen', async (req, res) => {
    const thresholds = cleanThresholds(req.body?.thresholds);
    try {
      if (req.body?.sample === true) {
        const fileName = 'fictional-open-claims-today.csv';
        const { rows, report } = ingestCsvText(payoutQueueSample().csv, fileName, parseCsv);
        return res.json({ file_name: fileName, synthetic: true, ingest_report: report, thresholds, screen: screenBeforePayout(rows, { synthetic: true, thresholds }) });
      }
      const fileName = String(req.body?.file_name ?? 'uploaded.csv').slice(0, 200);
      const b64 = String(req.body?.content_base64 ?? '');
      if (b64) {
        if (b64.length > MAX_FILE_BASE64_CHARS) return res.status(413).json({ error: 'This file is larger than 10 MB. Split it by month and screen each part.' });
        if (!/\.(xlsx|xlsm)$/i.test(fileName)) return res.status(400).json({ error: 'Choose an Excel (.xlsx) or CSV file.' });
        const bytes = strictBase64(b64);
        if (!bytes) return res.status(400).json(BAD_BASE64);
        const out = await analyseInWorker({ mode: 'screen', fileName, bytes, thresholds: req.body?.thresholds });
        return res.json({ file_name: fileName, synthetic: false, ...out });
      }
      const csv = String(req.body?.csv ?? '');
      if (!csv.trim()) return res.status(400).json({ error: 'Choose a claims file, or load the sample.' });
      if (csv.length > MAX_CSV_CHARS) return res.status(413).json({ error: 'This file is larger than 6 MB. Split it by month and screen each part.' });
      const out = await analyseInWorker({ mode: 'screen', fileName, text: csv, thresholds: req.body?.thresholds });
      res.json({ file_name: fileName, synthetic: false, ...out });
    } catch (e) {
      sendJobError(res, e, 'This file could not be read. Check that it is a CSV or Excel export with a header row.');
    }
  });

  r.post('/analyse', async (req, res) => {
    const csv = String(req.body?.csv ?? '');
    if (!csv.trim()) return res.status(400).json({ error: 'CSV text is required' });
    if (csv.length > MAX_CSV_CHARS) return res.status(413).json({ error: 'File too large for this preview (6 MB of text)' });
    const fileName = String(req.body?.file_name ?? 'uploaded.csv').slice(0, 200);
    try {
      res.json({ file_name: fileName, synthetic: false, ...(await analyseInWorker({ mode: 'analyse', fileName, text: csv })) });
    } catch (e) {
      sendJobError(res, e, 'This file could not be read. Check that it is a CSV export with a header row.');
    }
  });

  r.post('/analyse-file', async (req, res) => {
    const fileName = String(req.body?.file_name ?? 'uploaded.xlsx');
    const b64 = String(req.body?.content_base64 ?? '');
    if (!b64) return res.status(400).json({ error: 'File content is required' });
    if (b64.length > MAX_FILE_BASE64_CHARS) return res.status(413).json({ error: 'File too large for this preview (10 MB)' });
    if (!/\.(xlsx|xlsm)$/i.test(fileName)) {
      return res.status(400).json({ error: 'Only Excel .xlsx workbooks are accepted on this route; save other formats as CSV and use the CSV upload.' });
    }
    const bytes = strictBase64(b64);
    if (!bytes) return res.status(400).json(BAD_BASE64);
    try {
      res.json({ file_name: fileName, synthetic: false, ...(await analyseInWorker({ mode: 'analyse', fileName, bytes, sheet: req.body?.sheet ? String(req.body.sheet) : undefined })) });
    } catch (e) {
      sendJobError(res, e, 'This workbook could not be read. Check that it is an Excel export with a header row.');
    }
  });

  // Raw file body. Headers: X-File-Name (URI-encoded), optional X-Sheet for Excel.
  const limit = lookbackUploadLimitBytes();
  const raw = express.raw({ type: () => true, limit });
  r.post('/upload', (req, res, next) => {
    const declared = Number(req.headers['content-length'] ?? 0);
    if (declared > limit) return res.status(413).json({ error: `File too large: ${(declared / 1048576).toFixed(0)} MB. The limit is ${(limit / 1048576).toFixed(0)} MB (about ${Math.round(limit / 1048576 * 4000).toLocaleString('en-ZA')} rows). Split the file by month and upload each part.`, code: 'FILE_TOO_LARGE' });
    if (largeUploadBusy) return res.status(429).json({ error: 'Another large file is being read. Try again in a minute.', code: 'LOOKBACK_BUSY' });
    largeUploadBusy = true;
    let released = false;
    const release = () => { if (!released) { released = true; largeUploadBusy = false; } };
    res.on('finish', release); res.on('close', release);
    raw(req, res, (err?: unknown) => {
      if (err) {
        const tooBig = (err as { type?: string }).type === 'entity.too.large';
        return res.status(tooBig ? 413 : 400).json({ error: tooBig ? `File too large. The limit is ${(limit / 1048576).toFixed(0)} MB. Split the file by month and upload each part.` : 'Could not receive this file.', code: tooBig ? 'FILE_TOO_LARGE' : 'UPLOAD_FAILED' });
      }
      next();
    });
  }, async (req, res) => {
    let fileName = 'uploaded.csv';
    try { fileName = decodeURIComponent(String(req.headers['x-file-name'] ?? 'uploaded.csv')).slice(0, 200) || 'uploaded.csv'; } catch { /* keep default */ }
    const body = req.body;
    if (Array.isArray(body) || !Buffer.isBuffer(body) || body.byteLength === 0) return res.status(400).json({ error: 'File content is required', code: 'EMPTY_FILE' });
    if (!/\.(xlsx|xlsm|csv|txt)$/i.test(fileName)) return res.status(400).json({ error: 'Upload a .csv or .xlsx file.', code: 'UNSUPPORTED_TYPE' });
    try {
      const sheetHeader = req.headers['x-sheet'];
      const out = await analyseInWorker({ mode: 'analyse', fileName, bytes: new Uint8Array(body.buffer, body.byteOffset, body.byteLength), sheet: typeof sheetHeader === 'string' ? sheetHeader : undefined });
      return res.json({ file_name: fileName, synthetic: false, bytes: body.byteLength, ...out });
    } catch (e) {
      return sendJobError(res, e, 'This file could not be read. Check that it is a CSV or Excel export with a header row.');
    }
  });

  return r;
}
