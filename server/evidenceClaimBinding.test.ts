import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { classifyEvidenceBinding, evidenceCaseRefAllowed, isAuthorisedSyntheticEvidenceRef } from './evidenceClaimBinding';

test('Evidence Vault accepts a claim in the current isolated workspace snapshot', () => {
  assert.equal(evidenceCaseRefAllowed({
    caseRef: 'CLM-SYN-001',
    tenantId: null,
    currentClaimRefs: new Set(['CLM-SYN-001']),
    workspaceClaimTenantId: null,
  }), true);
});

test('Evidence Vault accepts a workspace claim only for its signed-in tenant', () => {
  const input = {
    caseRef: 'CLM-TENANT-A',
    tenantId: 'tenant-A',
    currentClaimRefs: new Set<string>(),
    workspaceClaimTenantId: 'tenant-A',
  };
  assert.equal(evidenceCaseRefAllowed(input), true);
  assert.equal(evidenceCaseRefAllowed({ ...input, tenantId: 'tenant-B' }), false);
});

test('Evidence Vault refuses unknown, cross-tenant, blank and overlong claim references', () => {
  const scope = {
    tenantId: 'tenant-A',
    currentClaimRefs: new Set<string>(),
    workspaceClaimTenantId: null,
  };
  for (const caseRef of ['UNKNOWN-CLAIM', '', '   ', 'X'.repeat(61), null, 42]) {
    assert.equal(evidenceCaseRefAllowed({ ...scope, caseRef }), false, String(caseRef));
  }
});

test('both Evidence Vault write endpoints invoke the claim-binding guard before append', () => {
  const source = fs.readFileSync('server.ts', 'utf8');
  for (const route of ["app.post('/api/vault/evidence'", "app.post('/api/vault/ingest'"]) {
    const start = source.indexOf(route);
    assert.ok(start >= 0, route);
    const end = source.indexOf('\n  });', start);
    const block = source.slice(start, end);
    assert.match(block, /evidenceCaseRefAllowedForRequest\(req, caseRef\)/, route);
    assert.ok(block.indexOf('evidenceCaseRefAllowedForRequest(req, caseRef)') < block.indexOf('store.appendEvidence'), route);
  }
  const ingestStart = source.indexOf("app.post('/api/vault/ingest'");
  const ingestEnd = source.indexOf('\n  });', ingestStart);
  const ingest = source.slice(ingestStart, ingestEnd);
  assert.doesNotMatch(ingest, /SYN-RC-004/);
  // CT-UX-006b: every extracted reference is judged (fail-closed), before sealing.
  assert.match(ingest, /evaluateIngestReferenceBinding\(/);
  assert.ok(ingest.indexOf('evaluateIngestReferenceBinding(') < ingest.indexOf('store.appendEvidence'), 'reference binding is judged before sealing');
  assert.match(source, /workspaceStore\.claims\.get\(caseRef\)\?\.tenant_id/);
  assert.match(source, /authUserOf\(req\)\?\.user\.tenant_id/);
});

test('store classifier infers claim and policy bindings from the workspace books', () => {
  const books = { currentClaimRefs: new Set(['CLM-A-1']), currentPolicyRefs: new Set(['POL-A-1']) };
  assert.equal(classifyEvidenceBinding({ caseRef: 'CLM-A-1', ...books }), 'claim');
  assert.equal(classifyEvidenceBinding({ caseRef: 'POL-A-1', ...books }), 'policy');
  assert.equal(classifyEvidenceBinding({ caseRef: 'CLM-A-1', declaredKind: 'claim', ...books }), 'claim');
  assert.equal(classifyEvidenceBinding({ caseRef: 'POL-A-1', declaredKind: 'policy', ...books }), 'policy');
});

test('store classifier refuses orphans and kind mismatches fail-closed', () => {
  const books = { currentClaimRefs: new Set(['CLM-A-1']), currentPolicyRefs: new Set(['POL-A-1']) };
  for (const input of [
    { caseRef: 'CLM-OTHER-9' },
    { caseRef: 'CLM-OTHER-9', declaredKind: 'claim' },
    { caseRef: 'CLM-A-1', declaredKind: 'policy' },
    { caseRef: 'POL-A-1', declaredKind: 'claim' },
    { caseRef: 'POL-OTHER-9', declaredKind: 'policy' },
    { caseRef: '' },
    { caseRef: 'X'.repeat(61) },
    { caseRef: 'CLM-A-1', declaredKind: 'nonsense' },
  ]) {
    assert.throws(() => classifyEvidenceBinding({ ...books, ...input } as never), /EVIDENCE_BINDING_REFUSED/, JSON.stringify(input));
  }
});

test('store classifier keeps synthetic evidence behind an explicit declaration', () => {
  const books = { currentClaimRefs: new Set(['CLM-A-1']), currentPolicyRefs: new Set(['POL-A-1']) };
  // The reviewed allowlisted refs work when declared synthetic...
  assert.equal(classifyEvidenceBinding({ caseRef: 'SYN-RC-004', declaredKind: 'synthetic', ...books }), 'synthetic');
  assert.equal(classifyEvidenceBinding({ caseRef: 'CLM-2026-0008', declaredKind: 'synthetic', ...books }), 'synthetic');
  // ...a SYN-… job reference works when the synthetic route declares it...
  assert.equal(classifyEvidenceBinding({ caseRef: 'SYN-MOTOR-02', declaredKind: 'synthetic', ...books }), 'synthetic');
  // ...but nothing synthetic passes without the declaration, and a book
  // claim/policy can never be relabelled synthetic.
  assert.throws(() => classifyEvidenceBinding({ caseRef: 'SYN-RC-004', ...books }), /EVIDENCE_BINDING_REFUSED/);
  assert.throws(() => classifyEvidenceBinding({ caseRef: 'CLM-A-1', declaredKind: 'synthetic', ...books }), /EVIDENCE_BINDING_REFUSED/);
  assert.throws(() => classifyEvidenceBinding({ caseRef: 'POL-A-1', declaredKind: 'synthetic', ...books }), /EVIDENCE_BINDING_REFUSED/);
  assert.throws(() => classifyEvidenceBinding({ caseRef: 'CLM-FAKE-1', declaredKind: 'synthetic', ...books }), /EVIDENCE_BINDING_REFUSED/);
  assert.equal(isAuthorisedSyntheticEvidenceRef('SYN-READ'), true);
  assert.equal(isAuthorisedSyntheticEvidenceRef('CLM-A-1'), false);
});

test('store classifier accepts a tenant-verified workspace claim only with the route proof', () => {
  const books = { currentClaimRefs: new Set<string>(), currentPolicyRefs: new Set<string>() };
  assert.equal(classifyEvidenceBinding({ caseRef: 'CLM-WS-1', declaredKind: 'claim', workspaceClaimVerified: true, ...books }), 'claim');
  assert.throws(() => classifyEvidenceBinding({ caseRef: 'CLM-WS-1', declaredKind: 'claim', workspaceClaimVerified: false, ...books }), /EVIDENCE_BINDING_REFUSED/);
  assert.throws(() => classifyEvidenceBinding({ caseRef: 'CLM-WS-1', declaredKind: 'claim', ...books }), /EVIDENCE_BINDING_REFUSED/);
});
