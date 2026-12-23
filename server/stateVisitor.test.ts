// Step 1 of the corrections plan — the signed-out bootstrap reply and the sample cookie.
//
//   F1  (test 1): signed out with no cookie, GET /api/state returns an empty shell —
//       no workspace, organisation, user or workflow data — while the opted-in sample
//       browser still gets the full synthetic book the walkthrough reads.
//   F22 (test 2): ct_sample=1 is honoured only on a synthetic-data host; any other
//       data mode ignores the cookie, so a hand-added cookie can never open real
//       organisation records or intake logs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { baselineEnvironment } from '../scripts/run-test-baseline.mjs';
import { sampleCookieOptedIn, sampleVisitorAllowed, signedOutStatePayload } from './stateVisitor';

const freePort = () => new Promise<number>((resolve, reject) => {
  const s = net.createServer(); s.once('error', reject);
  s.listen(0, '127.0.0.1', () => { const p = (s.address() as net.AddressInfo).port; s.close(() => resolve(p)); });
});

const ORG_KEYS = ['org_id', 'org_name', 'residency_region', 'psi_phase3_unlocked', 'anomaly_alerts', 'approval_workflows', 'kpi_audit_notes', 'users'];

test('F1: signed out with no cookie, /api/state leaks nothing; the opted-in sample browser still gets the book', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-step1-state-'));
  fs.mkdirSync(path.join(root, 'data'));
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, ['--import', 'tsx', 'server.ts'], {
    env: {
      ...baselineEnvironment(root),
      PORT: String(port),
      NAHASHIELD_LOGIN: 'on',
      NAHASHIELD_SCHEDULER: 'off',
      NAHASHIELD_AUTH_SECRET: 'step1-state-test-secret-'.repeat(2),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = ''; child.stdout.on('data', (b) => { output += b; }); child.stderr.on('data', (b) => { output += b; });
  try {
    const deadline = Date.now() + 90_000;
    for (;;) {
      if (child.exitCode !== null) assert.fail('server exited early:\n' + output.slice(-2000));
      if (output.includes('Running on http')) break;
      if (Date.now() > deadline) assert.fail('server did not start in 90s:\n' + output.slice(-2000));
      await new Promise((r) => setTimeout(r, 200));
    }
    // No cookie: an empty shell only.
    const bare = await fetch(`${base}/api/state`);
    const shell = await bare.json();
    assert.equal(bare.status, 200);
    assert.equal(shell.signed_out, true, 'the reply says plainly that nobody is signed in');
    for (const key of ORG_KEYS) assert.equal(key in shell, false, `signed-out reply must not carry ${key}`);
    assert.deepEqual(shell.claims_preview, []);
    assert.deepEqual(shell.recovery_cases, []);
    assert.deepEqual(shell.consent_policies, []);
    assert.equal(bare.headers.get('cache-control'), 'no-store');
    assert.ok(JSON.stringify(shell).length < 1200, `signed-out reply stays an empty shell, got ${JSON.stringify(shell).length} bytes`);

    // A dummy cookie is not an opt-in either.
    const dummy = await (await fetch(`${base}/api/state`, { headers: { cookie: 'foo=bar' } })).json();
    assert.equal(dummy.signed_out, true);
    assert.equal('org_name' in dummy, false);

    // The opted-in sample browser (ct_sample=1) still gets the full synthetic book:
    // this is the "Explore worked example" walkthrough data path.
    const sample = await fetch(`${base}/api/state`, { headers: { cookie: 'ct_sample=1' } });
    const book = await sample.json();
    assert.equal(sample.status, 200);
    assert.ok(book.org_name, 'the sample walkthrough still gets its workspace name');
    assert.ok(
      (Array.isArray(book.claims_preview) && book.claims_preview.length > 0)
        || (Array.isArray(book.recovery_cases) && book.recovery_cases.length > 0),
      'the sample book rows open for the opted-in browser',
    );
  } finally {
    child.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 500));
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('F22: the sample cookie opens sample data only on a synthetic-data host', () => {
  const cookie = { cookie: 'ct_sample=1' };
  const env = (mode: string) => ({ CLAIMTRACE_DATA_MODE: mode }) as unknown as NodeJS.ProcessEnv;
  assert.equal(sampleVisitorAllowed(cookie, env('synthetic')), true, 'synthetic host: the walkthrough opens');
  assert.equal(sampleVisitorAllowed(cookie, env('insurer')), false, 'insurer host: a hand-added cookie opens nothing');
  assert.equal(sampleVisitorAllowed(cookie, env('nonsense')), false, 'an invalid mode is never sample data');
  assert.equal(sampleVisitorAllowed(cookie, {} as NodeJS.ProcessEnv), true, 'unset mode means synthetic, the default');
  assert.equal(sampleVisitorAllowed({ cookie: 'foo=bar' }, env('synthetic')), false, 'no opt-in cookie, no sample');
  assert.equal(sampleVisitorAllowed({ cookie: 'ct_sample=10; a=b' }, env('synthetic')), false, 'only the exact opt-in value counts');
  assert.equal(sampleCookieOptedIn({ cookie: 'a=1; ct_sample=1; b=2' }), true);
  assert.equal(sampleCookieOptedIn({}), false);

  // The signed-out payload itself carries no organisation or workspace keys.
  const payload = signedOutStatePayload({ role: 'head_of_forensics', userId: 'usr_step1', displayName: 'Step 1 Desk' });
  for (const key of ORG_KEYS) assert.equal(key in payload, false, `shell must not carry ${key}`);
  assert.equal(payload.signed_out, true);
  assert.deepEqual(payload.claims_preview, []);
  assert.deepEqual(payload.audit_log, []);
  assert.equal(payload.vault_verification.valid, false);
  assert.equal(payload.active_actor.userId, 'usr_step1');
});
