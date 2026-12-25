import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { canOpenSettingsPage, canViewIntegrationStatus, makerCheckerHelp, settingsRoleWords } from './settingsAccess';
import { ASSIGNABLE_ROLES, SECOND_ADMIN_ROLES } from './tenantAuth';
import { connectorMessage, diagnosticCode, EXPIRED_SETTINGS_MESSAGE, SettingsRequestError, settingsErrorMessage, safeConnectorText, VERIFICATION_MESSAGE } from './settingsMessages';
import { ConnectionTechnicalDetails } from '../../components/ConnectionTechnicalDetails';

test('Forensics has exactly the Integration status grant, not blanket Settings access', () => {
  assert.equal(canViewIntegrationStatus('head_of_forensics'), true);
  assert.equal(canOpenSettingsPage('head_of_forensics', '/settings/integrations'), true);
  for (const path of ['/settings', '/tools', '/connected-agents', '/settings/users', '/settings/billing', '/settings/mfa']) assert.equal(canOpenSettingsPage('head_of_forensics', path), false, path);
  for (const role of ['policyholder', 'beneficiary', 'agent', 'nahalabs_support', 'unknown']) assert.equal(canViewIntegrationStatus(role), false);
  assert.ok(ASSIGNABLE_ROLES.includes('head_of_forensics'));
  assert.equal(settingsRoleWords('head_of_forensics'), 'Head of Forensics');
  assert.equal(settingsRoleWords('claims_manager'), 'Claims Manager');
  assert.deepEqual([...SECOND_ADMIN_ROLES], ['claims_manager', 'senior_investigator', 'head_of_recoveries', 'finance', 'legal']);
});
test('maker-checker helper is explicit and its theme colours meet AA in light and dark', () => {
  assert.match(makerCheckerHelp, /two different administrators/);
  assert.match(makerCheckerHelp, /Add another administrator → they sign in → they approve the pending role/);
  assert.match(makerCheckerHelp, /Claims Manager/); assert.doesNotMatch(makerCheckerHelp, /claims_manager/);
  const css = readFileSync('src/tokens.css', 'utf8');
  const colours = (name: string) => [...css.matchAll(new RegExp(`--ct-${name}:\\s*(#[0-9a-fA-F]{6})`, 'g'))].map(m => m[1]);
  const lum = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((s, v, i) => s + v * [.2126, .7152, .0722][i], 0);
  const ink = colours('ink'), surface = colours('surface'); assert.ok(ink.length >= 2);
  ink.forEach((v, i) => { const a = lum(v), b = lum(surface[i]); assert.ok((Math.max(a, b) + .05) / (Math.min(a, b) + .05) >= 4.5); });
});
test('MFA validation is not a session failure; real session expiry is explicit', () => {
  assert.equal(new SettingsRequestError(401, { error: { code: 'MFA_CODE_INVALID', message: 'That authenticator code did not match.' } }).message, VERIFICATION_MESSAGE);
  assert.equal(new SettingsRequestError(401, { error: 'AUTH_REQUIRED' }).message, EXPIRED_SETTINGS_MESSAGE);
  assert.match(new SettingsRequestError(401, { error: { code: 'INVALID_CREDENTIALS' } }).message, /email address or password/);
  assert.match(new SettingsRequestError(409, { error: 'CLOUD_MODEL_TIMEOUT' }).message, /too long/);
  const pending = new SettingsRequestError(403, { error: { code: 'AWAITING_SECOND_ADMIN', message: 'A second administrator still has to approve your role.' } });
  assert.match(pending.message, /second administrator/);
});
test('network, role denial and provider codes never appear in ordinary error text', () => {
  for (const raw of ['CLOUD_MODEL_TIMEOUT', 'BRIDGE_HTTP_ERROR', 'ROLE_NOT_ALLOWED', 'Failed to fetch']) {
    const plain = raw === 'Failed to fetch' ? settingsErrorMessage(new Error(raw)) : connectorMessage(raw);
    assert.doesNotMatch(plain, /CLOUD_MODEL_TIMEOUT|BRIDGE_HTTP_ERROR|ROLE_NOT_ALLOWED|Failed to fetch/);
  }
  assert.match(connectorMessage('CLOUD_MODEL_TIMEOUT'), /too long/);
  assert.match(connectorMessage('BRIDGE_HTTP_ERROR'), /connected service could not complete/);
  assert.match(new SettingsRequestError(403, { error: 'ROLE_NOT_ALLOWED' }).message, /organisation administrator/);
  assert.doesNotMatch(safeConnectorText('Provider failed: BRIDGE_HTTP_ERROR (502)'), /BRIDGE_HTTP_ERROR|502/);
  assert.equal(diagnosticCode({ error: { code: 'ROLE_NOT_ALLOWED' } }), 'ROLE_NOT_ALLOWED');
  assert.equal(diagnosticCode({ code: 'secret-token-not-a-code' }), undefined);
});
test('IT diagnostics start collapsed, use a whitelist and never dump JSON', () => {
  const html = renderToStaticMarkup(React.createElement(ConnectionTechnicalDetails, { code: 'CLOUD_MODEL_TIMEOUT', status: 502 }));
  assert.match(html, /Technical details for IT/); assert.match(html, /CLOUD_MODEL_TIMEOUT/);
  assert.doesNotMatch(html, /<details[^>]*\bopen|<pre|\{"/);
  assert.equal(renderToStaticMarkup(React.createElement(ConnectionTechnicalDetails, { code: 'secret-token-not-a-code', status: 999 })), '');
});
