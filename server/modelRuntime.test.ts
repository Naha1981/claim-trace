import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import {
  checkSessionIo, cachedFileStatus, localModelStatus, modelManifest, ModelUnavailable, oneAtATime,
  verifyModelFile, withTimeout,
} from './modelRuntime';

const tmpFile = (content: string) => {
  const p = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ct-runtime-')), 'm.bin');
  fs.writeFileSync(p, content);
  return p;
};
const sha = (s: string) => createHash('sha256').update(s).digest('hex');

test('every pinned model states revision, licence, runtime, timeout, memory budget and failure behaviour', () => {
  for (const m of modelManifest().models) {
    for (const k of ['id', 'purpose', 'repo', 'revision', 'licence', 'runtime', 'install_env', 'failure'] as const) assert.ok(String(m[k]).length > 0, `${m.id} ${k}`);
    assert.ok(m.timeout_ms > 0 && m.memory_budget_mb > 0, m.id);
  }
});

test('verifyModelFile: size and digest must both match; a replaced file is checked again', async () => {
  const p = tmpFile('weights-v1');
  const entry = { path: 'm', dest: 'models/m', bytes: 10, sha256: sha('weights-v1') };
  assert.equal(cachedFileStatus(p), 'not_yet_verified');
  assert.equal(await verifyModelFile(p, entry), null);
  assert.equal(cachedFileStatus(p), 'verified');
  fs.writeFileSync(p, 'weights-v2');
  fs.utimesSync(p, new Date(), new Date(Date.now() + 5000));
  assert.equal(await verifyModelFile(p, entry), 'digest_mismatch');
  assert.equal(cachedFileStatus(p), 'mismatch');
  assert.equal(await verifyModelFile(p, { ...entry, bytes: 11 }), 'digest_mismatch', 'cached until the file changes');
  assert.equal(await verifyModelFile(p + '.none', entry), 'not_installed');
});

test('checkSessionIo: accepts the expected graph, names the first difference otherwise', () => {
  const io = { inputs: [{ type: 'float32', shape: [-1, 3, 384, 384] }], outputs: [{ type: 'float32', last_dim: 1 }] };
  const good = { inputNames: ['pixel_values'], outputNames: ['logits'],
    inputMetadata: [{ name: 'pixel_values', type: 'float32', shape: ['batch', 3, 384, 384] }],
    outputMetadata: [{ name: 'logits', type: 'float32', shape: ['batch', 1] }] };
  assert.equal(checkSessionIo(good, io), null);
  assert.equal(checkSessionIo({ ...good, outputMetadata: [{ name: 'logits', type: 'float32', shape: ['batch', 2] }] }, io), 'output_shape');
  assert.equal(checkSessionIo({ ...good, inputMetadata: [{ name: 'x', type: 'float32', shape: ['batch', 3, 224, 224] }] }, io), 'input_shape');
  assert.equal(checkSessionIo({ ...good, inputMetadata: [{ name: 'x', type: 'uint8', shape: ['batch', 3, 384, 384] }] }, io), 'input_type');
  assert.equal(checkSessionIo({ ...good, inputMetadata: undefined }, io), 'input_count');
});

test('withTimeout: a slow run answers ModelUnavailable(timeout)', async () => {
  await assert.rejects(withTimeout(new Promise((r) => setTimeout(r, 200)), 20), (e: unknown) => e instanceof ModelUnavailable && e.reason === 'timeout');
  assert.equal(await withTimeout(Promise.resolve(7), 50), 7);
});

test('oneAtATime: runs in order, never in parallel, and answers busy beyond the waiting line', async () => {
  const run = oneAtATime(1);
  let active = 0;
  let peak = 0;
  const order: number[] = [];
  const job = (n: number) => async () => { active++; peak = Math.max(peak, active); await new Promise((r) => setTimeout(r, 15)); order.push(n); active--; return n; };
  const a = run(job(1));
  const b = run(job(2));
  await assert.rejects(run(job(3)), (e: unknown) => e instanceof ModelUnavailable && e.reason === 'busy');
  assert.deepEqual(await Promise.all([a, b]), [1, 2]);
  assert.deepEqual(order, [1, 2]);
  assert.equal(peak, 1);
  assert.equal(await run(job(4)), 4, 'line frees up after work finishes');
  await assert.rejects(run(async () => { throw Error('boom'); }), /boom/);
  assert.equal(await run(job(5)), 5, 'a failed run does not block the next one');
});

test('localModelStatus: a short code per pinned model, no paths', () => {
  const s = localModelStatus();
  assert.deepEqual(Object.keys(s).sort(), modelManifest().models.map((m) => m.id).sort());
  for (const v of Object.values(s)) assert.match(v, /^(not_installed|installed|verified|mismatch)$/);
  assert.equal(JSON.stringify(s).includes('/'), false);
});
