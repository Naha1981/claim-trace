import test from 'node:test';
import assert from 'node:assert/strict';
import { isChunkLoadError, reloadOnceForChunkError } from '../chunkReload.ts';

test('detects chunk load failures', () => {
  assert.equal(isChunkLoadError(new Error('Failed to fetch dynamically imported module: /assets/WorkforceTabs-DBCHVizx.js')), true);
  assert.equal(isChunkLoadError('Importing a module script failed.'), true);
  assert.equal(isChunkLoadError(new Error('Database permission error')), false);
});

test('reloads once, then not again within a minute (no loop)', () => {
  const store = new Map<string, string>(); let reloads = 0; let t = 1_000_000;
  const deps = { get: (k: string) => store.get(k) ?? null, set: (k: string, v: string) => void store.set(k, v), reload: () => { reloads++; }, now: () => t };
  assert.equal(reloadOnceForChunkError(deps), true);
  assert.equal(reloadOnceForChunkError(deps), false);
  assert.equal(reloads, 1);
  t += 61_000;
  assert.equal(reloadOnceForChunkError(deps), true);
  assert.equal(reloads, 2);
});
