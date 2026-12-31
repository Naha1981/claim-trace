import test from 'node:test';
import assert from 'node:assert/strict';
import { displayEvidenceTag } from './evidenceDisplay.ts';

test('Verified Fact is never shown for a simulated source', () => {
  assert.equal(displayEvidenceTag('Verified Fact', 'SIMULATED ADAPTER (Deeds / Spatial Register)'), 'Sample record (simulated source), not verified');
  assert.equal(displayEvidenceTag('Verified Fact', 'Fictional funeral-claim document sample'), 'Sample record (simulated source), not verified');
  assert.equal(displayEvidenceTag('Verified Fact', 'Uploaded original'), 'Verified Fact');
  assert.equal(displayEvidenceTag('Documented Allegation', 'SIMULATED ADAPTER (DHA)'), 'Documented Allegation');
  assert.equal(displayEvidenceTag('Verified Fact', undefined), 'Verified Fact');
});

import { evidenceBindingKind, evidenceBindingLabel } from './evidenceDisplay.ts';

test('evidence binding kind prefers the sealed kind, then the workspace books', () => {
  const claims = ['CLM-A-1'];
  const policies = ['POL-A-1'];
  assert.equal(evidenceBindingKind({ case_ref: 'POL-A-1', binding_kind: 'policy' }, claims, policies), 'policy');
  assert.equal(evidenceBindingKind({ case_ref: 'CLM-A-1' }, claims, policies), 'claim');
  assert.equal(evidenceBindingKind({ case_ref: 'POL-A-1' }, claims, policies), 'policy');
  assert.equal(evidenceBindingKind({ case_ref: 'SYN-RC-004' }, claims, policies), 'synthetic');
  assert.equal(evidenceBindingKind({ case_ref: 'CLM-SYN-9001' }, claims, policies), 'synthetic');
});

test('evidence binding labels name the three namespaces plainly', () => {
  assert.equal(evidenceBindingLabel('claim'), 'Claim-linked');
  assert.equal(evidenceBindingLabel('policy'), 'Policy-linked (consent)');
  assert.equal(evidenceBindingLabel('synthetic'), 'Synthetic test evidence');
});
