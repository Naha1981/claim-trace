// CT-UX-006a/b cross-tenant regression suite (Phase 2, Task 2), exercised end
// to end through the real server with two synthetic insurer workspaces.
//
// Workspace A must never attach evidence (manually or by document ingest) to
// Workspace B's claims, and vice versa: the refusal is the generic
// CLAIM_NOT_FOUND, nothing is appended on either side, no cross-tenant detail
// leaks in the response, sealed originals stay downloadable only by their
// own organisation, and both vault chains remain valid. Also pins the
// CT-UX-006b ingest behaviour over HTTP: a policy-first document binds to
// its claim, an ambiguous multi-claim document is refused fail-closed.
// Synthetic records only; nothing leaves the machine.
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

test('two insurer workspaces cannot attach evidence to each other\u2019s claims (manual or ingest)', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-xbind-'));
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
    return { status: r.status, body: json, bytes: buf, text: buf.toString('utf8') };
  };
  try {
    const deadline = Date.now() + 90_000;
    for (;;) {
      if (child.exitCode !== null) assert.fail('server exited early:\n' + output.slice(-2000));
      if (output.includes('Running on http')) break;
      if (Date.now() > deadline) assert.fail('server did not start in 90s:\n' + output.slice(-2000));
      await new Promise((r) => setTimeout(r, 200));
    }

    const signupAdmin = async (email: string, tenantName: string) => {
      const r = await call('POST', '/api/v1/auth/signup', { email, password: 'SampleQa#2026x', tenant_name: tenantName, display_name: 'QA admin' });
      assert.equal(r.status, 201, JSON.stringify(r.body));
      return { authorization: `Bearer ${r.body.access_token}` };
    };
    const makeInvestigator = async (admin: Record<string, string>, email: string, password: string) => {
      const made = await call('POST', '/api/v1/auth/users', { email, password, role: 'investigator' }, admin);
      assert.equal(made.status, 201, JSON.stringify(made.body));
      const login = await call('POST', '/api/v1/auth/login', { email, password });
      assert.equal(login.status, 200, JSON.stringify(login.body));
      return { authorization: `Bearer ${login.body.access_token}` };
    };

    const ADMIN_A = await signupAdmin('xa.admin@qa.test', 'QA Insurer XA');
    const ADMIN_B = await signupAdmin('xb.admin@qa.test', 'QA Insurer XB');
    const INV_A = await makeInvestigator(ADMIN_A, 'xa.inv@qa.test', 'SampleQa#2026a');
    const INV_B = await makeInvestigator(ADMIN_B, 'xb.inv@qa.test', 'SampleQa#2026b');

    const CLAIM_A = 'CLM-XTA-001';
    const CLAIM_B = 'CLM-XTB-001';
    const seed = async (h: Record<string, string>, ref: string, name: string) => {
      const csv = `claim_ref,deceased_name,parlour_name,claim_amount,claim_date\n${ref},${name},Fictional Parlour,15000,2026-08-01\n`;
      const up = await call('POST', '/api/intake/store-file', { file_name: 'seed.csv', content_base64: Buffer.from(csv).toString('base64') }, h);
      assert.equal(up.status, 200, JSON.stringify(up.body));
      assert.equal(up.body.stored, 1);
    };
    await seed(INV_A, CLAIM_A, 'Fictional Life XA');
    await seed(INV_B, CLAIM_B, 'Fictional Life XB');

    const state = async (h: Record<string, string>) => (await call('GET', '/api/state', undefined, h)).body;
    const ownRefs = (s: any, prefix: string): string[] =>
      ((s.evidence_items ?? []) as Array<{ case_ref: string }>).filter((i) => i.case_ref.startsWith(prefix)).map((i) => i.case_ref);
    const xtRefs = (s: any): string[] => ownRefs(s, 'CLM-XT');

    // Each workspace sees exactly its own seeded claim.
    assert.deepEqual(((await state(INV_A)).claims_preview ?? []).map((c: any) => c.claim_id).filter((r: string) => r.startsWith('CLM-XT')), [CLAIM_A]);
    assert.deepEqual(((await state(INV_B)).claims_preview ?? []).map((c: any) => c.claim_id).filter((r: string) => r.startsWith('CLM-XT')), [CLAIM_B]);

    const manual = (h: Record<string, string>, caseRef: string) =>
      call('POST', '/api/vault/evidence', { case_ref: caseRef, title: 'Synthetic cross-tenant probe', content_summary: 'synthetic', evidence_tag: 'Documented Allegation' }, h);
    const ingest = (h: Record<string, string>, docText: string, caseRef: string, filename = 'notice.txt') =>
      call('POST', '/api/vault/ingest', { filename, content_base64: Buffer.from(docText, 'utf8').toString('base64'), mime_type: 'text/plain', case_ref: caseRef, evidence_tag: 'Documented Allegation' }, h);

    // Own-claim manual evidence seals on both sides, bound as claim evidence.
    const ownA = await manual(INV_A, CLAIM_A);
    assert.equal(ownA.status, 201, JSON.stringify(ownA.body));
    assert.equal(ownA.body.item.case_ref, CLAIM_A);
    assert.equal(ownA.body.item.binding_kind, 'claim');
    const ownB = await manual(INV_B, CLAIM_B);
    assert.equal(ownB.status, 201, JSON.stringify(ownB.body));
    assert.equal(ownB.body.item.case_ref, CLAIM_B);
    assert.equal(ownB.body.item.binding_kind, 'claim');

    // Cross-tenant manual attaches: refused generically, nothing appended,
    // and the response carries no trace of the other tenant's claim or name.
    const crossA = await manual(INV_A, CLAIM_B);
    assert.equal(crossA.status, 404, JSON.stringify(crossA.body));
    assert.equal(crossA.body.code, 'CLAIM_NOT_FOUND');
    assert.ok(!crossA.text.includes(CLAIM_B) && !crossA.text.includes('QA Insurer XB'), 'refusal leaks nothing about workspace B');
    const crossB = await manual(INV_B, CLAIM_A);
    assert.equal(crossB.status, 404, JSON.stringify(crossB.body));
    assert.equal(crossB.body.code, 'CLAIM_NOT_FOUND');
    assert.ok(!crossB.text.includes(CLAIM_A) && !crossB.text.includes('QA Insurer XA'), 'refusal leaks nothing about workspace A');
    assert.deepEqual(xtRefs(await state(INV_A)), [CLAIM_A], 'A appended nothing for B\u2019s claim');
    assert.deepEqual(xtRefs(await state(INV_B)), [CLAIM_B], 'B appended nothing for A\u2019s claim');

    // Cross-tenant ingest addressed at B's claim from A: refused before sealing.
    const crossIngest = await ingest(INV_A, `Synthetic death notice. Claim reference: ${CLAIM_B}.`, CLAIM_B);
    assert.equal(crossIngest.status, 404, JSON.stringify(crossIngest.body));
    assert.equal(crossIngest.body.code, 'CLAIM_NOT_FOUND');

    // Document naming B's claim while A's claim is selected: 422, nothing sealed.
    const mismatch = await ingest(INV_A, `Synthetic death notice. Claim reference: ${CLAIM_B}.`, CLAIM_A);
    assert.equal(mismatch.status, 422, JSON.stringify(mismatch.body));
    assert.equal(mismatch.body.code, 'CLAIM_REFERENCE_MISMATCH');
    assert.equal(mismatch.body.reason, 'mismatched_claim_reference');
    assert.deepEqual(xtRefs(await state(INV_A)), [CLAIM_A]);
    assert.deepEqual(xtRefs(await state(INV_B)), [CLAIM_B]);

    // CT-UX-006b over HTTP: policy named before the claim still binds to the claim.
    const policyDoc = Buffer.from(`Policy schedule POL-XTA-9001 for claim ${CLAIM_A}. Fictional synthetic document.`, 'utf8');
    const policyFirst = await call('POST', '/api/vault/ingest', { filename: 'policy-first.txt', content_base64: policyDoc.toString('base64'), mime_type: 'text/plain', case_ref: CLAIM_A, evidence_tag: 'Documented Allegation' }, INV_A);
    assert.equal(policyFirst.status, 201, JSON.stringify(policyFirst.body));
    assert.equal(policyFirst.body.item.case_ref, CLAIM_A);
    assert.equal(policyFirst.body.item.binding_kind, 'claim');
    const sealedId = String(policyFirst.body.item.evidence_id);

    // Ambiguous multi-claim document: fail-closed 422, nothing sealed.
    const ambiguous = await ingest(INV_A, `Synthetic bundle naming ${CLAIM_A} and ${CLAIM_B}.`, CLAIM_A);
    assert.equal(ambiguous.status, 422, JSON.stringify(ambiguous.body));
    assert.equal(ambiguous.body.code, 'CLAIM_REFERENCE_MISMATCH');
    assert.equal(ambiguous.body.reason, 'ambiguous_claim_references');
    assert.deepEqual(xtRefs(await state(INV_A)), [CLAIM_A, CLAIM_A], 'ambiguity sealed nothing extra');

    // Sealed original: A's admin downloads it; B's admin gets a bare 404 and
    // B's audit log never mentions A's evidence id.
    const dlA = await call('GET', `/api/vault/evidence/${encodeURIComponent(sealedId)}/original`, undefined, ADMIN_A);
    assert.equal(dlA.status, 200, dlA.text.slice(0, 300));
    assert.equal(dlA.text, policyDoc.toString('utf8'));
    const dlB = await call('GET', `/api/vault/evidence/${encodeURIComponent(sealedId)}/original`, undefined, ADMIN_B);
    assert.equal(dlB.status, 404, 'another organisation cannot download the original');
    assert.ok(!dlB.text.includes(CLAIM_A) && !dlB.text.includes('policy-first'), 'cross-tenant download refusal leaks nothing');
    const auditB = ((await state(INV_B)).audit_log ?? []) as Array<{ action: string; object_id: string }>;
    assert.equal(auditB.some((e) => e.object_id === sealedId), false, 'nothing about A\u2019s evidence appears in B\u2019s audit log');

    // B's own ingest still works after all refusals.
    const ownIngestB = await ingest(INV_B, `Synthetic death notice. Claim reference: ${CLAIM_B}.`, CLAIM_B);
    assert.equal(ownIngestB.status, 201, JSON.stringify(ownIngestB.body));
    assert.equal(ownIngestB.body.item.binding_kind, 'claim');

    // Both chains remain valid after every probe.
    for (const [label, h] of [['A', INV_A], ['B', INV_B]] as const) {
      const sweep = await call('POST', '/api/vault/verify', {}, h);
      assert.equal(sweep.status, 200, `${label}: ${JSON.stringify(sweep.body)}`);
      assert.equal(sweep.body.integrity_sweep.valid, true, `workspace ${label} chain still valid`);
    }
  } finally {
    child.kill('SIGKILL');
    await new Promise((r) => child.once('close', r)).catch(() => {});
    fs.rmSync(root, { recursive: true, force: true });
  }
});
