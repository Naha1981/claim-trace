// CT-UX-006a store-level defence in depth: appendEvidence itself (not only
// the HTTP routes) must bind every case_ref to this workspace's own books —
// a claim in claims_preview, a consent policy in consent_policies, or an
// explicitly declared authorised synthetic reference. Orphans and
// undeclared hardcoded synthetic refs are refused with nothing appended; the
// hash chain stays valid throughout. Synthetic records only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NahaShieldStore } from './store';
import { EvidenceOriginals } from './evidenceOriginals';
import { verifyEvidenceChain } from '../src/lib/engine/vault';

async function isolated(run: (store: NahaShieldStore) => Promise<void>) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-binding-store-'));
  try {
    const store = new NahaShieldStore('ws_' + '9c'.repeat(16));
    (store as any).stateFile = path.join(root, 'state.json');
    (store as any).originals = new EvidenceOriginals(path.join(root, 'originals'));
    await store.init();
    await run(store);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

const base = {
  title: 'Synthetic binding probe',
  content_summary: 'synthetic binding probe content',
  evidence_tag: 'Inference' as const,
  source_adapter: 'unit test',
  uploader_id: 'binding-tester',
  actor_role: 'head_of_forensics' as const,
  access_authority: 'test only',
};

test('store refuses orphan and undeclared synthetic refs, seals claim/policy/synthetic bindings exactly', async () => {
  await isolated(async (store) => {
    const snap = store.getSnapshot();
    const claimId = snap.claims_preview[0].claim_id;
    const policyId = snap.consent_policies[0].policy_id;
    const count = () => store.getSnapshot().evidence_items.length;
    const before = count();

    // Orphan claim reference: refused, nothing appended.
    await assert.rejects(() => store.appendEvidence({ ...base, case_ref: 'CLM-NOT-IN-BOOK-1' }), /EVIDENCE_BINDING_REFUSED/);
    assert.equal(count(), before, 'orphan refusal appended nothing');

    // Hardcoded synthetic reference without an explicit declaration: refused.
    await assert.rejects(() => store.appendEvidence({ ...base, case_ref: 'SYN-RC-004' }), /EVIDENCE_BINDING_REFUSED/);
    assert.equal(count(), before, 'undeclared synthetic refusal appended nothing');

    // Kind mismatches and arbitrary non-allowlisted synthetic claims: refused.
    await assert.rejects(() => store.appendEvidence({ ...base, case_ref: claimId, evidence_binding: { kind: 'policy' } }), /EVIDENCE_BINDING_REFUSED/);
    await assert.rejects(() => store.appendEvidence({ ...base, case_ref: policyId, evidence_binding: { kind: 'claim' } }), /EVIDENCE_BINDING_REFUSED/);
    await assert.rejects(() => store.appendEvidence({ ...base, case_ref: 'CLM-FAKE-1', evidence_binding: { kind: 'synthetic' } }), /EVIDENCE_BINDING_REFUSED/);
    assert.equal(count(), before, 'mismatch refusals appended nothing');

    // Valid claim binding (inferred and declared both seal as claim).
    const byClaim = await store.appendEvidence({ ...base, case_ref: claimId });
    assert.equal(byClaim.binding_kind, 'claim');
    const declaredClaim = await store.appendEvidence({ ...base, case_ref: claimId, evidence_binding: { kind: 'claim' } });
    assert.equal(declaredClaim.binding_kind, 'claim');

    // Legitimate policy-linked consent evidence seals as policy.
    const byPolicy = await store.appendEvidence({ ...base, case_ref: policyId, evidence_binding: { kind: 'policy' } });
    assert.equal(byPolicy.binding_kind, 'policy');

    // Explicitly authorised synthetic references seal as synthetic.
    const bySynthetic = await store.appendEvidence({ ...base, case_ref: 'SYN-RC-004', evidence_binding: { kind: 'synthetic' } });
    assert.equal(bySynthetic.binding_kind, 'synthetic');
    const byAllowlist = await store.appendEvidence({ ...base, case_ref: 'CLM-2026-0008', evidence_binding: { kind: 'synthetic' } });
    assert.equal(byAllowlist.binding_kind, 'synthetic');

    // Tenant-verified workspace claim (the HTTP route's registry path) seals
    // as claim only with the proof flag.
    const byWorkspace = await store.appendEvidence({ ...base, case_ref: 'CLM-WS-REGISTRY-1', evidence_binding: { kind: 'claim', workspaceClaimVerified: true } });
    assert.equal(byWorkspace.binding_kind, 'claim');

    assert.equal(count(), before + 6, 'exactly the six valid appends landed');
    assert.equal(verifyEvidenceChain(store.getSnapshot().evidence_items).valid, true, 'chain still valid after binding probes');

    // Consent simulation still seals policy-linked evidence (existing
    // consent behaviour preserved end to end through the guarded store).
    const consentBefore = count();
    await store.applyConsentSimulation({
      policy_id: policyId,
      outcome: 'confirm',
      independent_contact_on_file: true,
      language: snap.consent_policies[0].preferred_language,
      actor_role: 'head_of_forensics',
      actor_id: 'binding-tester',
    });
    const consentItems = store.getSnapshot().evidence_items.slice(consentBefore);
    assert.equal(consentItems.length, 1, 'consent simulation sealed its evidence note');
    assert.equal(consentItems[0].case_ref, policyId);
    assert.equal(consentItems[0].binding_kind, 'policy');
    assert.equal(verifyEvidenceChain(store.getSnapshot().evidence_items).valid, true);
  });
});
