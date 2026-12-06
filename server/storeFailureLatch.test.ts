import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { NahaShieldStore } from './store';

const sha = (file: string) => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
async function isolated(run: (store: NahaShieldStore, file: string) => Promise<void>) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-store-latch-'));
  try { const store = new NahaShieldStore('ws_' + 'bc'.repeat(16)); const file = path.join(root, 'state.json'); (store as any).stateFile = file; await store.init(); await run(store, file); }
  finally { fs.rmSync(root, { recursive: true, force: true }); }
}
async function failWrite(t: any, store: NahaShieldStore) {
  const sync = t.mock.method(fs, 'fsyncSync', () => { throw Error('synthetic disk failure'); });
  try { await assert.rejects(store.updateAnomalyThreshold(48, 'head_of_forensics', 'synthetic'), /LOCAL_STATE_WRITE_FAILED/); }
  finally { sync.mock.restore(); }
}

test('later mutation cannot save failed command memory after filesystem recovers', t => isolated(async (store, file) => {
  const before = sha(file); await failWrite(t, store);
  await assert.rejects(store.updateAnomalyThreshold(52, 'head_of_forensics', 'synthetic'), /STORE_UNAVAILABLE/);
  assert.equal(sha(file), before);
}));
test('snapshot and agent-context reads refuse dirty memory after failed write', t => isolated(async (store) => {
  const claim = store.getSnapshot().claims_preview[0].claim_id;
  await failWrite(t, store);
  assert.throws(() => store.getSnapshot(), /STORE_UNAVAILABLE/);
  assert.throws(() => store.getClaimAgentContext(claim), /STORE_UNAVAILABLE/);
}));
test('health ping cannot claim a failed local store is OK', t => isolated(async store => {
  await failWrite(t, store); await assert.rejects(store.pingStore(), /STORE_UNAVAILABLE/);
}));
test('same-instance init cannot clear failure or retry the dirty projection', t => isolated(async (store, file) => {
  const before = sha(file); await failWrite(t, store);
  await assert.rejects(store.init(), /STORE_UNAVAILABLE/); assert.equal(sha(file), before);
}));
test('business validation rejection does not poison a healthy store', () => isolated(async store => {
  await assert.rejects(store.updateAnomalyThreshold(1, 'head_of_forensics', 'synthetic'), /threshold/);
  await store.updateAnomalyThreshold(52, 'head_of_forensics', 'synthetic');
  assert.equal(store.getSnapshot().anomaly_threshold_pct, 52);
}));

test('uncertain publication latches instance without rolling back complete disk state', t => isolated(async (store, file) => {
  const sync = fs.fsyncSync;
  const fault = t.mock.method(fs, 'fsyncSync', (fd: number) => { if (fs.fstatSync(fd).isDirectory()) throw Error('synthetic directory-sync failure'); sync(fd); });
  try { await assert.rejects(store.updateAnomalyThreshold(48, 'head_of_forensics', 'synthetic'), /LOCAL_STATE_COMMIT_UNCERTAIN/); }
  finally { fault.mock.restore(); }
  const published = sha(file); assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).anomaly_threshold_pct, 48);
  assert.throws(() => store.getSnapshot(), /STORE_UNAVAILABLE/);
  await assert.rejects(store.updateAnomalyThreshold(52, 'head_of_forensics', 'synthetic'), /STORE_UNAVAILABLE/);
  assert.equal(sha(file), published);
  const fresh = new NahaShieldStore('ws_' + 'bc'.repeat(16)); (fresh as any).stateFile = file; await fresh.init();
  assert.equal(fresh.getSnapshot().anomaly_threshold_pct, 48, 'new instance reads visible commit; no invented rollback');
}));
test('serialization failure cannot be cleared by repairing memory in the same instance', () => isolated(async (store, file) => {
  const before = sha(file); (store as any).state.synthetic_cycle = (store as any).state;
  await assert.rejects(store.updateAnomalyThreshold(48, 'head_of_forensics', 'synthetic'), /LOCAL_STATE_WRITE_FAILED/);
  delete (store as any).state.synthetic_cycle;
  await assert.rejects(store.init(), /STORE_UNAVAILABLE/); assert.throws(() => store.getSnapshot(), /STORE_UNAVAILABLE/);
  assert.equal(sha(file), before);
}));
test('failed initialization blocks constructor seed reads even after the file is repaired', () => isolated(async (healthy, file) => {
  const content = fs.readFileSync(file); fs.writeFileSync(file, '{"synthetic-corrupt":');
  const failed = new NahaShieldStore('ws_' + 'bc'.repeat(16)); (failed as any).stateFile = file;
  await assert.rejects(failed.init(), /LOCAL_STATE_UNAVAILABLE/);
  assert.throws(() => failed.getSnapshot(), /STORE_UNAVAILABLE/);
  fs.writeFileSync(file, content);
  await assert.rejects(failed.init(), /STORE_UNAVAILABLE/);
  assert.equal(healthy.getSnapshot().anomaly_threshold_pct, 75);
}));
test('fresh instance after a known prepublish failure reloads old state, not dirty memory', t => isolated(async (store, file) => {
  await failWrite(t, store);
  const fresh = new NahaShieldStore('ws_' + 'bc'.repeat(16)); (fresh as any).stateFile = file; await fresh.init();
  assert.equal(fresh.getSnapshot().anomaly_threshold_pct, 75);
  await fresh.updateAnomalyThreshold(52, 'head_of_forensics', 'synthetic');
  assert.equal(fresh.getSnapshot().anomaly_threshold_pct, 52);
  assert.throws(() => store.getSnapshot(), /STORE_UNAVAILABLE/);
}));
