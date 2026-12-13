import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { chromium } from 'playwright-core';
import { runLookup } from '../../server/assistant/lookupRunner';
import { APPROVED_LOOKUP_SITES, type LookupSite } from '../../server/assistant/allowlist';
import { startRegisterSites } from './fixtures/register-sites.mjs';

// ClaimTrace Assistant, Phase E: register lookups in a real (headless) Chromium.
// SYNTHETIC DATA, no real people. The six registers are local stand-ins (fixtures/register-sites.mjs);
// the lookup proxy sends allowed tunnels there, so nothing here reaches the internet.

const site = (id: LookupSite['id']) => APPROVED_LOOKUP_SITES.find((s) => s.id === id)!;
const executablePath = process.env.CT_CHROME || undefined;
type Sites = { port: number; hits: Array<{ host: string; path: string }>; close: () => Promise<void> };

test.describe('lookup runner (real browser, local stand-ins)', () => {
  let sites: Sites;
  const dirs: string[] = [];
  const dir = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-lookup-e2e-')); dirs.push(d); return d; };
  const run = (s: LookupSite, search = '') => runLookup({ runId: `lk_${crypto.randomBytes(8).toString('hex')}`, site: s, search, dir: dir(), chromium, executablePath, fixturePort: sites.port });
  test.beforeAll(async () => { sites = await startRegisterSites(); });
  test.afterAll(async () => { await sites.close(); for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); });

  test('a site not on the list is refused before any browser starts', async () => {
    const before = sites.hits.length;
    const r = await run({ id: 'hpcsa', label: 'Not a register', hosts: ['evil.example'], start: 'https://evil.example/' });
    expect(r.status).toBe('refused_not_on_list');
    expect(r.steps).toEqual([]);
    expect(sites.hits.length).toBe(before);
  });

  test('a login page stops the run: one screenshot of the sign-in page, nothing typed, nothing submitted', async () => {
    const r = await run(site('lpc'), 'Sample Name');
    expect(r.status).toBe('stopped_login');
    expect(r.steps.map((s) => [s.url, s.stop])).toEqual([['https://www.lpc.org.za/account/login/', 'stopped_login']]);
    expect(r.search_used).toBe(false);
    expect(sites.hits.filter((h) => h.host === 'www.lpc.org.za').map((h) => h.path)).toEqual(['/', '/account/login/']);
    expect(r.message).toContain('never signs in');
  });

  test('a captcha page and a payment page stop the run too', async () => {
    const cap = await run(site('fsca'));
    expect(cap.status).toBe('stopped_captcha');
    const pay = await run(site('municipal'));
    expect(pay.status).toBe('stopped_payment');
    expect(pay.steps).toHaveLength(1);
  });

  test('a redirect to a site not on the list is refused at the proxy and the run stops', async () => {
    const r = await run(site('cipc'), 'Sample Parlour');
    expect(r.status).toBe('refused_not_on_list');
    expect(r.blocked).toContainEqual(expect.objectContaining({ host: 'offlist-tracker.example', where: 'proxy' }));
    expect(r.steps.map((s) => s.url)).toEqual(['https://www.bizportal.gov.za/']);
  });

  test('a tracker image from a site not on the list is blocked, and the lookup carries on', async () => {
    const r = await run(site('saflii'));
    expect(r.status).toBe('done');
    expect(r.blocked).toContainEqual(expect.objectContaining({ host: 'ads.offlist-tracker.example', where: 'browser' }));
  });

  test('no search box: the run reports "Page looks different", never "Finished"', async () => {
    // SAFLII stand-in has no search box. A start page must never be read as "Not found".
    const r = await run(site('saflii'), 'Sample Judgment');
    expect(r.status).toBe('page_changed');
    expect(r.changed).toBe('no_search_box');
    expect(r.search_used).toBe(false);
    expect(r.message).toContain('Do not record Not found');
    expect(r.steps).toHaveLength(1);
  });

  test('search pressed but no new page loads: "Page looks different", never "Finished"', async () => {
    const r = await run(site('hpcsa'), 'Redesigned Sample');
    expect(r.status).toBe('page_changed');
    expect(r.changed).toBe('results_not_shown');
    expect(r.steps.map((s) => s.url)).toEqual(['https://isystems.hpcsa.co.za/iregister/']);
  });

  test('a normal lookup: start page, one search, a screenshot and fingerprint for every page', async () => {
    const d = dir();
    const r = await runLookup({ runId: 'lk_0123456789abcdef', site: site('hpcsa'), search: 'Sample Practitioner', dir: d, chromium, executablePath, fixturePort: sites.port });
    expect(r.status).toBe('done');
    expect(r.search_used).toBe(true);
    expect(r.steps.map((s) => s.url)).toEqual(['https://isystems.hpcsa.co.za/iregister/', 'https://isystems.hpcsa.co.za/iregister/results?q=Sample+Practitioner']);
    for (const s of r.steps) {
      const buf = fs.readFileSync(path.join(d, s.shot));
      expect(buf.subarray(1, 4).toString()).toBe('PNG');
      expect(crypto.createHash('sha256').update(buf).digest('hex')).toBe(s.shot_sha256);
      expect(fs.statSync(path.join(d, s.shot)).mode & 0o077).toBe(0);
    }
    expect(JSON.parse(fs.readFileSync(path.join(d, 'run.json'), 'utf8')).executed).toBe(false);
  });
});

test.describe('lookup and schedule screens', () => {
  test('live view: HPCSA lookup shows each page as it happens, and the log has every page', async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto('/ai-agents/lookups', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('lookups')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('lookups')).toContainText('SYNTHETIC DATA, no real people.');
    await page.getByTestId('lookup-register').selectOption('hpcsa');
    await page.getByTestId('lookup-search').fill('Sample Practitioner');
    await page.getByTestId('lookup-start').click();
    await expect(page.getByTestId('lookup-live')).toBeVisible();
    await expect(page.getByTestId('lookup-status')).toHaveText('Finished', { timeout: 45_000 });
    await expect(page.getByTestId('lookup-steps').locator('li')).toHaveCount(2);
    await expect(page.getByTestId('lookup-shot')).toBeVisible();
    await page.getByTestId('lookup-register').selectOption('lpc');
    await page.getByTestId('lookup-search').fill('');
    await page.getByTestId('lookup-start').click();
    await expect(page.getByTestId('lookup-status')).toHaveText('Stopped at sign-in page', { timeout: 45_000 });
    await expect(page.getByTestId('lookup-message')).toContainText('never signs in');
    const log = await page.request.get('/api/assistant/audit');
    const rows = (await log.json()).rows as Array<{ type: string; url?: string }>;
    expect(rows.filter((r) => r.type === 'lookup_page').map((r) => r.url)).toEqual(expect.arrayContaining(['https://isystems.hpcsa.co.za/iregister/', 'https://www.lpc.org.za/account/login/']));
    // The Assistant log screen (its own address) lists the pages too.
    await page.goto('/ai-agents/assistant-log', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('assistant-log')).toContainText('lookup_page', { timeout: 30_000 });
  });

  test('a verify card opens the lookup screen on its own register', async ({ page }) => {
    await page.goto('/ai-agents', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('assistant-panel')).toBeVisible({ timeout: 30_000 });
    await page.getByTestId('assistant-task-verify_professional').click();
    const card = page.getByTestId('assistant-proposal').filter({ hasText: 'Verify doctor' }).first();
    await card.getByTestId('assistant-lookup').click();
    await expect(page).toHaveURL(/\/ai-agents\/lookups$/);
    await expect(page.getByTestId('lookup-register')).toHaveValue('hpcsa');
  });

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
