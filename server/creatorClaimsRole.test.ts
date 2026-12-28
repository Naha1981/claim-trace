// Stranger pass, 19 Dec 2026 (live build 1e8f824): a brand-new organisation's creator landed as
// insurer_admin and every Claims queue row said "Not shown for your role" under Route. The creator now
// also holds routing_viewer: VIEW-ONLY routes, granted at sign-up only (owner decision, PR #103 review:
// viewing only; holds, decisions and payment records stay with invited claims staff). FICTIONAL data only.
//
// Before the fix: test 1 fails (overview answers 403 and sign-up returns no extra role).
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AsyncLocalStorage } from 'node:async_hooks';
import type { AddressInfo } from 'node:net';

process.env.NAHASHIELD_AUTH_SECRET ||= 'creator-role-test-secret-0123456789abcdef';

import { attachSignedInScope, authUserOf, signToken, verifyToken } from './auth';
import {
  identityRoutes, enforceIdentitySession, resetIdentityStore, initIdentityPersistence, disableIdentityPersistence,
  initIdentityDb, disableIdentityDb, identityWritesSettled,
} from './identity';
import { claimRoutingRoutes, resetClaimRouting, disableClaimRoutingPersistence, assessmentPassesIdle } from './claimRouting';
import { accessWithExtras, cleanExtraRoles, CREATOR_EXTRA_ROLES, EXTRA_ROLE_ACCESS, RBAC_MATRIX, type Capability } from './rbacMatrix';
import { pgliteDb } from './reconciliation';
import { migrateCoreDb } from './coreDb';
import { IdentityRepo } from './identityDb';
import { assistantGateway } from './assistant/gateway';
import { SYNTHETIC_CLAIMS_PREVIEW } from '../db/seeds/syntheticData';
import type { ClaimPreviewRecord } from '../src/lib/engine/types';

const NOT_FOR_ROLE = /cannot see claim routing/i;

/** Fictional claim book per organisation: A has three imported claims, B none. */
function bookFor(tenant: string, books: Map<string, ClaimPreviewRecord[]>): ClaimPreviewRecord[] {
  return books.get(tenant) ?? [];
}

type Call = (method: string, p: string, body?: unknown, token?: string) => Promise<{ status: number; body: any }>;
async function withApp(fn: (call: Call, books: Map<string, ClaimPreviewRecord[]>) => Promise<void>, identityFile?: string, opts: { scenarios?: boolean } = {}) {
  resetIdentityStore(); resetClaimRouting(); disableClaimRoutingPersistence();
  const file = identityFile ?? path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ct-creator-')), 'identity.json');
  initIdentityPersistence(file);
  const books = new Map<string, ClaimPreviewRecord[]>();
  const tenantOf = new AsyncLocalStorage<string>();
  const a = express();
  a.use(express.json());
  a.use(attachSignedInScope({ NAHASHIELD_AUTH_SECRET: process.env.NAHASHIELD_AUTH_SECRET }));
  a.use('/api/v1/auth', identityRoutes());
  a.use(enforceIdentitySession());
  // Same isolation key as server.ts: the workspace comes from the signed-in tenant, never the client.
  a.use((req, _res, next) => tenantOf.run(authUserOf(req)?.user.tenant_id ?? 'visitor', next));
  a.use('/api/v1/claim-routing', claimRoutingRoutes({
    workspace: () => 'ws_' + (tenantOf.getStore() ?? 'visitor'),
    claims: () => structuredClone(bookFor(tenantOf.getStore() ?? 'visitor', books)),
    now: () => '2026-12-19T09:00:00.000Z', env: { CLAIMTRACE_DATA_MODE: 'synthetic' },
    // A real organisation account never gets the made-up scenarios; one test turns them on only to have
    // red and amber reviews to try deciding.
    scenarios: () => opts.scenarios === true,
  }));
  const srv = a.listen(0); await new Promise((r) => srv.once('listening', r));
  const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  const call: Call = async (method, p, body, token) => {
    const res = await fetch(base + p, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, body: await res.json().catch(() => ({})) };
  };
  try { await fn(call, books); } finally { srv.close(); disableIdentityPersistence(); resetIdentityStore(); resetClaimRouting(); }
}

