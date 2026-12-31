// CT-UX-006b: document-reference extraction must not mislead the seal
// decision. A document that mentions its policy reference before its claim
// reference is legitimate; a document naming a different claim (or several
// claims) still fails closed. Pure functions plus one payload integration.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateIngestReferenceBinding,
  extractInsuranceReferences,
  isPolicyInsuranceReference,
  preferredSuggestedCaseRef,
  processEvidencePayload,
} from './evidenceIngestion';

test('extraction recognises policy and claim references in document order', () => {
  assert.deepEqual(
    extractInsuranceReferences('Policy POL-8812 covers Claim CLM-A-001,Charsley confirmation'),
    ['POL-8812', 'CLM-A-001'],
  );
  assert.deepEqual(
    extractInsuranceReferences('Schedule SYN-POL-004 for claim SYN-CLM-002'),
    ['SYN-POL-004', 'SYN-CLM-002'],
    'synthetic claim references are extracted whole, not as a CLM- substring',
  );
  assert.equal(isPolicyInsuranceReference('POL-8812'), true);
  assert.equal(isPolicyInsuranceReference('SYN-POL-004'), true);
  assert.equal(isPolicyInsuranceReference('CLM-A-001'), false);
  assert.equal(isPolicyInsuranceReference('SYN-CLM-002'), false);
});

test('suggestion prefers the claim reference when a policy is mentioned first', () => {
  assert.equal(preferredSuggestedCaseRef(['POL-8812', 'CLM-A-001']), 'CLM-A-001');
  assert.equal(preferredSuggestedCaseRef(['SYN-POL-004', 'SYN-CLM-002']), 'SYN-CLM-002');
  assert.equal(preferredSuggestedCaseRef(['POL-8812']), 'POL-8812', 'policy-only documents still suggest the policy');
  assert.equal(preferredSuggestedCaseRef([]), null);
});

test('policy-before-claim documents bind to the selected claim', () => {
  assert.deepEqual(
    evaluateIngestReferenceBinding({ extractedRefs: ['POL-8812', 'CLM-A-001'], selectedCaseRef: 'CLM-A-001', selectedClaimPolicyRef: 'POL-8812' }),
    { ok: true, reason: null },
  );
  assert.deepEqual(
    evaluateIngestReferenceBinding({ extractedRefs: ['CLM-A-001'], selectedCaseRef: 'CLM-A-001' }),
    { ok: true, reason: null },
  );
  assert.deepEqual(
    evaluateIngestReferenceBinding({ extractedRefs: [], selectedCaseRef: 'CLM-A-001' }),
    { ok: true, reason: null },
    'a document naming nothing seals to the explicit selection',
  );
});

test('documents naming another claim, several claims, or another policy fail closed', () => {
  assert.deepEqual(
    evaluateIngestReferenceBinding({ extractedRefs: ['CLM-B-002'], selectedCaseRef: 'CLM-A-001' }),
    { ok: false, reason: 'mismatched_claim_reference' },
  );
  assert.deepEqual(
    evaluateIngestReferenceBinding({ extractedRefs: ['CLM-A-001', 'CLM-B-002'], selectedCaseRef: 'CLM-A-001' }),
    { ok: false, reason: 'ambiguous_claim_references' },
    'several different claim references are ambiguous even when one matches',
  );
  assert.deepEqual(
    evaluateIngestReferenceBinding({ extractedRefs: ['POL-9999'], selectedCaseRef: 'CLM-A-001', selectedClaimPolicyRef: 'POL-8812' }),
    { ok: false, reason: 'mismatched_policy_reference' },
  );
  assert.deepEqual(
    evaluateIngestReferenceBinding({ extractedRefs: ['POL-9999'], selectedCaseRef: 'CLM-A-001' }),
    { ok: false, reason: 'mismatched_policy_reference' },
    'a policy-only document cannot prove it belongs to a claim whose policy is unknown',
  );
});

test('a policy-only document for the selected claim\u2019s own policy binds', () => {
  assert.deepEqual(
    evaluateIngestReferenceBinding({ extractedRefs: ['POL-8812'], selectedCaseRef: 'CLM-A-001', selectedClaimPolicyRef: 'POL-8812' }),
    { ok: true, reason: null },
  );
});

test('payload processing suggests the claim when the policy is mentioned first', () => {
  const bytes = new TextEncoder().encode('Policy schedule POL-8812. Claim reference CLM-A-001. Fictional synthetic document.');
  const r = processEvidencePayload({
    bytes,
    filename: 'policy-and-claim.txt',
    mimeType: 'text/plain',
    binarySha256: 'd'.repeat(64),
    captureMode: 'drag_drop',
  });
  assert.deepEqual(r.meta.extracted_refs.slice(0, 2), ['POL-8812', 'CLM-A-001']);
  assert.equal(r.suggested_case_ref, 'CLM-A-001');
});
