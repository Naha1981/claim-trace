import test from 'node:test';
import assert from 'node:assert/strict';
import { VoiceSetupError } from './voskTranscriber';

test('setup errors carry a kind the panel maps to a typed fallback', () => {
  for (const k of ['no_mic', 'denied', 'timeout', 'engine'] as const) assert.equal(new VoiceSetupError(k, 'x').kind, k);
});
