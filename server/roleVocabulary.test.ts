import test from 'node:test';
import assert from 'node:assert/strict';
import { SPEC_ROLES, RBAC_MATRIX, ROLE_LABELS, DEMO_ROLE_MAP, accessOf, isSpecRole, type Capability } from './rbacMatrix';

// One role list (SPEC_ROLES). Every role has a label, every legacy sample role maps
// onto it, and no role, including the administrator, can do everything.
const LEGACY = ['head_of_forensics', 'legal_recoveries', 'finance_cfo', 'underwriter', 'compliance_dpo'];
const CAPS = Object.keys(RBAC_MATRIX) as Capability[];

test('every role in the one list has a label and nothing outside the list is a role', () => {
  assert.deepEqual(Object.keys(ROLE_LABELS).sort(), [...SPEC_ROLES].sort());
  for (const r of SPEC_ROLES) assert.ok(isSpecRole(r));
  // Step 6 (F9/D3): head_of_forensics is a role in the one list now (it maps to itself below).
  for (const bad of ['admin', 'root', '', 'insurer_admin ', undefined, 7]) assert.equal(isSpecRole(bad), false, String(bad));
});

test('every legacy sample role maps onto a role in the one list', () => {
  for (const r of LEGACY) assert.ok(isSpecRole(DEMO_ROLE_MAP[r]), `${r} -> ${DEMO_ROLE_MAP[r]}`);
});

test('every role is refused at least one capability, and every capability is refused to someone', () => {
  for (const r of SPEC_ROLES) assert.ok(CAPS.some((c) => accessOf(r, c) === 'no'), `${r} can do everything`);
  for (const c of CAPS) assert.ok(SPEC_ROLES.some((r) => accessOf(r, c) === 'no'), `${c} is open to every role`);
});
