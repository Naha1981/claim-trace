import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import express from 'express';
import { NahaShieldStore } from './store';
import { workspaceIsolation } from './workspaceIsolation';
import { dataPath } from './dataPaths';

async function serve(original: NahaShieldStore, run: (url: string, calls: () => number) => Promise<void>) {
  const isolated = workspaceIsolation(original); const app = express(); let writes = 0;
  app.use('/api', isolated.middleware);
  app.get('/api/probe', (_req, res) => { const state = isolated.store.getSnapshot(); res.json({ org: state.org_id, threshold: state.anomaly_threshold_pct }); });
  app.post('/api/probe', async (_req, res) => { writes++; try { await isolated.store.updateAnomalyThreshold(48, 'head_of_forensics', 'synthetic'); res.json({ ok: true }); } catch { res.status(503).json({ error: 'Synthetic storage failure' }); } });
  app.get('/api/health', (_req, res) => res.json({ ok: true }));
  const server = app.listen(0, '127.0.0.1'); await new Promise<void>(resolve => server.once('listening', resolve));
  try { await run(`http://127.0.0.1:${(server.address() as any).port}`, () => writes); }
  finally { await new Promise<void>(resolve => server.close(() => resolve())); }
}

test('cached failed workspace gets503 on later reads/writes, healthy workspace stays isolated', async t => {
  const created: string[] = [];
  try { await serve(new NahaShieldStore(), async (url, calls) => {
    const first = await fetch(url + '/api/probe'); const cookie = first.headers.get('set-cookie')!.split(';')[0]; const state = await first.json();
    const file = dataPath('workspaces', state.org + '.json'); created.push(file); const before = fs.readFileSync(file, 'utf8');
    const fault = t.mock.method(fs, 'fsyncSync', () => { throw Error('PRIVATE_SYNTHETIC_DRIVER_PAYLOAD'); });
    try { assert.equal((await fetch(url + '/api/probe', { method: 'POST', headers: { cookie, origin: url } })).status, 503); }
    finally { fault.mock.restore(); }
    const read = await fetch(url + '/api/probe', { headers: { cookie } }); assert.equal(read.status, 503);
    const body = await read.json(); assert.deepEqual(body, { error: 'Workspace unavailable. No shared fallback was used.' });
    assert.equal((await fetch(url + '/api/probe', { method: 'POST', headers: { cookie, origin: url } })).status, 503);
    assert.equal(calls(), 1, 'failed cached workspace never re-enters write handler');
    assert.equal(fs.readFileSync(file, 'utf8'), before);
    const second = await fetch(url + '/api/probe'); assert.equal(second.status, 200); const other = await second.json();
    assert.notEqual(other.org, state.org); assert.equal(other.threshold, 75); created.push(dataPath('workspaces', other.org + '.json'));
  }); } finally { for (const file of created) fs.rmSync(file, { force: true }); }
});

test('failed original store cannot pass health bypass', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-latch-health-'));
  try {
    const original = new NahaShieldStore(); (original as any).stateFile = path.join(root, 'original.json'); await original.init();
    const fault = t.mock.method(fs, 'fsyncSync', () => { throw Error('synthetic failure'); });
    try { await assert.rejects(original.updateAnomalyThreshold(48, 'head_of_forensics', 'synthetic'), /LOCAL_STATE_WRITE_FAILED/); }
    finally { fault.mock.restore(); }
    await serve(original, async url => { const response = await fetch(url + '/api/health'); assert.equal(response.status, 503); assert.equal((await response.json()).ok, undefined); });
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
