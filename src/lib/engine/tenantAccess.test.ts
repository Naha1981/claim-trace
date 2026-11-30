import test from 'node:test'; import assert from 'node:assert/strict';
import * as T from './tenantAccess';
test('totp matches RFC 6238 style vector for the sample secret', async () => {
  const a = await T.totp(T.MFA_SECRET, 0); assert.match(a, /^\d{6}$/);
  assert.equal(await T.totp('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 59000), '287082');
  assert.equal(await T.verifyTotp(await T.totp(T.MFA_SECRET, 1e12), 1e12), true);
  assert.equal(await T.verifyTotp('000000', 1e12) && await T.verifyTotp('111111', 1e12), false);
});
test('login, lockout, rbac, tenant isolation', () => {
  assert.equal(T.login('maria@sample-insurer-a.test', 'x', 0).ok, false);
  assert.equal(T.login('maria@sample-insurer-a.test', T.SAMPLE_PASSWORD, 3).ok, false);
  const m = T.login('maria@sample-insurer-a.test', T.SAMPLE_PASSWORD, 0).user!;
  const s = T.login('sipho@sample-insurer-a.test', T.SAMPLE_PASSWORD, 0).user!;
  const t = T.login('thandi@sample-insurer-a.test', T.SAMPLE_PASSWORD, 0).user!;
  assert.equal(T.can(m, 'approve_savings'), false); assert.equal(T.can(s, 'approve_savings'), true);
  assert.equal(T.can(t, 'add_note'), false); assert.equal(T.can(t, 'view_audit'), true);
  assert.equal(T.openClaim(m, 'A-CLM-001').ok, true);
  assert.match(T.openClaim(m, 'B-CLM-101').reason, /another tenant/);
  assert.equal(T.openClaim(m, 'Z-1').ok, false);
});
