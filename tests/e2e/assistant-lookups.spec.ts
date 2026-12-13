import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { chromium } from 'playwright-core';
import { runLookup } from '../../server/assistant/lookupRunner';
import { APPROVED_LOOKUP_SITES, type LookupSite } from '../../server/assistant/allowlist';
import { STAND_IN_PAGES, type RegisterPage } from '../../server/assistant/registerPages';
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
  const run = (s: LookupSite, search = '', extra: { page?: RegisterPage; checkOnly?: boolean } = {}) => runLookup({ runId: `lk_${crypto.randomBytes(8).toString('hex')}`, site: s, search, dir: dir(), chromium, executablePath, fixturePort: sites.port, ...extra });
  const hpcsaPage = STAND_IN_PAGES.hpcsa;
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

  test('register signs: a normal search with the confirmed page and its signs finishes', async () => {
    const r = await run(site('hpcsa'), 'Sample Practitioner', { page: hpcsaPage });
    expect(r.status).toBe('done');
    expect(r.changed).toBeUndefined();
  });

  test('register signs: a start page missing one of its signs is "Page looks different" and nothing is typed', async () => {
    // The register added a step: the page the owner confirmed no longer shows the sign they listed.
    const page: RegisterPage = { ...hpcsaPage, startSigns: [...hpcsaPage.startSigns, { kind: 'selector', value: '#register-search-v1', label: 'register search form' }] };
    const before = sites.hits.length;
    const r = await run(site('hpcsa'), 'Sample Practitioner', { page });
    expect(r.status).toBe('page_changed');
    expect(r.changed).toBe('start_sign_missing');
    expect(r.changed_sign).toBe('register search form');
    expect(r.search_used).toBe(false);
    expect(r.steps).toHaveLength(1);
    expect(r.message).toContain('Do not record Not found');
    expect(sites.hits.slice(before).some((h) => h.path.startsWith('/iregister/results'))).toBe(false);
  });

  test('register signs: a results page with no results table and no no-results message is "Page looks different"', async () => {
    const r = await run(site('hpcsa'), 'Moved Sample', { page: hpcsaPage });
    expect(r.status).toBe('page_changed');
    expect(r.changed).toBe('result_sign_missing');
    expect(r.changed_sign).toBe('results table or no-results message');
    expect(r.steps.map((s) => s.url)).toEqual(['https://isystems.hpcsa.co.za/iregister/', 'https://isystems.hpcsa.co.za/iregister/results?q=Moved+Sample']);
    // Our own label only: no page text is stored on the run.
    expect(JSON.stringify(r)).not.toContain('new look');
  });

  test('a start page that is off the register\'s own hosts is refused before any browser starts', async () => {
    const before = sites.hits.length;
    const r = await run(site('hpcsa'), '', { page: { ...hpcsaPage, searchPage: 'https://www.lpc.org.za/' } });
    expect(r.status).toBe('refused_not_on_list');
    expect(sites.hits.length).toBe(before);
  });

  test('daily start-page check: start page only, no search even if a word is passed', async () => {
    const before = sites.hits.length;
    const r = await run(site('hpcsa'), 'Sample Practitioner', { page: hpcsaPage, checkOnly: true });
    expect(r.status).toBe('done');
    expect(r.check_only).toBe(true);
    expect(r.search_used).toBe(false);
    expect(r.steps.map((s) => s.url)).toEqual(['https://isystems.hpcsa.co.za/iregister/']);
    expect(sites.hits.slice(before).map((h) => h.path).filter((x) => x.startsWith('/iregister/results'))).toEqual([]);
    const changed = await run(site('hpcsa'), '', { page: { ...hpcsaPage, startSigns: [{ kind: 'text', value: 'Search the practitioner register v1', label: 'old heading' }] }, checkOnly: true });
    expect(changed.status).toBe('page_changed');
    expect(changed.changed).toBe('start_sign_missing');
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

  test('page looks different: the register pauses, "Not found" is greyed out on the card, Forensics switches it back on', async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto('/ai-agents', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('assistant-panel')).toBeVisible({ timeout: 30_000 });
    await page.getByTestId('assistant-task-verify_professional').click();
    const card = page.getByTestId('assistant-proposal').filter({ hasText: 'Verify doctor' }).first();
    await expect(card).toBeVisible({ timeout: 30_000 });
    await card.getByTestId('assistant-lookup').click();
    await expect(page.getByTestId('lookup-register')).toHaveValue('hpcsa');
    // The stand-in shows its results without loading a new page: the search cannot be completed.
    await page.getByTestId('lookup-search').fill('Redesigned Sample');
    await page.getByTestId('lookup-start').click();
    await expect(page.getByTestId('lookup-status')).toHaveText('Page looks different', { timeout: 45_000 });
    await page.reload({ waitUntil: 'domcontentloaded' });
    const banner = page.getByTestId('lookup-paused').filter({ hasText: 'HPCSA' });
    await expect(banner).toHaveText(/HPCSA lookups paused: page changed\. Re-check before switching back on\./, { timeout: 30_000 });
    await page.getByTestId('lookup-register').selectOption('hpcsa');
    await expect(page.getByTestId('lookup-start')).toBeDisabled();
    // Server: no new lookup on a paused register, and "Not found" cannot be recorded on the card.
    const again = await page.evaluate(async () => (await fetch('/api/assistant/lookups', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ register: 'hpcsa', search: 'Sample' }) })).json());
    expect(again.code).toBe('REGISTER_PAUSED');
    await page.goto('/ai-agents', { waitUntil: 'domcontentloaded' });
    const doctor = page.getByTestId('assistant-proposal').filter({ hasText: 'Verify doctor' }).first();
    await expect(doctor.getByTestId('assistant-not-found-off')).toContainText('Not found cannot be recorded', { timeout: 30_000 });
    // The card's link opens the real register in a new tab: answered locally here, nothing leaves the machine.
    await page.context().route((u) => u.protocol === 'https:' && !['127.0.0.1', 'localhost'].includes(u.hostname), (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<p>Stand-in</p>' }));
    await doctor.getByRole('link', { name: 'Open register', exact: true }).click();
    await expect(doctor.getByTestId('assistant-not-found')).toBeDisabled();
    await expect(doctor.getByRole('button', { name: 'Found', exact: true })).toBeEnabled();
    await expect(doctor.getByRole('button', { name: "Can't tell" })).toBeEnabled();
    await expect(doctor.getByRole('link', { name: 'Open the register yourself' })).toBeVisible();
    const cards = (await (await page.request.get('/api/assistant/proposals')).json()).proposals as Array<{ proposal_id: string; kind: string; register?: string; status: string; not_found_off?: string }>;
    const off = cards.find((c) => c.kind === 'verify' && c.register === 'hpcsa' && c.status === 'awaiting_approval' && c.not_found_off)!;
    const nf = await page.evaluate(async (id) => { const r = await fetch(`/api/assistant/proposals/${id}/decision`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ decision: 'not_found' }) }); return { status: r.status, code: (await r.json()).code }; }, off.proposal_id);
    expect(nf).toEqual({ status: 409, code: 'NOT_FOUND_OFF_PAGE_CHANGED' });
    // Forensics re-checks the page by hand and switches the register back on.
    await page.goto('/ai-agents/lookups', { waitUntil: 'domcontentloaded' });
    await page.getByTestId('lookup-paused').filter({ hasText: 'HPCSA' }).getByTestId('lookup-resume').click();
    await expect(page.getByTestId('lookup-paused').filter({ hasText: 'HPCSA' })).toHaveCount(0, { timeout: 15_000 });
    // Leave the card decided so later tests see only their own cards.
    const skip = await page.evaluate(async (id) => (await fetch(`/api/assistant/proposals/${id}/decision`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ decision: 'unclear' }) })).status, off.proposal_id);
    expect(skip).toBe(200);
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
