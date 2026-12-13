import { test, expect, type Page, type Request } from '@playwright/test';

// ClaimTrace Assistant screen (AI agents landing page). SYNTHETIC DATA, no real people.
// Nothing is sent: approvals only record a decision. The one outside page (the HPCSA register a
// PERSON opens in a new tab) is answered locally here, so the test never reaches the internet.
const REGISTER = 'https://isystems.hpcsa.co.za/iregister/';

async function openAssistant(page: Page) {
  await page.goto('/ai-agents', { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('assistant-panel')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('assistant-unavailable')).toHaveCount(0);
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
