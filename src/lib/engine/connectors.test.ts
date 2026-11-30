import test from 'node:test'; import assert from 'node:assert/strict';
import * as C from './connectors';
test('13 connectors, read-only, each gated', () => {
  assert.equal(C.CONNECTORS.length, 13);
  for (const c of C.CONNECTORS) { assert.match(c.scope, /read-only/); assert.ok(c.gated); assert.ok(c.items.length >= 1); }
});
test('search by claim ref, agent, broker; hash; correlate', async () => {
  const g = C.CONNECTORS[0];
  assert.ok(C.search(g, 'CLM-2026-00887').length >= 1); assert.ok(C.search(g, 'agt-001').length >= 1); assert.equal(C.search(g, 'nomatch').length, 0);
  assert.equal(await C.sha256('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  const x = C.correlate(['gmail', 'calendar', 'slack']); assert.equal(x.sources.length, 3); assert.match(x.recommendation, /Human review/);
});
