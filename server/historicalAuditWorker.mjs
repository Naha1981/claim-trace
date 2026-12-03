import { parentPort, workerData } from 'node:worker_threads';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { tsImport } from 'tsx/esm/api';

// This worker has no network tools, model, decision, Finance or payment API.
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
try {
  const db = new DatabaseSync(workerData.database, { readOnly: true });
  const chunks = db.prepare('SELECT bytes,sha256 FROM audit_upload_chunks WHERE job_id=? ORDER BY chunk_index').all(workerData.id);
  db.close();
  const original = Buffer.concat(chunks.map(chunk => {
    const bytes = Buffer.from(chunk.bytes);
    if (hash(bytes) !== chunk.sha256) throw Error('Source chunk integrity mismatch.');
    return bytes;
  }));
  if (original.length !== workerData.expected_bytes) throw Error('Source byte count mismatch.');
  const { ingestCsvText, ingestClaimRows } = await tsImport('../src/lib/engine/claimsFileIngest.ts', import.meta.url);
  const { parseCsv, analyseRows } = await tsImport('../src/lib/engine/leakageEngine.ts', import.meta.url);
  const { buildSixMonthReview } = await tsImport('../src/lib/engine/sixMonthReview.ts', import.meta.url);
  const started = performance.now();
  let ingested;
  if (workerData.format === 'xlsx') {
    const { rowsFromXlsx } = await tsImport('./claimsFileParse.ts', import.meta.url);
    const sheet = await rowsFromXlsx(original);
    ingested = ingestClaimRows(sheet.headers, sheet.rows, workerData.file_name, sheet.source_rows);
    ingested.report.warnings.push(`Analysed worksheet: ${sheet.sheet_name}. Other populated worksheets not analysed: ${sheet.ignored_sheets.join(", ") || "none"}. Original workbook retained in full.`);
  } else if (workerData.format === 'json') {
    const raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(original));
    if (!Array.isArray(raw) || raw.length > 150000 || raw.some(row => !row || typeof row !== 'object' || Array.isArray(row) || Object.values(row).some(value => value !== null && !['string','number','boolean'].includes(typeof value)))) throw Error('JSON must be an array of at most 150000 flat source records.');
    const headers = [...new Set(raw.flatMap(row => Object.keys(row)))];
    ingested = ingestClaimRows(headers, raw, workerData.file_name, raw.map((_, index) => index + 1));
  } else {
    ingested = ingestCsvText(new TextDecoder('utf-8', { fatal: true }).decode(original).replace(/^\uFEFF/, ''), workerData.file_name, parseCsv);
  }
  if (ingested.report.rows_read > 150000) throw Error('Evaluation job row limit is 150000. Split the source into agreed portfolio batches.');
  let unknownStatuses = 0;
  for (const row of ingested.rows) {
    const status = (row.status || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
    if (!/^(paid|settled|declined|rejected|repudiated|pending|open|in_progress|inprogress|under_review|awaiting|awaiting_documents|referred)$/.test(status)) { row.source_status = row.status || ''; row.status = 'pending'; unknownStatuses++; }
  }
  if (unknownStatuses) ingested.report.warnings.push(`${unknownStatuses} records had missing or unknown payment status and were held pending, not assumed paid. Original status remains in source_status and uploaded bytes.`);
  const ingestMs = performance.now() - started;
  const scoringStart = performance.now();
  const analysis = analyseRows(ingested.rows);
  const review = buildSixMonthReview(ingested.rows, { analysis, ingest: ingested.report, synthetic: Boolean(workerData.synthetic_only) });
  parentPort.postMessage({ ok: true, result: { file_name: workerData.file_name, synthetic: Boolean(workerData.synthetic_only), format: workerData.format, source_sha256: hash(original), source_bytes: original.length, ingest_report: ingested.report, ...analysis, review, timings: { ingest_ms: ingestMs, scoring_ms: performance.now() - scoringStart }, financial_status: { protected_zar: 0, saved_zar: 0, found_zar: 0, recovered_zar: 0, finance_sign_off: false, bank_reconciled: false }, execution_trace: { executor: 'deterministic local worker', model_called: false, external_source_checks: [], claim_decisions: [], external_messages: [], note: 'Rules produce leads only; no verified monetary outcomes or fees.' } } });
} catch {
  // Parser errors can contain source cells; never put them into operational logs.
  parentPort.postMessage({ ok: false, error: 'The source could not be analysed safely. Check UTF-8 encoding, flat CSV/JSON or supported XLSX structure, row limits and source integrity. Source bytes remain available to the authorised uploader.' });
}
