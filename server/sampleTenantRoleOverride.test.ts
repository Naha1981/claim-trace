// Security gate finding CT-SEC-01 (docs/security/SECURITY_GATE_2026-12-13.md).
// Before the fix, getActorContext (server.ts) checked the sample-tenant token BEFORE the signed-in
// account token. The sample-tenant password and authenticator secret are published on purpose
// (fictional Tenant Lab), so anyone could mint one. A signed-in Finance account that added the
// header acted as Head of Forensics and completed BOTH halves of the two-person ledger sign-off.
// This test runs the actual server with sign-in on and repeats that exact sequence. Fictional
// accounts and data only; nothing leaves the machine.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { baselineEnvironment } from '../scripts/run-test-baseline.mjs';
import { MFA_SECRET, SAMPLE_PASSWORD, totp } from '../src/lib/engine/tenantAccess';

const freePort = () => new Promise<number>((resolve, reject) => {
  const s = net.createServer(); s.once('error', reject);
  s.listen(0, '127.0.0.1', () => { const p = (s.address() as net.AddressInfo).port; s.close(() => resolve(p)); });
});

test('a signed-in account cannot borrow a sample-tenant role to sign both halves of a ledger sign-off', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-sec01-'));
  fs.mkdirSync(path.join(root, 'data'));
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, ['--import', 'tsx', 'server.ts'], {
    env: { ...baselineEnvironment(root), PORT: String(port), NAHASHIELD_LOGIN: 'on', NAHASHIELD_AUTH_SECRET: 'synthetic-test-secret-only-'.repeat(2) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = ''; child.stdout.on('data', (b) => { output += b; }); child.stderr.on('data', (b) => { output += b; });
  const headers = { origin: base, 'content-type': 'application/json' };
  const call = async (method: string, p: string, body?: unknown, extra: Record<string, string> = {}) => {
    const r = await fetch(base + p, { method, headers: { ...headers, ...extra }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: r.status, body: await r.json().catch(() => ({})) as any };
  };
  try {
    const deadline = Date.now() + 60_000;
    for (;;) {
      if (child.exitCode !== null) assert.fail('server exited early:\n' + output.slice(-2000));
      if (output.includes('Running on http')) break;
      if (Date.now() > deadline) assert.fail('server did not start in 60s:\n' + output.slice(-2000));
      await new Promise((r) => setTimeout(r, 200));
    }
    const login = await call('POST', '/api/auth/login', { email: 'finance@sample.claimtrace.test', password: SAMPLE_PASSWORD });
    assert.equal(login.status, 200, 'the published Finance sample account signs in');
    const finance = { authorization: `Bearer ${login.body.access_token}` };
    const state = await call('GET', '/api/state', undefined, finance);
    const entry = (state.body.ledger_entries as Array<{ entry_id: string; forensics_signoff: boolean }>)[0];
    assert.ok(entry?.entry_id, 'the fictional ledger has an entry');
    // The rule covers applying AND revoking the Forensics co-signature: try to flip it.
    const flip = !entry.forensics_signoff;
    const path_ = `/api/ledger/${entry.entry_id}/signoff`;

    const alone = await call('POST', path_, { signoff_type: 'forensics', signed: flip }, finance);
    assert.equal(alone.status, 403, 'Finance alone may not change the Forensics co-signature');

    const sample = await call('POST', '/api/sample-tenant/login', { email: 'sipho@sample-insurer-a.test', password: SAMPLE_PASSWORD, code: await totp(MFA_SECRET, Date.now()) });
    assert.equal(sample.status, 200, 'anyone can sign in to the Tenant Lab with the published secret');

    const borrowed = await call('POST', path_, { signoff_type: 'forensics', signed: flip }, { ...finance, 'x-sample-tenant-token': sample.body.token });
    assert.equal(borrowed.status, 403, 'adding a sample-tenant token must not turn the Finance account into Head of Forensics');
    assert.match(String(borrowed.body.error), /Only Head of Forensics/);

    const after = await call('GET', '/api/state', undefined, finance);
    const signedEntry = (after.body.ledger_entries as Array<Record<string, unknown>>).find((e) => e.entry_id === entry.entry_id)!;
    assert.equal(signedEntry.forensics_signoff, entry.forensics_signoff, 'the Forensics co-signature is unchanged');
  } finally {
    child.kill('SIGKILL');
    await new Promise((r) => child.once('close', r)).catch(() => {});
    fs.rmSync(root, { recursive: true, force: true });
  }
});
