// Torture test, 14 Dec 2026: an insurer administrator saw a red "Your role cannot see claim routing" on the
// home page, claims queue and four more screens, and each one logged a refused (403) request.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SPEC_ROLES, accessOf } from '../../../server/rbacMatrix';
import { ROUTING_VIEW_ROLES, ROUTING_NOT_FOR_ROLE, reloadClaimRouting, useClaimRouting } from './useClaimRouting';

test('the browser list of roles that see routing equals the server permission table', () => {
  const server = SPEC_ROLES.filter((r) => (['view_claim_indicators', 'record_payment_status'] as const).some((c) => accessOf(r, c) !== 'no'));
  assert.deepEqual([...ROUTING_VIEW_ROLES].sort(), [...server].sort());
  assert.equal(ROUTING_VIEW_ROLES.includes('insurer_admin'), false, 'separation of duties: administrators do not read claim indicators');
});

test('an administrator gets a calm note and no refused request; a claims manager still asks the server', async () => {
  const mem = new Map<string, string>();
  const g = globalThis as Record<string, unknown>;
  const saved = { localStorage: g.localStorage, fetch: g.fetch };
  const asked: string[] = [];
  Object.assign(g, {
    localStorage: { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); }, removeItem: (k: string) => { mem.delete(k); } },
    fetch: async (url: string) => { asked.push(url); return new Response(JSON.stringify({ claims: [], reviews: [], metrics: {} }), { status: 200 }); },
  });
  const signIn = (role: string) => mem.set('nahashield-auth-session', JSON.stringify({ token: 't-' + role, userId: 'u-' + role, role, expiresAt: Date.now() + 60_000 }));
  try {
    signIn('insurer_admin');
    await reloadClaimRouting();
    assert.deepEqual(asked, [], 'no request the server would refuse');
    signIn('claims_manager');
    await reloadClaimRouting();
    assert.deepEqual(asked, ['/api/v1/claim-routing/overview']);
  } finally { Object.assign(g, saved); }
  assert.match(ROUTING_NOT_FOR_ROLE, /second login/);
  assert.doesNotMatch(ROUTING_NOT_FOR_ROLE, /cannot|error|denied/i);
  assert.equal(typeof useClaimRouting, 'function');
});
