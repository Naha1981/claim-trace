import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NahaShieldStore } from './store';

async function isolated(run: (store: NahaShieldStore, file: string, seed: any) => Promise<void>) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-local-core-'));
  try {
    const store = new NahaShieldStore('ws_' + 'cd'.repeat(16));
    const file = path.join(root, 'workspace.json');
    (store as any).stateFile = file;
    await run(store, file, structuredClone((store as any).state));
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
}
async function rejected(store: NahaShieldStore, file: string, content: Buffer | string) {
  fs.writeFileSync(file, content);
  const before = fs.readFileSync(file);
  await assert.rejects(store.init(), /LOCAL_STATE_UNAVAILABLE/);
  assert.deepEqual(fs.readFileSync(file), before, 'original bytes must not be replaced with seed state');
}

test('malformed/truncated JSON is preserved and refuses initialization', () => isolated(async (store, file) => {
  await rejected(store, file, '{"PRIVATE_SYNTHETIC_SENTINEL":');
}));
for (const value of [null, [], {}, 'synthetic', 42]) {
  test(`invalid top-level value refuses reseeding (${JSON.stringify(value)})`, () => isolated(async (store, file) => {
    await rejected(store, file, JSON.stringify(value));
  }));
}
test('same shape with foreign workspace owner is preserved, not silently replaced', () => isolated(async (store, file, seed) => {
  seed.org_id = 'ws_' + 'ef'.repeat(16);
  await rejected(store, file, JSON.stringify(seed));
}));
for (const field of ['claims_preview', 'ledger_entries', 'evidence_items', 'approval_workflows', 'agent_runs']) {
  test(`missing critical snapshot field is not filled by seed (${field})`, () => isolated(async (store, file, seed) => {
    delete seed[field]; await rejected(store, file, JSON.stringify(seed));
  }));
}
test('wrong collection member shape is refused before live state assignment', () => isolated(async (store, file, seed) => {
  seed.claims_preview = [null]; await rejected(store, file, JSON.stringify(seed));
}));
test('invalid UTF8 inside otherwise valid JSON is not silently normalised', () => isolated(async (store, file, seed) => {
  const text = JSON.stringify({ ...seed, org_name: 'REPLACE_ME' });
  await rejected(store, file, Buffer.concat([Buffer.from(text.split('REPLACE_ME')[0]), Buffer.from([255]), Buffer.from(text.split('REPLACE_ME')[1])]));
}));
test('existing state path must be a regular file', () => isolated(async (store, file) => {
  fs.mkdirSync(file);
  await assert.rejects(store.init(), /LOCAL_STATE_UNAVAILABLE/);
  assert.equal(fs.statSync(file).isDirectory(), true);
}));
test('dangling symlink is not mistaken for missing state', () => isolated(async (store, file) => {
  const target = file + '.absent'; fs.symlinkSync(target, file);
  await assert.rejects(store.init(), /LOCAL_STATE_UNAVAILABLE/);
  assert.equal(fs.lstatSync(file).isSymbolicLink(), true); assert.equal(fs.existsSync(target), false);
}));
test('valid existing state reloads without seed replacement', () => isolated(async (store, file, seed) => {
  seed.org_name = 'Existing synthetic workspace'; seed.anomaly_threshold_pct = 46;
  fs.writeFileSync(file, JSON.stringify(seed));
  await store.init();
  assert.equal(store.getSnapshot().org_name, seed.org_name);
  assert.equal(store.getSnapshot().anomaly_threshold_pct, 46);
}));
test('genuinely absent state still creates a first-run synthetic snapshot', () => isolated(async (store, file) => {
  await store.init();
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).org_id, store.getSnapshot().org_id);
}));

for (const [field, value] of [['approval_workflows', []], ['anomaly_threshold_pct', null], ['anomaly_threshold_pct', 101], ['tamper_backup_items', {}], ['psi_phase3_unlocked', true], ['org_name', 9]] as const) {
  test(`invalid scalar/container refused: ${field}/${JSON.stringify(value)}`, () => isolated(async (store, file, seed) => {
    seed[field] = value; await rejected(store, file, JSON.stringify(seed));
  }));
}
test('regular-target symlink is refused without altering target bytes', () => isolated(async (store, file, seed) => {
  const target = file + '.target'; const content = JSON.stringify(seed); fs.writeFileSync(target, content); fs.symlinkSync(target, file);
  await assert.rejects(store.init(), /LOCAL_STATE_UNAVAILABLE/);
  assert.equal(fs.readFileSync(target, 'utf8'), content); assert.equal(fs.lstatSync(file).isSymbolicLink(), true);
}));
test('read IO error cannot fall through to seed overwrite or disclose contents', t => isolated(async (store, file, seed) => {
  const content = JSON.stringify(seed); fs.writeFileSync(file, content);
  const read = t.mock.method(fs, 'readFileSync', () => { throw Error('PRIVATE_SYNTHETIC_DRIVER_PAYLOAD'); });
  try { await assert.rejects(store.init(), error => error instanceof Error && /LOCAL_STATE_UNAVAILABLE/.test(error.message) && !error.message.includes('PRIVATE_SYNTHETIC')); }
  finally { read.mock.restore(); }
  assert.equal(fs.readFileSync(file, 'utf8'), content);
}));
test('first-run exclusive creation cannot overwrite a file appearing after the read', t => isolated(async (store, file) => {
  const original = fs.writeFileSync;
  const write = t.mock.method(fs, 'writeFileSync', (...args: Parameters<typeof fs.writeFileSync>) => {
    if (args[0] === file && typeof args[2] === 'object' && args[2]?.flag === 'wx') original(file, 'OTHER_WRITER_SYNTHETIC_STATE');
    return original(...args);
  });
  try { await assert.rejects(store.init(), /LOCAL_STATE_UNAVAILABLE/); }
  finally { write.mock.restore(); }
  assert.equal(fs.readFileSync(file, 'utf8'), 'OTHER_WRITER_SYNTHETIC_STATE');
}));
