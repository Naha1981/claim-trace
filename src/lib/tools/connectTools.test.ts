import assert from 'node:assert/strict';
import {test} from 'node:test';
import {
  LIVE_TOOLKIT_FOR_PANEL,
  liveSearchErrorText,
  readConnectedCallback,
  cleanCallbackUrl,
  readComposioReturn,
  classifyToolsError,
  TOOL_CATALOG,
} from './connectTools';

test('connected callback returns the toolkit only for known slugs', () => {
  assert.equal(readConnectedCallback('?connected=gmail'), 'gmail');
  assert.equal(readConnectedCallback('?connected=slack'), 'slack');
  for (const t of TOOL_CATALOG) {
    assert.equal(readConnectedCallback('?connected=' + t.toolkit), t.toolkit);
  }
  assert.equal(readConnectedCallback('?connected=evil'), null);
  assert.equal(readConnectedCallback('?connected='), null);
  assert.equal(readConnectedCallback('?other=1'), null);
  assert.equal(readConnectedCallback(''), null);
});

test('connected callback is read alongside other params', () => {
  assert.equal(readConnectedCallback('?foo=1&connected=notion&bar=2'), 'notion');
});

test('cleanCallbackUrl removes only the Composio return params', () => {
  assert.equal(cleanCallbackUrl('/tools', '?connected=gmail'), '/tools');
  assert.equal(cleanCallbackUrl('/tools', '?connected=gmail&tab=mine'), '/tools?tab=mine');
  assert.equal(cleanCallbackUrl('/tools', '?tab=mine&connected=gmail'), '/tools?tab=mine');
  assert.equal(cleanCallbackUrl('/tools', ''), '/tools');
  // Composio's own return params are stripped too
  assert.equal(cleanCallbackUrl('/tools', '?status=success&connected_account_id=ca_123'), '/tools');
  assert.equal(cleanCallbackUrl('/tools', '?status=success&connected_account_id=ca_123&tab=mine'), '/tools?tab=mine');
  // base path (static preview) is preserved untouched
  assert.equal(cleanCallbackUrl('/claim-trace/tools', '?connected=slack'), '/claim-trace/tools');
});

test('readComposioReturn accepts our connected param and Composio-owned params', () => {
  assert.deepEqual(readComposioReturn('?connected=gmail'), { returned: true, toolkit: 'gmail' });
  assert.deepEqual(readComposioReturn('?connected=nope'), { returned: false, toolkit: null });
  assert.deepEqual(
    readComposioReturn('?status=success&connected_account_id=ca_LCY-3QqnyykK'),
    { returned: true, toolkit: null },
  );
  assert.deepEqual(readComposioReturn('?status=failed'), { returned: false, toolkit: null });
  assert.deepEqual(readComposioReturn(''), { returned: false, toolkit: null });
});

test('classifyToolsError separates sign-in, key-not-configured and preview/network', () => {
  assert.equal(classifyToolsError(Error('AUTH_REQUIRED')), 'sign-in-required');
  assert.equal(classifyToolsError(Error('COMPOSIO_NOT_CONFIGURED')), 'not-configured');
  assert.equal(classifyToolsError(Error('TOOLS_API_404')), 'unavailable');
  assert.equal(classifyToolsError(Error('Failed to fetch')), 'unavailable');
  assert.equal(classifyToolsError('weird'), 'unavailable');
  assert.equal(classifyToolsError(undefined), 'unavailable');
});

// ---------- Live search helpers (demo only) ----------

test('only six sample panels map to live-searchable toolkits', () => {
  assert.deepEqual(Object.values(LIVE_TOOLKIT_FOR_PANEL).sort(), ['gmail', 'googlecalendar', 'googledrive', 'notion', 'outlook', 'slack']);
  assert.equal(LIVE_TOOLKIT_FOR_PANEL.teams, undefined);
});

test('live search errors become plain language and never claim success', () => {
  assert.match(liveSearchErrorText('QUERY_HAS_ID_OR_ACCOUNT_NUMBER'), /never leave ClaimTrace/);
  assert.match(liveSearchErrorText('NOT_CONNECTED:gmail'), /not connected/);
  assert.match(liveSearchErrorText('LIVE_SEARCH_OFF'), /switched off/);
  assert.match(liveSearchErrorText('COMPOSIO_HTTP_500'), /did not answer/);
});
