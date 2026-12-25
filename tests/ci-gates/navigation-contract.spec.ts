import test from 'node:test';
import assert from 'node:assert/strict';
import { EXPECTED_MENU, EXPECTED_V2_MENU, SETTINGS_INVENTORY_CONTRACT } from '../e2e/navigation-contract';
import { resolveSpoken } from '../../src/lib/voice/voiceCommands';
import { V2_NAV } from '../../src/components/v2/nav';

// The grouped-menu migration removed duplicate entry points, not features.
// E2E compares this pinned contract to the real DOM and visits each route.
test('grouped navigation contract stays complete, distinct and local', () => {
  // The 41 destinations of the old menu, plus /executive (the former Value overview),
  // plus Investigation rooms and the Agent operations hub (8 Dec 2026),
  // plus Intake snapshot, Close & reconcile and Proposed internal controls (10 Dec 2026),
  // plus Before payout, Claimant portal and AI governance (11 Dec 2026),
  // plus Data sources (13 Dec 2026).
  assert.equal(EXPECTED_MENU.length, 24);
  assert.equal(new Set(EXPECTED_MENU.map(page => page.path)).size, 24);
  assert.equal(new Set(EXPECTED_MENU.map(page => page.label)).size, 24);
  for (const page of EXPECTED_MENU) {
    assert.match(page.path, /^\/(?!\/)/);
    assert.equal(new URL(page.path, 'https://synthetic.invalid').origin, 'https://synthetic.invalid');
    assert.ok(page.label.trim());
  }
});

test('UX v2 ten-item sidebar stays pinned to its plain-language destinations', () => {
  assert.deepEqual(
    V2_NAV.map(({ id, label, route }) => ({ id, label, path: route })),
    EXPECTED_V2_MENU,
  );
  assert.equal(V2_NAV.length, 10);
  assert.equal(V2_NAV.some((item) => item.id === 'integrations'), false);
  assert.equal(V2_NAV.findIndex((item) => item.id === 'reports'), V2_NAV.findIndex((item) => item.id === 'savings') + 1);
});

test('each pinned menu name resolves to its own destination, not a loose partial match', () => {
  const pages = EXPECTED_MENU.map(page => ({ label: page.label, route: page.path }));
  for (const page of pages) {
    const spoken = page.label;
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


test('Forensics inventory stays in Admin & Connections without granting Settings administration', async () => {
  const { canonicalRoute, sectionFor } = await import('../../src/navigation');
  const { canOpenSettingsPage } = await import('../../src/lib/auth/settingsAccess');
  const contract = SETTINGS_INVENTORY_CONTRACT;
  assert.equal(canonicalRoute(contract.path), contract.canonicalPath);
  assert.equal(sectionFor(contract.path).id, contract.section);
  assert.equal(canOpenSettingsPage(contract.readOnlyRole, contract.path), true);
  for (const path of contract.deniedPaths) assert.equal(canOpenSettingsPage(contract.readOnlyRole, path), false, path);
});
