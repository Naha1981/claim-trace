import test from 'node:test'; import assert from 'node:assert/strict';
import { runRetro, CHUNK } from './retroAudit';
test('chunked retrospective: >10k rows in 5,000-row chunks, candidates only, recall measured', () => {
  const seen: number[] = []; const r = runRetro(12000, c => seen.push(c.rows));
  assert.ok(r.rows > 10000); assert.equal(r.chunks.length, Math.ceil(r.rows / CHUNK)); assert.ok(seen.every((n, i) => i === seen.length - 1 || n === CHUNK));
  assert.equal(r.protectedZar, 0); assert.equal(r.savedZar, 0); assert.equal(r.recoveredZar, 0);
  assert.equal(r.counts.A + r.counts.B + r.counts.C, r.candidates.length);
  console.log('recall', r.recall.toFixed(2), 'planted', r.planted, 'tier1', r.tier1, 'tier1 planted', r.tier1PlantedOrFlagged, r.counts, r.exposure, r.ppr);
  assert.ok(r.recall >= 0.9, 'recall ' + r.recall);
  assert.ok(r.chunks.every(c => c.flagged > 0), 'every chunk has flags: ' + JSON.stringify(r.chunks));
});
