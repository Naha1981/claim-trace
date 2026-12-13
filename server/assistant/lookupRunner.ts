// ClaimTrace Assistant register lookups: the sandboxed browser run (Phase E).
//
// One run = open ONE approved register page, optionally type ONE search word into the site's
// own search box, and take a screenshot of every page. A person reads the pages and records
// what they found; the run itself decides nothing and changes nothing.
//
// Sandbox:
//  - Headless Chromium whose only network route is the lookup proxy (lookupProxy.ts), with name
//    lookups switched off for everything else, QUIC off and background services off.
//  - Every request (pages, redirects' targets, images, scripts) is checked against the approved
//    list twice: in the browser (checkLookupUrl) and at the proxy (by host, before connecting).
//  - Stops at sign-in, captcha and payment pages (stopReason). Pop-ups are closed, downloads
//    cancelled, dialogs dismissed, service workers blocked. No cookies are kept after the run.
//  - Pages, seconds and steps are capped (LOOKUP_LIMITS).
// Logged per page: the address, the time, the HTTP status and the screenshot's fingerprint.
// Never logged: page text, form contents, cookies.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { BrowserType, Browser, Page } from 'playwright-core';
import type { LookupSite } from './allowlist';
import type { RegisterPage, Sign } from './registerPages';
import { checkLookupUrl, LOOKUP_LIMITS, STOP_TEXT, TERMINAL, stopReason, type LookupStatus, type PageChange } from './lookupPolicy';
import { startLookupProxy, type ProxyAttempt } from './lookupProxy';

export interface LookupStep { n: number; url: string; at: string; http_status: number | null; shot: string; shot_sha256: string; stop?: string }
export interface BlockedRequest { host: string; at: string; where: 'browser' | 'proxy' }

export interface LookupRun {
  run_id: string;
  register: LookupSite['id'];
  search_used: boolean;
  status: LookupStatus;
  message: string;
  started_at: string;
  finished_at: string | null;
  steps: LookupStep[];
  blocked: BlockedRequest[];
  /** Set when the run reported "Page looks different": which expected part was missing. */
  changed?: PageChange;
  /** Our own label of the missing sign (for example "search box"). Never page text. */
  changed_sign?: string;
  /** True for the daily start-page check (no search). */
  check_only?: boolean;
  executed: false;
}

export interface LookupInput {
  runId: string;
  site: LookupSite;
  search: string;
  /** The exact page and its signs (registerPages.ts). Without it the site's start page is used and no signs are checked. */
  page?: RegisterPage;
  /** Daily start-page check: open the start page only, check its signs, never search. */
  checkOnly?: boolean;
  /** This run's own folder inside this insurer's storage. */
  dir: string;
  chromium: Pick<BrowserType, 'launch'>;
  executablePath?: string;
  /** TESTS ONLY: serve allowed hosts from a local fixture server (self-signed certificate accepted). */
  fixturePort?: number;
  signal?: AbortSignal;
  onUpdate?: (run: LookupRun) => void;
  now?: () => Date;
  limits?: Partial<typeof LOOKUP_LIMITS>;
}

/** Browser switches: no background traffic, no direct name lookups, no QUIC, no extensions. */
export const SANDBOX_ARGS = Object.freeze([
  '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1',
  '--disable-quic',
  '--disable-background-networking',
  '--disable-component-update',
  '--disable-domain-reliability',
  '--disable-sync',
  '--disable-extensions',
  '--disable-breakpad',
  '--metrics-recording-only',
  '--no-first-run',
  '--no-pings',
  '--no-default-browser-check',
  '--disable-features=OptimizationHints,MediaRouter,Translate,AutofillServerCommunication,InterestFeedContentSuggestions,CertificateTransparencyComponentUpdater',
  '--webrtc-ip-handling-policy=disable_non_proxied_udp',
  '--force-webrtc-ip-handling-policy',
]);

const SEARCH_BOX = 'input[type=search], input[name=q], input[name=query], input[name=search], input[name*=search i], input[id*=search i]';

/** Counts only, gathered inside the page. The heading words are used for the stop check, never stored.
 *  Kept as plain text so build tools cannot rewrite it before it runs in the page. */
