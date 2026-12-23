import express from 'express';
import { DatabaseSync } from 'node:sqlite';
import { createHash, randomUUID } from 'node:crypto';
import { Worker } from 'node:worker_threads';
import fs from 'node:fs';
import path from 'node:path';
import { authUserOf } from './auth';
import { lazyJsPdf, lazyExcelJs } from './lazyModules';
import { workerHeapMb } from './memoryBudget';
import { insurerData, syntheticData } from './dataMode';

const digest = (bytes: string | Buffer) => createHash('sha256').update(bytes).digest('hex');
export const AUDIT_MAX_BYTES = 250 * 1024 * 1024;
export const AUDIT_CHUNK_BYTES = 2 * 1024 * 1024;
type Job = { id: string; tenant: string; actor: string; file_name: string; format: string; expected_bytes: number; received_bytes: number; chunks: number; state: string; synthetic_only: number; created_at: string; result: string | null; result_sha256: string | null; error: string | null; key: string; input_digest: string };

/** Durable single-instance evaluation jobs; no source is forwarded to models.
 * Storage remains private SQLite, NOT a multi-region production database.
 */
export function historicalAuditJobs(database: string, workspace: () => string) {
  fs.mkdirSync(path.dirname(database), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(database); fs.chmodSync(database, 0o600);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS audit_upload_jobs(id TEXT PRIMARY KEY,tenant TEXT NOT NULL,actor TEXT NOT NULL,file_name TEXT NOT NULL,format TEXT NOT NULL,expected_bytes INTEGER NOT NULL,received_bytes INTEGER NOT NULL,chunks INTEGER NOT NULL,state TEXT NOT NULL,synthetic_only INTEGER NOT NULL,created_at TEXT NOT NULL,result TEXT,result_sha256 TEXT,error TEXT,key TEXT NOT NULL,input_digest TEXT NOT NULL,UNIQUE(tenant,key));
    CREATE TABLE IF NOT EXISTS audit_upload_chunks(job_id TEXT NOT NULL,chunk_index INTEGER NOT NULL,bytes BLOB NOT NULL,sha256 TEXT NOT NULL,PRIMARY KEY(job_id,chunk_index));
    CREATE TABLE IF NOT EXISTS audit_upload_events(seq INTEGER PRIMARY KEY AUTOINCREMENT,id TEXT NOT NULL,tenant TEXT NOT NULL,job_id TEXT NOT NULL,actor TEXT NOT NULL,action TEXT NOT NULL,at TEXT NOT NULL,detail TEXT NOT NULL,prev_hash TEXT NOT NULL,hash TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS audit_upload_exports(job_id TEXT NOT NULL,format TEXT NOT NULL,bytes BLOB NOT NULL,sha256 TEXT NOT NULL,PRIMARY KEY(job_id,format));
    UPDATE audit_upload_jobs SET state='interrupted',error='Worker interrupted. Retry the same saved job; source chunks were retained.' WHERE state='running';`);
  const router = express.Router() as express.Router & { closeStore(): Promise<void> };
  const workers = new Map<string, Worker>();
  let closing = false;
  router.closeStore = async () => { closing = true; await Promise.all([...workers.values()].map(worker => worker.terminate())); db.close(); };
  const who = (req: express.Request) => {
    const auth = authUserOf(req)?.user;
    return auth ? { tenant: `account:${auth.tenant_id}`, actor: auth.user_id, role: auth.role }
      : { tenant: `sample:${workspace()}`, actor: 'synthetic-visitor', role: 'visitor' };
  };
  const event = (req: express.Request, job: string, action: string, details: object = {}) => appendEvent(who(req), job, action, details);
  function appendEvent(actor: { tenant: string; actor: string }, job: string, action: string, detail: object) {
    const previous = db.prepare('SELECT hash FROM audit_upload_events WHERE tenant=? ORDER BY seq DESC LIMIT 1').get(actor.tenant) as { hash: string } | undefined;
    const entry = { id: randomUUID(), tenant: actor.tenant, job_id: job, actor: actor.actor, action, at: new Date().toISOString(), detail: JSON.stringify(detail), prev_hash: previous?.hash || '' };
    const hash = digest(JSON.stringify(entry));
    db.prepare('INSERT INTO audit_upload_events(id,tenant,job_id,actor,action,at,detail,prev_hash,hash) VALUES(?,?,?,?,?,?,?,?,?)').run(...Object.values(entry), hash);
    return entry.id;
  }
  const atomic = <T,>(fn: () => T): T => { db.exec('BEGIN IMMEDIATE'); try { const value = fn(); db.exec('COMMIT'); return value; } catch (error) { db.exec('ROLLBACK'); throw error; } };
  router.use((req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    const actor = who(req);
    if (closing) return res.status(503).json({ error: 'Audit service is stopping; source chunks remain saved.' });
    if (actor.role === 'visitor' && (workspace() === 'original' || !/^ws_[a-f0-9]{32}$/.test(workspace()))) return res.status(401).json({ error: 'Isolated workspace or named account required.' });
    if (actor.role !== 'visitor' && !['insurer_admin','claims_manager','investigator','senior_investigator','compliance','finance','head_of_recoveries'].includes(actor.role)) return res.status(403).json({ error: 'Role cannot access source claim exports.' });
    next();
  });
  const jobOf = (req: express.Request, res: express.Response) => {
    const job = db.prepare('SELECT * FROM audit_upload_jobs WHERE id=? AND tenant=?').get(String(req.params.id), who(req).tenant) as Job | undefined;
    if (!job) { res.status(404).json({ error: 'Audit job not found.' }); return null; }
    return job;
  };
  const publicJob = (job: Job) => ({ id: job.id, file_name: job.file_name, format: job.format, state: job.state, expected_bytes: job.expected_bytes, received_bytes: job.received_bytes, next_chunk: job.chunks, synthetic_only: Boolean(job.synthetic_only), created_at: job.created_at, result_sha256: job.result_sha256, error: job.error });
  router.post('/jobs', (req, res) => {
    const b = req.body || {}; const key = String(req.headers['idempotency-key'] || '');
    if (!/^[a-zA-Z0-9_-]{8,100}$/.test(key) || (b.synthetic_only !== true && !insurerData()) || !['csv','xlsx','json'].includes(b.format) || !Number.isSafeInteger(b.source_bytes) || b.source_bytes < 1 || b.source_bytes > AUDIT_MAX_BYTES) return res.status(400).json({ error: 'Supply a retry key, synthetic-only acknowledgement, csv/xlsx/json format, and source_bytes between 1 and 250 MiB.' });
    // Sample data or the insurer's own data (insurer mode). Any other mode is refused.
    if (!syntheticData() && !insurerData()) return res.status(503).json({ error: 'This server has an unknown data mode. Ask your administrator to set CLAIMTRACE_DATA_MODE to synthetic or insurer.' });
    const fileName = path.basename(String(b.file_name || `claims.${b.format}`)).slice(0, 160).replace(/[\r\n\x00-\x1f]/g, '_');
    const inputDigest = digest(JSON.stringify({ fileName, format: b.format, size: b.source_bytes }));
    const prior = db.prepare('SELECT * FROM audit_upload_jobs WHERE tenant=? AND key=?').get(who(req).tenant, key) as Job | undefined;
    if (prior) return prior.input_digest === inputDigest ? res.json(publicJob(prior)) : res.status(409).json({ error: 'Retry key is already bound to another upload.' });
    const globalUsage = db.prepare('SELECT count(*) AS n,coalesce(sum(expected_bytes),0) AS bytes FROM audit_upload_jobs').get() as { n: number; bytes: number };
    if (globalUsage.n >= 200 || globalUsage.bytes + b.source_bytes > 2 * 1024 * 1024 * 1024) return res.status(503).json({ error: 'Single-instance evaluation storage quota reached. Operator retention review required; no source was overwritten.' });
    const usage = db.prepare('SELECT count(*) AS n,coalesce(sum(expected_bytes),0) AS bytes FROM audit_upload_jobs WHERE tenant=?').get(who(req).tenant) as { n: number; bytes: number };
    if (usage.n >= 20 || usage.bytes + b.source_bytes > 500 * 1024 * 1024) return res.status(429).json({ error: 'Evaluation quota reached: 20 jobs / 500 MiB per workspace. Operator retention cleanup required.' });
    const id = randomUUID();
    // P0-2 provenance: synthetic_only follows the server's data mode. Insurer-mode
    // uploads are the insurer's own data (0); only a synthetic host records sample
    // data (1). The client acknowledgement never rewrites this label.
    const syntheticOnly = insurerData() ? 0 : 1;
    atomic(() => {
      db.prepare('INSERT INTO audit_upload_jobs VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(id, who(req).tenant, who(req).actor, fileName, b.format, b.source_bytes, 0, 0, 'uploading', syntheticOnly, new Date().toISOString(), null, null, null, key, inputDigest);
      event(req, id, 'AUDIT_UPLOAD_CREATED', { format: b.format, expected_bytes: b.source_bytes, synthetic_only: syntheticOnly === 1 });
    });
    res.status(201).json({ ...publicJob(db.prepare('SELECT * FROM audit_upload_jobs WHERE id=?').get(id) as Job), chunk_bytes: AUDIT_CHUNK_BYTES });
  });
  router.put('/jobs/:id/chunks/:index', express.raw({ type: 'application/octet-stream', limit: AUDIT_CHUNK_BYTES }), (req, res) => {
    const job = jobOf(req, res); if (!job) return;
    const index = Number(req.params.index), bytes = req.body;
    if (!Number.isSafeInteger(index) || index < 0 || !Buffer.isBuffer(bytes) || !bytes.length) return res.status(400).json({ error: 'Sequential chunk index and nonempty application/octet-stream body required.' });
    const sha = digest(bytes);
    const prior = db.prepare('SELECT sha256 FROM audit_upload_chunks WHERE job_id=? AND chunk_index=?').get(job.id, index) as { sha256: string } | undefined;
    if (prior) return prior.sha256 === sha ? res.json({ ...publicJob(job), replayed: true, chunk_sha256: sha }) : res.status(409).json({ error: 'Chunk index already contains different source bytes.' });
    if (job.state !== 'uploading' || index !== job.chunks || job.received_bytes + bytes.length > job.expected_bytes || (bytes.length !== AUDIT_CHUNK_BYTES && job.received_bytes + bytes.length !== job.expected_bytes)) return res.status(409).json({ error: 'Out-of-order, sealed, oversized or short non-final chunk. Reload progress and retry the exact source.' });
    atomic(() => {
      db.prepare('INSERT INTO audit_upload_chunks VALUES(?,?,?,?)').run(job.id, index, bytes, sha);
      db.prepare('UPDATE audit_upload_jobs SET received_bytes=received_bytes+?,chunks=chunks+1 WHERE id=?').run(bytes.length, job.id);
      event(req, job.id, 'AUDIT_SOURCE_CHUNK_ACCEPTED', { index, bytes: bytes.length, sha256: sha });
    });
    res.status(201).json({ ...publicJob(db.prepare('SELECT * FROM audit_upload_jobs WHERE id=?').get(job.id) as Job), chunk_sha256: sha });
  });
  router.get('/jobs/:id', (req, res) => {
    const job = jobOf(req, res); if (!job) return;
    event(req, job.id, 'AUDIT_JOB_VIEWED');
    res.json({ ...publicJob(job), audit: db.prepare('SELECT id,action,at,hash,prev_hash FROM audit_upload_events WHERE job_id=? AND tenant=? ORDER BY seq').all(job.id, who(req).tenant) });
  });
  router.post('/jobs/:id/run', (req, res) => {
    const job = jobOf(req, res); if (!job) return;
    if (job.state === 'completed' || job.state === 'running') return res.status(job.state === 'running' ? 202 : 200).json(publicJob(job));
    if (job.received_bytes !== job.expected_bytes) return res.status(409).json({ error: 'Upload incomplete. Resume from the next_chunk index.' });
    if (workers.size >= 1) return res.status(429).json({ error: 'An audit worker is busy. Source is saved; retry this job shortly.' });
    atomic(() => { db.prepare("UPDATE audit_upload_jobs SET state='running',error=NULL WHERE id=?").run(job.id); event(req, job.id, 'AUDIT_ANALYSIS_STARTED', { model_called: false }); });
    let worker: Worker;
    try { worker = new Worker(new URL('./historicalAuditWorker.mjs', import.meta.url), { workerData: { ...job, database }, resourceLimits: { maxOldGenerationSizeMb: Math.min(768, workerHeapMb()) } }); }
    catch { db.prepare("UPDATE audit_upload_jobs SET state='failed',error='Worker could not start; retry saved job.' WHERE id=?").run(job.id); return res.status(503).json({ error: 'Worker unavailable. Source remains saved.' }); }
    workers.set(job.id, worker);
    const timer = setTimeout(() => { void worker.terminate(); }, 120000); timer.unref();
    let settled = false;
    const finish = (message: any) => {
      if (settled || closing) return; settled = true; clearTimeout(timer);
      try {
        atomic(() => {
          if (message?.ok) {
            const result = JSON.stringify(message.result);
            db.prepare("UPDATE audit_upload_jobs SET state='completed',result=?,result_sha256=?,error=NULL WHERE id=?").run(result, digest(result), job.id);
            appendEvent({ tenant: job.tenant, actor: job.actor }, job.id, 'AUDIT_CANDIDATES_PREPARED', { source_sha256: message.result.source_sha256, rows_read: message.result.ingest_report.rows_read, rows_analysed: message.result.ingest_report.rows_used, source_reconciliation: message.result.ingest_report.rows_read === message.result.ingest_report.rows_used + message.result.ingest_report.rows_rejected, confirmed_value: 0 });
          } else {
            db.prepare("UPDATE audit_upload_jobs SET state='failed',error=? WHERE id=?").run(message?.error || 'Worker stopped. Retry source after checking limits.', job.id);
            appendEvent({ tenant: job.tenant, actor: job.actor }, job.id, 'AUDIT_ANALYSIS_FAILED', { no_money_booked: true });
          }
        });
      } catch { db.prepare("UPDATE audit_upload_jobs SET state='failed',error='Result persistence failed. No success is claimed.' WHERE id=?").run(job.id); }
    };
    worker.once('message', finish); worker.once('error', () => finish(null)); worker.once('exit', () => { clearTimeout(timer); finish(null); workers.delete(job.id); });
    res.status(202).json({ id: job.id, state: 'running' });
  });
  function resultOf(job: Job, res: express.Response) {
    if (!job.result || job.state !== 'completed') { res.status(409).json({ error: 'Completed audit required.' }); return null; }
    if (digest(job.result) !== job.result_sha256) { res.status(503).json({ error: 'Stored result integrity mismatch. No result or export claimed.' }); return null; }
    return JSON.parse(job.result);
  }
  router.get('/jobs/:id/result', (req, res) => {
    const job = jobOf(req, res); if (!job) return;
    const result = resultOf(job, res); if (!result) return;
    event(req, job.id, 'AUDIT_RESULT_VIEWED');
    res.json({ ...result, job_id: job.id, result_sha256: job.result_sha256 });
  });
  router.get('/jobs/:id/source', (req, res) => {
    const job = jobOf(req, res); if (!job) return;
    if (job.received_bytes !== job.expected_bytes) return res.status(409).json({ error: 'Source upload incomplete. No complete original download claimed.' });
    const chunks = db.prepare('SELECT bytes,sha256 FROM audit_upload_chunks WHERE job_id=? ORDER BY chunk_index').all(job.id);
    if (chunks.some(row => digest(Buffer.from(row.bytes as Uint8Array)) !== row.sha256)) return res.status(503).json({ error: 'Source integrity mismatch.' });
    event(req, job.id, 'AUDIT_SOURCE_EXPORTED');
    res.setHeader('Content-Disposition', `attachment; filename="audit-${job.id}.${job.format}"`);
    res.type('application/octet-stream').send(Buffer.concat(chunks.map(row => Buffer.from(row.bytes as Uint8Array))));
  });
  router.get('/jobs/:id/export/:format', async (req, res) => {
    const job = jobOf(req, res); if (!job) return;
    const result = resultOf(job, res); if (!result) return;
    const format = String(req.params.format);
    if (!['pdf','xlsx'].includes(format)) return res.status(400).json({ error: 'Choose pdf or xlsx.' });
    let artifact = db.prepare('SELECT bytes,sha256 FROM audit_upload_exports WHERE job_id=? AND format=?').get(job.id, format) as { bytes: Uint8Array; sha256: string } | undefined;
    if (!artifact) {
      if (result.review.suspicious.length > 10000 || result.findings.length > 10000) return res.status(413).json({ error: 'Review pack exceeds the current safe export limit of 10000 candidates/findings. No truncated report is claimed. Download the source and result JSON; controlled large-report generation remains a release blocker.' });
      try {
        const review = result.review;
        let bytes: Buffer;
        if (format === 'pdf') {
          const pdf = new (lazyJsPdf())(); pdf.setCreationDate(new Date(job.created_at));
          pdf.setFileId(job.result_sha256!.slice(0,32));
          const lines = [ 'CLAIMTRACE - SYNTHETIC AUDIT REVIEW PACK', 'Not Finance signed. Not a confirmed loss, recovery or legal finding.', `Job: ${job.id}`, `Source SHA-256: ${result.source_sha256}`, `Result SHA-256: ${job.result_sha256}`, `Rows received: ${result.ingest_report.rows_read}; analysed: ${result.ingest_report.rows_used}; rejected: ${result.ingest_report.rows_rejected}`, `Period: ${review.overview.period_start} to ${review.overview.period_end}`, `Supplied paid total: R ${review.overview.paid.value_zar.toFixed(2)}`, `Rows with unknown amounts: ${review.overview.amount_unknown_rows ?? 'Not recorded in retained review'}; totals include readable amounts only.`, review.overview.unknown ? `Unknown payment status: ${review.overview.unknown.count} records; source value R ${review.overview.unknown.value_zar.toFixed(2)}. Not counted as paid or pending.` : 'Unknown payment status: not recorded in this retained review. Regeneration and source reconciliation require review; legacy paid totals are not requalified.', review.overview.payment_status_conflicts === undefined ? 'Payment status conflicts: not recorded in this retained review; reconcile original history.' : `Payment status conflicts: ${review.overview.payment_status_conflicts} exact claim references. Excluded from inferred financial positions until reconciled.`, `Flagged exposure (unverified): R ${review.financial.potential_exposure_zar.toFixed(2)}`, 'Protected / saved / found / recovered / fees: R 0.00', 'Finance approval: outstanding. Bank reconciliation: outstanding.', 'Insurer reviewer: __________________  Finance reviewer: __________________', 'This signature block is blank, not a recorded approval.', ...review.limits, ...review.suspicious.flatMap((claim: any) => [`Claim ${claim.claim_ref}: ${claim.risk_tier} review priority; ${claim.amount_zar == null ? 'amount unknown' : `R ${claim.amount_zar.toFixed(2)}`}`, `Payment status: ${claim.status}; conflict: ${claim.payment_status_conflict === undefined ? 'not recorded' : claim.payment_status_conflict}; source kinds: ${claim.source_status_kinds?.join(', ') ?? 'not recorded'}`, claim.tier_basis, `Innocent explanation: ${claim.limitation}`, `Next check: ${claim.recommended_next_step}`, `Source finding IDs: ${claim.finding_ids.join(', ')}`]) ];
          let y = 16; for (const text of lines) { for (const line of pdf.splitTextToSize(text, 180)) { if (y > 280) { pdf.addPage(); y = 16; } pdf.text(line, 15, y); y += 5; } y += 3; }
          bytes = Buffer.from(pdf.output('arraybuffer'));
        } else {
          const book = new (lazyExcelJs().Workbook)(); book.created = new Date(job.created_at); book.modified = new Date(job.created_at);
          const metadata = book.addWorksheet('Audit provenance');
          for (const row of [['Synthetic only', true],['Job',job.id],['Source SHA-256',result.source_sha256],['Result SHA-256',job.result_sha256],['Rows received',result.ingest_report.rows_read],['Rows analysed',result.ingest_report.rows_used],['Rows rejected',result.ingest_report.rows_rejected],['Finance sign-off',false],['Bank reconciliation',false],['Protected',0],['Saved',0],['Found',0],['Recovered',0],['Fees',0],['Warning','Unverified candidates only; no financial outcome or decision.']]) metadata.addRow(row);
          metadata.addRow(['Unknown payment status records', review.overview.unknown?.count ?? 'Not recorded in retained review']);
          metadata.addRow(['Unknown payment status source value', review.overview.unknown?.value_zar ?? 'Not recorded in retained review']);
          metadata.addRow(['Payment status warning', 'Only explicit paid/settled source labels count as paid in newly generated results; unknown is not pending. Source labels are not bank verification. Retained results/exports are not requalified.']);
          metadata.addRow(['Conflicting payment status claims', review.overview.payment_status_conflicts ?? 'Not recorded in retained review']);
          metadata.addRow(['Rows with unknown amounts', review.overview.amount_unknown_rows ?? 'Not recorded in retained review']);
          metadata.addRow(['Amount total warning', 'Amounts include readable values only; source total cannot be confirmed when any amount is missing or unreadable.']);
          const claims = book.addWorksheet('Review candidates'); claims.addRow(['Claim','Policy','Tier','Amount supplied','Rules','Innocent explanation','Resolution','Finding references','Payment status','Payment status conflict','Source status kinds']);
          for (const claim of review.suspicious) claims.addRow([claim.claim_ref,claim.policy_ref,claim.risk_tier,claim.amount_zar,claim.rules.join('; '),claim.limitation,claim.recommended_next_step,claim.finding_ids.join('; '),claim.status,claim.payment_status_conflict ?? 'Not recorded',claim.source_status_kinds?.join('; ') ?? 'Not recorded']);
          const evidence = book.addWorksheet('Finding evidence'); evidence.addRow(['Finding ID','Rule','Claim references','Source record','Amount supplied','Reason','Innocent explanation','Next human check','Source payment status']);
          for (const finding of result.findings) for (const row of finding.evidence_rows) evidence.addRow([finding.id,finding.rule,row.claim_ref,row.source_row || 'Canonical preview record - see original',row.amount_zar,finding.reason,finding.innocent_explanation,finding.next_check,row.status]);
          const rejected = book.addWorksheet('Import exceptions'); rejected.addRow(['Source row','Reason']); for (const row of result.ingest_report.rejected_rows || []) rejected.addRow([row.source_row,row.reason]);
          const bank = book.addWorksheet('Bank reconciliation'); bank.addRow(['Status','Matched bank lines','Actual recovered']); bank.addRow(['Not performed - independent Finance workflow required',0,0]);
          bytes = Buffer.from(await book.xlsx.writeBuffer());
        }
        // Immutable first stored export wins concurrent generation. Every
        // subsequent download returns the same bytes and integrity hash.
        db.prepare('INSERT OR IGNORE INTO audit_upload_exports VALUES(?,?,?,?)').run(job.id, format, bytes, digest(bytes));
        artifact = db.prepare('SELECT bytes,sha256 FROM audit_upload_exports WHERE job_id=? AND format=?').get(job.id, format) as any;
      } catch { return res.status(503).json({ error: 'Export generation failed. No completed export claimed.' }); }
    }
    if (!artifact || digest(Buffer.from(artifact.bytes)) !== artifact.sha256) return res.status(503).json({ error: 'Export integrity mismatch.' });
    event(req, job.id, 'AUDIT_REVIEW_PACK_EXPORTED', { format, sha256: artifact.sha256, finance_approved: false });
    res.setHeader('X-Content-SHA256', artifact.sha256);
    res.setHeader('Content-Disposition', `attachment; filename="audit-${job.id}.${format}"`);
    res.type(format === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').send(Buffer.from(artifact.bytes));
  });
  router.use((error: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => res.status(error?.type === 'entity.too.large' ? 413 : 503).json({ error: error?.type === 'entity.too.large' ? 'Chunk exceeds 2 MiB. Split the file and resume the same job.' : 'Audit storage/request unavailable. No successful write claimed.' }));
  return router;
}
