import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { observabilityRoutes, resetObservabilityStore, maskPii, logServerError } from './observabilityApi';

let base = '';
async function withServer(fn: () => Promise<void>) {
  resetObservabilityStore();
  const a = express();
  a.use(express.json({ limit: '4mb' }));
  a.use('/v1', observabilityRoutes());
  const srv = a.listen(0);
  await new Promise((r) => srv.once('listening', r));
  base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  try { await fn(); } finally { srv.close(); }
}
let k = 0;
async function call(method: string, p: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(`${base}${p}`, { method, headers: { 'content-type': 'application/json', 'idempotency-key': `ob-${++k}`, ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
}
const ADMIN = { 'x-nahashield-demo-role': 'insurer_admin' };
const PNG_1PX = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

test('error logging: client report masks PII, admin lists and resolves, other roles denied', () => withServer(async () => {
  const r = await call('POST', '/v1/errors', { message: 'Screen froze for policyholder 9001015009087 on call +27821234567', route: '/claims' });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const list = await call('GET', '/v1/errors', undefined, ADMIN);
  assert.equal(list.status, 200);
  assert.equal(list.body.items.length, 1);
  const saved = list.body.items[0];
  assert.ok(!saved.message.includes('9001015009087'), 'SA ID masked');
  assert.ok(!saved.message.includes('+27821234567'), 'phone masked');
  assert.ok(saved.message.includes('[SA ID]') && saved.message.includes('[phone]'));
  assert.equal(saved.stack_hash, null);
  // server-side capture hashes stacks, never stores them
  const se = logServerError('ten_demo', 'boom', '/v1/x', 'Error: boom\n at foo');
  assert.match(se.stack_hash ?? '', /^[a-f0-9]{64}$/);
  // non-admin cannot list or resolve
  assert.equal((await call('GET', '/v1/errors')).status, 403);
  assert.equal((await call('POST', `/v1/errors/${saved.error_id}/resolution`, { status: 'resolved', note: 'Fixed.' })).status, 403);
  const resolved = await call('POST', `/v1/errors/${saved.error_id}/resolution`, { status: 'resolved', note: 'Fixed in the next build.' }, ADMIN);
  assert.equal(resolved.body.status, 'resolved');
  // tenant isolation
  const other = await call('GET', '/v1/errors', undefined, { ...ADMIN, 'x-tenant-id': 'ten_other' });
  assert.equal(other.body.items.length, 0);
}));

test('analytics: allowlisted events only, PII rejected, admin summary aggregates with daily-hashed sessions', () => withServer(async () => {
  assert.equal((await call('POST', '/v1/analytics/events', { event: 'free_text_anything', session_id: 's1' })).status, 400);
  assert.equal((await call('POST', '/v1/analytics/events', { event: 'screen_view', props: { claim_id: 'clm_1' }, session_id: 's1' })).status, 400);
  assert.equal((await call('POST', '/v1/analytics/events', { event: 'screen_view', props: { screen: '9001015009087' }, session_id: 's1' })).status, 422);
  const ok = await call('POST', '/v1/analytics/events', { event: 'screen_view', props: { screen: '/claims' }, session_id: 'browser-random-1' });
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  await call('POST', '/v1/analytics/events', { event: 'decision_proposed', props: { result: 'proposal_created' }, session_id: 'browser-random-2' });
  assert.equal((await call('GET', '/v1/analytics/summary')).status, 403);
  const sum = await call('GET', '/v1/analytics/summary', undefined, ADMIN);
  assert.equal(sum.status, 200);
  assert.equal(sum.body.totals.events, 2);
  assert.equal(sum.body.days[0].unique_sessions, 2);
  assert.ok(sum.body.privacy.includes('Allowlisted'));
  const other = await call('GET', '/v1/analytics/summary', undefined, { ...ADMIN, 'x-tenant-id': 'ten_other' });
  assert.equal(other.body.totals.events, 0);
}));

test('bug reports: validation, screenshot hashing with evidence class, masking, admin triage, own-vs-admin listing', () => withServer(async () => {
  assert.equal((await call('POST', '/v1/bug-reports', { summary: 'x', steps: 'y', severity: 'critical' })).status, 400);
  const png = PNG_1PX.toString('base64');
  const r = await call('POST', '/v1/bug-reports', {
    summary: 'Save button does nothing', steps: '1. Open a claim\n2. Click Save\n3. Nothing happens', severity: 'blocking',
    route: '/claims', screenshot_base64: png,
  }, { 'x-nahashield-demo-user': 'usr_reporter' });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.screenshot.evidence_class, 'user_report');
  assert.match(r.body.screenshot.sha256, /^[a-f0-9]{64}$/);
  assert.equal(r.body.status, 'open');
  // bad screenshot type rejected
  assert.equal((await call('POST', '/v1/bug-reports', { summary: 'a', steps: 'b', severity: 'cosmetic', screenshot_base64: Buffer.from('plain text').toString('base64') })).status, 400);
  // reporter sees own; admin sees all
  const mine = await call('GET', '/v1/bug-reports', undefined, { 'x-nahashield-demo-user': 'usr_reporter' });
  assert.equal(mine.body.items.length, 1);
  assert.equal(mine.body.admin_view, false);
  const all = await call('GET', '/v1/bug-reports', undefined, ADMIN);
  assert.equal(all.body.admin_view, true);
  const tri = await call('POST', `/v1/bug-reports/${r.body.report_id}/resolution`, { status: 'triaged', note: 'Reproduced; fix scheduled.' }, ADMIN);
  assert.equal(tri.body.status, 'triaged');
  // tenant isolation
  const other = await call('GET', '/v1/bug-reports', undefined, { ...ADMIN, 'x-tenant-id': 'ten_other' });
  assert.equal(other.body.items.length, 0);
}));

test('maskPii masks SA IDs, phones, emails, long numbers', () => {
  const out = maskPii('id 9001015009087 tel 0821234567 mail a@b.co.za acct 12345678901');
  assert.equal(out, 'id [SA ID] tel [phone] mail [email] acct [number]');
});
