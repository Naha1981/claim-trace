// Role-aware signed-in line: an investigator must never be labelled the
// organisation admin (prod copy bug reported by the second checker, 5 Dec).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { signedInRoleLine } from './FirstRunChecklist';

test('investigator sees their own role, not the admin line', () => {
  const line = signedInRoleLine('investigator');
  assert.match(line, /investigator role/);
  assert.doesNotMatch(line, /organisation admin and can work claims/);
});

test('tenant admin keeps the admin line', () => {
  assert.match(signedInRoleLine('tenant_admin'), /organisation admin and can work claims yourself/);
});

test('other roles are named, underscores humanised', () => {
  assert.match(signedInRoleLine('head_of_forensics'), /head of forensics role/);
  assert.doesNotMatch(signedInRoleLine('claims_handler'), /organisation admin and can work claims yourself/);
});
