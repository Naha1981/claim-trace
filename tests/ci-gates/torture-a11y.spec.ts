// Torture test, 14 Dec 2026: accessibility and phone-width fixes found by the axe crawl of all 67 screens.
// Each check fails on the code before the fix.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (f: string) => fs.readFileSync(f, 'utf8');
const lum = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };

test('tables scroll inside their box on a 375px phone (screen-reader labels cannot escape)', () => {
  assert.match(read('src/design.css'), /\.ct-table-wrap \{[^}]*overflow-x: auto;[^}]*position: relative;/);
});

test('light theme keeps white text on strong green panels and dark text on white cards', () => {
  const css = read('src/design.css');
  assert.match(css, /\[class\*="bg-emerald-8"\]\)\.text-white[^{]*\{ color: var\(--ct-on-primary\) !important; \}/);
  assert.match(css, /\.bg-white:is\(\.text-slate-700, \.text-slate-800, \.text-slate-900\)/);
});

test('network table headings are not faded below AA contrast', () => {
  const th = read('src/network.css').match(/\.network-table th\{text-align:left[^}]*\}/)?.[0] ?? '';
  assert.ok(th, 'heading rule present');
  assert.doesNotMatch(th, /opacity/);
});

test('the selected research tab meets 4.5:1 on its tinted background', () => {
  const rule = read('src/components/forensic-desk.css').match(/\.fd-tabs button\[aria-current=page\]\{[^}]*color:(#[0-9a-f]{6})/i);
  assert.ok(rule);
  assert.ok(contrast(rule![1], '#ecf1f4') >= 4.5, `contrast ${contrast(rule![1], '#ecf1f4').toFixed(2)}`);
});

test('the room message list can be scrolled with the keyboard', () => {
  assert.match(read('src/components/rooms/RoomsView.tsx'), /<ol className="ct-chat-list"[^>]*tabIndex=\{0\}/);
});
