// Phase-4 P1 regression tests (GO fix set). One test block per fixed defect:
//   CT-LOCAL-01 vault tamper/restore simulation is insurer-admin only
//   CT-LOCAL-02 unmapped account roles never fall back to the finance_cfo desk
//   CT-LOCAL-03 own-only roles can read only their own claims (ownership linkage)
//   CT-LOCAL-04 connector endpoints refuse loopback/private/link-local hosts
//   CT-PERF-01  ensureAssessed skips the per-claim loop when no input changed
// No check is weakened: every test asserts a denial or a proven skip, never a bypass.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { deskForAccountRole, LEAST_POWER_DESK, SPEC_TO_DESK } from './deskMapping';
import { vaultSimulatorAllowed } from './vaultSimulatorAuth';
import { workspaceApiRoutes, resetWorkspaceStore, disableWorkspacePersistence } from './workspaceApi';
import { attachSignedInScope, signToken, authSecret, type AuthUser } from './auth';
import { verificationCostRoutes } from './verificationCosts';
import { ensureAssessed, resetClaimRouting, disableClaimRoutingPersistence, assessmentPassesIdle, claimRoutingState } from './claimRouting';
import { assertConnectableHost, isPrivateAddress, privateHostsOverrideActive } from './connectorSsrfGuard';
import { testConnection } from './insurerConnector';
import { BUILT_IN_PROFILES, type InsurerProfile } from '../src/lib/engine/insurerProfiles';
import { SYNTHETIC_CLAIMS_PREVIEW } from '../db/seeds/syntheticData';
import type { ClaimPreviewRecord } from '../src/lib/engine/types';

const actorOf = (role: string, user_id = `usr_${role}`): { via: 'token'; user: { role: string; user_id: string; tenant_id: string; email: string } } =>
  ({ via: 'token', user: { role, user_id, tenant_id: 'ten_x', email: `${role}@synthetic-insurer.test` } });

// ---- CT-LOCAL-01 ---------------------------------------------------------------------------------------------
test('CT-LOCAL-01: vault simulation gate — only insurer_admin accounts pass; executive/read-only and other staff are refused; demo host without accounts keeps the demo behaviour', () => {
  assert.equal(vaultSimulatorAllowed(actorOf('executive'), true), false, 'read-only mapped executive must be refused');
  assert.equal(vaultSimulatorAllowed(actorOf('beneficiary'), true), false);
  assert.equal(vaultSimulatorAllowed(actorOf('claims_manager'), true), false);
  assert.equal(vaultSimulatorAllowed(actorOf('finance'), true), false);
  assert.equal(vaultSimulatorAllowed(actorOf('insurer_admin'), true), true, 'insurer admin may run the simulator');
  assert.equal(vaultSimulatorAllowed(null, true), false, 'no account session on an insurer-data host: refused');
  assert.equal(vaultSimulatorAllowed(null, false), true, 'sample/demo host without an account session keeps the demo behaviour');
});

// ---- CT-LOCAL-02 ---------------------------------------------------------------------------------------------
test('CT-LOCAL-02: desk mapping — executive maps to the oversight desk; every unmapped role falls back to the least-power desk, never finance_cfo', () => {
  assert.equal(SPEC_TO_DESK.executive, 'compliance_dpo');
  assert.equal(deskForAccountRole('finance').desk, 'finance_cfo', 'explicit finance mapping unchanged');
  assert.equal(deskForAccountRole('assessor').desk, 'underwriter');
  for (const role of ['executive', 'insurer_admin', 'beneficiary', 'policyholder', 'agent', 'nahalabs_support', 'brand_new_role']) {
    const { desk } = deskForAccountRole(role);
    assert.notEqual(desk, 'finance_cfo', `${role} must never inherit the finance desk`);
    assert.equal(desk, LEAST_POWER_DESK);
  }
});

