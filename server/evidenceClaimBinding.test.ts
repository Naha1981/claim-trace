import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { evidenceCaseRefAllowed } from './evidenceClaimBinding';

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
  assert.match(ingest, /suggestedCaseRef\.toLowerCase\(\) !== caseRef\.toLowerCase\(\)/);
  assert.match(source, /workspaceStore\.claims\.get\(caseRef\)\?\.tenant_id/);
  assert.match(source, /authUserOf\(req\)\?\.user\.tenant_id/);
});
