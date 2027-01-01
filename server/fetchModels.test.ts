// scripts/fetch-models.mjs: pinned revisions, digest checks and atomic install, exercised against
// a local HTTP server on 127.0.0.1 (no Hugging Face, no network).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createHash, pbkdf2 } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { readManifest, installFile, checkFile, sourceUrl } from '../scripts/fetch-models.mjs';

const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const gitSha1 = (b: Buffer) => createHash('sha1').update(`blob ${b.length}\0`).update(b).digest('hex');
const quiet = () => {};

async function serve(handler: http.RequestListener) {
  const server = http.createServer(handler);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { base, close: () => new Promise<void>((r) => server.close(() => r())) };
}
const model = (file: object) => ({ id: 'test-model', repo: 'org/test-model', revision: 'a'.repeat(40), licence: 'MIT', files: [file] });

test('manifest: every model is pinned to a 40-character commit with exact size, digest and an allowed licence', () => {
  const m = readManifest();
  assert.ok(m.models.length >= 3);
  for (const entry of m.models) {
    assert.match(entry.revision, /^[0-9a-f]{40}$/, entry.id);
    assert.doesNotMatch(entry.licence, /nc|non-commercial/i, entry.id);
    for (const f of entry.files) {
      assert.ok(f.dest.startsWith('models/'), f.dest);
      assert.ok(f.sha256 || f.git_blob_sha1, `${entry.id} ${f.path} digest`);
    }
  }
  assert.ok(m.excluded.some((e: { repo: string }) => e.repo === 'microsoft/layoutlmv3-base'), 'LayoutLMv3 stays excluded');
  assert.ok(!m.models.some((e: { repo: string }) => /layoutlm/i.test(e.repo)));
});

test('manifest: a mutable revision, a non-commercial licence or an excluded repo is refused', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-manifest-'));
  const write = (models: object[], excluded: object[] = []) => {
    const p = path.join(dir, `m${Math.random()}.json`);
    fs.writeFileSync(p, JSON.stringify({ schema_version: 1, models, excluded }));
    return p;
  };
  const file = { path: 'x.onnx', dest: 'models/x.onnx', bytes: 1, sha256: 'b'.repeat(64) };
  assert.throws(() => readManifest(write([{ ...model(file), revision: 'main' }])), /pinned 40-character commit/);
  assert.throws(() => readManifest(write([{ ...model(file), licence: 'CC-BY-NC-SA-4.0' }])), /not allowed/);
  assert.throws(() => readManifest(write([model(file)], [{ repo: 'org/test-model' }])), /excluded/);
  assert.throws(() => readManifest(write([model({ ...file, dest: '../server/app.mjs' })])), /unsafe path/);
  assert.throws(() => readManifest(write([model({ path: 'x', dest: 'models/x', bytes: 1 })])), /pinned digest/);
});

test('download URL always names the pinned revision, never main', () => {
  const url = sourceUrl({ repo: 'buildborderless/CommunityForensics-DeepfakeDet-ViT', revision: 'ac6ee457bea904a373065754107451793b56db00' }, { path: 'onnx/model.onnx' });
  assert.equal(url, 'https://huggingface.co/buildborderless/CommunityForensics-DeepfakeDet-ViT/resolve/ac6ee457bea904a373065754107451793b56db00/onnx/model.onnx');
  assert.throws(() => sourceUrl({ repo: 'a/b', revision: 'c'.repeat(40) }, { path: 'f' }, 'http://mirror.example'), /https/);
});

test('install: a matching download is verified and renamed into place; a re-run keeps it', async () => {
  const body = Buffer.from('synthetic weights '.repeat(1000));
  let hits = 0;
  const srv = await serve((req, res) => { hits++; assert.match(req.url || '', /\/resolve\/a{40}\/w\.bin$/); res.end(body); });
  try {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-fetch-'));
    const file = { path: 'w.bin', dest: 'models/w.bin', bytes: body.length, sha256: sha(body), git_blob_sha1: gitSha1(body) };
    assert.equal(await installFile(model(file), file, { root, base: srv.base, log: quiet }), 'installed');
    assert.equal(await checkFile(path.join(root, 'models/w.bin'), file), null);
    assert.equal(await installFile(model(file), file, { root, base: srv.base, log: quiet }), 'present');
    assert.equal(hits, 1);
    assert.deepEqual(fs.readdirSync(path.join(root, 'models')), ['w.bin'], 'no temporary file left');
  } finally { await srv.close(); }
});

