import test from 'node:test';
import assert from 'node:assert/strict';
import { EXPECTED_MENU } from '../e2e/navigation-contract';
import { resolveSpoken } from '../../src/lib/voice/voiceCommands';

// The grouped-menu migration removed duplicate entry points, not features.
// E2E compares this pinned contract to the real DOM and visits each route.
test('grouped navigation contract stays complete, distinct and local', () => {
  // Finding reviews and Evidence & value add two destinations to the prior 38-page menu; Verification costs adds one more.
  assert.equal(EXPECTED_MENU.length, 41);
  assert.equal(new Set(EXPECTED_MENU.map(page => page.path)).size, 41);
  assert.equal(new Set(EXPECTED_MENU.map(page => page.label)).size, 41);
  for (const page of EXPECTED_MENU) {
    assert.match(page.path, /^\/(?!\/)/);
    assert.equal(new URL(page.path, 'https://synthetic.invalid').origin, 'https://synthetic.invalid');
    assert.ok(page.label.trim());
  }
});

test('each pinned menu name resolves to its own destination, not a loose partial match', () => {
  const pages = EXPECTED_MENU.map(page => ({ label: page.label, route: page.path }));
  for (const page of pages) {
    const spoken = page.route === '/tools' ? 'Connected accounts' : page.label;
    assert.equal(resolveSpoken('open ' + spoken, pages)?.href, page.route, spoken);
  }
});

test('menu-name commands containing approve, reject, pay, send, hold or delete are refused', () => {
  const pages = EXPECTED_MENU.map(page => ({ label: page.label, route: page.path }));
  for (const page of pages) {
    for (const action of ['approve payment', 'reject the claim', 'pay the beneficiary', 'send a demand', 'hold payment', 'delete evidence']) {
      assert.equal(resolveSpoken(`open ${page.label} and ${action}`, pages), null);
    }
  }
});
