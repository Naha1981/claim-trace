// The property agent: a real browser on the server that goes to the open map and looks at the address.
//
//   1. Opens openstreetmap.org, types the address in the search box and presses Enter. Screenshot.
//   2. Clicks the first search result. Screenshot. Notes how far OpenStreetMap's own search places the
//      address from the point the address check used.
//   3. Zooms to the address point and draws a ring (the search radius) and a dot for every building the
//      building sources found. Screenshot.
//   4. Only when CLAIMTRACE_AERIAL_TILES_URL is set: the same ring over aerial photos. Screenshot.
// Each screenshot is saved with the check (in the organisation's own folder) with its SHA-256.
//
// Safety, enforced here and not by the caller:
//   - approved sites only: every request outside the approved origins is blocked and listed;
//   - read only: only GET/HEAD, except the map site's own search lookups (POST to /search/ on that site);
//   - never signs in, never edits the map, never submits a form other than the search box;
//   - one run at a time, closed after each run, 75 seconds at most.
// The browser comes from (first match): CLAIMTRACE_BROWSER_WS (a remote browser), CLAIMTRACE_BROWSER_PATH,
// the browser `npm run build` downloads on Render (scripts/install-browser.mjs), or a system Chromium.
// CLAIMTRACE_PROPERTY_AGENT=off switches the browser off; the building sources still answer.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Point } from './addressReport';
import { distanceKm, type BuildingNearby } from './propertyCheck';

export interface AgentShot { file: string; sha256: string; bytes: number }
export interface AgentStep { n: number; action: string; result: string; site: string; ok: boolean; at: string; shot: AgentShot | null }
export interface AgentRun {
  browser: 'ran' | 'off' | 'unavailable' | 'failed';
  browser_note: string;
  steps: AgentStep[];
  osm_search: null | { found: boolean; results: number; name: string | null; distance_m: number | null };
  blocked_hosts: string[];
}
export interface AgentInput {
  address: string;
  point: Point;
  radiusM: number;
  /** Building centres to draw, with the source that saw them. */
  marks: Array<{ lat: number; lng: number; source: BuildingNearby['source'] }>;
  /** Where the screenshots go. Created when the first one is saved. */
  dir: string;
}
export type PropertyAgent = (input: AgentInput) => Promise<AgentRun>;

const isLoopback = (u: URL) => u.hostname === '127.0.0.1' || u.hostname === 'localhost';

/** The map site. A stand-in is honoured only on this machine (tests and local screenshots). */
export function mapSite(env: NodeJS.ProcessEnv): URL {
  try {
    const u = new URL(String(env.CLAIMTRACE_OSM_SITE_URL ?? ''));
    if (u.protocol === 'http:' && isLoopback(u)) return u;
  } catch { /* not set */ }
  return new URL('https://www.openstreetmap.org/');
}
function aerialTiles(env: NodeJS.ProcessEnv): { template: string; origin: string; attribution: string } | null {
  const t = String(env.CLAIMTRACE_AERIAL_TILES_URL ?? '').trim();
  if (!t || !/\{z\}|\{zoom\}/.test(t) || !t.includes('{x}') || !t.includes('{y}')) return null;
  try {
    const u = new URL(t.replace(/\{[a-z]+\}/g, '0'));
    if (u.protocol !== 'https:' && !(u.protocol === 'http:' && isLoopback(u))) return null;
    return { template: t, origin: u.origin, attribution: String(env.CLAIMTRACE_AERIAL_ATTRIBUTION ?? '').replace(/[<>\u0000-\u001f]/g, ' ').slice(0, 160) || u.hostname };
  } catch { return null; }
}

/** The approved origins: the map site, its tile server, the aerial tiles when set, and CLAIMTRACE_PROPERTY_SITES. */
export function approvedOrigins(env: NodeJS.ProcessEnv): string[] {
  const site = mapSite(env);
  const out = new Set<string>([site.origin]);
  if (site.hostname === 'www.openstreetmap.org') out.add('https://tile.openstreetmap.org');
  const aerial = aerialTiles(env); if (aerial) out.add(aerial.origin);
  for (const raw of String(env.CLAIMTRACE_PROPERTY_SITES ?? '').split(',')) {
    try { const u = new URL(raw.trim()); if (u.protocol === 'https:' && !u.username && !u.password) out.add(u.origin); } catch { /* skip */ }
  }
  return [...out];
}

