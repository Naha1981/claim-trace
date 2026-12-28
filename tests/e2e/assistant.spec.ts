import { test, expect, type Page } from '@playwright/test';

import { openSampleWorkspace } from './helpers';
test.beforeEach(async ({ page }) => { await openSampleWorkspace(page); });

// AI workforce landing (Step 10, D8). SYNTHETIC DATA, no real people.
// The landing is one calm surface: in this signed-out sample workspace it is the Demo Preview
// (four clickable cards revealing sample drafts, badged). The retired panel's chat box, task
// buttons and decide cards are gone from the landing until the redesign; their server behaviours
// (ask → draft proposal → approve; register evidence; group room; bot stop switches) are covered
// below at API level, plus the Admin UI areas that remain. Nothing is ever sent: approvals only
// record a decision, and server-side egress is guarded by tests/ci-gates/assistant-boundaries.spec.ts.
const REGISTER = 'https://isystems.hpcsa.co.za/iregister/';
const PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/58BAwAI/AL+p9ah2QAAAABJRU5ErkJggg==';

async function openLanding(page: Page) {
  await page.goto('/ai-agents', { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('v2-ai-workforce')).toBeVisible({ timeout: 30_000 });
}

test('the landing is the one calm demo surface: clickable cards, badged drafts, no panel, no Full tools', async ({ page }) => {
  await openLanding(page);
  await expect(page.getByText('Advisory only · Simulated preview · Human approves every step').first()).toBeVisible();
  await expect(page.getByTestId('assistant-panel')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: /^Needs your OK/ })).toHaveCount(0);
  await expect(page.getByTestId('assistant-tasks')).toHaveCount(0);
  await expect(page.getByRole('form', { name: 'Ask about a case' })).toHaveCount(0);
  await expect(page.getByText('Full tools', { exact: true })).toHaveCount(0);
  await expect(page.getByTestId('assistant-error')).toHaveCount(0);
  for (const id of ['v2-ai-waiting', 'v2-ai-approved', 'v2-ai-refused', 'v2-ai-runs']) {
    await expect(page.getByTestId(id)).toBeVisible();
  }
  await page.getByTestId('v2-ai-waiting').click();
  await expect(page.getByTestId('v2-ai-reveal')).toBeVisible();
  await page.getByTestId('v2-ai-runs').click();
  await expect(page.getByTestId('v2-ai-reveal')).toBeVisible();
  await page.getByTestId('assistant-admin').click();
  await expect(page).toHaveURL(/\/ai-agents\/team$/);
  await page.getByTestId('ao-back-assistant').click();
  await expect(page).toHaveURL(/\/ai-agents$/);
  await expect(page.getByTestId('v2-ai-workforce')).toBeVisible();
});

test('Draft a letter: ask creates a waiting draft, approval records it, and nothing is sent', async ({ page }) => {
  await openLanding(page);
  const asked = await page.request.post('/api/assistant/ask', { headers: { origin: new URL(page.url()).origin }, data: { case_id: 'SYN-CLM-001', task: 'draft_letter' } });
  expect(asked.status()).toBe(200);
  const askedBody = await asked.json();
  expect((askedBody.answers as Array<{ reply: string }>).map((a) => a.reply).join(' ')).toContain('draft(s) ready to review');
  const cards = (await (await page.request.get('/api/assistant/proposals')).json()).proposals as Array<{ proposal_id: string; kind: string; title: string; summary?: string; status: string }>;
  const card = cards.find((c) => c.kind === 'send' && `${c.title} ${c.summary ?? ''}`.includes('Ask the parlour for its invoice') && c.status === 'awaiting_approval')!;
  expect(card, 'waiting draft card exists').toBeTruthy();
  const decided = await page.evaluate(async (id: string) => {
    const r = await fetch(`/api/assistant/proposals/${id}/decision`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ decision: 'approve' }) });
    return { status: r.status, note: (await r.json()).note as string };
  }, card.proposal_id);
  expect(decided.status).toBe(200);
  expect(decided.note).toContain('Nothing was sent or changed automatically');
});

test('Verify a doctor: ask creates the register card with the official link; Found with a screenshot is recorded', async ({ page }) => {
  await page.goto('/ai-agents', { waitUntil: 'domcontentloaded' });
  const asked = await page.request.post('/api/assistant/ask', { headers: { origin: new URL(page.url()).origin }, data: { case_id: 'SYN-CLM-001', task: 'verify_professional' } });
  expect(asked.status()).toBe(200);
  const cards = (await (await page.request.get('/api/assistant/proposals')).json()).proposals as Array<{ proposal_id: string; kind: string; case_id: string; register?: string; status: string; link?: { url: string; label: string } | null }>;
  const card = cards.find((c) => c.kind === 'verify' && c.register === 'hpcsa' && c.case_id === 'SYN-CLM-001' && c.status === 'awaiting_approval')!;
  expect(card, 'waiting HPCSA card exists').toBeTruthy();
  expect(card.link?.url).toBe(REGISTER);
  const opened = await page.evaluate(async (id: string) => (await fetch(`/api/assistant/proposals/${id}/opened`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status, card.proposal_id);
  expect(opened).toBe(200);
  const decided = await page.evaluate(async ([id, png]: readonly [string, string]) => {
    const r = await fetch(`/api/assistant/proposals/${id}/decision`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ decision: 'found', page_url: 'https://isystems.hpcsa.co.za/iregister/results?q=Sample', screenshot: png }) });
    return { status: r.status, note: (await r.json()).note as string };
  }, [card.proposal_id, `data:image/png;base64,${PNG_B64}`] as const);
  expect(decided.status).toBe(200);
  expect(decided.note).toBe('Your check result is recorded.');
});

