import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ADAPTERS, adapterStatus } from '../integrations/catalogue';
import { DataSourcesView } from '../../components/DataSourcesView';
import { __setDataModeForTest } from '../uiSettings';
import { legacyWorkforceRedirectHref, ROUTE_REGISTRY } from '../../routes';

test('inventory: nine primary adapters and all four auxiliary repo adapters, in order', () => {
  assert.deepEqual(ADAPTERS.slice(0, 9).map(a => a.name), ['DHA NPR', 'BankservAfrica AVS-R', 'Telco SIM/RICA', 'HPCSA/SANC', 'CIPC', 'Court Registrar', 'AML/Sanctions', 'Cross-Insurer Pool', 'AI Model Host']);
  assert.deepEqual(ADAPTERS.slice(9).map(a => a.name), ['Public-record person search', 'Photo and video check', 'Address to map', 'Send a message']);
  assert.ok(ADAPTERS.slice(9).every(a => a.additional));
});
test('D5: no sample labels or provider names leak into real unconnected inventory', () => {
  for (const a of ADAPTERS) for (const effective of ['synthetic', 'off', 'blocked']) {
    const s = adapterStatus(a, false, a.kind ? [{ kind: a.kind, effective, provider_name: 'Synthetic provider' }] : []);
    assert.equal(s.state, a.restricted ? 'Disabled — requires POPIA s57' : 'Not connected — manual verification required');
    assert.equal(s.provider, '—');
  }
  assert.equal(adapterStatus(ADAPTERS[0], true, []).state, 'Synthetic sample (not live)');
  assert.equal(adapterStatus(ADAPTERS[0], false, [{ kind: 'home_affairs', effective: 'live', provider_name: 'Licensed provider' }]).state, 'Connected');
});
test('one heading, one table, all thirteen adapters, no check form in real and demo views', () => {
  for (const mode of ['synthetic', 'insurer'] as const) {
    __setDataModeForTest(mode);
    const html = renderToStaticMarkup(React.createElement(DataSourcesView, { activeRole: 'head_of_forensics' }));
    assert.equal((html.match(/<h[12][ >]/g) ?? []).length, 1);
    assert.equal((html.match(/<table/g) ?? []).length, 1);
    assert.match(html, /Additional adapters/);
    assert.doesNotMatch(html, /Run check|<form|<input|role="alert"|Made-up answers/);
    for (const a of ADAPTERS) assert.ok(html.includes(a.name));
    if (mode === 'insurer') assert.doesNotMatch(html, /Synthetic/);
  }
});
test('both old URLs resolve to Settings, preserving query and fragment', () => {
  for (const route of ['/data-sources', '/integrations'] as const) {
    assert.ok(ROUTE_REGISTRY.some((entry) => entry.route === route));
    assert.equal(legacyWorkforceRedirectHref(route, '?ui=v2', '#adapter'), '/settings/integrations?ui=v2#adapter');
  }
  assert.ok(ROUTE_REGISTRY.some((entry) => entry.route === '/settings/integrations'));
});
