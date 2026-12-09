import test from 'node:test';
import assert from 'node:assert/strict';
import { addressCheckBlock, decisionRight, roleLabel, roleMaySignOff } from './roleAccess';

test('decision rights per role (#1, #5)', () => {
  for (const r of ['claims_manager', 'investigator', 'senior_investigator', 'legal', 'head_of_recoveries']) assert.equal(decisionRight(r), 'all', r);
  assert.equal(decisionRight('assessor'), 'limited');
  for (const r of ['finance', 'compliance', 'executive', 'insurer_admin', 'policyholder', 'beneficiary', 'agent', 'nahalabs_support']) assert.equal(decisionRight(r), 'none', r);
});

test('address check says no before the click (#6)', () => {
  assert.equal(addressCheckBlock('investigator'), null);
  assert.equal(addressCheckBlock('beneficiary'), null);
  assert.match(addressCheckBlock('finance') ?? '', /As Finance you can read results/);
  assert.match(addressCheckBlock('head_of_recoveries') ?? '', /Head of recoveries/);
});

test('sign-off and labels', () => {
  assert.equal(roleMaySignOff('finance'), true);
  assert.equal(roleMaySignOff('claims_manager'), true);
  assert.equal(roleMaySignOff('executive'), false);
  assert.equal(roleLabel('nahalabs_support'), 'NahaLabs support');
  assert.equal(roleLabel(null), 'Visitor');
});
