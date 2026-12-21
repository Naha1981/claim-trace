import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { mountUiSettings, uiFlags, uiV2On } from './uiSettings';

// UX v2 (the insurers' new screens) sits behind one switch, off unless the hosting owner turns it on.

test('UI_V2 is off by default and only an explicit yes switches it on', () => {
  assert.equal(uiV2On({}), false);
  assert.equal(uiV2On({ NODE_ENV: 'production', CLAIMTRACE_DATA_MODE: 'synthetic' }), false);
  assert.equal(uiV2On({ CLAIMTRACE_UI_V2: 'maybe' }), false);
  assert.equal(uiV2On({ CLAIMTRACE_UI_V2: 'off' }), false);
  for (const v of ['on', 'ON', ' true ', '1', 'yes']) assert.equal(uiV2On({ CLAIMTRACE_UI_V2: v }), true, v);
  assert.deepEqual(uiFlags({}), { ui_v2: 'off', switch: 'CLAIMTRACE_UI_V2' });
});

test('GET /api/ui-flags is public, read-only, not cached, and leaves /api/ui-settings unchanged', async () => {
  const app = express();
  mountUiSettings(app, { CLAIMTRACE_UI_V2: 'on' });
  const server = app.listen(0);
  try {
    const port = (server.address() as { port: number }).port;
    const r = await fetch(`http://127.0.0.1:${port}/api/ui-flags`);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await r.json(), { ui_v2: 'on', switch: 'CLAIMTRACE_UI_V2' });
    assert.equal((await fetch(`http://127.0.0.1:${port}/api/ui-flags`, { method: 'POST' })).status, 404);
    const settings = await (await fetch(`http://127.0.0.1:${port}/api/ui-settings`)).json() as Record<string, unknown>;
    assert.equal('ui_v2' in settings, false, 'the older settings answer keeps its exact shape');
  } finally { server.close(); }
});
