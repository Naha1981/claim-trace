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
import { sampleCookieOptedIn, sampleVisitorAllowed, sampleVisitorStatePayload, signedOutStatePayload, SIGNED_OUT_ACTOR } from './stateVisitor';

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

    // A dummy cookie is not an opt-in either — and a role header cannot make the
    // shell name a desk user: the actor is always the fixed signed-out visitor.
    const dummy = await (await fetch(`${base}/api/state`, { headers: { cookie: 'foo=bar', 'x-nahashield-role': 'finance_cfo' } })).json();
    assert.equal(dummy.signed_out, true);
    assert.equal('org_name' in dummy, false);
    assert.deepEqual(dummy.active_actor, SIGNED_OUT_ACTOR, 'no desk user leaks through the shell');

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
    // Even opted in, the reply is the demo book only: no user directory, no
    // workflows beyond the kept ledger rows, no audit/intake trail, no notes.
    assert.deepEqual(book.users, [], 'sample reply carries no user directory');
    assert.deepEqual(book.audit_log, [], 'sample reply carries no audit/intake trail');
    assert.deepEqual(book.kpi_audit_notes, [], 'sample reply carries no KPI notes');
    assert.deepEqual(book.anomaly_alerts, [], 'sample reply carries no alerts');
    assert.ok(book.claims_preview.every((c: { claim_id: string }) => c.claim_id.startsWith('SYN-') || c.claim_id.startsWith('SAMPLE-')), 'only synthetic claims open');
    assert.ok(book.claims_preview.some((c: { claim_id: string }) => c.claim_id === 'SYN-CLM-002'), 'the walkthrough claim is present');
    const ledgerIds = new Set(book.ledger_entries.map((e: { entry_id: string }) => e.entry_id));
    assert.ok(Object.keys(book.approval_workflows).every((id: string) => ledgerIds.has(id)), 'workflows cover only the kept synthetic ledger rows');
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

  // The signed-out payload itself carries no organisation or workspace keys,
  // and never echoes the caller's desk identity back as a user.
  const payload = signedOutStatePayload({ role: 'finance_cfo', userId: 'usr_step1', displayName: 'Step 1 Desk' });
  for (const key of ORG_KEYS) assert.equal(key in payload, false, `shell must not carry ${key}`);
  assert.equal(payload.signed_out, true);
  assert.deepEqual(payload.claims_preview, []);
  assert.deepEqual(payload.audit_log, []);
  assert.equal(payload.vault_verification.valid, false);
  assert.deepEqual(payload.active_actor, SIGNED_OUT_ACTOR, 'the shell names nobody signed in');
});

