// The signed assertion between ClaimTrace and the claims-agents bridge. SYNTHETIC DATA, no real people.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { ASSERTION_TTL_SECONDS, mintAssertion, verifyAssertion } from './claimsAgentsAssertion';

const KEY = 'Synthetic-bridge-signing-key-0123456789abcdef';
const ENV = { CLAIMTRACE_CLAIMS_AGENTS_KEY: KEY };
const WHO = { tenant_id: 'ten_syn_a', user_id: 'usr_syn_a', role: 'insurer_admin' };
const sign = (key: string, claims: object) => { const body = Buffer.from(JSON.stringify(claims)).toString('base64url'); return `v1.${body}.${createHmac('sha256', key).update(`v1.${body}`).digest('base64url')}`; };

test('a fresh assertion for the signed-in person verifies and carries tenant, user, role, expiry and audience', () => {
  const t0 = Date.parse('2026-12-14T10:00:00Z');
  const check = verifyAssertion(ENV, mintAssertion(KEY, WHO, t0), t0 + 5_000);
  assert.ok(check.ok);
  if (!check.ok) return;
  assert.deepEqual({ t: check.claims.tenant_id, u: check.claims.user_id, r: check.claims.role, aud: check.claims.aud, ttl: check.claims.exp - check.claims.iat }, { t: 'ten_syn_a', u: 'usr_syn_a', r: 'insurer_admin', aud: 'claims-agents-bridge', ttl: ASSERTION_TTL_SECONDS });
});

test('missing, unsigned, wrongly signed, tampered, wrong audience or expired: refused with its own code', () => {
  const t0 = Date.parse('2026-12-14T10:00:00Z');
  const good = mintAssertion(KEY, WHO, t0);
  assert.deepEqual(verifyAssertion(ENV, undefined, t0), { ok: false, code: 'ASSERTION_MISSING' });
  assert.deepEqual(verifyAssertion(ENV, '', t0), { ok: false, code: 'ASSERTION_MISSING' });
  const [, body] = good.split('.');
  assert.deepEqual(verifyAssertion(ENV, `v1.${body}.`, t0), { ok: false, code: 'ASSERTION_INVALID' }, 'no signature');
  assert.deepEqual(verifyAssertion(ENV, mintAssertion('Synthetic-another-key-0123456789abcdefgh', WHO, t0), t0), { ok: false, code: 'ASSERTION_INVALID' }, 'another key');
  const swapped = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, 'base64url').toString()), tenant_id: 'ten_syn_b' })).toString('base64url');
  assert.deepEqual(verifyAssertion(ENV, `v1.${swapped}.${good.split('.')[2]}`, t0), { ok: false, code: 'ASSERTION_INVALID' }, 'tenant swapped after signing');
  const claims = { iss: 'claimtrace', aud: 'some-other-service', ...WHO, iat: t0 / 1000, exp: t0 / 1000 + 60, jti: 'x' };
  assert.deepEqual(verifyAssertion(ENV, sign(KEY, claims), t0), { ok: false, code: 'ASSERTION_INVALID' }, 'wrong audience');
  assert.deepEqual(verifyAssertion(ENV, sign(KEY, { ...claims, aud: 'claims-agents-bridge', exp: t0 / 1000 + 86_400 }), t0), { ok: false, code: 'ASSERTION_INVALID' }, 'a long-lived assertion is refused');
  assert.deepEqual(verifyAssertion(ENV, good, t0 + (ASSERTION_TTL_SECONDS + 1) * 1000), { ok: false, code: 'ASSERTION_EXPIRED' });
});

test('a bridge without its key verifies nothing', () => {
  assert.deepEqual(verifyAssertion({}, mintAssertion(KEY, WHO)), { ok: false, code: 'BRIDGE_KEY_NOT_SET' });
  assert.deepEqual(verifyAssertion({ CLAIMTRACE_CLAIMS_AGENTS_KEY: 'too-short' }, mintAssertion(KEY, WHO)), { ok: false, code: 'BRIDGE_KEY_NOT_SET' });
});