test('group room: one question, every bot answers by name', async ({ page }) => {
  await page.goto('/ai-agents', { waitUntil: 'domcontentloaded' });
  const asked = await page.request.post('/api/assistant/ask', { headers: { origin: new URL(page.url()).origin }, data: { case_id: 'SYN-CLM-001', task: 'ask', question: 'What should a human reviewer check first?', room: true } });
  expect(asked.status()).toBe(200);
  const body = await asked.json();
  const answers = body.answers as Array<{ bot: { name: string }; reply: string }>;
  expect(answers).toHaveLength(6);
  for (const name of ['Claims SLA & Completeness', 'Document Evidence', 'Entity & Geospatial', 'Network, Timeline & Payout Pattern', 'Tool & Integration Auditor', 'ClaimTrace Assistant']) {
    expect(answers.some((a) => a.bot.name === name), name).toBe(true);
  }
  await expect(page.getByTestId('v2-ai-tools')).toBeVisible();
  await expect(page.getByTestId('v2-ai-open-room')).toBeVisible();
  await expect(page.getByTestId('v2-ai-open-bots')).toBeVisible();
});

// Phase D: the bot builder with review, per-bot chats and the stop switches. The second person
// (Compliance) acts through the same sign-in path with the sample desk switcher.
test('build a bot from a template: draft, a different person publishes, then it answers through the API', async ({ page }) => {
  const name = `Parlour helper ${Date.now() % 100000}`;
  await page.goto('/ai-agents/assistant-bots', { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('assistant-bots')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('ab-table')).toContainText('Document Evidence');
  await page.getByTestId('ab-new').click();
  await page.getByTestId('ab-template').selectOption('funeral-parlour-pattern');
  await page.getByTestId('ab-name').fill(name);
  await page.getByTestId('ab-save').click();
  const row = page.locator('[data-testid^="ab-row-bot-"]').filter({ hasText: name });
  await expect(row).toContainText('Draft');
  await row.getByTestId('ab-submit').click();
  const waiting = page.getByTestId('ab-review-item').filter({ hasText: name });
  await expect(waiting.getByTestId('ab-four-eyes')).toHaveText('Another person must review this.');
  await expect(waiting.getByTestId('ab-publish')).toHaveCount(0);
  const list = await (await page.request.get('/api/assistant/bots')).json();
  const bot = list.bots.find((b: { name: string }) => b.name === name);
  expect(bot.status).toBe('in_review');
  const publish = await page.request.post('/api/assistant/bots/action', { headers: { origin: new URL(page.url()).origin, 'x-nahashield-role': 'compliance_dpo' }, data: { action: 'publish', bot_id: bot.id } });
  expect(publish.status()).toBe(200);
  await page.reload();
  await expect(page.locator(`[data-testid="ab-row-${bot.id}"]`)).toContainText('Published');
  // Per-bot chat now lives behind the redesign (D8): the published bot answers through the API,
  // and the landing carries no chat box or bot picker.
  await page.goto('/ai-agents', { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('assistant-bot')).toHaveCount(0);
  const asked = await page.request.post('/api/assistant/ask', { headers: { origin: new URL(page.url()).origin }, data: { case_id: 'SYN-CLM-001', task: 'check_claim', bot_id: bot.id } });
  expect(asked.status()).toBe(200);
  const answers = (await asked.json()).answers as Array<{ reply: string }>;
  expect(answers.map((a) => a.reply).join(' ')).toMatch(/SYN-CLM/);
});

test('stop all bots: one button, every bot refuses through the API; the landing stays calm; start again', async ({ page }) => {
  await page.goto('/ai-agents/assistant-bots', { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('assistant-bots')).toBeVisible({ timeout: 30_000 });
  try {
    await page.getByTestId('ab-stop-all').click();
    await expect(page.getByTestId('ab-all-stopped')).toHaveText('All bots are stopped.');
    const ask = await page.request.post('/api/assistant/ask', { headers: { origin: new URL(page.url()).origin }, data: { case_id: 'SYN-CLM-001', task: 'check_claim' } });
    expect(ask.status()).toBe(423);
    await openLanding(page);
    await expect(page.getByText('Advisory only · Simulated preview · Human approves every step').first()).toBeVisible();
    await expect(page.getByTestId('assistant-unavailable')).toHaveCount(0);
    await expect(page.getByTestId('assistant-error')).toHaveCount(0);
    await page.goto('/ai-agents/assistant-bots', { waitUntil: 'domcontentloaded' });
    await page.getByTestId('ab-start-all').click();
    await expect(page.getByTestId('ab-stop-all')).toBeVisible();
  } finally {
    await page.request.post('/api/assistant/bots/action', { headers: { origin: new URL(page.url()).origin }, data: { action: 'start_all' } });
  }
  expect((await page.request.post('/api/assistant/ask', { headers: { origin: new URL(page.url()).origin }, data: { case_id: 'SYN-CLM-001', task: 'check_claim' } })).status()).toBe(200);
});