test('F22: the opted-in sample payload keeps only synthetic rows — uploaded/intake rows and operational records are stripped', () => {
  const row = <T,>(extra: T): T => extra;
  const snap = {
    org_id: 'org_demo', org_name: 'Demo Funeral (Sample)', residency_region: 'demo', psi_phase3_unlocked: false as const,
    recovery_cases: [
      row({ case_id: 'SYN-RC-001', claim_ref: 'CLM-SYN-4401' }),
      row({ case_id: 'RC-UPLOADED', claim_ref: 'QA-CLM-001' }),
    ],
    ledger_entries: [
      row({ entry_id: 'SYN-001', case_ref: 'CLM-SYN-9001' }),
      row({ entry_id: 'UPL-QA-CLM-001', case_ref: 'QA-CLM-001' }),
    ],
    consent_policies: [row({ policy_id: 'SYN-POL-001' }), row({ policy_id: 'IMP-CLM-9' })],
    claims_preview: [
      row({ claim_id: 'SYN-CLM-002' }),
      row({ claim_id: 'SAMPLE-01', sample_book: true }),
      row({ claim_id: 'QA-CLM-001' }),
    ],
    evidence_items: [
      row({ evidence_id: 'EVD-0001', case_ref: 'CLM-SYN-4401' }),
      row({ evidence_id: 'EVD-UP', case_ref: 'QA-CLM-001' }),
    ],
    decisions: [
      row({ target_ref: 'SYN-RC-004' }),
      row({ target_ref: 'QA-CLM-001' }),
    ],
    audit_log: [row({ action: 'CLAIM_UPLOADED', object_id: 'QA-CLM-001' })],
    tamper_backup_items: [row({ evidence_id: 'EVD-TAMPER' })],
    anomaly_threshold_pct: 75,
    anomaly_alerts: [row({ alert_id: 'a1' })],
    kpi_audit_notes: [row({ note_id: 'n1', content: 'demo note' })],
    approval_workflows: { 'SYN-001': row({}), 'UPL-QA-CLM-001': row({}) },
    agent_runs: [row({ claim_id: 'SYN-CLM-002' }), row({ claim_id: 'QA-CLM-001' })],
    agent_proposals: [row({ claim_id: 'SYN-CLM-002' }), row({ claim_id: 'QA-CLM-001' })],
    users: [row({ user_id: 'usr_demo' })],
    guardrails: [],
    db_mode: 'local-persistent',
    vault_verification: { valid: true },
    tamper_simulated: true,
  };
  const out = sampleVisitorStatePayload(snap, { role: 'head_of_forensics', userId: 'usr_desk', displayName: 'Desk' }) as unknown as {
    claims_preview: Array<{ claim_id: string }>;
    ledger_entries: Array<{ entry_id: string }>;
    recovery_cases: Array<{ case_id: string }>;
    evidence_items: Array<{ evidence_id: string }>;
    decisions: Array<{ target_ref: string }>;
    agent_runs: Array<{ claim_id: string }>;
    agent_proposals: Array<{ claim_id: string }>;
    approval_workflows: Record<string, unknown>;
    users: unknown[];
    audit_log: unknown[];
    kpi_audit_notes: unknown[];
    anomaly_alerts: unknown[];
    tamper_backup_items: unknown;
    tamper_simulated: boolean;
    vault_verification: unknown;
    org_name: string;
  };
  assert.deepEqual(out.claims_preview.map((c) => c.claim_id), ['SYN-CLM-002', 'SAMPLE-01'], 'walkthrough claim kept, uploaded claim stripped');
  assert.deepEqual((out.ledger_entries as Array<{ entry_id: string }>).map((e) => e.entry_id), ['SYN-001']);
  assert.deepEqual(out.recovery_cases.map((r) => r.case_id), ['SYN-RC-001']);
  assert.deepEqual(out.evidence_items.map((e) => e.evidence_id), ['EVD-0001']);
  assert.deepEqual(out.decisions.map((d) => d.target_ref), ['SYN-RC-004']);
  assert.deepEqual(out.agent_runs.map((r) => r.claim_id), ['SYN-CLM-002']);
  assert.deepEqual(out.agent_proposals.map((p) => p.claim_id), ['SYN-CLM-002']);
  assert.deepEqual(((out as unknown as { consent_policies: Array<{ policy_id: string }> }).consent_policies).map((p) => p.policy_id), ['SYN-POL-001'], 'visitor sample mirrors the synthetic consent book, never uploaded rows');
  assert.deepEqual(Object.keys(out.approval_workflows), ['SYN-001'], 'workflows only for kept ledger rows');
  assert.deepEqual(out.users, []);
  assert.deepEqual(out.audit_log, [], 'no intake/audit trail opens through the cookie');
  assert.deepEqual(out.kpi_audit_notes, []);
  assert.deepEqual(out.anomaly_alerts, []);
  assert.equal(out.tamper_backup_items, null);
  assert.equal(out.tamper_simulated, false);
  assert.deepEqual(out.vault_verification, { valid: false }, 'filtered evidence never claims the full chain verified');
  assert.equal(out.org_name, 'Demo Funeral (Sample)', 'the demo org itself still names the walkthrough');
  assert.equal(JSON.stringify(out).includes('IMP-CLM-9'), false, 'an imported consent policy never opens through the sample cookie');
  assert.equal(JSON.stringify(out).includes('QA-CLM-001'), false, 'no uploaded reference anywhere in the sample reply');
});
