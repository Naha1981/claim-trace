import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { claimInvestigationRoutes, type ClaimInvestigationResponse } from './claimInvestigation';
import { attachSignedInScope, authSecret, authUserOf, signToken } from './auth';
import type { ClaimPreviewRecord, EvidenceItemRecord } from '../src/lib/engine/types';

function makeClaim(over: Partial<ClaimPreviewRecord> & { claim_id: string }): ClaimPreviewRecord {
  return {
    policy_ref: `POL-${over.claim_id}`,
    deceased_alias: 'Test Insured',
    submitted_at: '2026-11-20T09:00:00.000Z',
    death_to_reg_days: 4,
    inception_to_death_days: 420,
    bi1663_box24_word_of_mouth: false,
    living_person_signal: false,
    dha_office_outlier: false,
    certifier_cluster_id: null,
    parlour_name: 'Standard Parlour',
    voluntary_parlour_elected: false,
    avs_r_status: 'MATCHED',
    agent_churn_flag: false,
    claim_amount: 25000,
    has_dispute_notice: false,
    dispute_opened_at: null,
    dispute_reason: null,
    status: 'PENDING_REVIEW',
    ...over,
  };
}

test('claimInvestigationRoutes enforces tenant workspace isolation, RBAC and returns fuzzy + narrative + highlight leads', async () => {
  const tenantAClaims: ClaimPreviewRecord[] = [
    makeClaim({
      claim_id: 'CLM-A-01',
      parlour_name: 'Batho Pele Funeral Services CC',
      deceased_alias: 'Thabo Mokoena',
      dispute_reason: 'Sudden collapse at rural homestead; death notification witnessed by community elder without hospital admission record.',
    }),
    makeClaim({
      claim_id: 'CLM-A-02',
      parlour_name: 'Batho Pela Funeral Parlour (Pty) Ltd',
      deceased_alias: 'Lerato Sithole',
      dispute_reason: 'Sudden collapse at rural homestead; notification witnessed by community elder without hospital admission record.',
    }),
  ];

  const tenantBClaims: ClaimPreviewRecord[] = [
    makeClaim({
      claim_id: 'CLM-B-99',
      parlour_name: 'Batho Pele Funeral Services CC',
      deceased_alias: 'Thabo Mokoena',
      dispute_reason: 'Sudden collapse at rural homestead; death notification witnessed by community elder without hospital admission record.',
    }),
  ];

  const tenantAEvidence: EvidenceItemRecord[] = [
    {
      evidence_id: 'EV-A-1',
      org_id: 'ten_a',
      case_ref: 'CLM-A-01',
      title: 'Parlour invoice photo',
      content_summary: 'Scanned parlour invoice for rural homestead burial service',
      evidence_tag: 'Verified Fact',
      source_adapter: 'upload',
      sha256_content: 'a'.repeat(64),
      prev_chain_hash: '0'.repeat(64),
      chain_hash: 'b'.repeat(64),
      uploader_id: 'u_a',
      access_authority: 'claims_review',
      custody_log: [],
      created_at: '2026-11-21T10:00:00.000Z',
      attachment_meta: {
        filename: 'invoice.jpg',
        mime_type: 'image/jpeg',
        byte_size: 2048,
        binary_sha256: 'c'.repeat(64),
        capture_mode: 'drag_drop',
        document_class: 'Insurance Document / Statement',
        pii_redactions_count: 0,
        extracted_refs: ['CLM-A-01'],
        record_count: null,
        image_forensics: {
          container: 'jpeg',
          camera_make: null,
          camera_model: null,
          software: 'Adobe Photoshop',
          captured_at: '2026-11-22T12:00:00',
          modified_at: null,
          has_gps: false,
          metadata_stripped: false,
          editing_software_detected: ['Adobe Photoshop'],
          screenshot_markers: [],
          findings_count: 1,
        },
      },
    },
  ];

  let currentTenant = 'ten_a';
  const app = express();
  app.use(attachSignedInScope());
  app.use((req, _res, next) => {
    currentTenant = authUserOf(req)?.user.tenant_id ?? String(req.header('x-test-tenant') || 'ten_a');
    next();
  });
  app.use(
    '/api/v1/claim-investigation',
    claimInvestigationRoutes({
      workspace: () => `tenant:${currentTenant}`,
      claims: () => (currentTenant === 'ten_a' ? tenantAClaims : tenantBClaims),
      evidence: () => (currentTenant === 'ten_a' ? tenantAEvidence : []),
      scenarios: () => false,
      env: { NODE_ENV: 'production', NAHASHIELD_LOGIN: 'on', CLAIMTRACE_DATA_MODE: 'insurer' },
    }),
  );

  const server = app.listen(0);
  const port = (server.address() as AddressInfo).port;
  const base = `http://127.0.0.1:${port}/api/v1/claim-investigation`;

  try {
    // 1. Unauthenticated request is rejected with 401 when login is required
    const unauth = await fetch(`${base}/CLM-A-01`);
    assert.equal(unauth.status, 401);

    // 2. Role without view_claim_indicators (policyholder) is rejected with 403
    const holderToken = signToken(
      {
        user_id: 'u_pol',
        email: 'holder@test.co.za',
        role: 'policyholder',
        tenant_id: 'ten_a',
      },
      authSecret(),
    );
    const forbidden = await fetch(`${base}/CLM-A-01`, {
      headers: { Authorization: `Bearer ${holderToken}`, 'x-test-tenant': 'ten_a' },
    });
    assert.equal(forbidden.status, 403);

    // 3. Investigator in Tenant A receives Tenant A leads ONLY (never Tenant B's CLM-B-99!)
    const invTokenA = signToken(
      {
        user_id: 'u_inv_a',
        email: 'inv@ten-a.co.za',
        role: 'investigator',
        tenant_id: 'ten_a',
      },
      authSecret(),
    );
    const okRes = await fetch(`${base}/CLM-A-01`, {
      headers: { Authorization: `Bearer ${invTokenA}`, 'x-test-tenant': 'ten_a' },
    });
    assert.equal(okRes.status, 200);
    const body = (await okRes.json()) as ClaimInvestigationResponse;

    assert.equal(body.claim_ref, 'CLM-A-01');
    assert.equal(body.workspace_scope, 'tenant_isolated');
    assert.ok(body.fuzzy_entity_leads.some((l) => l.claim_refs.includes('CLM-A-02')));
    assert.ok(!body.fuzzy_entity_leads.some((l) => l.claim_refs.includes('CLM-B-99')));
    assert.ok(body.similar_narratives.some((n) => n.other_claim_ref === 'CLM-A-02'));
    assert.ok(!body.similar_narratives.some((n) => n.other_claim_ref === 'CLM-B-99'));
    assert.equal(body.image_forensics.length, 1);
    assert.equal(body.document_highlights.length, 1);
    assert.match(body.document_highlights[0].why_flagged, /Adobe Photoshop/);

    // 4. Tenant A asking for Tenant B's claim ref gets 404 CLAIM_NOT_IN_WORKSPACE
    const crossTenant = await fetch(`${base}/CLM-B-99`, {
      headers: { Authorization: `Bearer ${invTokenA}`, 'x-test-tenant': 'ten_a' },
    });
    assert.equal(crossTenant.status, 404);
  } finally {
    server.close();
  }
});
