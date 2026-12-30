import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NahaShieldStore } from './store';

async function withStore(run: (store: NahaShieldStore) => Promise<void>) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-consent-geo-'));
  const store = new NahaShieldStore('ws_' + 'ca'.repeat(16));
  (store as any).stateFile = path.join(root, 'state.json');
  try {
    await store.init();
    await run(store);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

test('consent address and capture coordinates stay out of public state and simulation responses', async () => {
  await withStore(async (store) => {
    const policy = store.getSnapshot().consent_policies[0];
    assert.ok(policy);
    await store.setConsentAddressReference({
      policy_id: policy.policy_id,
      address: '14 Example Street, Johannesburg, Gauteng',
      latitude: -26.2041,
      longitude: 28.0473,
      accuracy_m: 12,
      source: 'Insurer-approved geocoder and proof-of-address review',
      actor_role: 'compliance_dpo',
      actor_id: 'consent-geo-test',
    });
    const reference = store.getConsentAddressReference(policy.policy_id);
    assert.deepEqual(reference, {
      latitude: -26.2041,
      longitude: 28.0473,
      accuracy_m: 12,
      source: 'Insurer-approved geocoder and proof-of-address review',
    });

    const publicPolicy = store.getSnapshot().consent_policies.find((p) => p.policy_id === policy.policy_id)!;
    assert.equal(publicPolicy.assured_address_reference_set, true);
    assert.equal('assured_residential_address' in publicPolicy, false);
    assert.equal('assured_address_latitude' in publicPolicy, false);
    assert.equal('assured_address_longitude' in publicPolicy, false);
    assert.equal('assured_address_source' in publicPolicy, false);

    const item = await store.appendEvidence({
      case_ref: policy.policy_id,
      title: 'Synthetic consent location capture',
      content_summary: 'Synthetic test photograph; location assessment only.',
      evidence_tag: 'Documented Allegation',
      source_adapter: 'ClaimTrace Consent Assurance test',
      uploader_id: 'consent-geo-test',
      actor_role: 'head_of_forensics',
      access_authority: 'Synthetic unit test only',
    });
    await store.recordConsentLocationCapture({
      policy_id: policy.policy_id,
      latitude: -26.2042,
      longitude: 28.0474,
      accuracy_m: 10,
      status: 'consistent',
      distance_m: 17,
      photo_sha256: 'a'.repeat(64),
      evidence_id: item.evidence_id,
      captured_at: '2026-12-29T12:00:00.000Z',
      actor_role: 'head_of_forensics',
      actor_id: 'consent-geo-test',
    });

    const capturedPolicy = store.getSnapshot().consent_policies.find((p) => p.policy_id === policy.policy_id)!;
    assert.equal(capturedPolicy.consent_location_last_status, 'consistent');
    assert.equal(capturedPolicy.consent_location_last_distance_m, 17);
    assert.equal('consent_location_last_latitude' in capturedPolicy, false);
    assert.equal('consent_location_last_longitude' in capturedPolicy, false);

    const simulation = await store.applyConsentSimulation({
      policy_id: policy.policy_id,
      outcome: 'confirm',
      independent_contact_on_file: true,
      language: policy.preferred_language,
      actor_role: 'compliance_dpo',
      actor_id: 'consent-geo-test',
    });
    assert.equal('assured_residential_address' in simulation.policy, false);
    assert.equal('assured_address_latitude' in simulation.policy, false);
    assert.equal('assured_address_source' in simulation.policy, false);
    assert.equal('consent_location_last_latitude' in simulation.policy, false);
  });
});
