import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mediaCheckEvidence, verdictFor, createMediaChecker, toTensor } from './mediaCheck';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MODEL_PRESENT = fs.existsSync(path.join(ROOT, 'models', 'deepfakedet-vit-fp32.onnx'));

test('verdictFor: score at or above threshold is a possible synthetic lead, never a verdict', () => {
  assert.equal(verdictFor(0.99), 'possible_synthetic_lead');
  assert.equal(verdictFor(0.5), 'possible_synthetic_lead');
  assert.equal(verdictFor(0.49), 'no_strong_signal');
  assert.equal(verdictFor(0.001), 'no_strong_signal');
});

test('mediaCheckEvidence: undecodable bytes return unavailable, never throw', async () => {
  const r = await mediaCheckEvidence({ bytes: Buffer.from('not a real image'), mimeType: 'image/jpeg' });
  assert.equal(r.status, 'unavailable');
  assert.equal(r.verdict_lead, null);
  assert.ok(r.note.includes('Human review'));
});

test('mediaCheckEvidence: a solid-colour png scores without throwing when the model is present', { skip: !MODEL_PRESENT }, async () => {
  // 1x1 white png (valid PNG signature)
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64',
  );
  const r = await mediaCheckEvidence({ bytes: png, mimeType: 'image/png' });
  assert.equal(r.status, 'checked');
  assert.ok(r.score === null || (r.score >= 0 && r.score <= 1));
});

// ---- Pinned-model adapter: real onnxruntime inference on generated test graphs ----
// The graphs in onnxTestModels.ts are not DeepfakeDet; they share its inputs and outputs so the
// load, digest, input/output, tensor, sigmoid and threshold steps run for real without the weights.
import os from 'node:os';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { meanLogitModel, multiLogitModel } from './onnxTestModels';
import { modelEntry, recentModelRuns } from './modelRuntime';

function fixture(bytes: Buffer, name: string) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-media-fixture-'));
  const file = path.join(dir, name);
  fs.writeFileSync(file, bytes);
  return { modelPath: file, file: { path: name, dest: `models/${name}`, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') } };
}
const entry = modelEntry('deepfakedet-vit-fp32');
const solid = (v: number) => Buffer.alloc(384 * 384 * 3, v);
const FFMPEG = process.env.FFMPEG_PATH || 'ffmpeg';
const HAVE_FFMPEG = spawnSync(FFMPEG, ['-version']).status === 0;

test('media check pin: manifest pins the July 2026 corrected revision, MIT, FP32 digest and one-logit output', () => {
  assert.equal(entry.revision, 'ac6ee457bea904a373065754107451793b56db00');
  assert.equal(entry.licence, 'MIT');
  assert.equal(entry.files[0].dest, 'models/deepfakedet-vit-fp32.onnx');
  assert.equal(entry.files[0].sha256, 'a42c7d740fbb345ba9a26d469b22f301d73089ce3c6da993877ed2b6965a8ba1');
  assert.deepEqual(entry.io?.outputs, [{ type: 'float32', last_dim: 1 }]);
});

test('media check: CLIP normalisation and CHW layout of the pinned preprocessing', () => {
  const frame = Buffer.alloc(384 * 384 * 3);
  frame[0] = 255; frame[1] = 0; frame[2] = 128; // first pixel R,G,B
  const t = toTensor(frame);
  const px = 384 * 384;
  assert.ok(Math.abs(t[0] - (1 - 0.48145466) / 0.26862954) < 1e-5);
  assert.ok(Math.abs(t[px] - (0 - 0.4578275) / 0.26130258) < 1e-5);
  assert.ok(Math.abs(t[2 * px] - (128 / 255 - 0.40821073) / 0.27577711) < 1e-5);
});

test('media check adapter: real inference on a pinned test graph scores bright high and dark low', async () => {
  const fx = fixture(meanLogitModel(2, 0), 'mean.onnx');
  const c = createMediaChecker({ entry, ...fx });
  const [bright, dark] = await c.scoreFrames([solid(255), solid(0)]);
  assert.ok(bright > 0.95 && bright < 1, `bright ${bright}`);
  assert.ok(dark < 0.05 && dark > 0, `dark ${dark}`);
});

test('media check adapter: a file that does not match its pinned digest is never loaded', async () => {
  const fx = fixture(meanLogitModel(), 'tampered.onnx');
  const c = createMediaChecker({ entry, ...fx, file: { ...fx.file, sha256: '0'.repeat(64) } });
  await assert.rejects(c.scoreFrames([solid(10)]), /digest_mismatch/);
  const missing = createMediaChecker({ entry, ...fx, modelPath: fx.modelPath + '.absent' });
  await assert.rejects(missing.scoreFrames([solid(10)]), /not_installed/);
});

test('media check adapter: a graph with a multi-logit head is refused, not mis-scored', async () => {
  const fx = fixture(multiLogitModel(), 'multi.onnx');
  const c = createMediaChecker({ entry, ...fx });
  await assert.rejects(c.scoreFrames([solid(10)]), /model_output_shape/);
});

test('media check: missing model answers unavailable with a reason, records the run, never throws', { skip: !HAVE_FFMPEG }, async () => {
  const fx = fixture(meanLogitModel(), 'gone.onnx');
  const c = createMediaChecker({ entry, ...fx, modelPath: fx.modelPath + '.absent' });
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  const r = await c.check({ bytes: png, mimeType: 'image/png' });
  assert.equal(r.status, 'unavailable');
  assert.equal(r.reason, 'not_installed');
  assert.equal(r.verdict_lead, null);
  assert.equal(r.model_revision, entry.revision);
  const last = recentModelRuns().at(-1)!;
  assert.equal(last.model, 'deepfakedet-vit-fp32');
  assert.equal(last.status, 'unavailable');
  assert.deepEqual(Object.keys(last).sort(), ['at', 'duration_ms', 'model', 'reason', 'revision', 'status']);
});

const pngOf = (colour: string) => spawnSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', `color=${colour}:s=64x48`, '-frames:v', '1', '-c:v', 'png', '-f', 'image2', 'pipe:1']).stdout as Buffer;

test('media check: end to end on decoded pngs with real inference keeps the result contract', { skip: !HAVE_FFMPEG }, async () => {
  const fx = fixture(meanLogitModel(2, 0), 'e2e.onnx');
  const c = createMediaChecker({ entry, ...fx });
  const r = await c.check({ bytes: pngOf('white'), mimeType: 'image/png' });
  assert.equal(r.status, 'checked');
  assert.equal(r.kind, 'image');
  assert.equal(r.frames_checked, 1);
  assert.equal(r.verdict_lead, 'possible_synthetic_lead');
  assert.ok(r.note.includes('lead for human review'));
  assert.equal(r.threshold, 0.5);
  assert.equal(r.model_revision, entry.revision);
  assert.equal(typeof r.duration_ms, 'number');
  const dark = await c.check({ bytes: pngOf('black'), mimeType: 'image/png' });
  assert.equal(dark.status, 'checked');
  assert.equal(dark.verdict_lead, 'no_strong_signal');
  assert.ok(dark.note.includes('does not prove the media is real'));
});
