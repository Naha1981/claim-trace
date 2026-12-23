import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import ExcelJS from 'exceljs';
import { historicalAuditJobs, AUDIT_CHUNK_BYTES, AUDIT_MAX_BYTES } from './historicalAuditJobs';
import { attachSignedInScope, signToken, authSecret } from './auth';

const token = (tenant = 'SYN-A', role = 'insurer_admin') => signToken({ user_id: 'SYN-UPLOADER', email: 'synthetic@example.invalid', role: role as any, tenant_id: tenant }, authSecret());
const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
async function appAt(file: string) {
  const app = express(); app.use(express.json()); app.use(attachSignedInScope());
  const router = historicalAuditJobs(file, () => 'ws_' + 'a'.repeat(32)); app.use('/audits', router);
  const server = app.listen(0, '127.0.0.1'); await new Promise<void>(resolve => server.once('listening', resolve));
  const base = `http://127.0.0.1:${(server.address() as any).port}/audits`;
  const request = async (url: string, body?: object | Buffer, tenant = 'SYN-A', role = 'insurer_admin', method?: string, key = 'synthetic-retry-key') => {
    const response = await fetch(base + url, { method: method || (body === undefined ? 'GET' : 'POST'), headers: { authorization: 'Bearer ' + token(tenant, role), 'content-type': Buffer.isBuffer(body) ? 'application/octet-stream' : 'application/json', 'idempotency-key': key }, ...(body === undefined ? {} : { body: Buffer.isBuffer(body) ? Uint8Array.from(body) : JSON.stringify(body) }) });
    const bytes = Buffer.from(await response.arrayBuffer());
    return { status: response.status, bytes, headers: response.headers, body: response.headers.get('content-type')?.includes('json') ? JSON.parse(bytes.toString()) : null };
  };
  return { request, close: async () => { await new Promise<void>(resolve => server.close(() => resolve())); await router.closeStore(); } };
}
async function completed(request: Awaited<ReturnType<typeof appAt>>['request'], id: string) {
  const started = Date.now();
  while (Date.now() - started < 30000) {
    const state = await request(`/jobs/${id}`);
    if (state.body.state === 'completed') return;
    if (state.body.state === 'failed') assert.fail(state.body.error);
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  assert.fail('Audit worker did not complete within 30 seconds.');
}

test('resumable HTTP audit preserves source, rejects altered chunks, survives restart and exports sealed PDF/XLSX', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'audit-job-')); const file = path.join(dir, 'jobs.sqlite');
  let http = await appAt(file);
  const source = Buffer.from('claim_ref,insured_id,beneficiary,bank_account,amount,claim_date,status\nSYN-1,SYN-L1,SYN-B,SYN-ACC,100.01,2026-01-05,paid\nSYN-2,SYN-L2,SYN-B,SYN-ACC,200.02,2026-12-05,paid\n');
  try {
    const input = { synthetic_only: true, file_name: 'synthetic.csv', format: 'csv', source_bytes: source.length };
    const made = await http.request('/jobs', input); assert.equal(made.status, 201); const id = made.body.id;
    assert.equal((await http.request('/jobs', input)).body.id, id);
    assert.equal((await http.request('/jobs', { ...input, source_bytes: source.length + 1 })).status, 409);
    assert.equal((await http.request(`/jobs/${id}/source`)).status, 409);
    assert.equal((await http.request(`/jobs/${id}/run`, {})).status, 409);
    assert.equal((await http.request(`/jobs/${id}/chunks/1`, source, undefined, undefined, 'PUT')).status, 409);
    assert.equal((await http.request(`/jobs/${id}/chunks/0`, source, undefined, undefined, 'PUT')).status, 201);
    assert.equal((await http.request(`/jobs/${id}/chunks/0`, source, undefined, undefined, 'PUT')).body.replayed, true);
    assert.equal((await http.request(`/jobs/${id}/chunks/0`, Buffer.from('changed'), undefined, undefined, 'PUT')).status, 409);
    await http.close(); http = await appAt(file);
    assert.equal((await http.request(`/jobs/${id}`)).body.received_bytes, source.length);
    assert.equal((await http.request(`/jobs/${id}/run`, {})).status, 202); await completed(http.request, id);
    const result = (await http.request(`/jobs/${id}/result`)).body;
    assert.equal(result.synthetic, true);
    assert.equal(result.source_sha256, sha(source)); assert.equal(result.ingest_report.rows_read, 2); assert.equal(result.ingest_report.rows_used, 2);
    assert.equal(result.review.overview.months_covered, 12); assert.equal(result.review.overview.total_claim_value_zar, 300.03);
    assert.equal(result.financial_status.recovered_zar, 0); assert.equal(result.execution_trace.model_called, false);
    assert.deepEqual((await http.request(`/jobs/${id}/source`)).bytes, source);
    for (const url of [`/jobs/${id}`, `/jobs/${id}/result`, `/jobs/${id}/source`, `/jobs/${id}/export/pdf`]) assert.equal((await http.request(url, undefined, 'SYN-B')).status, 404);
    assert.equal((await http.request(`/jobs/${id}/run`, {}, 'SYN-B')).status, 404);
    assert.equal((await http.request(`/jobs/${id}`, undefined, 'SYN-A', 'executive')).status, 403);
    const pdf = await http.request(`/jobs/${id}/export/pdf`); assert.equal(pdf.status, 200); assert.equal(pdf.bytes.subarray(0,4).toString(), '%PDF'); assert.equal(sha(pdf.bytes), pdf.headers.get('x-content-sha256'));
    assert.deepEqual((await http.request(`/jobs/${id}/export/pdf`)).bytes, pdf.bytes);
    const xlsx = await http.request(`/jobs/${id}/export/xlsx`); const book = new ExcelJS.Workbook(); await book.xlsx.load(xlsx.bytes as any);
    assert(book.getWorksheet('Audit provenance')); assert(book.getWorksheet('Review candidates')); assert(book.getWorksheet('Bank reconciliation'));
    assert.equal(sha(xlsx.bytes), xlsx.headers.get('x-content-sha256'));
    const db = new DatabaseSync(file, { readOnly: true });
    const events = db.prepare('SELECT id,tenant,job_id,actor,action,at,detail,prev_hash,hash FROM audit_upload_events ORDER BY seq').all(); let previous = '';
    for (const event of events) { const { hash, ...entry } = event; assert.equal(entry.prev_hash, previous); assert.equal(hash, sha(Buffer.from(JSON.stringify(entry)))); previous = String(hash); }
    assert.equal((db.prepare('SELECT synthetic_only FROM audit_upload_jobs WHERE id=?').get(id) as { synthetic_only: number }).synthetic_only, 1, 'a synthetic host records sample uploads as synthetic_only');
    const created = db.prepare("SELECT detail FROM audit_upload_events WHERE job_id=? AND action='AUDIT_UPLOAD_CREATED'").get(id) as { detail: string };
    assert.equal(JSON.parse(created.detail).synthetic_only, true, 'AUDIT_UPLOAD_CREATED event carries the synthetic label');
    assert.equal(db.prepare('SELECT count(*) AS n FROM audit_upload_chunks WHERE job_id=?').get(id)!.n, 1); db.close();
  } finally { await http.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('100k rows upload over HTTP in 2MiB chunks, retaining exact copies and thin-file matches across 12 months', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'audit-scale-')); const http = await appAt(path.join(dir, 'jobs.sqlite'));
  const lines = ['claim_ref,insured_id,claimant,beneficiary,bank_account,amount,claim_date,policy_inception_date,status'];
  for (let i = 0; i < 100000; i++) lines.push(`SYN-${i},SYN-L${i},SYN-C${i},SYN-B${i},SYN-A${i},100.01,2026-${String(i % 12 + 1).padStart(2,'0')}-05,2020-01-01,paid`);
  lines.push(lines[1]); // exact-copy source duplicate is a lead, not another proven debit
  const source = Buffer.from(lines.join('\n')); assert(source.length > 6_000_000);
  try {
    const start = performance.now(); const id = (await http.request('/jobs', { synthetic_only: true, file_name: '100k.csv', format: 'csv', source_bytes: source.length })).body.id;
    for (let offset = 0, index = 0; offset < source.length; offset += AUDIT_CHUNK_BYTES, index++) assert.equal((await http.request(`/jobs/${id}/chunks/${index}`, source.subarray(offset, offset + AUDIT_CHUNK_BYTES), undefined, undefined, 'PUT')).status, 201);
    const uploaded = performance.now(); assert.equal((await http.request(`/jobs/${id}/run`, {})).status, 202); await completed(http.request, id);
    const result = (await http.request(`/jobs/${id}/result`)).body;
    assert.equal(result.ingest_report.rows_read, 100001); assert.equal(result.ingest_report.rows_used, 100001); assert.equal(result.ingest_report.duplicate_rows_retained, 1); assert.equal(result.ingest_report.rows_rejected, 0);
    assert.equal(result.review.overview.months_covered, 12); assert(result.findings.some((finding: any) => finding.rule === 'Possible duplicate payment'));
    assert.equal(result.source_sha256, sha(source)); assert.equal(result.financial_status.found_zar, 0);
    assert(uploaded - start < 600000); assert(performance.now() - uploaded < 1800000);
    console.log(JSON.stringify({ benchmark: 'synthetic 12-month HTTP worker audit', bytes: source.length, rows: 100001, ingest_http_ms: uploaded - start, worker_and_result_ms: performance.now() - uploaded, engine: result.timings, all_records_accounted: true }));
  } finally { await http.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('upload bounds, an unknown data mode and mutation fail closed; insurer data uploads', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'audit-bounds-')); const file = path.join(dir, 'jobs.sqlite'); const http = await appAt(file);
  try {
    const mode = process.env.CLAIMTRACE_DATA_MODE;
    process.env.CLAIMTRACE_DATA_MODE = 'live';
    try { assert.equal((await http.request('/jobs', { synthetic_only: true, format: 'csv', source_bytes: 100 })).status, 503); }
    finally { if (mode === undefined) delete process.env.CLAIMTRACE_DATA_MODE; else process.env.CLAIMTRACE_DATA_MODE = mode; }
    process.env.CLAIMTRACE_DATA_MODE = 'insurer';
    try {
      const insurerMade = await http.request('/jobs', { format: 'csv', source_bytes: 100 }, undefined, undefined, undefined, 'insurer-retry-key');
      assert.equal(insurerMade.status, 201, 'insurer data: the job is accepted without a sample flag');
      const insurerDb = new DatabaseSync(file, { readOnly: true });
      assert.equal((insurerDb.prepare('SELECT synthetic_only FROM audit_upload_jobs WHERE id=?').get(insurerMade.body.id) as { synthetic_only: number }).synthetic_only, 0, 'P0-2: insurer-mode uploads are recorded as the insurer\'s own data, never synthetic');
      const insurerCreated = insurerDb.prepare("SELECT detail FROM audit_upload_events WHERE job_id=? AND action='AUDIT_UPLOAD_CREATED'").get(insurerMade.body.id) as { detail: string };
      assert.equal(JSON.parse(insurerCreated.detail).synthetic_only, false, 'P0-2: AUDIT_UPLOAD_CREATED says synthetic_only:false in insurer mode');
      insurerDb.close();
    } finally { if (mode === undefined) delete process.env.CLAIMTRACE_DATA_MODE; else process.env.CLAIMTRACE_DATA_MODE = mode; }
    for (const source_bytes of [0, -1, 1.5, AUDIT_MAX_BYTES + 1]) assert.equal((await http.request('/jobs', { synthetic_only: true, format: 'csv', source_bytes })).status, 400);
    const source = Buffer.from('claim_ref,amount\nSYN-1,100\n');
    const id = (await http.request('/jobs', { synthetic_only: true, format: 'csv', source_bytes: source.length })).body.id;
    assert.equal((await http.request(`/jobs/${id}/chunks/0`, source, undefined, undefined, 'PUT')).status, 201);
    const db = new DatabaseSync(file); db.prepare('UPDATE audit_upload_chunks SET bytes=? WHERE job_id=?').run(Buffer.from('MUTATED'), id); db.close();
    assert.equal((await http.request(`/jobs/${id}/source`)).status, 503);
    assert.equal((await http.request(`/jobs/${id}/run`, {})).status, 202);
    for (let n = 0; n < 200; n++) { const state = (await http.request(`/jobs/${id}`)).body; if (state.state === 'failed') break; await new Promise(resolve => setTimeout(resolve, 25)); }
    assert.equal((await http.request(`/jobs/${id}`)).body.state, 'failed'); assert.equal((await http.request(`/jobs/${id}/result`)).status, 409);
  } finally { await http.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('flat JSON keeps one-based record provenance and never assumes unknown status means paid', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'audit-json-')); const http = await appAt(path.join(dir, 'jobs.sqlite'));
  try {
    const source = Buffer.from(JSON.stringify([{ claim_ref: 'SYN-J1', insured_id: 'SYN-LIFE', amount: 100.01 }, { claim_ref: 'SYN-J1', insured_id: 'SYN-LIFE', amount: 100.01, status: 'not_yet_confirmed' }]));
    const id = (await http.request('/jobs', { synthetic_only: true, format: 'json', source_bytes: source.length })).body.id;
    await http.request(`/jobs/${id}/chunks/0`, source, undefined, undefined, 'PUT'); await http.request(`/jobs/${id}/run`, {}); await completed(http.request, id);
    const result = (await http.request(`/jobs/${id}/result`)).body;
    assert.deepEqual(result.findings.find((finding: any) => finding.rule === 'Possible duplicate payment').evidence_rows.map((row: any) => row.source_row), ['1', '2']);
    assert.equal(result.summary.paid_claims, 0); assert.equal(result.review.overview.pending.count, 0); assert.equal(result.review.overview.unknown.count, 2);
    const statusRows=result.findings.find((finding: any) => finding.rule === 'Possible duplicate payment').evidence_rows;
    assert.deepEqual(statusRows.map((row: any) => row.status), ['', 'not_yet_confirmed']);
    assert.equal(result.review.financial.pending_flagged_zar,0); assert.deepEqual(result.recovery_candidates,[]);
    assert(result.ingest_report.warnings.some((warning: string) => warning.includes('not assumed paid')));
    assert.equal(result.source_sha256, sha(source));
  } finally { await http.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('worker and PDF/XLSX exports retain unknown status separately from paid and prevention exposure', async () => {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'audit-status-'));const http=await appAt(path.join(dir,'jobs.sqlite'));
  const records=['unknown','approved','','pending','paid','settled'].map((status,i)=>({claim_ref:`SYN-S-${i}`,insured_id:'SYN-LIFE',amount:100,claim_date:'2026-06-10',policy_inception_date:'2026-06-01',status}));
  const source=Buffer.from(JSON.stringify(records));
  try {
    const made=await http.request('/jobs',{synthetic_only:true,file_name:'SYN-status.json',format:'json',source_bytes:source.length});assert.equal(made.status,201);const id=made.body.id;
    assert.equal((await http.request(`/jobs/${id}/chunks/0`,source,undefined,undefined,'PUT')).status,201);assert.equal((await http.request(`/jobs/${id}/run`,{})).status,202);await completed(http.request,id);
    const result=(await http.request(`/jobs/${id}/result`)).body;
    assert.equal(result.summary.paid_claims,2);assert.equal(result.summary.total_paid_zar,200);assert.equal(result.summary.unknown_status_claims,3);
    assert.deepEqual(result.review.overview.unknown,{count:3,value_zar:300});assert.deepEqual(result.review.overview.pending,{count:1,value_zar:100});
    assert.equal(result.review.financial.pending_flagged_zar,100);assert.equal(result.review.financial.paid_on_flagged_zar,200);
    const sourceRows=result.findings.flatMap((f:any)=>f.evidence_rows);for(const [i,record] of records.entries())assert(sourceRows.some((r:any)=>r.claim_ref===record.claim_ref&&r.status===record.status&&r.source_row===String(i+1)));
    assert.deepEqual((await http.request(`/jobs/${id}/source`)).bytes,source);assert.equal(result.source_sha256,sha(source));
    const pdf=await http.request(`/jobs/${id}/export/pdf`);assert.equal(pdf.status,200);const {pdfToText}=await import('./documentClaimsParse');const text=(await pdfToText(pdf.bytes)).replace(/\s+/g,' ');assert.match(text,/Unknown payment status: 3 records/);assert.match(text,/Not counted as paid or pending/);
    const xlsx=await http.request(`/jobs/${id}/export/xlsx`);assert.equal(xlsx.status,200);const book=new ExcelJS.Workbook();await book.xlsx.load(xlsx.bytes as any);
    const meta=book.getWorksheet('Audit provenance')!.getSheetValues() as any[];assert(meta.some(r=>r?.[1]==='Unknown payment status records'&&r[2]===3));assert(meta.some(r=>r?.[1]==='Unknown payment status source value'&&r[2]===300));
    const claims=book.getWorksheet('Review candidates')!;assert.equal(claims.getRow(1).getCell(9).value,'Payment status');const exported=claims.getSheetValues() as any[];assert(exported.some(r=>r?.[1]==='SYN-S-0'&&r[9]==='unknown'));assert(exported.some(r=>r?.[1]==='SYN-S-4'&&r[9]==='paid'));
    assert.equal(book.getWorksheet('Finding evidence')!.getRow(1).getCell(9).value,'Source payment status');assert.equal(sha(xlsx.bytes),xlsx.headers.get('x-content-sha256'));
    assert.equal(result.financial_status.protected_zar,0);assert.equal(result.financial_status.recovered_zar,0);assert.equal(result.financial_status.finance_sign_off,false);
  } finally {await http.close();fs.rmSync(dir,{recursive:true,force:true});}
});