const SIGNALS_SCRIPT = `(() => {
  const q = (s) => document.querySelectorAll(s).length;
  return {
    pw: q('input[type=password]'),
    cap: q('iframe[src*="recaptcha"], iframe[src*="hcaptcha"], iframe[src*="challenges.cloudflare.com"], .g-recaptcha, .h-captcha, .cf-turnstile, #challenge-form, [data-sitekey]'),
    pay: q('input[autocomplete="cc-number"], input[autocomplete="cc-csc"], input[autocomplete="cc-exp"], input[name*="cardnumber" i], input[name*="card_number" i], input[name*="cvv" i], input[name*="cvc" i], iframe[src*="payfast"], iframe[src*="paygate"], iframe[src*="stripe"], iframe[src*="peachpayments"]'),
    h: (document.title + ' ' + ((document.querySelector('h1') || {}).textContent || '')).toLowerCase().slice(0, 200),
  };
})()`;

export async function runLookup(input: LookupInput): Promise<LookupRun> {
  const now = input.now ?? (() => new Date());
  const limits = { ...LOOKUP_LIMITS, ...(input.limits ?? {}) };
  fs.mkdirSync(input.dir, { recursive: true, mode: 0o700 });
  const run: LookupRun = {
    run_id: input.runId, register: input.site.id, search_used: false, status: 'running', message: 'Opening the register…',
    started_at: now().toISOString(), finished_at: null, steps: [], blocked: [], ...(input.checkOnly ? { check_only: true } : {}), executed: false,
  };
  const startUrl = input.page?.searchPage ?? input.site.start;
  const search = input.checkOnly ? '' : input.search;
  const save = () => {
    fs.writeFileSync(path.join(input.dir, 'run.json'), JSON.stringify(run), { mode: 0o600 });
    input.onUpdate?.({ ...run, steps: [...run.steps], blocked: [...run.blocked] });
  };
  const finish = (status: LookupStatus) => {
    if (TERMINAL.includes(run.status)) return;
    run.status = status;
    run.message = STOP_TEXT[status as keyof typeof STOP_TEXT] ?? '';
    run.finished_at = now().toISOString();
  };
  save();

  // The start page itself must pass the rule, on this register's own hosts, before a browser is even started.
  const startCheck = checkLookupUrl(startUrl);
  if (!startCheck.ok || !input.site.hosts.includes(startCheck.host ?? '')) { finish('refused_not_on_list'); save(); return run; }

  const proxy = await startLookupProxy(input.fixturePort !== undefined ? { fixturePort: input.fixturePort } : {});
  let browser: Browser | null = null;
  let offList = false;
  const seenProxy = new Set<ProxyAttempt>();
  const syncProxyBlocks = () => {
    for (const a of proxy.attempts) {
      if (seenProxy.has(a)) continue;
      seenProxy.add(a);
      if (!a.allowed) run.blocked.push({ host: a.host, at: new Date(a.at).toISOString(), where: 'proxy' });
    }
  };
  const deadline = setTimeout(() => { finish('timeout'); void browser?.close().catch(() => {}); }, limits.maxSeconds * 1000);
  const onAbort = () => { finish('stopped_by_person'); void browser?.close().catch(() => {}); };
  input.signal?.addEventListener('abort', onAbort, { once: true });

  try {
    if (input.signal?.aborted) throw new Error('aborted');
    browser = await input.chromium.launch({
      headless: true,
      ...(input.executablePath ? { executablePath: input.executablePath } : {}),
      args: [...SANDBOX_ARGS, '--no-sandbox'],
      proxy: { server: `http://127.0.0.1:${proxy.port}`, bypass: '<-loopback>' },
    });
    const context = await browser.newContext({
      ignoreHTTPSErrors: input.fixturePort !== undefined,
      acceptDownloads: false,
      serviceWorkers: 'block',
      viewport: { width: 1280, height: 800 },
      locale: 'en-ZA',
      permissions: [],
    });
    await context.route('**/*', async (route) => {
      const v = checkLookupUrl(route.request().url());
      if (v.ok) return route.continue();
      run.blocked.push({ host: v.host ?? 'unknown', at: now().toISOString(), where: 'browser' });
      return route.abort('blockedbyclient');
    });
    const page: Page = await context.newPage();
    context.on('page', (p) => { if (p !== page) void p.close().catch(() => {}); });
    page.on('dialog', (d) => { void d.dismiss().catch(() => {}); });
    page.on('download', (d) => { void d.cancel().catch(() => {}); });
    page.on('framenavigated', (f) => { if (f === page.mainFrame() && !checkLookupUrl(f.url()).ok && !f.url().startsWith('chrome-error:')) offList = true; });

    const shoot = async (httpStatus: number | null): Promise<boolean> => {
      syncProxyBlocks();
      const url = page.url();
      if (offList || !checkLookupUrl(url).ok) { finish('refused_not_on_list'); return false; }
      const sig = await page.evaluate(SIGNALS_SCRIPT) as { pw: number; cap: number; pay: number; h: string };
      const stop = stopReason({ url, status: httpStatus ?? undefined, passwordFields: sig.pw, captchaMarkers: sig.cap, paymentFields: sig.pay, heading: sig.h });
      const n = run.steps.length + 1;
      const buf = await page.screenshot({ type: 'png', fullPage: false });
      const shot = `${String(n).padStart(2, '0')}.png`;
      fs.writeFileSync(path.join(input.dir, shot), buf, { mode: 0o600 });
      run.steps.push({ n, url, at: now().toISOString(), http_status: httpStatus, shot, shot_sha256: crypto.createHash('sha256').update(buf).digest('hex'), ...(stop ? { stop } : {}) });
      if (stop) { finish(stop); return false; }
      if (run.steps.length >= limits.maxPages) { finish('done'); return false; }
      run.message = 'Reading the register…';
      save();
      return true;
    };
    /** Every sign present? Returns the label of the first missing one, or null. */
    const present = async (sign: Sign) => (sign.kind === 'selector' ? page.locator(sign.value) : page.getByText(sign.value, { exact: false })).count().then((n) => n > 0).catch(() => false);
    const firstMissing = async (signs: Sign[]) => { for (const sg of signs) if (!(await present(sg))) return sg.label; return null; };
    /** At least one sign present, waiting up to 10 seconds for results to appear. */
    const anyAppears = async (signs: Sign[]) => {
      const end = Date.now() + 10_000;
      while (Date.now() < end) { for (const sg of signs) if (await present(sg)) return true; await page.waitForTimeout(250); }
      return false;
    };
    const changed = (why: PageChange, sign?: string) => { run.changed = why; if (sign) run.changed_sign = sign; finish('page_changed'); };
    const navFailed = () => {
      syncProxyBlocks();
      finish(run.blocked.length || offList ? 'refused_not_on_list' : 'failed');
    };

    // Step 1: the register's start page.
    let resp = null;
    try { resp = await page.goto(startUrl, { waitUntil: 'load', timeout: 20_000 }); } catch { navFailed(); }
    let go = !TERMINAL.includes(run.status) && await shoot(resp?.status() ?? null);
    // The start page must show every sign the owner listed for it.
    if (go && input.page?.startSigns.length) {
      const missing = await firstMissing(input.page.startSigns);
      if (missing) { changed('start_sign_missing', missing); go = false; }
    }

    // Step 2 (optional): ONE search word in the site's own search box. No other field is touched.
    // If the search cannot be completed (no search box, or no new page after pressing Enter), the run
    // reports "Page looks different", never "Finished": a person must not read a start page or a
    // half-loaded page as "Not found".
    if (go && search) {
      const boxes = page.locator(input.page?.searchBox ?? SEARCH_BOX).filter({ visible: true });
      if (await boxes.count() === 0) {
        run.changed = 'no_search_box';
        finish('page_changed');
        go = false;
      } else {
        run.search_used = true;
        const box = boxes.first();
        await box.fill(search);
        const nav = page.waitForEvent('framenavigated', { predicate: (f) => f === page.mainFrame(), timeout: 15_000 }).catch(() => null);
        await box.press('Enter');
        const navigated = await nav;
        if (!navigated) {
          run.changed = 'results_not_shown';
          finish('page_changed');
          go = false;
        } else {
          try { await page.waitForLoadState('load', { timeout: 15_000 }); } catch { /* screenshot whatever loaded */ }
          syncProxyBlocks();
          if (page.url().startsWith('chrome-error:')) { navFailed(); go = false; }
        }
        if (go && !TERMINAL.includes(run.status)) {
          // The results page must show at least one result sign (a results table, a no-results message…).
          if (input.page?.resultSigns.length && !(await anyAppears(input.page.resultSigns))) {
            await shoot(null).catch(() => false);
            if (!TERMINAL.includes(run.status)) changed('result_sign_missing', input.page.resultSigns.map((x) => x.label).join(' or '));
            go = false;
          } else go = await shoot(null);
        }
      }
    }
    finish('done');
  } catch {
    syncProxyBlocks();
    finish(input.signal?.aborted ? 'stopped_by_person' : 'failed');
  } finally {
    clearTimeout(deadline);
    input.signal?.removeEventListener('abort', onAbort);
    await browser?.close().catch(() => {});
    await proxy.close().catch(() => {});
    syncProxyBlocks();
    save();
  }
  return run;
}
