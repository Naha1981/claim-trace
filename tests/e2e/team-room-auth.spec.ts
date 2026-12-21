import { test, expect, type APIRequestContext, type Page } from '@playwright/test';

import { openSampleWorkspace } from './helpers';
test.beforeEach(async ({ page }) => { await openSampleWorkspace(page); });

// The team room and "Ask one agent" must send the signed-in token, and a failure must show its real
// reason, never "Sample reply, no model run". Runs against the sign-in-on server (port 3101 locally,
// or CT_SIGNIN_URL). Fictional organisation and data only.
const BASE = process.env.CT_SIGNIN_URL || process.env.CT_URL || 'http://127.0.0.1:3101';
test.use({ baseURL: BASE });

async function signedIn(page: Page, request: APIRequestContext) {
  const email = `room-${Date.now()}-${Math.floor(Math.random() * 1e6)}@qa.claimtrace.test`;
  const r = await request.post(`${BASE}/api/v1/auth/signup`, { headers: { origin: BASE }, data: { email, password: 'SampleQa#2026x', tenant_name: 'QA Insurer (synthetic)' } });
  expect(r.status(), await r.text()).toBe(201);
  const b = await r.json();
  const session = { token: b.access_token, userId: b.user.user_id, email, name: 'QA admin', role: b.user.role, expiresAt: Date.now() + b.expires_in * 1000 };
  await page.addInitScript((s) => { localStorage.setItem('nahashield-auth-session', JSON.stringify(s)); }, session);
  return b.access_token as string;
}
async function openRoom(page: Page) {
  await page.goto('/ai-chat', { waitUntil: 'domcontentloaded' });
  const room = page.getByRole('region', { name: 'Group room' });
  await expect(room.getByText('One question, several bots answer')).toBeVisible({ timeout: 30_000 });
  return room;
}

test('group room: every request carries the sign-in, and a 401 shows "signed out", never sample text', async ({ page, request }) => {
  const token = await signedIn(page, request);
  const seen: Array<{ url: string; auth: string | undefined }> = [];
  await page.route('**/api/insurance-team**', async (route) => {
    seen.push({ url: route.request().url(), auth: route.request().headers().authorization });
    if (route.request().method() === 'POST') return route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: 'Sign-in is required for this action.', login_on: true }) });
    return route.continue();
  });
  const room = await openRoom(page);
  await room.getByRole('checkbox').check();
  await room.getByLabel('Your fictional question to the room').fill('What should a reviewer check on this fictional claim?');
  await room.getByRole('button', { name: /Send to the room/ }).click();
  await expect(room.getByTestId('reply-error').first()).toBeVisible({ timeout: 30_000 });
  await expect(room).toContainText('You are signed out, so no AI draft was made');
  await expect(room).not.toContainText('Sample reply, no model run');
  const posts = seen.filter((s) => /\/chat(\/stream)?$/.test(s.url));
  expect(posts.length).toBeGreaterThan(0);
  for (const s of seen) expect(s.auth, s.url).toBe(`Bearer ${token}`);
});

test('ask one agent: the chat request carries the sign-in, and a 401 shows "signed out"', async ({ page, request }) => {
  const token = await signedIn(page, request);
  const auths: Array<string | undefined> = [];
  await page.route('**/api/insurance-team/chat', async (route) => {
    auths.push(route.request().headers().authorization);
    return route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: 'Sign-in is required for this action.' }) });
  });
  await page.goto('/ai-chat', { waitUntil: 'domcontentloaded' });
  await page.getByRole('tab', { name: 'Ask one agent' }).click({ timeout: 30_000 });
  const chat = page.locator('#agent-chat');
  await chat.getByRole('checkbox').check();
  await chat.getByRole('button', { name: 'Ask this agent' }).click();
  await expect(chat.getByRole('alert').filter({ hasText: 'You are signed out' })).toBeVisible({ timeout: 30_000 });
  await expect(chat).not.toContainText('Sample reply, no model run');
  expect(auths).toEqual([`Bearer ${token}`]);
});

test('no mocks: a signed-in room on a server with no AI connection shows the real reason and its code', async ({ page, request }) => {
  await signedIn(page, request);
  const room = await openRoom(page);
  await room.getByRole('checkbox').check();
  await room.getByLabel('Your fictional question to the room').fill('What should a reviewer check on this fictional claim?');
  await room.getByRole('button', { name: /Send to the room/ }).click();
  await expect(room.getByTestId('reply-error').first()).toBeVisible({ timeout: 45_000 });
  await expect(room).toContainText('No AI connection is set up');
  await expect(room).toContainText(/\(code [A-Z_]+\)/);
  await expect(room).not.toContainText('Sample reply, no model run');
  if (process.env.CT_SHOT_DIR) await room.screenshot({ path: `${process.env.CT_SHOT_DIR}/room-no-ai-connection.png` });
});
