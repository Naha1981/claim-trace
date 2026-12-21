import { test, expect, type Page } from '@playwright/test';

import { openSampleWorkspace } from './helpers';
test.beforeEach(async ({ page }) => { await openSampleWorkspace(page); });

// ClaimTrace Assistant, Phase E: register checks. SYNTHETIC DATA, no real people.
// None of the six registers permits automated searching, so ClaimTrace never opens or searches one.
// The check card opens the register in the person's own browser (answered locally in these tests,
// so nothing leaves the machine); the person searches it, then records the result with the page and
// their own screenshot. A changed page greys out Not found and pauses the register for everyone.

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/58BAwAI/AL+p9ah2QAAAABJRU5ErkJggg==', 'base64');

/** Any outside https page (the register tab) is answered locally: no request leaves the machine. */
async function standInRegisters(page: Page) {
  await page.context().route((u) => u.protocol === 'https:' && !['127.0.0.1', 'localhost'].includes(u.hostname), (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<title>Register (test stand-in)</title>' }));
}
/**
 * This file's own case. The sample organisation's Assistant log is shared by every e2e worker, and a
 * waiting check card is reused (never duplicated) for the same case, so on SYN-CLM-001 (used by assistant.spec.ts)
 * two files running at once would share one HPCSA card and decide each other's. SYN-CLM-002 also has a
 * certifying doctor group (so it gets an HPCSA check card) and no other test asks for its doctor check.
 */
const OWN_CASE = 'SYN-CLM-002';
async function doctorCard(page: Page) {
  await page.goto('/ai-agents', { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('assistant-panel')).toBeVisible({ timeout: 30_000 });
  const caseId = OWN_CASE;
  await expect(page.getByTestId('assistant-case').locator(`option[value="${caseId}"]`)).toBeAttached({ timeout: 30_000 });
  await page.getByTestId('assistant-case').selectOption(caseId);
  await page.getByTestId('assistant-task-verify_professional').click();
  const card = page.getByTestId('assistant-proposal').filter({ hasText: 'Verify doctor' }).filter({ hasText: `${caseId} ·` }).first();
  await expect(card).toBeVisible({ timeout: 30_000 });
  const [tab] = await Promise.all([page.context().waitForEvent('page'), card.getByRole('link', { name: 'Open register', exact: true }).click()]);
  await tab.close();
  return { card, caseId };
}

test.describe('register checks: a person searches, ClaimTrace records', () => {
  test('Found with the page searched and a screenshot: listed with time and screenshot; nothing automated', async ({ page }) => {
    test.setTimeout(90_000);
    await standInRegisters(page);
    const { card } = await doctorCard(page);
    const evidence = card.getByTestId('assistant-evidence');
    await expect(evidence).toContainText('Search the register yourself');
    await expect(card.getByRole('button', { name: 'Found', exact: true })).toBeDisabled();
    await card.getByTestId('assistant-page-url').fill('https://isystems.hpcsa.co.za/iregister/results?q=Sample');
    await card.getByTestId('assistant-screenshot').setInputFiles({ name: 'hpcsa-result.png', mimeType: 'image/png', buffer: PNG });
    await card.getByRole('button', { name: 'Found', exact: true }).click();
    await expect(page.getByTestId('assistant-note')).toHaveText('Your check result is recorded.');
    await page.goto('/ai-agents/register-checks', { waitUntil: 'domcontentloaded' });
    const screen = page.getByTestId('register-checks');
    await expect(screen).toContainText('SYNTHETIC DATA, no real people.');
    await expect(screen).toContainText('ClaimTrace never opens or searches a register for you');
    const row = page.getByTestId('check-row').filter({ hasText: 'isystems.hpcsa.co.za/iregister/results?q=Sample' }).first();
    await expect(row).toContainText('Found', { timeout: 30_000 });
    await row.getByRole('button', { name: 'View' }).click();
    await expect(row.getByTestId('check-shot')).toBeVisible();
    const rows = (await (await page.request.get('/api/assistant/audit')).json()).rows as Array<{ type: string; url?: string; shot_sha256?: string }>;
    const rec = rows.find((r) => r.type === 'register_check' && r.url === 'https://isystems.hpcsa.co.za/iregister/results?q=Sample')!;
    expect(rec.shot_sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(rows.some((r) => r.type === 'opened_register')).toBe(true);
    // The automated lookup doors are gone.
    const gone = await page.evaluate(async () => (await fetch('/api/assistant/lookups', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ register: 'hpcsa' }) })).status);
    expect(gone).toBe(404);
  });

  test('Page looks different: Not found greyed out, the register pauses for everyone, Forensics switches it back on', async ({ page }) => {
    test.setTimeout(120_000);
    await standInRegisters(page);
    const { card, caseId } = await doctorCard(page);
    await card.getByTestId('assistant-page-changed').click();
    await expect(page.getByTestId('assistant-note')).toContainText('the register page looks different');
    const same = page.getByTestId('assistant-proposal').filter({ hasText: 'Verify doctor' }).filter({ hasText: `${caseId} ·` }).first();
    await expect(same.getByTestId('assistant-not-found-off')).toContainText('Not found cannot be recorded');
    // The card stays open for Found or Can't tell.
    await expect(same.getByTestId('assistant-evidence')).toBeVisible();
    await same.getByTestId('assistant-screenshot').setInputFiles({ name: 'changed.png', mimeType: 'image/png', buffer: PNG });
    await expect(same.getByTestId('assistant-not-found')).toBeDisabled();
    await expect(same.getByRole('button', { name: 'Found', exact: true })).toBeEnabled();
    await expect(same.getByRole('button', { name: "Can't tell" })).toBeEnabled();
    await expect(same.getByRole('link', { name: 'Open the register yourself' })).toBeVisible();
    // Server: Not found is refused on every HPCSA card while paused.
    const cards = (await (await page.request.get('/api/assistant/proposals')).json()).proposals as Array<{ proposal_id: string; kind: string; case_id: string; register?: string; status: string; not_found_off?: string }>;
    const waiting = cards.filter((c) => c.kind === 'verify' && c.register === 'hpcsa' && c.status === 'awaiting_approval');
    expect(waiting.length).toBeGreaterThan(0);
    expect(waiting.every((c) => !!c.not_found_off)).toBe(true);
    // Decide only this file's own cards: another worker may be recording a result on its own card right now.
    const mine = waiting.filter((c) => c.case_id === caseId);
    expect(mine.length).toBeGreaterThan(0);
    const nf = await page.evaluate(async ([id, png]) => { const r = await fetch(`/api/assistant/proposals/${id}/decision`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ decision: 'not_found', screenshot: png }) }); return { status: r.status, code: (await r.json()).code }; }, [mine[0].proposal_id, `data:image/png;base64,${PNG.toString('base64')}`] as const);
    expect(nf).toEqual({ status: 409, code: 'NOT_FOUND_OFF_PAGE_CHANGED' });
    // Admin view: the paused banner, and Forensics switches it back on.
    await page.goto('/ai-agents/register-checks', { waitUntil: 'domcontentloaded' });
    const banner = page.getByTestId('register-paused').filter({ hasText: 'HPCSA' });
    await expect(banner).toHaveText(/HPCSA register paused: page changed\. Re-check before switching back on\./, { timeout: 30_000 });
    await banner.getByTestId('register-resume').click();
    await expect(page.getByTestId('register-paused').filter({ hasText: 'HPCSA' })).toHaveCount(0, { timeout: 15_000 });
    // Leave the cards decided so later tests see only their own cards.
    const statuses = await page.evaluate(async (ids) => { const out: number[] = []; for (const id of ids) out.push((await fetch(`/api/assistant/proposals/${id}/decision`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ decision: 'skip' }) })).status); return out; }, mine.map((c) => c.proposal_id));
    expect(statuses.every((x) => x === 200)).toBe(true);
  });
});