const fictionalBook = (prefix: string, n: number): ClaimPreviewRecord[] =>
  structuredClone(SYNTHETIC_CLAIMS_PREVIEW.slice(0, n)).map((c, i) => ({ ...c, claim_id: `${prefix}-CLM-${i + 1}` }));


type SodCall = (method: string, p: string, body?: unknown, token?: string) => Promise<{ status: number; body: any }>;
/** Separation of duties: a payment role is granted only when a SECOND admin approves (server/identity.ts). */
async function approveBySecondAdmin(call: SodCall, adminToken: string, domain: string, user: { user_id: string; pending_role?: { request_id: string } }) {
  assert.ok(user.pending_role, 'a payment role waits for a second admin');
  const email = `second.admin@${domain}`;
  const co = await call('POST', '/api/v1/auth/users', { email, password: 'Fictional-pass-co', role: 'insurer_admin' }, adminToken);
  assert.equal(co.status, 201);
  const coLogin = await call('POST', '/api/v1/auth/login', { email, password: 'Fictional-pass-co' });
  const ok = await call('POST', `/api/v1/auth/users/${user.user_id}/role/approve`, { request_id: user.pending_role.request_id }, coLogin.body.access_token);
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
}

test('a brand-new organisation\'s creator keeps every admin ability AND sees real route text on its own claims', async () => {
  await withApp(async (call, books) => {
    const s = await call('POST', '/api/v1/auth/signup', { email: 'creator@fictional-a.test', password: 'Fictional-pass-1', tenant_name: 'Fictional Mutual A' });
    assert.equal(s.status, 201, JSON.stringify(s.body));
    assert.equal(s.body.user.role, 'insurer_admin', 'main role unchanged');
    assert.deepEqual(s.body.user.extra_roles, ['routing_viewer'], 'creator also holds the view-only routes grant');
    assert.deepEqual(verifyToken(s.body.access_token, process.env.NAHASHIELD_AUTH_SECRET!)?.extra_roles, ['routing_viewer'], 'signed into the token');
    let token = s.body.access_token as string;
    const tenant = s.body.tenant.tenant_id as string;

    // Empty book first: routing answers (no 403) with nothing to show, and no other organisation's rows.
    const empty = await call('GET', '/api/v1/claim-routing/overview', undefined, token);
    assert.equal(empty.status, 200, JSON.stringify(empty.body));
    assert.equal(empty.body.claims.length, 0, 'a new organisation starts blank');

    // After an import, every row carries real route text.
    books.set(tenant, fictionalBook('A', 3));
    const ov = await call('GET', '/api/v1/claim-routing/overview', undefined, token);
    assert.equal(ov.status, 200, JSON.stringify(ov.body));
    assert.equal(ov.body.claims.length, 3);
    for (const row of ov.body.claims) {
      assert.match(row.display.label, /^(GREEN|AMBER|RED|NOT FULLY ASSESSED)$/, row.claim_ref);
      assert.ok(row.line && !NOT_FOR_ROLE.test(row.line), row.claim_ref);
    }
    assert.ok(!NOT_FOR_ROLE.test(JSON.stringify(ov.body)));
    assert.deepEqual(ov.body.permissions, { red_clear: false, red_act: false, amber_act: false, record_payment: false, change_rules: false }, 'viewing only: no routing action');
    const one = await call('GET', `/api/v1/claim-routing/claims/${encodeURIComponent(ov.body.claims[0].claim_ref)}`, undefined, token);
    assert.equal(one.status, 200, JSON.stringify(one.body).slice(0, 200));

    // A token renewal keeps the extra role (the browser renews every hour).
    const renewed = await call('POST', '/api/v1/auth/refresh', { refresh_token: s.body.refresh_token });
    assert.equal(renewed.status, 200, JSON.stringify(renewed.body));
    assert.deepEqual(renewed.body.user.extra_roles, ['routing_viewer']);
    assert.equal((await call('GET', '/api/v1/claim-routing/overview', undefined, renewed.body.access_token)).status, 200);
    assert.equal((await call('GET', '/api/v1/claim-routing/overview', undefined, token)).status, 401, 'the renewed-away token no longer works');
    token = renewed.body.access_token;
    const me = await call('GET', '/api/v1/auth/me', undefined, renewed.body.access_token);
    assert.equal(me.status, 200); assert.equal(me.body.user?.role ?? me.body.role, 'insurer_admin');

    // Admin abilities intact.
    assert.equal((await call('GET', '/api/v1/auth/users', undefined, token)).status, 200);
    const made = await call('POST', '/api/v1/auth/users', { email: 'handler@fictional-a.test', password: 'Fictional-pass-2', role: 'assessor' }, token);
    assert.equal(made.status, 201, JSON.stringify(made.body));
    assert.equal((await call('GET', '/api/v1/auth/audit', undefined, token)).status, 200);
    const trail = JSON.stringify((await call('GET', '/api/v1/auth/audit', undefined, token)).body);
    assert.match(trail, /"extra_roles_reason":"organisation_creator"/, 'the grant is on the audit trail');

    // Tenant isolation: a second new organisation sees only its own (empty) book, never A's claims.
    const b = await call('POST', '/api/v1/auth/signup', { email: 'creator@fictional-b.test', password: 'Fictional-pass-3', tenant_name: 'Fictional Mutual B' });
    assert.equal(b.status, 201);
    const ovB = await call('GET', '/api/v1/claim-routing/overview', undefined, b.body.access_token);
    assert.equal(ovB.status, 200);
    assert.equal(ovB.body.claims.length, 0, 'B sees none of A\'s claims');
    assert.ok(!JSON.stringify(ovB.body).includes('A-CLM-'), 'no cross-organisation rows');
    // B's creator cannot manage A's users: the extra role is scoped to its own organisation.
    const aUsers = (await call('GET', '/api/v1/auth/users', undefined, token)).body.users as Array<{ user_id: string }>;
    assert.equal((await call('POST', `/api/v1/auth/users/${aUsers[0].user_id}/role`, { role: 'finance' }, b.body.access_token)).status, 404);
  });
});