test('install: a tampered, truncated or oversized download never lands at the destination', async () => {
  const good = Buffer.from('expected bytes '.repeat(500));
  for (const [label, served] of [
    ['tampered', Buffer.from(good).fill(65, 0, 10)],
    ['truncated', good.subarray(0, 100)],
    ['oversized', Buffer.concat([good, Buffer.from('extra')])],
  ] as const) {
    const srv = await serve((_req, res) => res.end(served));
    try {
      const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-fetch-'));
      const file = { path: 'w.bin', dest: 'models/w.bin', bytes: good.length, sha256: sha(good) };
      await assert.rejects(installFile(model(file), file, { root, base: srv.base, log: quiet }), /verification failed|larger than the pinned size/, label);
      assert.deepEqual(fs.readdirSync(path.join(root, 'models')), [], `${label}: nothing left behind`);
    } finally { await srv.close(); }
  }
});

test('install: an oversized download leaves no temporary file, even when the file is slow to open', async () => {
  const good = Buffer.from('expected bytes '.repeat(500));
  const srv = await serve((_req, res) => res.end(Buffer.concat([good, Buffer.from('extra')])));
  try {
    const file = { path: 'w.bin', dest: 'models/w.bin', bytes: good.length, sha256: sha(good) };
    for (let i = 0; i < 25; i++) {
      const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-fetch-'));
      // Keep the shared thread pool busy so that opening the temporary file is delayed.
      const busy = Array.from({ length: 8 }, () => new Promise((resolve) => pbkdf2('a', 'b', 4000, 64, 'sha512', resolve)));
      await assert.rejects(installFile(model(file), file, { root, base: srv.base, log: quiet }), /larger than the pinned size/);
      await Promise.all(busy);
      await new Promise((resolve) => setTimeout(resolve, 5));
      assert.deepEqual(fs.readdirSync(path.join(root, 'models')), [], `run ${i}: nothing left behind`);
    }
  } finally { await srv.close(); }
});

test('install: an existing file that does not match its pin is replaced, not trusted', async () => {
  const body = Buffer.from('the pinned bytes');
  const srv = await serve((_req, res) => res.end(body));
  try {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-fetch-'));
    fs.mkdirSync(path.join(root, 'models'));
    fs.writeFileSync(path.join(root, 'models/w.bin'), 'partial');
    const file = { path: 'w.bin', dest: 'models/w.bin', bytes: body.length, sha256: sha(body) };
    assert.equal(await installFile(model(file), file, { root, base: srv.base, log: quiet }), 'installed');
    assert.equal(fs.readFileSync(path.join(root, 'models/w.bin'), 'utf8'), 'the pinned bytes');
  } finally { await srv.close(); }
});

test('install --from: a local copy passes the same digest check', async () => {
  const body = Buffer.from('offline copy');
  const from = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-from-'));
  fs.mkdirSync(path.join(from, 'test-model'));
  fs.writeFileSync(path.join(from, 'test-model', 'w.bin'), body);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-fetch-'));
  const file = { path: 'w.bin', dest: 'models/w.bin', bytes: body.length, sha256: sha(body) };
  assert.equal(await installFile(model(file), file, { root, from, log: quiet }), 'installed');
  const wrong = { ...file, sha256: sha(Buffer.from('other')) };
  fs.rmSync(path.join(root, 'models/w.bin'));
  await assert.rejects(installFile(model(wrong), wrong, { root, from, log: quiet }), /sha256 mismatch/);
  assert.equal(fs.existsSync(path.join(root, 'models/w.bin')), false);
});

test('build hook: npm run build installs models only when a service opts in, and never by default', () => {
  const pkg = JSON.parse(fs.readFileSync(path.resolve('package.json'), 'utf8'));
  assert.match(pkg.scripts.build, /node scripts\/fetch-models\.mjs --build$/);
  const m = readManifest();
  const media = m.models.find((x: { id: string }) => x.id === 'deepfakedet-vit-fp32');
  assert.equal(media.install_env, 'CLAIMTRACE_MEDIA_MODEL_INSTALL');
});
