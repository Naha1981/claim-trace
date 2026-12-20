// Guard rails for the Dec 2026 redesign. These keep the menu short, the header
// quiet, internal names off screen and every old URL working.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { NAV_SECTIONS, PRIMARY_SECTIONS, MENU_PAGES, ALL_PAGES } from '../../src/navigation';
import { ROUTE_REGISTRY } from '../../src/routes';
import { EXPECTED_MENU, EXPECTED_SECTIONS, PRESERVED_ROUTES } from '../e2e/navigation-contract';

test('the rail has exactly five primary operating areas, in the agreed order', () => {
  assert.equal(PRIMARY_SECTIONS.length, 5, `${PRIMARY_SECTIONS.length} primary sections`);
  assert.deepEqual(PRIMARY_SECTIONS.map((s) => s.label), [...EXPECTED_SECTIONS]);
});

test('every page belongs to exactly one section and the menu matches the pinned contract', () => {
  const routes = ALL_PAGES.map((p) => p.route);
  assert.equal(new Set(routes).size, routes.length, 'a page is listed twice');
  assert.deepEqual(MENU_PAGES.map((p) => [p.label, p.route]).sort(), EXPECTED_MENU.map((p) => [p.label, p.path]).sort());
  for (const s of NAV_SECTIONS) assert.ok(s.pages.some((p) => p.route === s.home), `${s.label} lands on a page it does not own`);
});

test('every page has a one-sentence intro under the word budget', () => {
  for (const p of ALL_PAGES) {
    assert.ok(p.intro.trim().length > 0, `${p.route} has no intro`);
    assert.ok(p.intro.split(/\s+/).length <= 16, `${p.route} intro is too long`);
    assert.equal((p.intro.match(/[.!?](\s|$)/g) ?? []).length, 1, `${p.route} intro must be one sentence`);
  }
});

test('every URL that worked before the redesign still resolves', () => {
  const registered = (r: string) => ROUTE_REGISTRY.some((e) => e.route === r || (e.prefix && r.startsWith(e.route + '/')));
  for (const r of PRESERVED_ROUTES) assert.ok(registered(r), `${r} no longer resolves`);
  for (const p of ALL_PAGES) assert.ok(registered(p.route), `${p.route} is in the menu but not routed`);
});

test('the header shows at most four controls', () => {
  const src = fs.readFileSync('src/components/LayoutShell.tsx', 'utf8') + fs.readFileSync('src/components/shell/AlertsMenu.tsx', 'utf8');
  const marked = src.match(/data-header-control=""/g) ?? [];
  assert.ok(marked.length <= 4, `${marked.length} header controls`);
  const header = src.slice(src.indexOf('<header className="ct-top">'), src.indexOf('</header>'));
  assert.doesNotMatch(header, /mock-topnav|Quick modules/, 'a second top navigation came back');
});

test('the shell does not bring back inline "About this screen" blocks', () => {
  const shell = fs.readFileSync('src/components/LayoutShell.tsx', 'utf8');
  assert.doesNotMatch(shell, /<ScreenGuide\b/);
  assert.match(shell, /SYNTHETIC DATA, no real people · Leads, not findings · A person decides\./);
  // Every screen in the sample workspace carries the synthetic label in the header and the footer.
  assert.match(shell, /data-testid="synthetic-pill"[^>]*>SYNTHETIC DATA</);
});

// Internal names that mean nothing to an insurer, and the cloud project ID.
const BANNED = [/\bA2UI\b/, /\bAVS-R\b/, /\bBI-1663\b/, /PPR 2\+14/, /Triangulation & Signals/, /Language Lock/, /flavourly-27292/];
test('visible shell, navigation and Home copy carry no internal jargon or project IDs', () => {
  const files = ['src/navigation.ts', 'src/components/LayoutShell.tsx', 'src/components/shell/AlertsMenu.tsx', 'src/components/HomeView.tsx', 'src/components/LandingIntro.tsx', 'src/components/ScreenGuide.tsx'];
  for (const f of files) {
    const text = fs.readFileSync(f, 'utf8');
    for (const b of BANNED) assert.doesNotMatch(text, b, `${f} shows ${b}`);
  }
});

// Every screen, not just the shell. Comments are stripped; identifiers such as
// avs_r_status, bi1663_box24 or NEGATIVE_NRV_BLOCKED are stored codes and stay.
const SCREEN_BANNED = [...BANNED, /\bTriangulation\b/, /\bNRV\b(?!_)/, /(?<![\w_])[Ff]ixtures?\b(?!_)/];
test('no component shows internal jargon in visible copy', () => {
  const walk = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => d.isDirectory() ? walk(path.join(dir, d.name)) : /\.tsx$/.test(d.name) && !/\.test\./.test(d.name) ? [path.join(dir, d.name)] : []);
  const strip = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1').replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, '');
  const hits: string[] = [];
  for (const f of walk('src/components')) {
    const text = strip(fs.readFileSync(f, 'utf8'));
    for (const b of SCREEN_BANNED) {
      const m = text.match(b);
      if (m && !/NEGATIVE_NRV_BLOCKED/.test(text.slice(Math.max(0, (m.index ?? 0) - 9), (m.index ?? 0) + 12))) hits.push(`${f}: ${m[0]}`);
    }
  }
  assert.deepEqual(hits, []);
});

test('the Firebase project ID never reaches the browser bundle source', () => {
  const walk = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => d.isDirectory() ? walk(path.join(dir, d.name)) : /\.(tsx?|css)$/.test(d.name) ? [path.join(dir, d.name)] : []);
  for (const f of walk('src')) assert.doesNotMatch(fs.readFileSync(f, 'utf8'), /flavourly-27292/, f);
});