test('existing organisations and accounts are unchanged: no extra role appears, the response shape is identical', async () => {
  // An identity file written before this change: no account has extra_roles.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-creator-old-'));
  const file = path.join(dir, 'identity.json');
  // Build the "existing" organisation through the old shape: sign up, then strip the new field as an
  // older build would have stored it, and restart from that file.
  await withApp(async (call) => {
    const s = await call('POST', '/api/v1/auth/signup', { email: 'old.admin@fictional-old.test', password: 'Fictional-pass-4', tenant_name: 'Fictional Older Insurer' });
    assert.equal(s.status, 201);
    const handler = await call('POST', '/api/v1/auth/users', { email: 'old.handler@fictional-old.test', password: 'Fictional-pass-5', role: 'claims_manager' }, s.body.access_token);
    assert.equal(handler.status, 201);
    await approveBySecondAdmin(call, s.body.access_token, 'fictional-old.test', handler.body.user);
  }, file);
  const snap = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const u of snap.users) delete u.extra_roles;
  snap.audit = snap.audit.map((a: { details?: Record<string, unknown> }) => { if (a.details) { delete a.details.extra_roles; delete a.details.extra_roles_reason; } return a; });
  fs.writeFileSync(file, JSON.stringify(snap));
  const before = JSON.stringify(snap.users);
  const { rehydrateIdentity } = await import('./identity');

  await withApp(async (call) => {
    rehydrateIdentity(file);
    const login = await call('POST', '/api/v1/auth/login', { email: 'old.admin@fictional-old.test', password: 'Fictional-pass-4' });
    assert.equal(login.status, 200);
    assert.equal(login.body.user.role, 'insurer_admin');
    assert.equal('extra_roles' in login.body.user, false, 'existing admin: no extra role');
    assert.deepEqual(Object.keys(login.body.user), ['user_id', 'tenant_id', 'email', 'role', 'mfa_enabled', 'status', 'created_at'], 'same public shape as before');
    assert.equal(verifyToken(login.body.access_token, process.env.NAHASHIELD_AUTH_SECRET!)?.extra_roles, undefined);
    // Same behaviour as before for an existing admin: routing stays refused for the admin role.
    const ov = await call('GET', '/api/v1/claim-routing/overview', undefined, login.body.access_token);
    assert.equal(ov.status, 403);
    // The existing claims manager keeps exactly its access.
    const h = await call('POST', '/api/v1/auth/login', { email: 'old.handler@fictional-old.test', password: 'Fictional-pass-5' });
    assert.equal(h.status, 200); assert.equal('extra_roles' in h.body.user, false);
    assert.equal((await call('GET', '/api/v1/claim-routing/overview', undefined, h.body.access_token)).status, 200);
    // Signing in (which writes sessions and audit) never rewrites an existing user record.
    await call('GET', '/api/v1/auth/users', undefined, login.body.access_token);
    assert.equal(JSON.stringify(JSON.parse(fs.readFileSync(file, 'utf8')).users), before, 'existing user rows byte-identical');
  }, file);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a second insurer_admin added later does NOT get the claims role; a role change ends the creator\'s extra role', async () => {
  await withApp(async (call, books) => {
    const s = await call('POST', '/api/v1/auth/signup', { email: 'creator@fictional-c.test', password: 'Fictional-pass-6', tenant_name: 'Fictional Mutual C' });
    books.set(s.body.tenant.tenant_id, fictionalBook('C', 2));
    const made = await call('POST', '/api/v1/auth/users', { email: 'it.admin@fictional-c.test', password: 'Fictional-pass-7', role: 'insurer_admin' }, s.body.access_token);
    assert.equal(made.status, 201);
    assert.equal('extra_roles' in made.body.user, false, 'invited admin: admin only');
    // The view-only grant is not a role: nobody can be created with it or assigned it.
    assert.equal((await call('POST', '/api/v1/auth/users', { email: 'viewer@fictional-c.test', password: 'Fictional-pass-11', role: 'routing_viewer' }, s.body.access_token)).status, 400);
    assert.equal((await call('POST', `/api/v1/auth/users/${made.body.user.user_id}/role`, { role: 'routing_viewer' }, s.body.access_token)).status, 400);
    const it = await call('POST', '/api/v1/auth/login', { email: 'it.admin@fictional-c.test', password: 'Fictional-pass-7' });
    assert.equal(it.status, 200);
    assert.equal('extra_roles' in it.body.user, false);
    const ov = await call('GET', '/api/v1/claim-routing/overview', undefined, it.body.access_token);
    assert.equal(ov.status, 403, 'a pure IT/admin login still cannot see routes');
    assert.match(JSON.stringify(ov.body), NOT_FOR_ROLE);
    assert.equal((await call('GET', '/api/v1/auth/users', undefined, it.body.access_token)).status, 200, 'and keeps admin abilities');

    // Assigning the creator a different role ends the extra role (narrowing only) and is audited.
    // finance is a payment role: it.admin asks, and a third admin (approved by the creator, since the
    // organisation already has two admins) approves. Nobody approves their own request.
    const creatorId = s.body.user.user_id as string;
    const third = await call('POST', '/api/v1/auth/users', { email: 'ops.admin@fictional-c.test', password: 'Fictional-pass-12', role: 'insurer_admin' }, it.body.access_token);
    assert.equal(third.status, 201); assert.equal(third.body.user.status, 'disabled', 'a third admin waits for approval');
    assert.equal((await call('POST', `/api/v1/auth/users/${third.body.user.user_id}/role/approve`, { request_id: third.body.user.pending_role.request_id }, it.body.access_token)).status, 409, 'not by the admin who asked');
    assert.equal((await call('POST', `/api/v1/auth/users/${third.body.user.user_id}/role/approve`, { request_id: third.body.user.pending_role.request_id }, s.body.access_token)).status, 200);
    const ops = await call('POST', '/api/v1/auth/login', { email: 'ops.admin@fictional-c.test', password: 'Fictional-pass-12' });
    assert.equal(ops.status, 200);
    const asked = await call('POST', `/api/v1/auth/users/${creatorId}/role`, { role: 'finance' }, it.body.access_token);
    assert.equal(asked.status, 202);
    const changed = await call('POST', `/api/v1/auth/users/${creatorId}/role/approve`, { request_id: asked.body.user.pending_role.request_id }, ops.body.access_token);
    assert.equal(changed.status, 200);
    assert.equal('extra_roles' in changed.body.user, false);
    assert.equal((await call('GET', '/api/v1/claim-routing/overview', undefined, s.body.access_token)).status, 401, 'old creator token revoked by the role change');
    const again = await call('POST', '/api/v1/auth/login', { email: 'creator@fictional-c.test', password: 'Fictional-pass-6' });
    assert.equal(again.body.user.role, 'finance'); assert.equal('extra_roles' in again.body.user, false);
    assert.match(JSON.stringify((await call('GET', '/api/v1/auth/audit', undefined, it.body.access_token)).body), /"extra_roles_removed":\["routing_viewer"\]/);
    // Re-assigning the admin role never brings the extra role back (two admins already: approval needed).
    const back1 = await call('POST', `/api/v1/auth/users/${creatorId}/role`, { role: 'insurer_admin' }, it.body.access_token);
    assert.equal(back1.status, 202);
    assert.equal((await call('POST', `/api/v1/auth/users/${creatorId}/role/approve`, { request_id: back1.body.user.pending_role.request_id }, ops.body.access_token)).status, 200);
    const back = await call('POST', '/api/v1/auth/login', { email: 'creator@fictional-c.test', password: 'Fictional-pass-6' });
    assert.equal(back.body.user.role, 'insurer_admin'); assert.equal('extra_roles' in back.body.user, false);
  });
});

