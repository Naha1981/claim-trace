import assert from 'node:assert/strict';
import {test} from 'node:test';
import {
  readConnectedCallback,
  cleanCallbackUrl,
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

test('cleanCallbackUrl removes only the connected param', () => {
  assert.equal(cleanCallbackUrl('/tools', '?connected=gmail'), '/tools');
  assert.equal(cleanCallbackUrl('/tools', '?connected=gmail&tab=mine'), '/tools?tab=mine');
  assert.equal(cleanCallbackUrl('/tools', '?tab=mine&connected=gmail'), '/tools?tab=mine');
  assert.equal(cleanCallbackUrl('/tools', ''), '/tools');
  // base path (static preview) is preserved untouched
  assert.equal(cleanCallbackUrl('/claim-trace/tools', '?connected=slack'), '/claim-trace/tools');
});

test('classifyToolsError separates sign-in, key-not-configured and preview/network', () => {
  assert.equal(classifyToolsError(Error('AUTH_REQUIRED')), 'sign-in-required');
  assert.equal(classifyToolsError(Error('COMPOSIO_NOT_CONFIGURED')), 'not-configured');
  assert.equal(classifyToolsError(Error('TOOLS_API_404')), 'unavailable');
  assert.equal(classifyToolsError(Error('Failed to fetch')), 'unavailable');
  assert.equal(classifyToolsError('weird'), 'unavailable');
  assert.equal(classifyToolsError(undefined), 'unavailable');
});
