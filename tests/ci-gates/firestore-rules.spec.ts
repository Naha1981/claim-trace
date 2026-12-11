// Static checks on firestore.rules. The Firestore emulator needs Java and a
// network download, so it does not run in CI; these assertions pin the
// membership and signature boundaries the rules must keep.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const rules = fs.readFileSync('firestore.rules', 'utf8');
const block = (start: string) => {
  const i = rules.indexOf(start); assert.ok(i >= 0, start);
  let depth = 0;
  for (let j = rules.indexOf('{', i + start.length); j < rules.length; j++) {
    if (rules[j] === '{') depth++;
    if (rules[j] === '}' && --depth === 0) return rules.slice(i, j + 1);
  }
  throw Error('unbalanced ' + start);
};

test('no admin is trusted by e-mail address', () => {
  assert.doesNotMatch(rules, /token\.email\s*==/);
  assert.doesNotMatch(rules, /@[a-z0-9.-]+\.[a-z]{2,}'/i);
});

test('a user cannot make themselves a member of an org', () => {
  const create = block('match /orgs/{orgId}/stakeholder_profiles/{userId}').split('allow create:')[1].split('allow update:')[0];
  assert.match(create, /isAdmin\(\)/);
  assert.match(create, /invites\/\$\(userId\)\)\.data\.assignedRole == incoming\(\)\.assignedRole/);
  assert.doesNotMatch(create, /assignedRole in \[/, 'no role list a user may pick for themselves');
  const invites = block('match /orgs/{orgId}/invites/{userId}');
  assert.match(invites, /allow write: if false;/);
});

test('each signature is bound to the signed-in person and the role their profile holds', () => {
  assert.match(rules, /incoming\(\)\[field\]\.signerUid == request\.auth\.uid && isOrgMemberWithRole\(orgId, role\)/);
  const approvals = block('match /orgs/{orgId}/ledger_approvals/{entryId}');
  assert.match(approvals, /signatureChangeAllowed\(orgId, 'forensicsSignature', 'head_of_forensics'\)/);
  assert.match(approvals, /signatureChangeAllowed\(orgId, 'cfoSignature', 'finance_cfo'\)/);
  assert.match(approvals, /isOrgMemberWithRole\(orgId, 'head_of_forensics'\) &&/);
  assert.match(approvals, /isOrgMemberWithRole\(orgId, 'finance_cfo'\) &&/);
  const audit = block('match /orgs/{orgId}/approval_audit/{auditId}');
  assert.match(audit, /incoming\(\)\.actorRole == memberRole\(orgId\)/);
});

test('default deny stays in place', () => {
  assert.match(block('match /{document=**}'), /allow read, write: if false;/);
});