test('tokens: only allowed extra roles survive; a forged or widened extra role is never honoured', () => {
  const secret = process.env.NAHASHIELD_AUTH_SECRET!;
  const base = { user_id: 'usr_x', email: 'x@fictional.test', role: 'insurer_admin' as const, tenant_id: 'ten_x' };
  assert.deepEqual(verifyToken(signToken({ ...base, extra_roles: ['routing_viewer'] }, secret), secret)?.extra_roles, ['routing_viewer']);
  // Even a correctly signed token cannot carry a real role (or anything else) as an extra grant.
  assert.equal(verifyToken(signToken({ ...base, extra_roles: ['claims_manager' as never, 'executive' as never, 'nahalabs_support' as never] }, secret), secret)?.extra_roles, undefined);
  // Editing the payload breaks the signature.
  const t = signToken(base, secret).split('.');
  const body = JSON.parse(Buffer.from(t[1], 'base64url').toString()); body.xr = ['routing_viewer'];
  assert.equal(verifyToken([t[0], Buffer.from(JSON.stringify(body)).toString('base64url'), t[2]].join('.'), secret), null);
  assert.deepEqual(cleanExtraRoles(['routing_viewer', 'routing_viewer', 'claims_manager', 'insurer_admin', 7]), ['routing_viewer']);
  assert.deepEqual([...CREATOR_EXTRA_ROLES], ['routing_viewer']);
  assert.equal(accessWithExtras('insurer_admin', [], 'view_claim_indicators'), 'no', 'admin alone: unchanged');
  assert.equal(accessWithExtras('insurer_admin', ['routing_viewer'], 'view_claim_indicators'), 'yes', 'creator can read routes');
  assert.equal(accessWithExtras('insurer_admin', ['routing_viewer'], 'manage_users'), 'yes', 'admin abilities kept');
  // Viewing only: the grant adds exactly one capability. Every other capability is what insurer_admin alone has.
  assert.deepEqual(EXTRA_ROLE_ACCESS, { routing_viewer: { view_claim_indicators: 'yes' } });
  const widened = (Object.keys(RBAC_MATRIX) as Capability[]).filter((c) => accessWithExtras('insurer_admin', ['routing_viewer'], c) !== accessWithExtras('insurer_admin', [], c));
  assert.deepEqual(widened, ['view_claim_indicators']);
  for (const c of ['record_payment_status', 'red_review_clear', 'red_review_act', 'amber_review_act', 'hold_claim', 'approve_hold', 'reduce_claim', 'decline_claim', 'create_recovery_case', 'upload_claim_document', 'view_evidence', 'manage_model_thresholds'] as Capability[]) {
    assert.equal(accessWithExtras('insurer_admin', ['routing_viewer'], c), accessWithExtras('insurer_admin', [], c), c);
  }
});

