import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { aiAgentsMenuOn, mountUiSettings, uiSettings } from './uiSettings';

test('AI agents menu: one switch, hidden by default only on the hosted synthetic demo', () => {
  // Hosted demo (render.test.yaml / render.demo.yaml settings): hidden unless switched on.
  assert.equal(aiAgentsMenuOn({ NODE_ENV: 'production', CLAIMTRACE_DATA_MODE: 'synthetic' }), false);
  assert.equal(aiAgentsMenuOn({ NODE_ENV: 'production', CLAIMTRACE_DATA_MODE: 'synthetic', CLAIMTRACE_AI_AGENTS_MENU: 'on' }), true);
  // Local, test and pilot copies: shown unless switched off.
  assert.equal(aiAgentsMenuOn({}), true);
  assert.equal(aiAgentsMenuOn({ NODE_ENV: 'production' }), true);
  assert.equal(aiAgentsMenuOn({ NODE_ENV: 'production', CLAIMTRACE_DATA_MODE: 'insurer' }), true);
  assert.equal(aiAgentsMenuOn({ CLAIMTRACE_AI_AGENTS_MENU: 'off' }), false);
  assert.equal(aiAgentsMenuOn({ CLAIMTRACE_AI_AGENTS_MENU: ' OFF ' }), false);
  // Anything unclear falls back to the default.
  assert.equal(aiAgentsMenuOn({ CLAIMTRACE_AI_AGENTS_MENU: 'maybe' }), true);
});

test('GET /api/ui-settings is public, read-only and not cached', async () => {
  const app = express();
  mountUiSettings(app, { NODE_ENV: 'production', CLAIMTRACE_DATA_MODE: 'synthetic' });
  const server = app.listen(0);
  try {
    const port = (server.address() as { port: number }).port;
    const r = await fetch(`http://127.0.0.1:${port}/api/ui-settings`);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await r.json(), { ai_agents_menu: 'off', switch: 'CLAIMTRACE_AI_AGENTS_MENU', data_mode: 'synthetic' });
    assert.equal((await fetch(`http://127.0.0.1:${port}/api/ui-settings`, { method: 'POST' })).status, 404);
  } finally { server.close(); }
});

test('ui-settings tells the screens when they show an insurer\'s own claims', () => {
  assert.equal(uiSettings({ CLAIMTRACE_DATA_MODE: 'insurer' }).data_mode, 'insurer');
  assert.equal(uiSettings({}).data_mode, 'synthetic');
  assert.equal(uiSettings({ CLAIMTRACE_DATA_MODE: 'synthetic' }).data_mode, 'synthetic');
});