test('historical worker and PDF/XLSX disclose same-claim status conflicts without rewriting source or claiming recovery/prevention',async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'audit-conflict-'));const http=await appAt(path.join(dir,'jobs.sqlite'));
  const source=Buffer.from(JSON.stringify(['paid','pending'].map((status,i)=>({claim_ref:'SYN-CONFLICT',insured_id:'SYN-LIFE',claimant_name:'SYN-CLAIMANT',amount:25000,claim_date:'2026-06-10',policy_inception_date:'2026-06-01',product:'Funeral',status,payment_ref:`SYN-PAY-${i}`}))));
  try{
    const made=await http.request('/jobs',{synthetic_only:true,file_name:'SYN-conflict.json',format:'json',source_bytes:source.length});assert.equal(made.status,201);const id=made.body.id;
    assert.equal((await http.request(`/jobs/${id}/chunks/0`,source,undefined,undefined,'PUT')).status,201);assert.equal((await http.request(`/jobs/${id}/run`,{})).status,202);await completed(http.request,id);
    const result=(await http.request(`/jobs/${id}/result`)).body;assert.equal(result.summary.conflicting_payment_status_claims,1);assert.equal(result.summary.total_paid_zar,25000);assert.equal(result.summary.flagged_paid_zar,0);assert.deepEqual(result.recovery_candidates,[]);
    const claim=result.review.suspicious[0];assert.equal(claim.status,'unknown');assert.equal(claim.payment_status_conflict,true);assert.deepEqual(claim.source_status_kinds,['paid','pending']);assert.equal(result.review.financial.paid_on_flagged_zar,0);assert.equal(result.review.financial.pending_flagged_zar,0);assert.equal(result.review.overview.ppr.open_funeral,0);
    assert.deepEqual((await http.request(`/jobs/${id}/source`)).bytes,source);assert.equal(result.source_sha256,sha(source));
    const pdf=await http.request(`/jobs/${id}/export/pdf`);assert.equal(pdf.status,200);const {pdfToText}=await import('./documentClaimsParse');const text=(await pdfToText(pdf.bytes)).replace(/\s+/g,' ');assert.match(text,/Payment status conflicts: 1 exact claim references/);assert.match(text,/Payment status: unknown; conflict: true/);
    const xlsx=await http.request(`/jobs/${id}/export/xlsx`);assert.equal(xlsx.status,200);const book=new ExcelJS.Workbook();await book.xlsx.load(xlsx.bytes as any);const meta=book.getWorksheet('Audit provenance')!.getSheetValues() as any[];assert(meta.some(r=>r?.[1]==='Conflicting payment status claims'&&r[2]===1));const records=book.getWorksheet('Review candidates')!.getSheetValues() as any[];assert(records.some(r=>r?.[1]==='SYN-CONFLICT'&&r[9]==='unknown'&&r[10]===true&&r[11]==='paid; pending'));assert.equal(sha(xlsx.bytes),xlsx.headers.get('x-content-sha256'));
    assert.equal(result.financial_status.protected_zar,0);assert.equal(result.financial_status.recovered_zar,0);assert.equal(result.financial_status.finance_sign_off,false);
  }finally{await http.close();fs.rmSync(dir,{recursive:true,force:true});}
});
