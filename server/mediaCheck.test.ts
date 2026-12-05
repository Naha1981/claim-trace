import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mediaCheckEvidence, verdictFor } from './mediaCheck';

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