/** Pure: may the browser make this request? */
export function requestAllowed(rawUrl: string, method: string, origins: string[], site: URL): { ok: boolean; why?: 'site' | 'write' } {
  if (rawUrl.startsWith('data:') || rawUrl.startsWith('blob:') || rawUrl === 'about:blank') return { ok: true };
  let u: URL; try { u = new URL(rawUrl); } catch { return { ok: false, why: 'site' }; }
  if (u.username || u.password || !origins.includes(u.origin)) return { ok: false, why: 'site' };
  const m = method.toUpperCase();
  if (m === 'GET' || m === 'HEAD') return { ok: true };
  // The map site loads search results with a POST to its own /search/ pages. Nothing else may write.
  const base = site.pathname.endsWith('/') ? site.pathname : `${site.pathname}/`;
  if (m === 'POST' && u.origin === site.origin && u.pathname.startsWith(`${base}search/`) && !u.pathname.includes('..')) return { ok: true };
  return { ok: false, why: 'write' };
}

// ---------------- finding a browser ----------------

export type BrowserPlan = { kind: 'ws'; endpoint: string } | { kind: 'path'; path: string } | { kind: 'none'; reason: string } | { kind: 'off' };

function findIn(dir: string, names: string[], depth = 3): string | null {
  if (depth < 0 || !fs.existsSync(dir)) return null;
  let entries: fs.Dirent[] = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return null; }
  for (const e of entries) if (e.isFile() && names.includes(e.name)) return path.join(dir, e.name);
  for (const e of entries) if (e.isDirectory()) { const hit = findIn(path.join(dir, e.name), names, depth - 1); if (hit) return hit; }
  return null;
}

export function browserPlan(env: NodeJS.ProcessEnv, cwd = process.cwd()): BrowserPlan {
  if (String(env.CLAIMTRACE_PROPERTY_AGENT ?? '').trim().toLowerCase() === 'off') return { kind: 'off' };
  const ws = String(env.CLAIMTRACE_BROWSER_WS ?? '').trim();
  if (ws) {
    try {
      const u = new URL(ws);
      if (u.protocol === 'wss:' || u.protocol === 'https:' || ((u.protocol === 'ws:' || u.protocol === 'http:') && isLoopback(u))) return { kind: 'ws', endpoint: ws };
    } catch { /* fall through */ }
    return { kind: 'none', reason: 'CLAIMTRACE_BROWSER_WS must be a wss:// address' };
  }
  const given = String(env.CLAIMTRACE_BROWSER_PATH ?? '').trim();
  if (given) return fs.existsSync(given) ? { kind: 'path', path: given } : { kind: 'none', reason: 'CLAIMTRACE_BROWSER_PATH points to a file that does not exist' };
  const shells = ['chrome-headless-shell', 'headless_shell'];
  const home = env.HOME ?? '';
  for (const dir of [path.join(cwd, 'node_modules', 'playwright-core', '.local-browsers'), env.PLAYWRIGHT_BROWSERS_PATH ?? '', home && path.join(home, '.cache', 'ms-playwright')]) {
    if (!dir || dir === '0') continue;
    const hit = findIn(dir, [...shells, 'chrome']);
    if (hit) return { kind: 'path', path: hit };
  }
  for (const p of ['/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome']) if (fs.existsSync(p)) return { kind: 'path', path: p };
  return { kind: 'none', reason: 'no browser is installed on this server (run npm run build on Render, or set CLAIMTRACE_BROWSER_PATH or CLAIMTRACE_BROWSER_WS)' };
}

// ---------------- map arithmetic for the ring ----------------

const ZOOM = 19;
/** Pixel offset of a point from the map centre at a zoom level (Web Mercator, 256 px tiles). */
export function pixelOffset(centre: Point, p: Point, zoom = ZOOM): { dx: number; dy: number } {
  const scale = 256 * 2 ** zoom;
  const y = (lat: number) => { const s = Math.sin((lat * Math.PI) / 180); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * scale; };
  return { dx: ((p.lng - centre.lng) / 360) * scale, dy: y(p.lat) - y(centre.lat) };
}
export const metresPerPixel = (lat: number, zoom = ZOOM) => (156543.03392 * Math.cos((lat * Math.PI) / 180)) / 2 ** zoom;

const COLOURS: Record<BuildingNearby['source'], string> = { osm: '#1d4ed8', open_buildings: '#ea580c', http: '#7e22ce' };
const SOURCE_NAMES: Record<BuildingNearby['source'], string> = { osm: 'OpenStreetMap building', open_buildings: 'Footprints file building', http: 'Outside source building' };