test('CT-LOCAL-02: the verification-costs router refuses finance-only writes for the oversight desk the executive now maps to', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'p1-vc-'));
  try {
    const app = express(); app.use(express.json());
    app.use('/api/verification-costs', verificationCostRoutes({
      store: { } as never,
      // The real store is not needed: the router checks the desk before touching the store.
      workspace: () => 'ws_vc',
      actor: () => ({ role: 'compliance_dpo', userId: 'usr_exec', displayName: 'exec' }),
    } as never));
    const srv = app.listen(0, '127.0.0.1'); await new Promise<void>((r) => srv.once('listening', r));
    const port = (srv.address() as { port: number }).port;
    const res = await fetch(`http://127.0.0.1:${port}/api/verification-costs/rate-card`, {
      method: 'POST', headers: { 'content-type': 'application/json', connection: 'close' },
      body: JSON.stringify({ provider_id: 'dha', tier: 'realtime', per_request_cents: 1, per_field_cents: 1, effective_from: '2026-01-01', contract_ref: 'CT-1' }),
    });
    assert.equal(res.status, 403, 'oversight desk must not write the rate card (finance-only)');
    const body = await res.json() as { error?: string };
    assert.match(String(body.error), /changing the rate card/i);
    await new Promise<void>((r) => srv.close(() => r()));
  } finally { fs.rmSync(dataDir, { recursive: true, force: true }); }
});

// ---- CT-LOCAL-03 ---------------------------------------------------------------------------------------------
const staff: AuthUser = { user_id: 'usr_p1_staff', role: 'claims_manager', tenant_id: 'ten_p1', email: 'staff@synthetic-insurer.test' };
const beneficiary: AuthUser = { user_id: 'usr_p1_ben', role: 'beneficiary', tenant_id: 'ten_p1', email: 'ben@synthetic-insurer.test' };
const outsider: AuthUser = { user_id: 'usr_p1_out', role: 'beneficiary', tenant_id: 'ten_other', email: 'out@synthetic-insurer.test' };

