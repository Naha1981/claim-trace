import test from 'node:test';
import assert from 'node:assert/strict';
import { BACKOFF_DELAYS_MS, isChunkLoadError, reloadOnceForChunkError, reloadWithBackoff } from '../chunkReload.ts';

test('detects chunk load failures', () => {
  assert.equal(isChunkLoadError(new Error('Failed to fetch dynamically imported module: /assets/WorkforceTabs-DBCHVizx.js')), true);
  // Stale-shell / mixed-deploy chunk failures must be recognised too, so the boundary reloads a fresh shell
  // instead of showing the recovery screen (Evidence Vault crash, Dec 2026: "reading 'EvidenceVaultView'").
  assert.equal(isChunkLoadError(new Error('Failed to fetch dynamically imported module: EvidenceVaultView')), true);
  assert.equal(isChunkLoadError('Failed to load module script: Expected a JavaScript module script but the server responded with a MIME type of "text/plain".'), true);
  assert.equal(isChunkLoadError(new Error('Unable to preload CSS for /assets/EvidenceVaultView-abc12345.css')), true);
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

test('a waking host is retried with growing gaps, then stops (no loop)', () => {
  const store = new Map<string, string>(); let reloads = 0; const t = 2_000_000; const delays: number[] = [];
  const deps = { get: (k: string) => store.get(k) ?? null, set: (k: string, v: string) => void store.set(k, v), reload: () => { reloads++; }, now: () => t, schedule: (fn: () => void, ms: number) => { delays.push(ms); fn(); } };
  for (let i = 0; i < BACKOFF_DELAYS_MS.length; i++) assert.notEqual(reloadWithBackoff(deps), null);
  assert.equal(reloadWithBackoff(deps), null);
  assert.deepEqual(delays, BACKOFF_DELAYS_MS);
  assert.equal(reloads, BACKOFF_DELAYS_MS.length);
  for (let i = 1; i < delays.length; i++) assert.ok(delays[i] > delays[i - 1]);
});