test.describe('scheduled tasks', () => {
  test('scheduled task: Run now leaves draft cards waiting for a person; nothing is sent', async ({ page }) => {
    await page.goto('/ai-agents/schedules', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('schedules')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('schedules')).toContainText('Drafts only');
    await page.getByTestId('schedule-task').selectOption('draft_letter');
    // A case no other test has drafted for, so the cards are new (a waiting card is never duplicated).
    const options = await page.getByTestId('schedule-case').locator('option').allTextContents();
    await page.getByTestId('schedule-case').selectOption(options[Math.min(7, options.length - 1)]);
    await page.getByTestId('schedule-add').click();
    const row = page.getByTestId('schedule-row').last();
    await expect(row).toContainText('Draft a letter');
    await expect(row).toContainText('Drafts only');
    await row.getByTestId('schedule-run').click();
    await expect(page.getByTestId('schedule-note')).toContainText('Nothing was sent or changed.');
    const schedules = (await (await page.request.get('/api/assistant/schedules')).json()).schedules as Array<{ schedule_id: string; output: string }>;
    const mine = schedules[schedules.length - 1];
    expect(mine.output).toBe('drafts_only');
    const cards = (await (await page.request.get('/api/assistant/proposals')).json()).proposals as Array<{ proposal_id: string; schedule_id?: string; source?: string; status: string; executed: boolean }>;
    const scheduled = cards.filter((c) => c.schedule_id === mine.schedule_id);
    expect(scheduled.length).toBeGreaterThan(0);
    for (const c of scheduled) { expect(c.source).toBe('schedule'); expect(c.status).toBe('awaiting_approval'); expect(c.executed).toBe(false); }
    // A person declines them (same request the Decline button sends), so later tests see only their own cards.
    const statuses = await page.evaluate(async (ids) => {
      const out: number[] = [];
      for (const id of ids) {
        const r = await fetch(`/api/assistant/proposals/${id}/decision`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ decision: 'decline' }) });
        out.push(r.status);
      }
      return out;
    }, scheduled.map((c) => c.proposal_id));
    expect(statuses.every((x) => x === 200)).toBe(true);
    const after = (await (await page.request.get('/api/assistant/proposals')).json()).proposals as Array<{ schedule_id?: string; status: string }>;
    expect(after.filter((c) => c.schedule_id === mine.schedule_id && c.status === 'awaiting_approval')).toEqual([]);
  });
});
