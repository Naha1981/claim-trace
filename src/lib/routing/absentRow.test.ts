// Phase 2 diagnosis, 16 Dec: an Executive's claims queue showed "Loading route" on every row for ever,
// because the overview answers Executives with totals only (no per-claim rows).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { absentNote, ROUTING_TOTALS_ONLY, ROUTING_NO_ROW, type RoutingOverview } from './useClaimRouting';

const overview = (claims: unknown[], total: number) => ({ claims, metrics: { total } }) as unknown as RoutingOverview;

test('rows say why there is no light once the answer has arrived', () => {
  assert.equal(absentNote(null), null, 'still loading (or failed): no absent note');
  assert.deepEqual(absentNote(overview([], 22)), ROUTING_TOTALS_ONLY, 'totals-only role');
  assert.deepEqual(absentNote(overview([{ claim_ref: 'A' }], 1)), ROUTING_NO_ROW, 'a claim missing from a full answer');
  assert.deepEqual(absentNote(overview([], 0)), ROUTING_NO_ROW, 'empty book');
  assert.doesNotMatch(ROUTING_TOTALS_ONLY.label + ROUTING_NO_ROW.label, /loading/i);
});

test('every row light on the queue and claim screens passes the absent note through', () => {
  const light = fs.readFileSync(new URL('../../components/RiskLight.tsx', import.meta.url), 'utf8');
  assert.match(light, /if \(absent\) return/);
  for (const f of ['../../components/ClaimsPreviewView.tsx', '../../components/routing/ClaimRouting.tsx']) {
    const src = fs.readFileSync(new URL(f, import.meta.url), 'utf8');
    const uses = src.match(/<PendingLight [^>]*\/>/g) ?? [];
    assert.ok(uses.length >= 2, f);
    for (const u of uses) assert.match(u, /absent=\{/, `${f}: ${u}`);
  }
});
