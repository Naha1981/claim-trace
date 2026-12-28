// End to end through the real server and the real upload path (blockers A1 and A3, 13 Dec).
// Two fresh organisations sign up. Organisation A's admin uploads a claims file, the claim lands in
// A's queue (not B's), a bad row shows its reason, then A's claims manager attaches an original document
// to A's own uploaded claim and A downloads it. Phase 2 F-11: adding evidence follows the access matrix
// (upload_claim_document), so the admin account itself is refused that one step. The read is audited as EVIDENCE_ORIGINAL_READ, and organisation
// B gets 404 for the same evidence id. Fictional organisations and data only; nothing leaves the machine.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { baselineEnvironment } from '../scripts/run-test-baseline.mjs';

const freePort = () => new Promise<number>((resolve, reject) => {
  const s = net.createServer(); s.once('error', reject);
  s.listen(0, '127.0.0.1', () => { const p = (s.address() as net.AddressInfo).port; s.close(() => resolve(p)); });
});

test('an insurer admin uploads a claim; a claims manager attaches its original and the admin downloads it; another organisation gets 404', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-e2e-upload-'));
  fs.mkdirSync(path.join(root, 'data'));
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, ['--import', 'tsx', 'server.ts'], {
    env: { ...baselineEnvironment(root), PORT: String(port), NAHASHIELD_LOGIN: 'on', NAHASHIELD_SCHEDULER: 'off', NAHASHIELD_AUTH_SECRET: 'synthetic-test-secret-only-'.repeat(2) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = ''; child.stdout.on('data', (b) => { output += b; }); child.stderr.on('data', (b) => { output += b; });
  const call = async (method: string, p: string, body?: unknown, extra: Record<string, string> = {}) => {
    const r = await fetch(base + p, { method, headers: { origin: base, 'content-type': 'application/json', ...extra }, body: body === undefined ? undefined : JSON.stringify(body) });
    const buf = Buffer.from(await r.arrayBuffer());
    let json: any = {}; try { json = JSON.parse(buf.toString('utf8')); } catch { /* binary */ }
    return { status: r.status, body: json, bytes: buf, headers: r.headers };
  };
  try {
    const deadline = Date.now() + 90_000;
    for (;;) {
      if (child.exitCode !== null) assert.fail('server exited early:\n' + output.slice(-2000));
      if (output.includes('Running on http')) break;
      if (Date.now() > deadline) assert.fail('server did not start in 90s:\n' + output.slice(-2000));
      await new Promise((r) => setTimeout(r, 200));
    }
    const signup = async (email: string, tenant_name: string) => {
      const r = await call('POST', '/api/v1/auth/signup', { email, password: 'SampleQa#2026x', tenant_name, display_name: 'QA admin' });
      assert.equal(r.status, 201, JSON.stringify(r.body));
      return { authorization: `Bearer ${r.body.access_token}` };
    };
    const A = await signup('admin@qa-org-a.test', 'QA Insurer A');
    const B = await signup('admin@qa-org-b.test', 'QA Insurer B');
    const queue = async (h: Record<string, string>) => ((await call('GET', '/api/state', undefined, h)).body.claims_preview as Array<{ claim_id: string; claim_amount: number }>);
    const beforeA = (await queue(A)).length;
    const beforeB = (await queue(B)).length;

    // A1: the real upload path stores the claim in A's queue; the bad row is skipped with a plain reason.
    const csv = 'Claim No,Amount,Deceased Name\nQA-CLM-001,45000,Sample Person One\n,1200,Sample Person Two\n';
    const up = await call('POST', '/api/intake/store-file', { file_name: 'qa.csv', content_base64: Buffer.from(csv).toString('base64') }, A);
    assert.equal(up.status, 200, JSON.stringify(up.body));
    assert.equal(up.body.stored, 1);
    assert.equal(up.body.skipped.length, 1);
    const bad = (up.body.rows as Array<{ row: number; status: string; reason: string }>).find((r) => r.status === 'skipped')!;
    assert.equal(bad.row, 3);
    assert.match(bad.reason, /claim reference/i);
    const afterA = await queue(A);
    assert.equal(afterA.length, beforeA + 1, 'the queue count goes up by one');
    assert.equal(afterA.find((c) => c.claim_id === 'QA-CLM-001')?.claim_amount, 45000);
    const afterB = await queue(B);
    assert.equal(afterB.length, beforeB, "organisation B's queue is unchanged");
    assert.equal(afterB.some((c) => c.claim_id === 'QA-CLM-001'), false);

    // A3: attach an original document to A's own uploaded claim, through the real ingest route.
    const doc = Buffer.from('%PDF-1.4\n% Synthetic death notice for QA-CLM-001. No real person.\n%%EOF\n');
    const ingestBody = { filename: 'qa-death-notice.pdf', content_base64: doc.toString('base64'), case_ref: 'QA-CLM-001', title: 'Death notice (synthetic)', evidence_tag: 'Inference' };
    const byAdmin = await call('POST', '/api/vault/ingest', ingestBody, A);
    assert.equal(byAdmin.status, 403, 'the access matrix gives the insurer admin no upload_claim_document');
    const made = await call('POST', '/api/v1/auth/users', { email: 'claims@qa-org-a.test', password: 'SampleQa#2026y', role: 'claims_manager' }, A);
    assert.equal(made.status, 201, JSON.stringify(made.body));
    // Separation of duties: a payment role is switched on by a SECOND admin's approval.
    assert.equal((await call('POST', '/api/v1/auth/users', { email: 'co.admin@qa-org-a.test', password: 'SampleQa#2026c', role: 'insurer_admin' }, A)).status, 201);
    const coLogin = await call('POST', '/api/v1/auth/login', { email: 'co.admin@qa-org-a.test', password: 'SampleQa#2026c' });
    const approved = await call('POST', `/api/v1/auth/users/${made.body.user.user_id}/role/approve`, { request_id: made.body.user.pending_role.request_id }, { authorization: `Bearer ${coLogin.body.access_token}` });
    assert.equal(approved.status, 200, JSON.stringify(approved.body));
    const cmLogin = await call('POST', '/api/v1/auth/login', { email: 'claims@qa-org-a.test', password: 'SampleQa#2026y' });
    assert.equal(cmLogin.status, 200, JSON.stringify(cmLogin.body));
    const CM = { authorization: `Bearer ${cmLogin.body.access_token}` };
    const ing = await call('POST', '/api/vault/ingest', ingestBody, CM);
    assert.equal(ing.status, 201, JSON.stringify(ing.body));
    const evidenceId = String(ing.body.item.evidence_id);
    assert.equal(ing.body.item.case_ref, 'QA-CLM-001');
    assert.equal(ing.body.ingestion.detected_mime_type, 'application/pdf');
    assert.equal(ing.body.ingestion.byte_size, doc.byteLength);
    assert.ok(ing.body.ingestion.ingested_at, 'ingested_at recorded');
    assert.ok(ing.body.ingestion.processed_at, 'processed_at recorded');
    assert.match(String(ing.body.ingestion.processor_software), /ClaimTrace Evidence Ingestion Engine/);
    assert.match(String(ing.body.ingestion.processor_version), /nahashield@.*pdfjs-dist@/);
    assert.equal(ing.body.ingestion.examination_status, 'completed');
    assert.match(String(ing.body.ingestion.examination_output_sha256), /^[a-f0-9]{64}$/);

    const sweep = await call('POST', '/api/vault/verify', {}, A);
    assert.equal(sweep.status, 200, JSON.stringify(sweep.body));
    assert.equal(sweep.body.integrity_sweep.valid, true);
    assert.equal(sweep.body.integrity_sweep.totals.originals_verified, 1);
    assert.equal(sweep.body.integrity_sweep.totals.examination_hashes_checked, 1);
    assert.equal(sweep.body.integrity_sweep.totals.examination_hashes_mismatched, 0);

    const dl = await call('GET', `/api/vault/evidence/${encodeURIComponent(evidenceId)}/original`, undefined, A);
    assert.equal(dl.status, 200, dl.bytes.toString('utf8').slice(0, 300));
    assert.match(String(dl.headers.get('content-disposition')), /attachment; filename="qa-death-notice\.pdf"/);
    assert.equal(createHash('sha256').update(dl.bytes).digest('hex'), createHash('sha256').update(doc).digest('hex'), 'the download is the exact original');

    const audit = (await call('GET', '/api/state', undefined, A)).body.audit_log as Array<{ action: string; object_id: string; actor_role: string }>;
    const read = audit.find((e) => e.action === 'EVIDENCE_ORIGINAL_READ' && e.object_id === evidenceId);
    assert.ok(read, 'the read is audited');
    assert.equal(read!.actor_role, 'insurer_admin');

    const other = await call('GET', `/api/vault/evidence/${encodeURIComponent(evidenceId)}/original`, undefined, B);
    assert.equal(other.status, 404, 'another organisation cannot see the original');
    const auditB = (await call('GET', '/api/state', undefined, B)).body.audit_log as Array<{ action: string; object_id: string }>;
    assert.equal(auditB.some((e) => e.object_id === evidenceId), false, "nothing about A's evidence appears in B's audit log");
  } finally {
    child.kill('SIGKILL');
    await new Promise((r) => child.once('close', r)).catch(() => {});
    fs.rmSync(root, { recursive: true, force: true });
  }
});
