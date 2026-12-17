// Keyboard-only walkthrough of a running ClaimTrace server (no mouse anywhere).
//   CT_CHROME=/path/to/chromium P2_BASE=http://127.0.0.1:3400 P2_STATE=state.json node qa/a11y/keyboard-walk.mjs <out dir>
// Signs in with Tab/typing/Enter only, then tabs through the sign-in page, the main shell and a claim.
// At every stop it records the focused element, its accessible name, and whether a visible focus
// indicator is drawn (outline or box-shadow differs from the unfocused look). Reports:
//   unnamed   - a focusable control with no accessible name (a screen reader says only "button")
//   no_ring   - focus lands somewhere with nothing visible to show it
//   trap      - focus stops moving (Tab keeps returning the same element)
// Screenshots of each screen go to the out dir (first-time-user walkthrough).
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { loadState, PASSWORD, BASE } from '../phase2/lib.mjs';

const OUT = process.argv[2] || 'qa/a11y/out';
fs.mkdirSync(OUT, { recursive: true });
const user = loadState().tenants.alpha.users.claims_manager;
const browser = await chromium.launch({ executablePath: process.env.CT_CHROME, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1366, height: 800 } });
const report = { base: BASE, at: new Date().toISOString(), screens: [] };

// What is focused, and does it look focused? Compares the focused style with the same element blurred.
const probe = () => page.evaluate(() => {
  const el = document.activeElement;
  if (!el || el === document.body) return { tag: 'body' };
  const name = (el.getAttribute('aria-label') || el.labels?.[0]?.innerText || el.getAttribute('title') || el.innerText || el.getAttribute('placeholder') || el.getAttribute('alt') || '').trim().replace(/\s+/g, ' ').slice(0, 80);
  const look = (s) => [s.outlineStyle, s.outlineWidth, s.outlineColor, s.boxShadow, s.borderColor, s.backgroundColor, s.textDecorationLine].join('|');
  const focused = look(getComputedStyle(el));
  const id = el.id || el.getAttribute('data-testid') || '';
  el.blur();
  const blurred = look(getComputedStyle(el));
  el.focus({ preventScroll: true });
  const s = getComputedStyle(el);
  const ring = focused !== blurred || (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0);
  const r = el.getBoundingClientRect();
  return { tag: el.tagName.toLowerCase(), role: el.getAttribute('role') || '', type: el.getAttribute('type') || '', name, id, ring, visible: r.width > 0 && r.height > 0, key: `${el.tagName}|${id}|${name}|${Math.round(r.x)},${Math.round(r.y)}` };
});

async function walk(screen, maxStops = 60) {
  const stops = []; let same = 0; let last = '';
  for (let i = 0; i < maxStops; i++) {
    await page.keyboard.press('Tab');
    const p = await probe();
    if (p.key === last) { same++; if (same >= 3) { stops.push({ ...p, trap: true }); break; } } else same = 0;
    last = p.key;
    if (stops.some((s) => s.key === p.key) && i > 5) break; // wrapped round to the start
    stops.push(p);
  }
  const issues = {
    unnamed: stops.filter((s) => s.tag !== 'body' && !s.name).map((s) => `${s.tag}${s.role ? `[${s.role}]` : ''}#${s.id}`),
    no_ring: stops.filter((s) => s.tag !== 'body' && !s.ring).map((s) => `${s.tag} "${s.name}"`),
    hidden_focus: stops.filter((s) => s.tag !== 'body' && !s.visible).map((s) => `${s.tag} "${s.name}"`),
    trap: stops.some((s) => s.trap),
  };
  await page.screenshot({ path: path.join(OUT, `${String(report.screens.length + 1).padStart(2, '0')}-${screen}.png`) });
  report.screens.push({ screen, url: page.url(), stops: stops.length, issues, order: stops.map((s) => `${s.tag}${s.role ? `[${s.role}]` : ''} "${s.name}"${s.ring ? '' : ' (NO RING)'}`) });
}

// Moves focus with Tab until the focused element matches, then returns true (keyboard only).
async function tabTo(match, max = 80) {
  for (let i = 0; i < max; i++) { await page.keyboard.press('Tab'); const p = await probe(); if (match(p)) return true; }
  return false;
}

await page.goto(BASE + '/', { waitUntil: 'load' });
await page.waitForSelector('input[type=email]');
await walk('sign-in-page', 30);
await page.goto(BASE + '/', { waitUntil: 'load' });
await page.waitForSelector('input[type=email]');
const signin = { email: await tabTo((p) => p.type === 'email') };
if (signin.email) { await page.keyboard.type(user.email); await page.keyboard.press('Tab'); await page.keyboard.type(PASSWORD('alpha', user.role)); await page.keyboard.press('Enter'); }
await page.waitForTimeout(2500);
await page.waitForTimeout(1000);
signin.signed_in = await page.evaluate(() => !/sign in/i.test(document.querySelector('h1,h2')?.textContent || '') && !!document.querySelector('nav, [role="navigation"], main'));
report.keyboard_sign_in = signin;
await walk('main-shell', 80);
// Skip link: the very first Tab on a fresh load should offer a way past the navigation.
await page.goto(BASE + '/', { waitUntil: 'load' });
await page.waitForTimeout(1500);
await page.keyboard.press('Tab');
report.first_tab_after_sign_in = await probe();
// Open the first claim with the keyboard only.
await page.goto(BASE + '/', { waitUntil: 'load' });
await page.waitForTimeout(1500);
report.open_claim = await tabTo((p) => /^(POL|CLM)-/.test(p.name), 200);
if (report.open_claim) { await page.keyboard.press('Enter'); await page.waitForTimeout(1500); await walk('claim', 60); }
await browser.close();
fs.writeFileSync(path.join(OUT, 'keyboard-walk.json'), JSON.stringify(report, null, 2));
const sum = report.screens.map((s) => ({ screen: s.screen, stops: s.stops, unnamed: s.issues.unnamed.length, no_ring: s.issues.no_ring.length, hidden_focus: s.issues.hidden_focus.length, trap: s.issues.trap }));
console.log(JSON.stringify({ keyboard_sign_in: report.keyboard_sign_in, first_tab_after_sign_in: `${report.first_tab_after_sign_in.tag} "${report.first_tab_after_sign_in.name}"`, open_claim_by_keyboard: report.open_claim, screens: sum }, null, 1));