test('viewing only: the creator sees every route and its why, but cannot decide, clear, record a payment or change a rule', async () => {
  await withApp(async (call, books) => {
    const s = await call('POST', '/api/v1/auth/signup', { email: 'creator@fictional-v.test', password: 'Fictional-pass-10', tenant_name: 'Fictional Mutual V' });
    assert.equal(s.status, 201);
    const token = s.body.access_token as string;
    books.set(s.body.tenant.tenant_id, fictionalBook('V', SYNTHETIC_CLAIMS_PREVIEW.length));
    await call('GET', '/api/v1/claim-routing/overview', undefined, token);
    await assessmentPassesIdle();
    const ov = await call('GET', '/api/v1/claim-routing/overview', undefined, token);
    assert.equal(ov.status, 200);
    assert.ok(ov.body.claims.length >= SYNTHETIC_CLAIMS_PREVIEW.length, 'every row, with its route');
    assert.ok(ov.body.claims.every((c: { line: string }) => c.line && !NOT_FOR_ROLE.test(c.line)));
    assert.deepEqual(ov.body.permissions, { red_clear: false, red_act: false, amber_act: false, record_payment: false, change_rules: false });
    const ref = ov.body.claims[0].claim_ref as string;
    const one = await call('GET', `/api/v1/claim-routing/claims/${encodeURIComponent(ref)}`, undefined, token);
    assert.equal(one.status, 200, 'the why behind a route is readable');
    assert.doesNotMatch(JSON.stringify(one.body.openui), /red_disposition|amber_action/, 'no decision buttons offered');

    // Every routing action is refused (403), nothing changes, and the attempt is recorded.
    const refused = /cannot .*Nothing was changed/;
    const pay = await call('POST', `/api/v1/claim-routing/claims/${encodeURIComponent(ref)}/payment-recorded`, { payment_ref: 'PAY-V-1', amount_paid_cents: 100, paid_at: '2026-12-19T09:00:00.000Z' }, token);
    assert.equal(pay.status, 403); assert.match(JSON.stringify(pay.body), refused);
    const reviews = ov.body.reviews as Array<{ review_id: string; kind: string }>;
    assert.ok(reviews.some((x) => x.kind === 'red_pre_payout'), 'a red review to try clearing');
    assert.ok(reviews.some((x) => x.kind === 'amber_post_payment'), 'an amber review to try acting on');
    for (const rv of reviews) {
      const path = rv.kind === 'red_pre_payout' ? 'disposition' : 'action';
      const action = rv.kind === 'red_pre_payout' ? 'clear_for_normal_processing' : 'close_no_issue';
      const r = await call('POST', `/api/v1/claim-routing/reviews/${rv.review_id}/${path}`, { action, reason: 'Trying as the view-only creator.' }, token);
      assert.ok(r.status === 403 || (r.status === 400 && rv.kind !== 'red_pre_payout'), `${rv.kind}: ${r.status} ${JSON.stringify(r.body)}`);
      if (r.status === 400) {
        // An unknown amber action name is rejected before the permission check; try each real one.
        const names = String(r.body.error?.message ?? '').replace(/^action must be one of: /, '').replace(/\.$/, '').split(', ').filter(Boolean);
        assert.ok(names.length > 0);
        for (const n of names) assert.equal((await call('POST', `/api/v1/claim-routing/reviews/${rv.review_id}/action`, { action: n, reason: 'Trying as the view-only creator.' }, token)).status, 403, n);
      }
    }
    const cat = await call('GET', '/api/v1/claim-routing/catalogue', undefined, token);
    assert.equal(cat.status, 200, 'the rule catalogue is readable');
    assert.equal(cat.body.can_change, false);
    const ruleId = (cat.body.catalogue.rules as Array<{ rule_id: string }>)[0].rule_id;
    assert.equal((await call('POST', `/api/v1/claim-routing/catalogue/rules/${ruleId}`, { enabled: false, reason: 'Trying as the view-only creator.' }, token)).status, 403);

    // Nothing changed: same reviews in the same state; same payment records.
    const after = await call('GET', '/api/v1/claim-routing/overview', undefined, token);
    assert.deepEqual(after.body.reviews.map((x: { review_id: string; status: string }) => [x.review_id, x.status]), reviews.map((x: any) => [x.review_id, (x as { status: string }).status]));
    const payState = (o: { claims: Array<{ claim_ref: string; payment_status: string }> }) => o.claims.map((c) => [c.claim_ref, c.payment_status]);
    assert.deepEqual(payState(after.body), payState(ov.body), 'no payment recorded');
    // The refusals are on the routing audit (insurer_admin can read it).
    const audit = await call('GET', '/api/v1/claim-routing/audit', undefined, token);
    assert.equal(audit.status, 200);
    assert.match(JSON.stringify(audit.body), /security\.routing_action_denied/);
  }, undefined, { scenarios: true });
});

