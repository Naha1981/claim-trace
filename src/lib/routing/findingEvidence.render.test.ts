// SYNTHETIC DATA, no real people. What a person sees on the Supporting Evidence panel, rendered from
// the server's own answer: a red H-01 claim's report has an "Open supporting evidence" button; the
// panel shows seven sections ("Why it was flagged" open), every related claim as a link to its own
// report, masked bank details, simulated never shown as verified, and the closing line.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { renderToStaticMarkup } from 'react-dom/server';
import { FindingEvidenceBody, type FindingEvidenceView } from '../../components/evidence/FindingEvidencePanel';
import { ClaimReportBody } from '../../components/claim-report/ClaimReportView';
import { reportFrom } from './triage';
import type { RoutingDetail } from './useClaimRouting';
import { claimRoutingRoutes, resetClaimRouting, disableClaimRoutingPersistence, assessmentPassesIdle } from '../../../server/claimRouting';
import { SYNTHETIC_CLAIMS_PREVIEW } from '../../../db/seeds/syntheticData';
import type { ClaimPreviewRecord } from '../engine/types';

const SHARED = (n: number): ClaimPreviewRecord => ({
  ...structuredClone(SYNTHETIC_CLAIMS_PREVIEW[0]),
  claim_id: `SYN-SH-${String(n).padStart(2, '0')}`, policy_ref: `POL-SH-${String(n).padStart(2, '0')}`, deceased_alias: `Synthetic Person ${n}`,
  avs_r_status: 'MATCHED',
  routing_source: { bank_account: '6200 0000 4242', phone: `SYN-PHONE-07300000${n}`, beneficiary_name: `Synthetic Beneficiary ${n}`, product_code: 'SYN-FUN-STD', claim_date: '2026-11-20', policy_inception_date: '2023-01-01', cause_of_death: 'natural' },
});

async function fromServer(): Promise<{ detail: RoutingDetail; ev: FindingEvidenceView; green: RoutingDetail }> {
  resetClaimRouting(); disableClaimRoutingPersistence();
  const claims = [...[1, 2, 3].map(SHARED), structuredClone(SYNTHETIC_CLAIMS_PREVIEW[1])];
  const app = express();
  app.use((req, _res, next) => { (req as express.Request & { authUser?: unknown }).authUser = { via: 'token', user: { role: 'claims_manager', tenant_id: 'ten_a', user_id: 'usr_cm', email: 'cm@synthetic-insurer.test' } }; next(); });
  app.use('/r', claimRoutingRoutes({ workspace: () => 'ws_render', claims: () => claims, now: () => '2026-12-14T08:00:00.000Z', env: {}, scenarios: () => false }));
  const srv = app.listen(0); await new Promise((r) => srv.once('listening', r));
  const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}/r`;
  try {
    // Wedge fix (27 Dec): the first read kicks the assessment pass off the request path; wait
  // for it so the claims this render test opens are assessment-backed, as a person sees them.
  await fetch(base + '/overview');
  await assessmentPassesIdle();
  const get = async (p: string) => { const r = await fetch(base + p); assert.equal(r.status, 200, p); return r.json(); };
    return {
      detail: await get('/claims/SYN-SH-01') as RoutingDetail,
      ev: await get('/claims/SYN-SH-01/findings/H-01/evidence') as FindingEvidenceView,
      green: await get(`/claims/${SYNTHETIC_CLAIMS_PREVIEW[1].claim_id}`) as RoutingDetail,
    };
  } finally { srv.close(); }
}

test('the report of a red H-01 claim offers "Open supporting evidence"; the panel shows the seven sections from the server answer', async () => {
  const { detail, ev, green } = await fromServer();
  const report = renderToStaticMarkup(React.createElement(ClaimReportBody, { report: reportFrom(detail), onBack: () => {}, onOpenCase: () => {}, onOpenEvidence: () => {} }));
  assert.match(report, /data-testid="open-evidence-H-01"/);
  assert.match(report, /Open supporting evidence/);
  // No button without the handler, and none on a claim with no H-01 flag.
  assert.doesNotMatch(renderToStaticMarkup(React.createElement(ClaimReportBody, { report: reportFrom(detail), onBack: () => {}, onOpenCase: () => {} })), /open-evidence-/);
  assert.doesNotMatch(renderToStaticMarkup(React.createElement(ClaimReportBody, { report: reportFrom(green), onBack: () => {}, onOpenCase: () => {}, onOpenEvidence: () => {} })), /open-evidence-H-01/);

  const html = renderToStaticMarkup(React.createElement(FindingEvidenceBody, { ev, onOpenClaim: () => {} }));
  for (const id of ['why', 'document', 'matches', 'verification', 'people', 'forensics', 'status']) assert.match(html, new RegExp(`data-testid="fe-section-${id}"`), id);
  assert.match(html, /<details class="fe-sec" open="" data-testid="fe-section-why">/, '"Why it was flagged" is open by default');
  // Every related claim is a link to its own report.
  const links = [...html.matchAll(/href="([^"]+)"[^>]*data-testid="fe-related-claim"/g)].map((m) => m[1]);
  assert.deepEqual(links.sort(), ['/claim-report?claim=SYN-SH-02', '/claim-report?claim=SYN-SH-03']);
  // Masked; simulated AVS-R is shown as simulated, never as passed.
  assert.match(html, /•••• 4242/);
  assert.doesNotMatch(html, /6200 0000 4242|620000004242/);
  assert.match(html, /data-state="simulated">Simulated, not verified/);
  assert.match(html, /Innocent explanation:/);
  assert.match(html, /Clears when:/);
  assert.match(html, /No bank statement file is on record/);
  assert.match(html, /A repeated account is a lead for a person to review\. It is not proof of anything\./);
  assert.doesNotMatch(html.toLowerCase(), /\b(fraud|fraudulent|forged|forgery|fake|criminal|guilty)\b/);
});
