import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
import os from 'node:os';
import path from 'node:path';
import { NahaShieldStore } from './store';

async function isolated(run: (store: NahaShieldStore, file: string) => Promise<void>) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-core-atomic-'));
  try { const store = new NahaShieldStore('ws_' + 'ab'.repeat(16)); const file = path.join(root, 'state.json'); (store as any).stateFile = file; await store.init(); await run(store, file); }
  finally { fs.rmSync(root, { recursive: true, force: true }); }
}
test('partial snapshot write failure cannot truncate the saved core file', t => isolated(async (store, file) => {
  const before = fs.readFileSync(file); const original = fs.writeFileSync;
  const write = t.mock.method(fs, 'writeFileSync', (...args: Parameters<typeof fs.writeFileSync>) => {
    original(args[0], '{"cut":', args[2]); throw Error('synthetic partial-write failure');
  });
  try { await assert.rejects(store.updateAnomalyThreshold(48, 'head_of_forensics', 'synthetic'), /partial-write|LOCAL_STATE_WRITE_FAILED/); }
  finally { write.mock.restore(); }
  assert.equal(digest(fs.readFileSync(file)), digest(before));
}));
test('failed publish cannot replace old snapshot or acknowledge the mutation', t => isolated(async (store, file) => {
  const before = fs.readFileSync(file);
  const rename = t.mock.method(fs, 'renameSync', () => { throw Error('synthetic rename failure'); });
  try { await assert.rejects(store.updateAnomalyThreshold(48, 'head_of_forensics', 'synthetic'), /LOCAL_STATE_COMMIT_UNCERTAIN/); }
  finally { rename.mock.restore(); }
  assert.equal(digest(fs.readFileSync(file)), digest(before));
}));
test('successful mutation saves a complete reloadable core snapshot', () => isolated(async (store, file) => {
  await store.updateAnomalyThreshold(48, 'head_of_forensics', 'synthetic');
  const reload = new NahaShieldStore('ws_' + 'ab'.repeat(16)); (reload as any).stateFile = file; await reload.init();
  assert.equal(reload.getSnapshot().anomaly_threshold_pct, 48);
}));
test('serialization failure happens before any replacement', () => isolated(async (store, file) => {
  const before = digest(fs.readFileSync(file)); (store as any).state.synthetic_cycle = (store as any).state;
  await assert.rejects(store.updateAnomalyThreshold(48, 'head_of_forensics', 'synthetic'), /LOCAL_STATE_WRITE_FAILED/);
  assert.equal(digest(fs.readFileSync(file)), before);
}));
