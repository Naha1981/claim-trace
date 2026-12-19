// CT-UX-006 (P0) and NF-1 regression, end to end through the real server (18 Dec 2026).
// Before the fix, Phase 0 reproduced on this exact route set:
//   - evidence sealed to a claim that exists nowhere, to another organisation's claim reference,
//     and to the hardcoded SYN-RC-004 when the reference was missing;
//   - the same Idempotency-Key twice made two records;
//   - any signed-in role (a policyholder too) could run simulate-tamper and restore, which altered
//     a stored record and broke the chain.
// Each assertion below failed on main 4feeebf and passes now. Fictional organisations and data only.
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

type Res = { status: number; body: any; bytes: Buffer };

test('vault: evidence is sealed only to a claim in the caller\'s own book; repeats never duplicate; tamper and restore are refused to every role but the sample admin and never change the stored vault', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-e2e-vault-binding-'));
  fs.mkdirSync(path.join(root, 'data'));
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, ['--import', 'tsx', 'server.ts'], {
    env: { ...baselineEnvironment(root), PORT: String(port), NAHASHIELD_LOGIN: 'on', NAHASHIELD_SCHEDULER: 'off', NAHASHIELD_AUTH_SECRET: 'synthetic-test-secret-only-'.repeat(2) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = ''; child.stdout.on('data', (b) => { output += b; }); child.stderr.on('data', (b) => { output += b; });
  const call = async (method: string, p: string, body?: unknown, extra: Record<string, string> = {}): Promise<Res> => {
    const r = await fetch(base + p, { method, headers: { origin: base, 'content-type': 'application/json', ...extra }, body: body === undefined ? undefined : JSON.stringify(body) });
    const bytes = Buffer.from(await r.arrayBuffer());
    let json: any = {}; try { json = JSON.parse(bytes.toString('utf8')); } catch { /* binary */ }
    return { status: r.status, body: json, bytes };
  };
  try {
    const deadline = Date.now() + 90_000;
    for (;;) {
      if (child.exitCode !== null) assert.fail('server exited early:\n' + output.slice(-2000));
      if (output.includes('Running on http')) break;
      if (Date.now() > deadline) assert.fail('server did not start in 90s:\n' + output.slice(-2000));
      await new Promise((r) => setTimeout(r, 200));
    }
    const bearer = (t: string) => ({ authorization: `Bearer ${t}` });
    const org = async (slug: string, claims: string[]) => {
      const su = await call('POST', '/api/v1/auth/signup', { email: `admin@${slug}.test`, password: 'SampleQa#2026x', tenant_name: `QA ${slug}`, display_name: 'QA admin' });
      assert.equal(su.status, 201, JSON.stringify(su.body));
      const admin = bearer(su.body.access_token);
      const csv = 'Claim No,Amount,Deceased Name\n' + claims.map((c, i) => `${c},${10000 + i},Sample Person ${i}`).join('\n') + '\n';
      const up = await call('POST', '/api/intake/store-file', { file_name: 'qa.csv', content_base64: Buffer.from(csv).toString('base64') }, admin);
      assert.equal(up.status, 200, JSON.stringify(up.body));
      const made = await call('POST', '/api/v1/auth/users', { email: `claims@${slug}.test`, password: 'SampleQa#2026y', role: 'claims_manager' }, admin);
      assert.equal(made.status, 201, JSON.stringify(made.body));
      const li = await call('POST', '/api/v1/auth/login', { email: `claims@${slug}.test`, password: 'SampleQa#2026y' });
      assert.equal(li.status, 200, JSON.stringify(li.body));
      return { admin, cm: bearer(li.body.access_token) };
    };
    const A = await org('vault-org-a', ['QA-A-001', 'QA-A-002']);
    const B = await org('vault-org-b', ['QA-B-001']);
    const evidence = async (h: Record<string, string>) => ((await call('GET', '/api/state', undefined, h)).body.evidence_items as any[]);
    const countB0 = (await evidence(B.cm)).length;

    const doc = (text: string) => Buffer.from(`%PDF-1.4\n% ${text}\n%%EOF\n`).toString('base64');
    const ingest = (h: Record<string, string>, body: Record<string, unknown>, key?: string) =>
      call('POST', '/api/vault/ingest', { filename: 'qa.pdf', title: 'Synthetic document', evidence_tag: 'Inference', ...body }, { ...h, ...(key ? { 'idempotency-key': key } : {}) });

    // A: normal association.
    const before = (await evidence(A.cm)).length;
    const ok = await ingest(A.cm, { case_ref: 'QA-A-001', content_base64: doc('Synthetic death notice one. No real person.') }, 'key-normal');
    assert.equal(ok.status, 201, JSON.stringify(ok.body));
    assert.equal(ok.body.item.case_ref, 'QA-A-001');
    assert.equal(ok.body.item.custody_log[0].claim_binding.claim_id, 'QA-A-001');
    assert.equal(ok.body.item.custody_log[0].claim_binding.method, 'server_resolved_from_own_claims_book');
    assert.equal(ok.body.item.custody_log[0].request_key?.length, 64, 'only a SHA-256 of the key is kept');
    assert.ok(!JSON.stringify(ok.body.item).includes('key-normal'), 'the raw request key is never stored');

    // C: nonexistent, other organisation, missing, too long. Same answer for nonexistent and foreign.
    for (const [ref, code] of [['NO-SUCH-CLAIM-999', 'CLAIM_NOT_IN_BOOK'], ['QA-B-001', 'CLAIM_NOT_IN_BOOK'], ['', 'CLAIM_REQUIRED'], [undefined, 'CLAIM_REQUIRED'], ['X'.repeat(61), 'CLAIM_NOT_IN_BOOK']] as const) {
      const r = await ingest(A.cm, { case_ref: ref, content_base64: doc(`Synthetic ${String(ref)}`) });
      assert.equal(r.status, 422, `${String(ref)}: ${JSON.stringify(r.body)}`);
      assert.equal(r.body.code, code, String(ref));
      assert.match(r.body.error, /Nothing was sealed/);
      const m = await call('POST', '/api/vault/evidence', { case_ref: ref, title: 't', content_summary: `s ${String(ref)}`, evidence_tag: 'Inference' }, A.cm);
      assert.equal(m.status, 422, `metadata ${String(ref)}`);
      assert.equal(m.body.code, code);
    }
    const foreign = await ingest(A.cm, { case_ref: 'QA-B-001', content_base64: doc('x') });
    const nowhere = await ingest(A.cm, { case_ref: 'QA-ZZ-001', content_base64: doc('x') });
    assert.equal(foreign.body.error.replace('QA-B-001', 'REF'), nowhere.body.error.replace('QA-ZZ-001', 'REF'), 'a foreign claim reads exactly like a claim that does not exist');

    // B: a reference written inside the document never replaces the chosen claim.
    const mentions = await ingest(A.cm, { case_ref: 'QA-A-002', filename: 'letter.txt', content_base64: Buffer.from('Synthetic bank letter for claim CLM-777777 and policy POL-123456. No real person.').toString('base64') });
    assert.equal(mentions.status, 201, JSON.stringify(mentions.body));
    assert.equal(mentions.body.item.case_ref, 'QA-A-002');

    // E: same key and payload twice -> one record; same key, other content -> 409; same bytes, no key -> 409.
    const dupBody = { case_ref: 'QA-A-002', content_base64: doc('Synthetic repeat document. No real person.') };
    const first = await ingest(A.cm, dupBody, 'key-repeat');
    const again = await ingest(A.cm, dupBody, 'key-repeat');
    assert.equal(first.status, 201);
    assert.equal(again.status, 200);
    assert.equal(again.body.replayed, true);
    assert.equal(again.body.item.evidence_id, first.body.item.evidence_id);
    const conflict = await ingest(A.cm, { case_ref: 'QA-A-002', content_base64: doc('Different synthetic content') }, 'key-repeat');
    assert.equal(conflict.status, 409);
    assert.equal(conflict.body.code, 'IDEMPOTENCY_CONFLICT');
    const noKeyRepeat = await ingest(A.cm, dupBody);
    assert.equal(noKeyRepeat.status, 409);
    assert.equal(noKeyRepeat.body.code, 'DUPLICATE_EVIDENCE');
    assert.equal(noKeyRepeat.body.evidence_id, first.body.item.evidence_id);
    // The same document may belong to a second claim too (a shared bank letter): allowed, own record.
    const otherClaim = await ingest(A.cm, { ...dupBody, case_ref: 'QA-A-001' });
    assert.equal(otherClaim.status, 201);

    // E: concurrent repeats of one request make exactly one record; distinct concurrent uploads keep their own claims.
    const burst = await Promise.all(Array.from({ length: 5 }, () => ingest(A.cm, { case_ref: 'QA-A-001', content_base64: doc('Synthetic burst document') }, 'key-burst')));
    assert.deepEqual(burst.map((r) => r.status).sort(), [200, 200, 200, 200, 201]);
    assert.equal(new Set(burst.map((r) => r.body.item.evidence_id)).size, 1);
    const parallel = await Promise.all([['QA-A-001', 'p1'], ['QA-A-002', 'p2'], ['QA-A-001', 'p3']].map(([c, t]) => ingest(A.cm, { case_ref: c, content_base64: doc(`Synthetic parallel ${t}`) }, `key-${t}`)));
    assert.deepEqual(parallel.map((r) => r.body.item.case_ref), ['QA-A-001', 'QA-A-002', 'QA-A-001']);

    // Metadata route: valid, replay, foreign.
    const m1 = await call('POST', '/api/vault/evidence', { case_ref: 'QA-A-001', title: 'Synthetic note', content_summary: 'Synthetic summary only', evidence_tag: 'Inference' }, { ...A.cm, 'idempotency-key': 'meta-1' });
    const m2 = await call('POST', '/api/vault/evidence', { case_ref: 'QA-A-001', title: 'Synthetic note', content_summary: 'Synthetic summary only', evidence_tag: 'Inference' }, { ...A.cm, 'idempotency-key': 'meta-1' });
    assert.equal(m1.status, 201); assert.equal(m2.status, 200); assert.equal(m2.body.item.evidence_id, m1.body.item.evidence_id);

    const afterA = await evidence(A.cm);
    assert.equal(afterA.length, before + 9, 'normal, mention, repeat, other-claim, burst, 3 parallel, metadata = 9 records and no more');
    assert.ok(afterA.every((e) => e.case_ref !== 'SYN-RC-004' && e.case_ref !== 'NO-SUCH-CLAIM-999' && e.case_ref !== 'QA-B-001'));

    // F: chain valid; the original bytes come back byte-exact to the organisation; the other organisation gets 404.
    const verify = await call('POST', '/api/vault/verify', {}, A.cm);
    assert.equal(verify.body.verification.valid, true);
    const original = Buffer.from(`%PDF-1.4\n% Synthetic death notice one. No real person.\n%%EOF\n`);
    const dl = await call('GET', `/api/vault/evidence/${encodeURIComponent(ok.body.item.evidence_id)}/original`, undefined, A.admin);
    assert.equal(dl.status, 200);
    assert.equal(createHash('sha256').update(dl.bytes).digest('hex'), createHash('sha256').update(original).digest('hex'));
    assert.equal(createHash('sha256').update(dl.bytes).digest('hex'), ok.body.item.attachment_meta.binary_sha256, 'the recorded digest is the server digest of the original bytes');
    assert.equal((await call('GET', `/api/vault/evidence/${encodeURIComponent(ok.body.item.evidence_id)}/original`, undefined, B.admin)).status, 404);
    assert.equal((await evidence(B.cm)).length, countB0, "nothing reached organisation B's vault");

    // NF-1: every sample role. Only the insurer admin may run the demonstration, and it never changes the stored vault.
    const roles = (await call('GET', '/api/auth/sample-roles')).body as { password: string; roles: Array<{ email: string; role: string }> };
    assert.ok(roles.roles.length >= 13);
    const tokens: Record<string, Record<string, string>> = {};
    for (const r of roles.roles) {
      const li = await call('POST', '/api/auth/login', { email: r.email, password: roles.password });
      assert.equal(li.status, 200, r.email);
      tokens[r.role] = bearer(li.body.access_token);
    }
    const reader = tokens.claims_manager;
    const snapshot = async () => { const s = (await call('GET', '/api/state', undefined, reader)).body; return { items: JSON.stringify(s.evidence_items), tamper: s.tamper_simulated, audit: (s.audit_log as any[]).filter((a) => /TAMPER|RESTORED/.test(a.action)).length }; };
    const start = await snapshot();
    assert.ok(JSON.parse(start.items).length >= 2, 'the sample vault has records to protect');
    for (const [role, h] of Object.entries(tokens)) {
      if (role === 'insurer_admin') continue;
      for (const route of ['/api/vault/simulate-tamper', '/api/vault/restore']) {
        const r = await call('POST', route, {}, h);
        assert.equal(r.status, 403, `${role} ${route}: ${JSON.stringify(r.body)}`);
        assert.ok(['ROLE_NOT_ALLOWED'].includes(r.body.code), role);
        assert.match(r.body.error, /insurer administrator/);
      }
    }
    assert.deepEqual(await snapshot(), start, 'refused calls change no record, hash, backup or audit row');
    const unsigned = await call('POST', '/api/vault/simulate-tamper', {});
    assert.ok([401, 403].includes(unsigned.status), `signed out: ${unsigned.status}`);
    const demo = await call('POST', '/api/vault/simulate-tamper', {}, tokens.insurer_admin);
    assert.equal(demo.status, 200, JSON.stringify(demo.body));
    assert.equal(demo.body.verification.valid, false, 'the demonstration detects the change on its copy');
    assert.equal(demo.body.verification.stored_vault_changed, false);
    const end = await snapshot();
    assert.equal(end.items, start.items, 'the stored records are byte-identical after the demonstration');
    assert.equal(end.tamper, false);
    assert.equal((await call('POST', '/api/vault/verify', {}, reader)).body.verification.valid, true);
  } finally {
    child.kill('SIGKILL');
    await new Promise((r) => child.once('close', r)).catch(() => {});
    fs.rmSync(root, { recursive: true, force: true });
  }
});
