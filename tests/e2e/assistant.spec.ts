import { test, expect, type Page, type Request } from '@playwright/test';

// ClaimTrace Assistant screen (AI agents landing page). SYNTHETIC DATA, no real people.
// Nothing is sent: approvals only record a decision. The one outside page (the HPCSA register a
// PERSON opens in a new tab) is answered locally here, so the test never reaches the internet.
const REGISTER = 'https://isystems.hpcsa.co.za/iregister/';

async function openAssistant(page: Page) {
  await page.goto('/ai-agents', { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('assistant-panel')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('assistant-unavailable')).toHaveCount(0);
  await expect(page.getByTestId('assistant-software-independent')).toContainText('continue without AI');
  await expect(page.getByRole('button', { name: 'Scheduled tasks' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Browser & computer' })).toBeVisible();
  await expect(page.getByTestId('assistant-session-item')).toHaveCount(1);
  await page.getByTestId('assistant-new-chat').click();
  await expect(page.getByTestId('assistant-session-item')).toHaveCount(2);
}

test('the screen follows the sketch: Needs your OK, six task buttons, one ask box, Admin link', async ({ page }) => {
  await openAssistant(page);
  await expect(page.getByRole('heading', { level: 1, name: 'Assistant', exact: true })).toBeVisible();
  await expect(page.getByText('Sample data, fictional. Leads, not findings. A person decides.', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: /^Needs your OK \(\d+\)$/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Start a task', exact: true })).toBeVisible();
  const tasks = page.getByTestId('assistant-tasks').getByRole('button');
  await expect(tasks).toHaveText(['Check a claim', 'Find connections', 'Verify a doctor, lawyer or parlour', 'Review a document', 'Draft a letter', 'Explain a lead']);
  await expect(page.getByRole('form', { name: 'Ask about a case' })).toBeVisible();
  await expect(page.getByTestId('assistant-label')).toHaveText('SYNTHETIC DATA, no real people');
  await page.getByTestId('assistant-admin').click();
  await expect(page).toHaveURL(/\/ai-agents\/team$/);
  await expect(page.getByRole('heading', { level: 1, name: 'AI agents', exact: true })).toBeVisible();
  await page.getByTestId('ao-back-assistant').click();
  await expect(page).toHaveURL(/\/ai-agents$/);
});

test('Draft a letter to approval in 3 clicks, and nothing is sent', async ({ page }) => {
  const outside: string[] = [];
  page.on('request', (r: Request) => { const u = new URL(r.url()); if (/^https?:$/.test(u.protocol) && !['127.0.0.1', 'localhost'].includes(u.hostname)) outside.push(u.host); });
  await openAssistant(page);
  await page.getByTestId('assistant-task-draft_letter').click(); // 1
  await expect(page.getByTestId('assistant-answer').last()).toContainText('draft(s) ready to review');
  const card = page.getByTestId('assistant-proposal').filter({ hasText: 'Ask the parlour for its invoice' }).first();
  await expect(card).toContainText('Draft email');
  await card.getByRole('button', { name: 'Review draft' }).click(); // 2
  await expect(card.getByTestId('assistant-draft')).toContainText('invoice');
  await card.getByRole('button', { name: 'Approve', exact: true }).click(); // 3
  await expect(page.getByTestId('assistant-note')).toContainText('Nothing was sent or changed automatically');
  expect(outside).toEqual([]);
});

test('Verify a doctor: the register opens in a new tab for a person; the result is recorded', async ({ page, context }) => {
  await context.route(`${REGISTER}**`, (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<title>Register (test stand-in)</title>' }));
  await openAssistant(page);
  await page.getByTestId('assistant-case').selectOption('SYN-CLM-001');
  await page.getByTestId('assistant-task-verify_professional').click();
  const card = page.getByTestId('assistant-proposal').filter({ hasText: 'Verify doctor' }).first();
  const open = card.getByRole('link', { name: 'Open register' });
  await expect(open).toHaveAttribute('href', REGISTER);
  await expect(open).toHaveAttribute('target', '_blank');
  await expect(open).toHaveAttribute('rel', /noopener/);
  const [tab] = await Promise.all([context.waitForEvent('page'), open.click()]);
  await tab.close();
  // The person searched the register themselves; they attach their own screenshot, then record.
  await expect(card.getByRole('button', { name: 'Found', exact: true })).toBeDisabled();
  await card.getByTestId('assistant-screenshot').setInputFiles({ name: 'register.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/58BAwAI/AL+p9ah2QAAAABJRU5ErkJggg==', 'base64') });
  await expect(card.getByTestId('assistant-screenshot-name')).toContainText('register.png');
  await card.getByRole('button', { name: 'Found', exact: true }).click();
  await expect(page.getByTestId('assistant-note')).toHaveText('Your check result is recorded.');
});

test('group room: one question, every bot answers by name', async ({ page }) => {
  await openAssistant(page);
  await page.getByTestId('assistant-team').click();
  await expect(page.getByTestId('assistant-team')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('assistant-question').fill('What should a human reviewer check first?');
  await page.getByTestId('assistant-ask').click();
  const room = page.getByTestId('assistant-room').last();
  await expect(room.getByTestId('assistant-answer')).toHaveCount(6);
  for (const name of ['Claims SLA & Completeness', 'Document Evidence', 'Entity & Geospatial', 'Network, Timeline & Payout Pattern', 'Integration Auditor', 'ClaimTrace Assistant']) {
    await expect(room).toContainText(name);
  }
});

// Phase D: the bot builder with review, per-bot chats and the stop switches. The second person
// (Compliance) acts through the same sign-in path with the sample desk switcher.
test('build a bot from a template: draft, a different person publishes, then it has its own chat', async ({ page }) => {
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
  await page.goto('/ai-agents', { waitUntil: 'domcontentloaded' });
  await page.getByTestId('assistant-bot').selectOption({ label: name });
  await expect(page.getByTestId('assistant-task-draft_letter')).toBeDisabled();
  await page.getByTestId('assistant-task-check_claim').click();
  await expect(page.getByTestId('assistant-answer').last()).toContainText(/SYN-CLM/);
  // Switching back to the Assistant shows the Assistant's own chat, not this bot's.
  await page.getByTestId('assistant-bot').selectOption({ label: 'ClaimTrace Assistant' });
  await expect(page.getByTestId('assistant-chat')).toHaveCount(0);
});

test('stop all bots: one button, every bot refuses, the Assistant screen says so; start again', async ({ page }) => {
  await page.goto('/ai-agents/assistant-bots', { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('assistant-bots')).toBeVisible({ timeout: 30_000 });
  try {
    await page.getByTestId('ab-stop-all').click();
    await expect(page.getByTestId('ab-all-stopped')).toHaveText('All bots are stopped.');
    const ask = await page.request.post('/api/assistant/ask', { headers: { origin: new URL(page.url()).origin }, data: { case_id: 'SYN-CLM-001', task: 'check_claim' } });
    expect(ask.status()).toBe(423);
    await page.goto('/ai-agents', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('assistant-unavailable')).toHaveText('All bots are stopped by an administrator.');
    await expect(page.getByTestId('assistant-task-check_claim')).toBeDisabled();
    await page.goto('/ai-agents/assistant-bots', { waitUntil: 'domcontentloaded' });
    await page.getByTestId('ab-start-all').click();
    await expect(page.getByTestId('ab-stop-all')).toBeVisible();
  } finally {
    await page.request.post('/api/assistant/bots/action', { headers: { origin: new URL(page.url()).origin }, data: { action: 'start_all' } });
  }
  expect((await page.request.post('/api/assistant/ask', { headers: { origin: new URL(page.url()).origin }, data: { case_id: 'SYN-CLM-001', task: 'check_claim' } })).status()).toBe(200);
});
