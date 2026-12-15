// SYNTHETIC DATA, no real people. Activity analytics: counts per insurer from its own audit
// trail, admin roles only, signed in only, and never a claim reference, name or user id.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { activityAnalyticsRoutes, activitySummary } from './activityAnalytics';

const NOW = new Date('2026-12-14T12:00:00Z');
const day = (n: number) => new Date(NOW.getTime() - n * 86400000).toISOString();
const AUDIT = [
  { action: 'UPLOAD_STORED', actor_id: 'usr_syn_admin', created_at: day(1) },
  { action: 'UPLOAD_STORED_SAMPLE', actor_id: 'usr_syn_admin', created_at: day(2) },
  { action: 'HUMAN_DECISION_RECORDED', actor_id: 'usr_syn_manager', created_at: day(3) },
  { action: 'LOCAL_SDK_DRAFT_AUDIT', actor_id: 'usr_syn_manager', created_at: day(3) },
  { action: 'RBAC_DENIED_HUMAN_DECISION', actor_id: 'usr_syn_finance', created_at: day(4) },
  { action: 'POPIA_PDF_REPORT_EXPORTED', actor_id: 'usr_syn_admin', created_at: day(5) },
  { action: 'SEED_INITIALIZED', actor_id: 'system', created_at: day(5) },
  { action: 'UPLOAD_STORED', actor_id: 'usr_syn_old', created_at: day(40) },
  { action: 'EVIDENCE_APPENDED', actor_id: 'usr_syn_admin', created_at: 'not a date' },
];
const CLAIMS = [
  { claim_id: 'SYN-ACT-1', submitted_at: day(1) },
  { claim_id: 'SYN-ACT-2', submitted_at: day(20) },
  { claim_id: 'SYN-ACT-3', submitted_at: day(60) },
];

test('counts per activity group inside the window only; people active is a number', () => {
  const s = activitySummary(AUDIT, CLAIMS, NOW, 7);
  const c = Object.fromEntries(s.activity.map((a) => [a.id, a.count]));
  assert.deepEqual(c, { claims_uploaded: 2, human_decisions: 1, ai_drafts: 1, evidence: 0, exports: 1, access_refused: 1, other: 1 });
  assert.equal(s.total_actions, 7);
  assert.equal(s.people_active, 3, 'admin, manager, finance; the system account is not a person');
  assert.equal(s.claims_in_queue, 3);
  assert.equal(s.claims_added_in_window, 1);
  assert.equal(s.daily.reduce((n, d) => n + d.total, 0), 7);
  assert.equal(activitySummary(AUDIT, CLAIMS, NOW, 90).claims_added_in_window, 3);
});

test('the summary never carries a claim reference, a user id or a name', () => {
  const text = JSON.stringify(activitySummary(AUDIT, CLAIMS, NOW, 90));
  for (const secret of ['SYN-ACT-1', 'usr_syn_admin', 'usr_syn_manager', 'usr_syn_finance']) assert.equal(text.includes(secret), false, secret);
});

test('route: signed in, admin roles only, own organisation, fixed windows', async () => {
  const stores: Record<string, { audit_log: typeof AUDIT; claims_preview: typeof CLAIMS }> = {
    ten_a: { audit_log: AUDIT, claims_preview: CLAIMS },
    ten_b: { audit_log: [], claims_preview: [] },
  };
  let tenant = 'ten_a';
  const app = express();
  app.use((req, _res, next) => {
    const u = String(req.headers['x-test-user'] ?? '');
    if (u) { const [t, role, via] = u.split('|'); tenant = t; (req as unknown as { authUser: unknown }).authUser = { via: via || 'token', user: { tenant_id: t, role, user_id: `usr_${role}` } }; }
    next();
  });
  app.use('/a', activityAnalyticsRoutes({ snapshot: () => stores[tenant] as never, now: () => NOW }));
  const srv = app.listen(0);
  const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}/a/activity`;
  const get = async (q: string, user?: string) => { const r = await fetch(base + q, { headers: user ? { 'x-test-user': user } : {} }); return { status: r.status, body: await r.json() as any, cache: r.headers.get('cache-control') }; };
  try {
    assert.equal((await get('')).status, 401);
    assert.equal((await get('', 'ten_a|insurer_admin|access-code')).status, 401, 'a shared access code is not a person');
    assert.equal((await get('', 'ten_a|finance')).status, 403);
    assert.equal((await get('?days=365', 'ten_a|insurer_admin')).status, 400);
    const a = await get('?days=7', 'ten_a|insurer_admin');
    assert.equal(a.status, 200);
    assert.equal(a.cache, 'private, no-store');
    assert.equal(a.body.total_actions, 7);
    const b = await get('?days=7', 'ten_b|compliance');
    assert.equal(b.status, 200);
    assert.equal(b.body.total_actions, 0, 'insurer B sees only its own (empty) trail');
  } finally { srv.close(); }
});