async function withApi(fn: (call: (method: string, route: string, body?: unknown, as?: AuthUser, key?: string) => Promise<{ status: number; body: any }>) => Promise<void>) {
  disableWorkspacePersistence(); resetWorkspaceStore();
  const app = express(); app.use(express.json(), attachSignedInScope()); app.use('/v1', workspaceApiRoutes());
  const srv = app.listen(0, '127.0.0.1'); await new Promise<void>((r) => srv.once('listening', r));
  const port = (srv.address() as { port: number }).port;
  let seq = 0;
  const call = async (method: string, route: string, body?: unknown, as: AuthUser = staff, key?: string) => {
    const res = await fetch(`http://127.0.0.1:${port}/v1${route}`, {
      method,
      headers: { connection: 'close', 'content-type': 'application/json', authorization: 'Bearer ' + signToken(as, authSecret()), 'idempotency-key': key ?? `p1-${++seq}` },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: await res.json().catch(() => ({})) };
  };
  try { await fn(call); } finally { await new Promise<void>((r) => srv.close(() => r())); }
}

test('CT-LOCAL-03: a beneficiary cannot read another person’s claim (404 exactly like an absent claim), only their own', async () => {
  await withApi(async (call) => {
    const owned = await call('POST', '/claims', { policy_id: 'POL-P1A', claim_type: 'funeral', amount_claimed_cents: 1000 });
    assert.equal(owned.status, 201, JSON.stringify(owned.body));
    const unowned = await call('POST', '/claims', { policy_id: 'POL-P1B', claim_type: 'funeral', amount_claimed_cents: 2000 });
    assert.equal(unowned.status, 201);

    // Give the beneficiary ownership of exactly one claim.
    const linked = await call('PATCH', `/claims/${owned.body.claim_id}`, { owner_id: beneficiary.user_id });
    assert.equal(linked.status, 200, JSON.stringify(linked.body));

    const own = await call('GET', `/claims/${owned.body.claim_id}`, undefined, beneficiary);
    assert.equal(own.status, 200, 'the beneficiary reads their own claim');
    assert.equal(own.body.owner_id, beneficiary.user_id);

    const other = await call('GET', `/claims/${unowned.body.claim_id}`, undefined, beneficiary);
    assert.equal(other.status, 404, 'someone else’s claim in the same tenant is invisible to the own-only role');
    const absent = await call('GET', '/claims/absent-never-existed', undefined, beneficiary);
    assert.equal(absent.status, 404);
    const strip = (b: any) => JSON.stringify(b).replace(/req_[0-9a-f-]+/g, 'req_r'); // per-request id is random by design
    assert.equal(strip(other.body), strip(absent.body), 'the denial must look exactly like an absent claim (zero metadata leak)');

    const foreign = await call('GET', `/claims/${unowned.body.claim_id}`, undefined, outsider);
    assert.equal(foreign.status, 404, 'cross-tenant denial unchanged');

    const staffRead = await call('GET', `/claims/${unowned.body.claim_id}`, undefined, staff);
    assert.equal(staffRead.status, 200, 'staff claim access is unchanged');
  });
});

test('CT-LOCAL-03: the claims list shows an own-only role only its own claims, not the tenant book', async () => {
  await withApi(async (call) => {
    const a = await call('POST', '/claims', { policy_id: 'POL-P1C', claim_type: 'funeral', amount_claimed_cents: 1000 });
    const b = await call('POST', '/claims', { policy_id: 'POL-P1D', claim_type: 'funeral', amount_claimed_cents: 2000 });
    await call('PATCH', `/claims/${a.body.claim_id}`, { owner_id: beneficiary.user_id });
    const list = await call('GET', '/claims', undefined, beneficiary);
    assert.equal(list.status, 200);
    const ids = (list.body.items ?? list.body.claims ?? list.body as any[]).map?.((c: any) => c.claim_id) ?? [];
    assert.deepEqual(ids.sort(), [a.body.claim_id].sort(), `beneficiary must see exactly its own claim, saw ${JSON.stringify(ids)}`);
    const staffList = await call('GET', '/claims', undefined, staff);
    const staffIds = (staffList.body.items ?? staffList.body.claims ?? staffList.body as any[]).map?.((c: any) => c.claim_id) ?? [];
    assert.ok(staffIds.includes(b.body.claim_id), 'staff still sees the tenant book');
  });
});

// ---- CT-LOCAL-04 ---------------------------------------------------------------------------------------------
test('CT-LOCAL-04: the connector host guard refuses loopback, private, link-local and metadata hosts', async () => {
  assert.equal(isPrivateAddress('127.0.0.1'), true);
  assert.equal(isPrivateAddress('169.254.169.254'), true, 'cloud metadata');
  assert.equal(isPrivateAddress('10.1.2.3'), true);
  assert.equal(isPrivateAddress('172.16.0.9'), true);
  assert.equal(isPrivateAddress('192.168.1.1'), true);
  assert.equal(isPrivateAddress('100.64.0.1'), true, 'carrier-grade NAT');
  assert.equal(isPrivateAddress('::1'), true);
  assert.equal(isPrivateAddress('fd00::1'), true, 'IPv6 ULA');
  assert.equal(isPrivateAddress('fe80::1'), true, 'IPv6 link-local');
  assert.equal(isPrivateAddress('::ffff:127.0.0.1'), true, 'IPv4-mapped');
  assert.equal(isPrivateAddress('93.184.216.34'), false, 'a public address passes the range check');

  await assert.rejects(() => assertConnectableHost('http://127.0.0.1:3329/canary'), /not allowed|loopback/i);
  await assert.rejects(() => assertConnectableHost('http://169.254.169.254/latest/meta-data/'), /not allowed/i);
  await assert.rejects(() => assertConnectableHost('http://10.0.0.1/x'), /not allowed/i);
  await assert.rejects(() => assertConnectableHost('http://[::1]:8080/x'), /not allowed/i);
  await assert.rejects(() => assertConnectableHost('http://localhost:9000/x'), /not allowed/i, 'localhost resolves to loopback');

  // The app's own mock feed on the request's own origin stays reachable (documented onboarding flow).
  await assert.doesNotReject(() => assertConnectableHost('http://app.example/api/mock-insurer/abc', 'http://app.example'));
  // The same mock path on a DIFFERENT (private) origin is still refused.
  await assert.rejects(() => assertConnectableHost('http://127.0.0.1:3320/api/mock-insurer/abc', 'http://app.example'), /not allowed/i);
  // Public literal IP passes without DNS.
  await assert.doesNotReject(() => assertConnectableHost('https://93.184.216.34/feed'));
});

test('CT-LOCAL-04: the connection test answers ok:false with an honest refusal for a loopback endpoint', async () => {
  const profile: InsurerProfile = BUILT_IN_PROFILES[0];
  const stubFetch: never = undefined as never; // must never be reached: the guard fires before any fetch
  const result = await testConnection(profile, 'http://127.0.0.1:3329/canary', stubFetch, process.env, 'http://app.example');
  assert.equal(result.ok, false);
  assert.match(result.message, /not allowed|loopback|private/i);
});

test('CT-LOCAL-04: the escape hatch is off unless the local-dev env var is set', () => {
  const prev = process.env.CLAIMTRACE_CONNECTOR_ALLOW_PRIVATE_HOSTS;
  try {
    delete process.env.CLAIMTRACE_CONNECTOR_ALLOW_PRIVATE_HOSTS;
    assert.equal(privateHostsOverrideActive(), false);
    process.env.CLAIMTRACE_CONNECTOR_ALLOW_PRIVATE_HOSTS = '1';
    assert.equal(privateHostsOverrideActive(), true);
  } finally {
    if (prev === undefined) delete process.env.CLAIMTRACE_CONNECTOR_ALLOW_PRIVATE_HOSTS; else process.env.CLAIMTRACE_CONNECTOR_ALLOW_PRIVATE_HOSTS = prev;
  }
});

// ---- CT-PERF-01 ----------------------------------------------------------------------------------------------
const preview = (over: Partial<ClaimPreviewRecord>, i: number): ClaimPreviewRecord => ({
  ...structuredClone(SYNTHETIC_CLAIMS_PREVIEW[0]),
  claim_id: `CLM-P1W-${String(i).padStart(3, '0')}`,
  ...over,
});

test('CT-PERF-01: the stamp skips the background pass when no input changed, and re-assesses exactly the changed claim', async () => {
  resetClaimRouting(); disableClaimRoutingPersistence();
  const claims: ClaimPreviewRecord[] = Array.from({ length: 30 }, (_, i) => preview({}, i));
  const ws = 'ws_p1perf'; const at = '2026-12-26T08:00:00.000Z';

  // Wedge fix (27 Dec): the first call never assesses synchronously. It reports the pass in
  // progress and the pass does the work off the request path.
  const first = ensureAssessed(ws, claims, at, false);
  assert.equal(first.added, 0, 'the handler itself adds nothing');
  assert.equal(first.in_progress, true, 'the first call reports the pass in progress');
  assert.equal(claimRoutingState(ws).assessments.length, 0, 'nothing was assessed synchronously');
  await assessmentPassesIdle();
  assert.equal(claimRoutingState(ws).assessments.length, claims.length, 'the pass assessed every claim');

  const second = ensureAssessed(ws, claims, at, false);
  assert.equal(second.added, 0);
  assert.equal(second.skipped, true, 'unchanged inputs must take the skip path (no per-claim re-assessment)');

  // One claim changes → the stamp misses, a fresh pass runs, and exactly that claim gains a
  // new assessment; the rest keep the skip economics (their inputs are unchanged).
  const changed = structuredClone(claims);
  changed[7] = { ...changed[7], claim_amount: changed[7].claim_amount + 1 };
  const third = ensureAssessed(ws, changed, at, false);
  assert.equal(third.added, 0);
  assert.equal(third.in_progress, true, 'changed inputs mean the pass runs again');
  await assessmentPassesIdle();
  const perRef = new Map<string, number>();
  for (const a of claimRoutingState(ws).assessments) perRef.set(a.claim_ref, (perRef.get(a.claim_ref) ?? 0) + 1);
  assert.equal(perRef.get(changed[7].claim_id), 2, 'only the changed claim adds an assessment');
  assert.ok([...perRef.entries()].every(([ref, n]) => ref === changed[7].claim_id || n === 1), 'unchanged claims were not re-assessed');

  // Flipping the scenario-book flag must not ride a stale watermark.
  const fourth = ensureAssessed(ws, claims, at, true);
  assert.notEqual(fourth.skipped, true, 'scenario flag is part of the stamp');
  await assessmentPassesIdle();
  const fifth = ensureAssessed(ws, claims, at, true);
  assert.equal(fifth.skipped, true, 'and it is skipped again once recorded');
});
