// CT-UX-006 regression guard (Evidence Vault cross-claim misbinding), exercised
// end to end through the real server with synthetic records only.
//
// The vault write endpoints must bind evidence only to a claim that exists in
// the caller's own workspace book, by exact reference: unknown, prefix,
// suffixed and case-variant references are refused, and a document whose own
// extracted reference names a different claim is refused (422) with nothing
// sealed. If the claim-binding guard (server/evidenceClaimBinding.ts) or the
// ingest mismatch check is removed, this test fails.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { baselineEnvironment } from '../scripts/run-test-baseline.mjs';

const freePort = () => new Promise<number>((resolve, reject) => {
  const s = net.createServer(); s.once('error', reject);
  s.listen(0, '127.0.0.1', () => { const p = (s.address() as net.AddressInfo).port; s.close(() => resolve(p)); });
});

test('vault writes refuse unknown, substring and case-variant claim refs, and ingest refuses a document naming another claim', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-binding-'));
  fs.mkdirSync(path.join(root, 'data'));
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, ['--import', 'tsx', 'server.ts'], {
    env: { ...baselineEnvironment(root), PORT: String(port), NAHASHIELD_LOGIN: 'on', NAHASHIELD_SCHEDULER: 'off', NAHASHIELD_AUTH_SECRET: 'synthetic-test-secret-only-'.repeat(2) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (b) => { output += b; });
  child.stderr.on('data', (b) => { output += b; });
  const call = async (method: string, p: string, body?: unknown, extra: Record<string, string> = {}) => {
    const r = await fetch(base + p, { method, headers: { origin: base, 'content-type': 'application/json', ...extra }, body: body === undefined ? undefined : JSON.stringify(body) });
    const buf = Buffer.from(await r.arrayBuffer());
    let json: any = {};
    try { json = JSON.parse(buf.toString('utf8')); } catch { /* binary */ }
    return { status: r.status, body: json };
  };
  try {
    const deadline = Date.now() + 90_000;
    for (;;) {
      if (child.exitCode !== null) assert.fail('server exited early:\n' + output.slice(-2000));
      if (output.includes('Running on http')) break;
      if (Date.now() > deadline) assert.fail('server did not start in 90s:\n' + output.slice(-2000));
      await new Promise((r) => setTimeout(r, 200));
    }
    const signup = await call('POST', '/api/v1/auth/signup', { email: 'binding.admin@qa.test', password: 'SampleQa#2026x', tenant_name: 'Binding QA Insurer', display_name: 'QA admin' });
    assert.equal(signup.status, 201, JSON.stringify(signup.body));
    const ADMIN = { authorization: `Bearer ${signup.body.access_token}` };
    const made = await call('POST', '/api/v1/auth/users', { email: 'binding.inv@qa.test', password: 'SampleQa#2026y', role: 'investigator' }, ADMIN);
    assert.equal(made.status, 201, JSON.stringify(made.body));
    const login = await call('POST', '/api/v1/auth/login', { email: 'binding.inv@qa.test', password: 'SampleQa#2026y' });
    assert.equal(login.status, 200, JSON.stringify(login.body));
    const INV = { authorization: `Bearer ${login.body.access_token}` };

    const csv = 'claim_ref,deceased_name,parlour_name,claim_amount,claim_date\nCLM-BIND-001,Fictional Life A,Fictional Parlour,15000,2026-08-01\nCLM-BIND-002,Fictional Life B,Fictional Parlour,15000,2026-08-02\n';
    const up = await call('POST', '/api/intake/store-file', { file_name: 'binding-seed.csv', content_base64: Buffer.from(csv).toString('base64') }, INV);
    assert.equal(up.status, 200, JSON.stringify(up.body));
    assert.equal(up.body.stored, 2);

    const evidenceCount = async () => ((await call('GET', '/api/state', undefined, INV)).body.evidence_items as unknown[]).length;
    const base0 = await evidenceCount();

    // Unknown claim: refused, nothing appended.
    const unknown = await call('POST', '/api/vault/evidence', { case_ref: 'CLM-BIND-999', title: 'should not seal', content_summary: 'synthetic', evidence_tag: 'Documented Allegation' }, INV);
    assert.equal(unknown.status, 404, JSON.stringify(unknown.body));
    assert.equal(unknown.body.code, 'CLAIM_NOT_FOUND');
    assert.equal(await evidenceCount(), base0, 'unknown-ref refusal appended nothing');

    // Prefix, suffix and case-variant references: refused (exact matching only).
    for (const ref of ['CLM-BIND-00', 'CLM-BIND-001X', 'clm-bind-001']) {
      const r = await call('POST', '/api/vault/evidence', { case_ref: ref, title: 'should not seal', content_summary: 'synthetic', evidence_tag: 'Documented Allegation' }, INV);
      assert.equal(r.status, 404, `${ref}: ${JSON.stringify(r.body)}`);
      assert.equal(r.body.code, 'CLAIM_NOT_FOUND');
    }
    assert.equal(await evidenceCount(), base0, 'substring/case-variant refusals appended nothing');

    // Ingest: the document names CLM-BIND-002 but CLM-BIND-001 is selected -> 422, nothing sealed.
    const docB = Buffer.from('Synthetic death notice. Claim reference: CLM-BIND-002. Fictional Life B.', 'utf8');
    const mismatch = await call('POST', '/api/vault/ingest', { filename: 'notice-b.txt', content_base64: docB.toString('base64'), mime_type: 'text/plain', case_ref: 'CLM-BIND-001', evidence_tag: 'Documented Allegation' }, INV);
    assert.equal(mismatch.status, 422, JSON.stringify(mismatch.body));
    assert.equal(mismatch.body.code, 'CLAIM_REFERENCE_MISMATCH');
    assert.equal(await evidenceCount(), base0, 'reference mismatch sealed nothing');

    // Ingest naming the selected claim: sealed to exactly that claim.
    const docA = Buffer.from('Synthetic death notice. Claim reference: CLM-BIND-001. Fictional Life A.', 'utf8');
    const ok = await call('POST', '/api/vault/ingest', { filename: 'notice-a.txt', content_base64: docA.toString('base64'), mime_type: 'text/plain', case_ref: 'CLM-BIND-001', evidence_tag: 'Documented Allegation' }, INV);
    assert.equal(ok.status, 201, JSON.stringify(ok.body));
    assert.equal(ok.body.item.case_ref, 'CLM-BIND-001');

    // Manual note to the other claim: bound exactly there, nowhere else.
    const manual = await call('POST', '/api/vault/evidence', { case_ref: 'CLM-BIND-002', title: 'Synthetic investigator note', content_summary: 'synthetic', evidence_tag: 'Inference' }, INV);
    assert.equal(manual.status, 201, JSON.stringify(manual.body));
    assert.equal(manual.body.item.case_ref, 'CLM-BIND-002');

    const items = ((await call('GET', '/api/state', undefined, INV)).body.evidence_items as Array<{ case_ref: string }>).filter((i) => i.case_ref.startsWith('CLM-BIND'));
    assert.deepEqual(items.map((i) => i.case_ref).sort(), ['CLM-BIND-001', 'CLM-BIND-002'], 'each item sits under exactly its selected claim');

    const sweep = await call('POST', '/api/vault/verify', {}, INV);
    assert.equal(sweep.status, 200, JSON.stringify(sweep.body));
    assert.equal(sweep.body.integrity_sweep.valid, true, 'vault chain still valid after binding probes');
  } finally {
    child.kill('SIGKILL');
    await new Promise((r) => child.once('close', r)).catch(() => {});
    fs.rmSync(root, { recursive: true, force: true });
  }
});