type Attr = string | number;
/** Escapes text for HTML or SVG: every value written into the overlay or the aerial page goes through this. */
export function escapeMarkup(v: Attr): string {
  return String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
/** One element with escaped attributes; children are elements made by this function or escaped text. */
function el(tag: string, attrs: Record<string, Attr>, children: string[] = []): string {
  const a = Object.entries(attrs).map(([k, v]) => ' ' + k + '="' + escapeMarkup(v) + '"').join('');
  return children.length ? '<' + tag + a + '>' + children.join('') + '</' + tag + '>' : '<' + tag + a + '/>';
}
const text = (v: Attr) => escapeMarkup(v);
const px = (n: number) => Number(n.toFixed(1));

/** The overlay drawn on the map: ring, address point, building dots and a legend. Plain SVG, no scripts. */
export function overlaySvg(input: Pick<AgentInput, 'point' | 'radiusM' | 'marks'>, width: number, height: number): string {
  const cx = width / 2; const cy = height / 2;
  const r = input.radiusM / metresPerPixel(input.point.lat);
  const dots = input.marks.slice(0, 200).map((mk) => {
    const o = pixelOffset(input.point, mk);
    return el('circle', { cx: px(cx + o.dx), cy: px(cy + o.dy), r: 6, fill: COLOURS[mk.source], stroke: 'white', 'stroke-width': 2 });
  });
  const used = [...new Set(input.marks.map((mk) => mk.source))];
  const font = { 'font-family': 'sans-serif', 'font-size': 12, fill: '#0f172a' };
  const legend = [
    el('rect', { x: 10, y: height - 34 - used.length * 18, width: 330, height: 26 + used.length * 18, rx: 6, fill: 'white', 'fill-opacity': 0.92, stroke: '#94a3b8' }),
    el('text', { x: 20, y: height - 16 - used.length * 18, ...font }, [text(`ClaimTrace: red ring = ${Math.round(input.radiusM)} m around the address point`)]),
    ...used.flatMap((s, i) => {
      const y = height - 14 - (used.length - 1 - i) * 18;
      return [el('circle', { cx: 26, cy: y - 4, r: 5, fill: COLOURS[s] }), el('text', { x: 38, y, ...font }, [text(SOURCE_NAMES[s])])];
    }),
  ];
  return el('svg', { xmlns: 'http://www.w3.org/2000/svg', width, height, style: 'position:absolute;left:0;top:0;pointer-events:none;z-index:10000' }, [
    el('circle', { cx, cy, r: px(r), fill: '#dc2626', 'fill-opacity': 0.08, stroke: '#dc2626', 'stroke-width': 3 }),
    ...dots,
    el('path', { d: `M${cx} ${cy} l-9 -22 a10 10 0 1 1 18 0 z`, fill: '#dc2626', stroke: 'white', 'stroke-width': 2 }),
    el('circle', { cx, cy: cy - 26, r: 3.5, fill: 'white' }),
    ...legend,
  ]);
}

/** A self-contained page of aerial tiles around the point (no scripts from anywhere). */
export function aerialPage(template: string, attribution: string, centre: Point, width: number, height: number): string {
  const scale = 2 ** ZOOM;
  const wx = ((centre.lng + 180) / 360) * scale * 256;
  const s = Math.sin((centre.lat * Math.PI) / 180);
  const wy = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * scale * 256;
  const left = wx - width / 2; const top = wy - height / 2;
  const tiles: string[] = [];
  for (let tx = Math.floor(left / 256); tx <= Math.floor((left + width) / 256); tx++) {
    for (let ty = Math.floor(top / 256); ty <= Math.floor((top + height) / 256); ty++) {
      const src = template.replace(/\{z\}|\{zoom\}/g, String(ZOOM)).replace('{x}', String(tx)).replace('{y}', String(ty));
      tiles.push(el('img', { src, alt: '', style: `position:absolute;left:${Math.round(tx * 256 - left)}px;top:${Math.round(ty * 256 - top)}px;width:256px;height:256px` }));
    }
  }
  const credit = el('div', { style: 'position:absolute;right:0;bottom:0;background:#fffc;font:11px sans-serif;padding:2px 6px' }, [text('Aerial photo: ' + attribution)]);
  const head = el('head', {}, [el('meta', { charset: 'utf-8' }), el('title', {}, [text('Aerial photo')])]);
  const body = el('body', { style: 'margin:0;background:#334155' }, [el('div', { id: 'map', style: `position:relative;width:${width}px;height:${height}px;overflow:hidden` }, [...tiles, credit])]);
  return '<!doctype html>' + el('html', {}, [head, body]);
}

// ---------------- running ----------------

/** How the agent names itself to the sites it opens. */
export const AGENT_NAME = 'ClaimTrace-property-agent/1.0 (+https://github.com/Naha1981/claim-trace)';
let queue: Promise<unknown> = Promise.resolve();
const VIEW = { width: 1100, height: 760 };

function save(dir: string, n: number, bytes: Buffer): AgentShot {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = `step-${n}.jpg`;
  fs.writeFileSync(path.join(dir, file), bytes, { mode: 0o600 });
  return { file, sha256: crypto.createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length };
}

export function propertyAgentFor(env: NodeJS.ProcessEnv = process.env): PropertyAgent {
  return (input) => {
    const run = queue.then(() => runOnce(input, env));
    queue = run.catch(() => undefined);
    return run;
  };
}

async function runOnce(input: AgentInput, env: NodeJS.ProcessEnv): Promise<AgentRun> {
  const plan = browserPlan(env);
  const empty = { steps: [], osm_search: null, blocked_hosts: [] };
  if (plan.kind === 'off') return { ...empty, browser: 'off', browser_note: 'The property agent\'s browser is switched off on this server (CLAIMTRACE_PROPERTY_AGENT=off), so no screenshots were taken.' };
  if (plan.kind === 'none') return { ...empty, browser: 'unavailable', browser_note: `No screenshots: ${plan.reason}.` };

  const site = mapSite(env);
  const origins = approvedOrigins(env);
  const blocked = new Set<string>();
  const steps: AgentStep[] = [];
  let osm_search: AgentRun['osm_search'] = null;
  const deadline = Date.now() + 75_000;
  const left = () => Math.max(1000, deadline - Date.now());

  let browser: import('playwright-core').Browser | null = null;
  try {
    const { chromium } = await import('playwright-core');
    browser = plan.kind === 'ws'
      ? await chromium.connectOverCDP(plan.endpoint, { timeout: 20_000 })
      : await chromium.launch({ executablePath: plan.path, timeout: 20_000, args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--no-zygote', '--renderer-process-limit=1', '--disable-extensions'] });
    // OpenStreetMap's usage policies ask automated visitors to say who they are.
    const userAgent = `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/${browser.version()} Safari/537.36 ${AGENT_NAME}`;
    const context = await browser.newContext({ viewport: VIEW, locale: 'en-ZA', serviceWorkers: 'block', acceptDownloads: false, userAgent });
    await context.route('**/*', (route) => {
      const req = route.request();
      const verdict = requestAllowed(req.url(), req.method(), origins, site);
      if (verdict.ok) return route.continue();
      try { blocked.add(new URL(req.url()).host || req.url().slice(0, 40)); } catch { blocked.add('unreadable address'); }
      return route.abort('blockedbyclient');
    });
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    const step = async (action: string, body: () => Promise<string>) => {
      const n = steps.length + 1;
      const at = new Date().toISOString();
      try {
        if (Date.now() > deadline) throw new Error('the 75-second limit was reached');
        const result = await body();
        const shot = save(input.dir, n, await page.screenshot({ type: 'jpeg', quality: 72, timeout: left() }));
        steps.push({ n, action, result, site: new URL(page.url()).host || 'ClaimTrace', ok: true, at, shot });
      } catch (e) {
        let shot: AgentShot | null = null;
        try { shot = save(input.dir, n, await page.screenshot({ type: 'jpeg', quality: 72, timeout: 5000 })); } catch { /* no picture */ }
        steps.push({ n, action, result: `Could not finish this step: ${String((e as Error).message ?? e).split('\n')[0].slice(0, 160)}`, site: (() => { try { return new URL(page.url()).host; } catch { return ''; } })(), ok: false, at, shot });
      }
    };
    const settle = async () => { await page.waitForLoadState('networkidle', { timeout: Math.min(8000, left()) }).catch(() => undefined); };

    await step(`Opened ${site.host} and typed the address in the search box`, async () => {
      await page.goto(site.toString(), { waitUntil: 'domcontentloaded', timeout: left() });
      const box = page.locator('.search_form input[name="query"]').first();
      await box.fill(input.address);
      await box.press('Enter');
      const entries = page.locator('.search_results_entry');
      await entries.first().waitFor({ timeout: Math.min(15_000, left()) });
      await settle();
      const links = page.locator('.search_results_entry a.set_position');
      const count = await links.count();
      if (!count) { osm_search = { found: false, results: 0, name: null, distance_m: null }; return `${site.host}'s own search found nothing for this address.`; }
      const first = links.first();
      const lat = Number(await first.getAttribute('data-lat')); const lng = Number(await first.getAttribute('data-lon'));
      const name = ((await first.textContent()) ?? '').replace(/\s+/g, ' ').trim().slice(0, 160) || null;
      const d = Number.isFinite(lat) && Number.isFinite(lng) ? Math.round(distanceKm(input.point, { lat, lng }) * 1000) : null;
      osm_search = { found: true, results: count, name, distance_m: d };
      return `${site.host}'s search found ${count === 1 ? '1 result' : `${count} results`}. First: ${name ?? 'unnamed'}${d !== null ? `, ${d} m from the point the address check used` : ''}.`;
    });

    if ((osm_search as AgentRun['osm_search'])?.found) {
      await step('Clicked the first search result', async () => {
        await page.locator('.search_results_entry a.set_position').first().click();
        await page.waitForTimeout(1500);
        await settle();
        return 'The map moved to OpenStreetMap\'s own answer for the address.';
      });
    }

    await step(`Zoomed to the address point and drew a ${Math.round(input.radiusM)} m ring with the buildings the sources found`, async () => {
      const at = `${input.point.lat.toFixed(6)}/${input.point.lng.toFixed(6)}`;
      const url = new URL(site.toString());
      url.searchParams.set('mlat', input.point.lat.toFixed(6)); url.searchParams.set('mlon', input.point.lng.toFixed(6));
      url.hash = `map=${ZOOM}/${at}`;
      await page.goto(url.toString(), { waitUntil: 'domcontentloaded', timeout: left() });
      await page.locator('#map').first().waitFor({ timeout: Math.min(10_000, left()) });
      await page.waitForTimeout(1200);
      await settle();
      const box = await page.locator('#map').first().boundingBox();
      if (!box) throw new Error('the map did not appear');
      const svg = overlaySvg(input, Math.round(box.width), Math.round(box.height));
      await page.evaluate(({ svgText }) => {
        const map = document.querySelector('#map') as HTMLElement | null;
        if (!map) return;
        const holder = document.createElement('div');
        holder.setAttribute('data-claimtrace-overlay', '1');
        holder.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:10000';
        const doc = new DOMParser().parseFromString(svgText, 'image/svg+xml');
        holder.appendChild(document.importNode(doc.documentElement, true));
        if (getComputedStyle(map).position === 'static') map.style.position = 'relative';
        map.appendChild(holder);
      }, { svgText: svg });
      return input.marks.length ? 'Drew the ring and a dot on every building the sources found around it.' : 'Drew the ring. The sources found no building around it.';
    });

    const aerial = aerialTiles(env);
    if (aerial) {
      await step('Opened aerial photos of the same spot and drew the same ring', async () => {
        await page.setContent(aerialPage(aerial.template, aerial.attribution, input.point, VIEW.width, VIEW.height), { waitUntil: 'load', timeout: left() });
        await settle();
        await page.evaluate(({ svgText }) => {
          const map = document.querySelector('#map');
          if (!map) return;
          const doc = new DOMParser().parseFromString(svgText, 'image/svg+xml');
          map.appendChild(document.importNode(doc.documentElement, true));
        }, { svgText: overlaySvg(input, VIEW.width, VIEW.height) });
        return `Aerial photos from ${aerial.attribution}.`;
      });
    }
    await context.close().catch(() => undefined);
    const ok = steps.filter((s) => s.ok).length;
    return {
      browser: 'ran', steps, osm_search, blocked_hosts: [...blocked].sort().slice(0, 30),
      browser_note: `The agent finished ${ok} of ${steps.length} steps in a real browser${blocked.size ? `; it blocked ${blocked.size} request${blocked.size === 1 ? '' : 's'} to sites that are not approved` : ''}.`,
    };
  } catch (e) {
    return { browser: 'failed', steps, osm_search, blocked_hosts: [...blocked].sort().slice(0, 30), browser_note: `The browser could not run: ${String((e as Error).message ?? e).split('\n')[0].slice(0, 200)}. The building sources still answered.` };
  } finally {
    if (browser) await browser.close().catch(() => undefined);
  }
}