test('the Assistant (and every other door behind the session check) still lets in accounts WITHOUT extra roles; a tampered creator token is refused', async () => {
  // PR #103 review: the session check now compares the token's extra roles with the stored account.
  // An account with no extra role, a sample visitor and a static roster token must still get through;
  // only a token whose extra roles differ from the stored account is refused.
  resetIdentityStore(); resetClaimRouting(); disableClaimRoutingPersistence();
  initIdentityPersistence(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ct-creator-assist-')), 'identity.json'));
  const secret = process.env.NAHASHIELD_AUTH_SECRET!;
  let loginOn = false;
  const a = express();
  a.use(express.json());
  a.use(attachSignedInScope({ NAHASHIELD_AUTH_SECRET: secret }));
  a.use('/api/v1/auth', identityRoutes());
  a.use(enforceIdentitySession());
  // The real Assistant gateway: its sign-in gate is the one the register-check decisions go through.
  a.use('/api/assistant', assistantGateway({
    env: { CLAIMTRACE_DATA_MODE: 'synthetic' }, loginOn: () => loginOn,
    dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ct-creator-assist-ledger-')),
    caseContext: () => { throw new Error('not used'); },
    actor: (req) => ({ role: 'head_of_forensics', userId: authUserOf(req)?.user.user_id ?? 'visitor', displayName: 'Synthetic reviewer' }),
  }));
  const srv = a.listen(0); await new Promise((r) => srv.once('listening', r));
  const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  const call = async (method: string, p: string, body?: unknown, token?: string) => {
    const res = await fetch(base + p, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, body: await res.json().catch(() => ({})) as any };
  };
  try {
    // Sign-in off (the e2e sample server): a visitor with no token reaches the Assistant.
    assert.equal((await call('GET', '/api/assistant/status')).status, 200, 'signed-out sample visitor');
    loginOn = true;
    assert.equal((await call('GET', '/api/assistant/status')).status, 401, 'sign-in on: no token, no Assistant (unchanged)');

    const s = await call('POST', '/api/v1/auth/signup', { email: 'creator@fictional-d.test', password: 'Fictional-pass-8', tenant_name: 'Fictional Mutual D' });
    assert.equal(s.status, 201);
    const made = await call('POST', '/api/v1/auth/users', { email: 'reviewer@fictional-d.test', password: 'Fictional-pass-9', role: 'finance' }, s.body.access_token);
    assert.equal(made.status, 201);
    await approveBySecondAdmin(call, s.body.access_token, 'fictional-d.test', made.body.user);
    const invited = await call('POST', '/api/v1/auth/login', { email: 'reviewer@fictional-d.test', password: 'Fictional-pass-9' });
    assert.equal(verifyToken(invited.body.access_token, secret)?.extra_roles, undefined, 'invited account: no extra role in its token');

    assert.equal((await call('GET', '/api/assistant/status', undefined, s.body.access_token)).status, 200, 'creator (with its extra role)');
    assert.equal((await call('GET', '/api/assistant/status', undefined, invited.body.access_token)).status, 200, 'account WITHOUT extra roles');
    // A renewed session keeps working for both.
    const renewed = await call('POST', '/api/v1/auth/refresh', { refresh_token: invited.body.refresh_token });
    assert.equal(renewed.status, 200);
    assert.equal((await call('GET', '/api/assistant/status', undefined, renewed.body.access_token)).status, 200, 'renewed session without extra roles');
    // A static roster token (an account provisioned outside this store, no session id) is unaffected.
    const roster = signToken({ user_id: 'usr_static_roster', email: 'roster@fictional.test', role: 'finance', tenant_id: 'ten_roster' }, secret);
    assert.equal((await call('GET', '/api/assistant/status', undefined, roster)).status, 200, 'static roster token');

    // Never weakened: a validly signed token whose extra roles differ from the stored account is refused.
    const creator = verifyToken(s.body.access_token, secret)!;
    const stripped = signToken({ ...creator, extra_roles: undefined }, secret);
    assert.equal((await call('GET', '/api/assistant/status', undefined, stripped)).status, 401, 'creator token with its extra role removed');
    const mine = verifyToken(invited.body.access_token, secret)!;
    const widened = signToken({ ...mine, extra_roles: ['routing_viewer'] }, secret);
    assert.equal((await call('GET', '/api/assistant/status', undefined, widened)).status, 401, 'invited token given an extra role it never had');
  } finally { srv.close(); disableIdentityPersistence(); resetIdentityStore(); resetClaimRouting(); }
});

test('PostgreSQL: the extra role survives a restart; rows from before the migration load with none', async () => {
  const db = await pgliteDb();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-creator-pg-'));
  try {
    // An older database: the identity tables exist without the new column, with one existing admin.
    await db.exec(fs.readFileSync(path.resolve(process.cwd(), 'db/migrations/004_identity_workspaces.sql'), 'utf8'));
    await db.exec(`SELECT set_config('app.identity_scope', 'service', false);
      INSERT INTO identity_tenants VALUES ('ten_old', 'Fictional Older Insurer', now());
      INSERT INTO identity_users VALUES ('usr_old', 'ten_old', 'old@fictional-pg.test', 'scrypt:16384:aa:bb', 'insurer_admin', '{"enabled":false}', 'active', now());`);
    await migrateCoreDb(db); // adds the column; the old row reads as no extra role
    const loaded = await new IdentityRepo(db).load();
    const old = loaded.users.find((u) => u.user_id === 'usr_old')!;
    assert.equal(old.role, 'insurer_admin');
    assert.equal('extra_roles' in old, false, 'existing row: no extra role, nothing backfilled');
    await migrateCoreDb(db); // safe to run again on every start

    resetIdentityStore(); await initIdentityDb(db, path.join(dir, 'identity.json'));
    let creator = '';
    await withPgApp(async (call) => {
      const s = await call('POST', '/signup', { email: 'creator@fictional-pg.test', password: 'Fictional-pass-8', tenant_name: 'Fictional PG Mutual' });
      assert.equal(s.status, 201, JSON.stringify(s.body)); creator = s.body.user.user_id;
    });
    await identityWritesSettled();
    resetIdentityStore(); await initIdentityDb(db, path.join(dir, 'identity.json'));
    await withPgApp(async (call) => {
      const login = await call('POST', '/login', { email: 'creator@fictional-pg.test', password: 'Fictional-pass-8' });
      assert.equal(login.status, 200);
      assert.equal(login.body.user.user_id, creator);
      assert.deepEqual(login.body.user.extra_roles, ['routing_viewer'], 'creator keeps the extra role after a restart');
    });
    const again = await new IdentityRepo(db).load();
    assert.equal('extra_roles' in again.users.find((u) => u.user_id === 'usr_old')!, false, 'existing row still untouched');
  } finally { disableIdentityDb(); resetIdentityStore(); await db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

async function withPgApp(fn: (call: Call) => Promise<void>) {
  const a = express(); a.use(express.json()); a.use(identityRoutes());
  const srv = a.listen(0); await new Promise((r) => srv.once('listening', r));
  const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  const call: Call = async (method, p, body, token) => {
    const res = await fetch(base + p, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, body: await res.json().catch(() => ({})) };
  };
  try { await fn(call); } finally { srv.close(); }
}
