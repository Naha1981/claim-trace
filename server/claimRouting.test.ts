// SYNTHETIC DATA, no real people. Claim routing over HTTP: green gets no task,
// amber never blocks and gets one post-payment item, red needs an authorised
// person, refusals are audited, workspaces never mix, and nothing pays,
// declines, holds or touches the PPR clock.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { claimRoutingRoutes, resetClaimRouting, disableClaimRoutingPersistence, initClaimRoutingPersistence, claimRoutingState, claimRoutingCachedWorkspaces, addBusinessHours, assessmentPassesIdle, assessmentPassStatus, tuneAssessmentPass, seedSampleRoutingBook, type ReviewItem } from './claimRouting';
import { SYNTHETIC_CLAIMS_PREVIEW } from '../db/seeds/syntheticData';
import { rowsToRecords } from './uploadStore';
import { claimDocuments } from '../src/lib/engine/routing/claimDocuments';
import type { ClaimPreviewRecord } from '../src/lib/engine/types';

type Opts = { claims?: ClaimPreviewRecord[]; claimsFn?: () => ClaimPreviewRecord[]; env?: NodeJS.ProcessEnv };
async function harness(opts: Opts = {}) {
  resetClaimRouting(); disableClaimRoutingPersistence();
  const claims = structuredClone(opts.claims ?? SYNTHETIC_CLAIMS_PREVIEW);
  let clock = Date.parse('2026-12-14T08:00:00.000Z');
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const role = req.headers['x-test-role'];
    if (typeof role === 'string') (req as express.Request & { authUser?: unknown }).authUser = { via: 'token', user: { role, tenant_id: String(req.headers['x-test-tenant'] ?? 'ten_a'), user_id: `usr_${role}`, email: `${role}@synthetic-insurer.test` } };
    next();
  });
  let ws = 'ws_a';
  app.use((req, _res, next) => { ws = String(req.headers['x-test-tenant'] ?? 'ten_a') === 'ten_b' ? 'ws_b' : 'ws_a'; next(); });
  // x-test-real-org: a signed-in member of a real organisation (server.ts passes the same answer from the identity store).
  app.use('/r', claimRoutingRoutes({ workspace: () => ws, claims: opts.claimsFn ?? (() => claims), now: () => new Date(clock).toISOString(), env: opts.env ?? {}, scenarios: (req) => req.headers['x-test-real-org'] !== '1' }));
  const srv = app.listen(0); await new Promise((r) => srv.once('listening', r));
  const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}/r`;
  let k = 0;
  const call = async (method: string, path: string, role: string | null, body?: unknown, tenant = 'ten_a', key?: string, extra: Record<string, string> = {}) => {
    const headers: Record<string, string> = { 'content-type': 'application/json', 'x-test-tenant': tenant, ...extra };
    if (role) headers['x-test-role'] = role;
    if (method !== 'GET') headers['idempotency-key'] = key ?? `k${++k}`;
    const res = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, body: await res.json() as any };
  };
  return { call, claims, advance: (ms: number) => { clock += ms; }, close: () => srv.close(), drain: () => assessmentPassesIdle() };
}

const reviewFor = (overview: any, ref: string, kind: ReviewItem['kind']) => overview.reviews.find((r: any) => r.claim_ref === ref && r.kind === kind);

test('sign-in is required when sign-in is on unless a visitor opts into the fictional preview', async () => {
  const h = await harness({ env: { NAHASHIELD_LOGIN: 'on' } });
  try {
    const unrequested = await h.call('GET', '/overview', null);
    assert.equal(unrequested.status, 401);
    assert.equal((await h.call('GET', '/claims/SYN-TL-04', null)).status, 401);
    assert.equal((await h.call('GET', '/catalogue', null, undefined, 'ten_a', undefined, { 'x-nahashield-role': 'compliance_dpo' })).status, 401);
    assert.equal((await h.call('GET', '/overview', 'policyholder')).status, 403);
    assert.equal((await h.call('GET', '/overview', 'claims_manager')).status, 200);
  } finally { h.close(); }
});

test('sign-in switched off (synthetic only): a signed-out sample visitor can read routing but can never act', async () => {
  const h = await harness({ env: { NAHASHIELD_LOGIN: 'off' } });
  try {
    // Wedge fix (27 Dec): the visitor never kicks the pass — on a workspace nobody has
    // assessed yet they read the grey data-gap rows, honestly.
    const o = await h.call('GET', '/overview', null, undefined, 'ten_a', undefined, { 'x-nahashield-role': 'head_of_forensics', cookie: 'ct_sample=1' });
    assert.equal(o.status, 200);
    assert.equal(o.body.signed_in, false);
    assert.deepEqual(o.body.permissions, { red_clear: false, red_act: false, amber_act: false, record_payment: false, change_rules: false });
    assert.ok(o.body.claims.length > 0);
    assert.ok(o.body.claims.every((claim: any) => claim.light === 'not_assessed'), 'unassessed: every row grey for the visitor');
    // A tokened read (sign-in is off, so a token is still a person) kicks the pass; the visitor
    // then reads exactly what the workspace holds — and still can never act.
    await h.call('GET', '/overview', 'claims_manager');
    await h.drain();
    const o2 = await h.call('GET', '/overview', null, undefined, 'ten_a', undefined, { 'x-nahashield-role': 'head_of_forensics', cookie: 'ct_sample=1' });
    assert.equal(o2.status, 200);
    assert.ok(o2.body.reviews.some((r: any) => r.claim_ref === 'SYN-TL-04'), 'the visitor reads the workspace’s own reviews');
    const d = await h.call('GET', '/claims/SYN-TL-04', null);
    assert.equal(d.status, 200);
    assert.deepEqual(d.body.openui.root.children.filter((n: any) => n.type === 'button').map((n: any) => n.props.action), ['open_investigation'], 'no action buttons for a visitor');
    // Every change still needs a signed-in person; nothing changes and the review stays open.
    const red = reviewFor(o2.body, 'SYN-TL-04', 'red_pre_payout');
    assert.equal((await h.call('POST', `/reviews/${red.review_id}/disposition`, null, { action: 'clear_for_normal_processing', reason: 'A visitor tries to clear this claim' })).status, 401);
    assert.equal((await h.call('POST', '/claims/SYN-TL-03/payment-recorded', null, { payment_ref: 'X', paid_at: '2026-12-14T10:00:00Z', amount_paid_cents: 100 })).status, 401);
    assert.equal((await h.call('POST', '/catalogue/rules/S-02', null, { enabled: false, reason: 'A visitor tries to switch a rule off' }, 'ten_a', undefined, { 'x-nahashield-role': 'compliance_dpo' })).status, 401);
    const after = (await h.call('GET', '/overview', 'claims_manager')).body;
    assert.equal(reviewFor(after, 'SYN-TL-04', 'red_pre_payout').status, 'awaiting_review');
    assert.equal(after.claims.find((c: any) => c.claim_ref === 'SYN-TL-03').payment_status, 'not_recorded');
    assert.equal((await h.call('GET', '/catalogue', 'compliance')).body.catalogue.version, 2, 'step 3: catalogue v2 (H-03 living-person hold)');
    // A desk with no claim-indicator access is refused even as a visitor.
    assert.equal((await h.call('GET', '/overview', null, undefined, 'ten_a', undefined, { 'x-nahashield-role': 'underwriter' })).status, 403);
  } finally { h.close(); }
});

// Owner, 20 Dec 2026 (replaces the 16 Dec F-35 reversal for the sample book only): a visitor who
// opts into the sample preview can see the same fictional claim rows as a signed-in manager, but no actions. Every other routing call still needs
// sign-in, and an insurer-data server gives a signed-out request nothing at all.
test('sign-in on, sample data: opted-in visitors can read fictional rows, equal to a claims manager\'s, and cannot act', async () => {
  const h = await harness({ env: { NAHASHIELD_LOGIN: 'on', CLAIMTRACE_DATA_MODE: 'synthetic' } });
  try {
    // The desk-role header is ignored: a signed-out visitor never picks a role.
    // Wedge fix (27 Dec): a visitor NEVER kicks the assessment pass (a kick could grow the
    // store). On a workspace nobody has assessed yet, the preview shows the grey
    // not-fully-assessed data gap for the whole book — honest, never a clean pass.
    const o = await h.call('GET', '/overview', null, undefined, 'ten_a', undefined, { 'x-nahashield-role': 'head_of_forensics', cookie: 'ct_sample=1' });
    assert.equal(o.status, 200, JSON.stringify(o.body));
    assert.equal(o.body.synthetic, true);
    assert.equal(o.body.signed_in, false);
    assert.equal(o.body.signed_out_summary, true);
    assert.ok(o.body.claims.length > 0, 'the explicitly opted-in preview has rows');
    assert.equal(o.body.assessment_in_progress, false, 'nothing is progressing for a visitor');
    assert.ok(o.body.claims.every((claim: any) => claim.light === 'not_assessed'), 'unassessed: every row is the grey data-gap state');
    assert.equal(o.body.reviews.length, 0, 'no reviews exist before the pass has run');
    assert.equal(o.body.metrics.total, SYNTHETIC_CLAIMS_PREVIEW.length, 'the grey rows are the whole book');
    assert.deepEqual(claimRoutingCachedWorkspaces(), [], 'a signed-out read keeps no routing');
    // A signed-in manager's read kicks the pass; then the visitor sees exactly the manager's rows.
    const kick = await h.call('GET', '/overview', 'claims_manager');
    assert.equal(kick.status, 200);
    await h.drain();
    const o2 = await h.call('GET', '/overview', null, undefined, 'ten_a', undefined, { 'x-nahashield-role': 'head_of_forensics', cookie: 'ct_sample=1' });
    assert.equal(o2.status, 200);
    // Step 2 (F3): the document check reads each claim's attached documents, so five sample
    // claims that used to sit unassessed ("no document supplied") are now honestly assessed.
    // Step 3 (D1): SYN-CLM-001 (person may be alive) moved amber -> red under H-03.
    assert.deepEqual(
      ['red', 'amber', 'green', 'not_assessed'].map((light) => o2.body.claims.filter((claim: any) => claim.light === light).length),
      [8, 6, 6, 2],
      'the four sample route counts match the clicked cards',
    );
    const clm001 = o2.body.claims.find((c: any) => c.claim_ref === 'SYN-CLM-001');
    assert.equal(clm001.light, 'red', 'D1: the living-person signal holds before payout');
    assert.deepEqual(clm001.counted_hard, ['H-03']);
    for (const name of ['Possible living-person signal', 'Death reported by word of mouth', 'Unusual registration office', 'Shared certifying doctor']) {
      assert.ok(clm001.line.includes(name), `${name} on the one line: ${clm001.line}`);
    }
    assert.ok(o2.body.reviews.length > 0, 'the preview includes its sample review queue');
    assert.deepEqual(o2.body.permissions, { red_clear: false, red_act: false, amber_act: false, record_payment: false, change_rules: false });
    // A tile link returns only its matching fictional rows.
    for (const [light, count] of [['red', 8], ['amber', 6], ['green', 6], ['not_assessed', 2]] as const) {
      const filtered = await h.call('GET', `/overview?route=${light}`, null, undefined, 'ten_a', undefined, { cookie: 'ct_sample=1' });
      assert.equal(filtered.status, 200, light);
      assert.equal(filtered.body.claims.length, count, light);
      assert.ok(filtered.body.claims.every((claim: any) => claim.light === light), light);
    }
    // Every other routing call, read or change, still needs sign-in.
    for (const p of ['/claims/SYN-TL-04', '/claims/SYN-TL-04/findings/H-01/evidence', '/catalogue', '/audit']) {
      const r = await h.call('GET', p, null, undefined, 'ten_a', undefined, { 'x-nahashield-role': 'head_of_forensics' });
      assert.equal(r.status, 401, p);
      assert.equal(r.body.claims, undefined, `${p}: no routing in the refusal`);
    }
    assert.equal((await h.call('POST', '/assess', null, {})).status, 401);
    assert.equal((await h.call('POST', '/catalogue/rules/S-02', null, { enabled: false, reason: 'A visitor tries to switch a rule off' })).status, 401);
    // A request that carries any credential is never a visitor.
    assert.equal((await h.call('GET', '/overview', null, undefined, 'ten_a', undefined, { authorization: 'Bearer not-a-real-token' })).status, 401);
    // Anonymous reads leave nothing behind (asserted above, before the manager's kick).
    // The same numbers a signed-in claims manager sees in the same sample book.
    const signedIn = await h.call('GET', '/overview', 'claims_manager');
    assert.equal(signedIn.status, 200);
    assert.equal(signedIn.body.signed_in, true);
    assert.equal(signedIn.body.signed_out_summary, undefined);
    assert.ok(signedIn.body.claims.length > 0);
    assert.deepEqual(o2.body.metrics.counts, signedIn.body.metrics.counts);
    assert.deepEqual(o2.body.metrics.value_cents, signedIn.body.metrics.value_cents);
    assert.equal(o2.body.metrics.total, signedIn.body.metrics.total);
    assert.deepEqual(o2.body.claims.map((c: any) => c.claim_ref), signedIn.body.claims.map((c: any) => c.claim_ref));
    assert.equal(o2.body.metrics.total, signedIn.body.claims.length, 'the four counts add up to the sample book');
  } finally { h.close(); }
});

test('seeded sample book: statuses live on the records, identical for visitor and signed-in reads', async () => {
  const h = await harness({ env: { NAHASHIELD_LOGIN: 'on', CLAIMTRACE_DATA_MODE: 'synthetic' } });
  try {
    // Creation-time seeding (server.ts wires this into visitor-store creation, boot and the
    // sample-book load): the assessments are on the records before any read happens.
    seedSampleRoutingBook('ws_a', h.claims, true);
    const o = await h.call('GET', '/overview', null, undefined, 'ten_a', undefined, { cookie: 'ct_sample=1' });
    assert.equal(o.status, 200, JSON.stringify(o.body));
    assert.deepEqual(
      ['red', 'amber', 'green', 'not_assessed'].map((light) => o.body.claims.filter((claim: any) => claim.light === light).length),
      [8, 6, 6, 2],
      'the seeded book reads back its assessed spread on the first visitor read',
    );
    const d = await h.call('GET', '/claims/SYN-CLM-001', null, undefined, 'ten_a', undefined, { cookie: 'ct_sample=1' });
    assert.equal(d.status, 200);
    assert.equal(d.body.claim.light, 'red', 'the case view carries the seeded record\'s light');
    const mgr = await h.call('GET', '/overview', 'claims_manager');
    assert.deepEqual(mgr.body.metrics.counts, o.body.metrics.counts, 'signed-in reads the identical counts');
    assert.deepEqual(mgr.body.claims.map((c: any) => c.claim_ref), o.body.claims.map((c: any) => c.claim_ref), 'signed-in reads the identical records');
    assert.deepEqual(claimRoutingCachedWorkspaces(), ['ws_a'], 'the seeded workspace is retained like any other');
  } finally { h.close(); }
});

test('sign-in on, insurer data: a signed-out request gets no routing at all', async () => {
  const h = await harness({ env: { NAHASHIELD_LOGIN: 'on', CLAIMTRACE_DATA_MODE: 'insurer' } });
  try {
    for (const p of ['/overview', '/overview?route=red', '/claims/SYN-TL-04', '/catalogue', '/audit']) {
      const r = await h.call('GET', p, null, undefined, 'ten_a', undefined, { 'x-nahashield-role': 'head_of_forensics' });
      assert.equal(r.status, 401, p);
      assert.equal(r.body.claims, undefined, `${p}: no routing in the refusal`);
      assert.equal(r.body.metrics, undefined, `${p}: no totals in the refusal`);
    }
    assert.deepEqual(claimRoutingCachedWorkspaces(), [], 'nothing loaded for a refused request');
    const signedIn = await h.call('GET', '/overview', 'claims_manager');
    assert.equal(signedIn.status, 200);
    assert.equal(signedIn.body.signed_in, true);
  } finally { h.close(); }
});

test('sign-in switched off: a visitor read on a new workspace is never kept', async () => {
  const h = await harness({ env: { NAHASHIELD_LOGIN: 'off' } });
  try {
    const v = await h.call('GET', '/overview', null);
    assert.equal(v.status, 200);
    assert.ok(v.body.claims.every((claim: any) => claim.light === 'not_assessed'), 'the visitor read shows the grey data gap, never invented lights');
    // Wedge fix: the visitor never kicks the pass, so the claim has no assessment yet — the
    // detail says exactly that (and why), it does not invent one and does not 404 as "unknown".
    const d = await h.call('GET', '/claims/SYN-TL-04', null);
    assert.equal(d.status, 404);
    assert.equal(d.body.error.code, 'NOT_YET_ASSESSED');
    assert.match(d.body.error.message, /background assessment has not reached/);
    assert.deepEqual(claimRoutingCachedWorkspaces(), [], 'a visitor read keeps no routing');
    await h.call('GET', '/overview', 'claims_manager');
    assert.deepEqual(claimRoutingCachedWorkspaces(), ['ws_a'], 'a signed-in read is kept as before');
  } finally { h.close(); }
});

test('an unknown data mode never gets a visitor', async () => {
  const h = await harness({ env: { NAHASHIELD_LOGIN: 'on', CLAIMTRACE_DATA_MODE: 'live' } });
  try { assert.notEqual((await h.call('GET', '/overview', null)).status, 200); } finally { h.close(); }
});

test('green gets no review task, no queue and no data request; amber and red follow their routes', async () => {
  const h = await harness();
  try {
    await h.call('GET', '/overview', 'claims_manager');
    await h.drain(); // the pass runs off the request path now; wait, then read the settled overview
    const o = (await h.call('GET', '/overview', 'claims_manager')).body;
    assert.equal(o.synthetic, true);
    assert.equal(o.decides, false);
    const row = (ref: string) => o.claims.find((c: any) => c.claim_ref === ref);
    assert.equal(row('SYN-TL-01').light, 'green');
    assert.equal(row('SYN-TL-01').human_review_status, 'none');
    assert.equal(o.reviews.filter((r: any) => r.claim_ref === 'SYN-TL-01').length, 0, 'green: no task');
    // Red: exactly one pre-payout review each, with reason, rule, evidence, related policies, verification and deadline.
    for (const ref of ['SYN-TL-04', 'SYN-TL-05', 'SYN-TL-06', 'SYN-TL-09', 'SYN-TL-10', 'SYN-TL-11', 'SYN-CLM-002']) {
      const reds = o.reviews.filter((r: any) => r.claim_ref === ref && r.kind === 'red_pre_payout');
      assert.equal(reds.length, 1, ref);
      const r = reds[0];
      assert.ok(r.reasons.length && r.rules.length && r.evidence.length && r.required_verification.length && r.deadline_at && r.owner, ref);
      assert.equal(r.amount_cents > 0, true);
    }
    assert.deepEqual(reviewFor(o, 'SYN-TL-04', 'red_pre_payout').related_policies, ['POL-BOOK-201']);
    // Amber paid (2 and 7): one post-payment item each, carrying the insurer's payment date unchanged.
    for (const ref of ['SYN-TL-02', 'SYN-TL-07']) {
      const a = reviewFor(o, ref, 'amber_post_payment');
      assert.ok(a, ref);
      assert.equal(a.payment.status, 'paid');
      assert.equal(row(ref).payment_status, 'paid');
    }
    assert.equal(reviewFor(o, 'SYN-TL-02', 'amber_post_payment').payment.paid_at, '2026-12-01T10:00:00.000Z');
    // Amber not yet paid (3): no item, no block, no pre-payout anything.
    assert.equal(o.reviews.filter((r: any) => r.claim_ref === 'SYN-TL-03').length, 0);
    assert.equal(row('SYN-TL-03').recommended_route, 'post_payment_review');
    // Not fully assessed: no task, route says check data.
    assert.equal(row('SYN-TL-12').light, 'not_assessed');
    assert.equal(row('SYN-TL-12').recommended_route, 'check_data');
    assert.equal(o.reviews.filter((r: any) => ['SYN-TL-08', 'SYN-TL-12'].includes(r.claim_ref)).length, 0);
  } finally { h.close(); }
});

test('amber never blocks: recording the insurer\'s payment creates one item and never changes the payment date', async () => {
  const h = await harness();
  try {
    await h.call('GET', '/overview', 'claims_manager');
    const paidAt = '2026-12-14T07:30:00.000Z';
    const p = await h.call('POST', '/claims/SYN-TL-03/payment-recorded', 'finance', { paid_at: paidAt, amount_paid_cents: 2_800_000, payment_ref: 'SYN-PAY-03' });
    assert.equal(p.status, 201);
    assert.equal(p.body.executed_by_claimtrace, false);
    assert.equal(p.body.review.payment.paid_at, paidAt);
    assert.equal(p.body.review.kind, 'amber_post_payment');
    // Second record for the same claim: refused, nothing overwritten, still one item.
    assert.equal((await h.call('POST', '/claims/SYN-TL-03/payment-recorded', 'finance', { paid_at: '2026-12-20T00:00:00Z', amount_paid_cents: 1, payment_ref: 'X' })).status, 409);
    const o = (await h.call('GET', '/overview', 'claims_manager')).body;
    assert.equal(o.reviews.filter((r: any) => r.claim_ref === 'SYN-TL-03').length, 1);
    assert.equal(reviewFor(o, 'SYN-TL-03', 'amber_post_payment').payment.paid_at, paidAt);
    // A payment on a green claim creates no task.
    await h.call('POST', '/claims/SYN-TL-01/payment-recorded', 'finance', { paid_at: paidAt, amount_paid_cents: 2_600_000, payment_ref: 'SYN-PAY-01b' });
    assert.equal((await h.call('GET', '/overview', 'claims_manager')).body.reviews.filter((r: any) => r.claim_ref === 'SYN-TL-01').length, 0);
    // An assessor cannot record payments.
    assert.equal((await h.call('POST', '/claims/SYN-TL-04/payment-recorded', 'assessor', { paid_at: paidAt, amount_paid_cents: 1, payment_ref: 'Y' })).status, 403);
  } finally { h.close(); }
});

test('scenario 7: the reviewer records an innocent explanation after payment; outcome and audit kept', async () => {
  const h = await harness();
  try {
    await h.call('GET', '/overview', 'assessor');
    await h.drain();
    const o = (await h.call('GET', '/overview', 'assessor')).body;
    const item = reviewFor(o, 'SYN-TL-07', 'amber_post_payment');
    const r = await h.call('POST', `/reviews/${item.review_id}/action`, 'assessor', { action: 'innocent_explanation', reason: 'Account belongs to the deceased\'s daughter; family link confirmed by phone with the policyholder.', evidence_refs: ['routing-scenario:SYN-TL-07#relationship-declaration'] });
    assert.equal(r.status, 200);
    assert.equal(r.body.review.status, 'closed');
    assert.equal(r.body.review.outcome, 'innocent_explanation');
    const d = (await h.call('GET', '/claims/SYN-TL-07', 'assessor')).body;
    assert.ok(d.audit.some((a: any) => a.action === 'routing.amber_action' && a.actor_id === 'usr_assessor' && a.details.payment_executed === false));
    // A closed review cannot be reopened by another action.
    assert.equal((await h.call('POST', `/reviews/${item.review_id}/action`, 'assessor', { action: 'close_with_reason', reason: 'Trying to change a closed review' })).status, 409);
  } finally { h.close(); }
});

test('every amber action is available to the review team; mark reviewed and request investigation keep it open', async () => {
  const h = await harness();
  try {
    await h.call('GET', '/overview', 'investigator');
    await h.drain();
    const o = (await h.call('GET', '/overview', 'investigator')).body;
    const item = reviewFor(o, 'SYN-TL-02', 'amber_post_payment');
    assert.equal((await h.call('POST', `/reviews/${item.review_id}/action`, 'investigator', { action: 'mark_reviewed', reason: 'Read both documents and the evidence.' })).body.review.status, 'in_progress');
    assert.equal((await h.call('POST', `/reviews/${item.review_id}/action`, 'investigator', { action: 'request_investigation', reason: 'Date difference needs the original form.' })).body.review.status, 'in_progress');
    const done = await h.call('POST', `/reviews/${item.review_id}/action`, 'head_of_recoveries', { action: 'refer_for_recovery_assessment', reason: 'Original form shows a different date; assess recovery.', confirmed_irregularity: true });
    assert.equal(done.body.review.status, 'closed');
    const m = (await h.call('GET', '/overview', 'claims_manager')).body.metrics;
    assert.equal(m.confirmed_irregularities, 1);
    assert.equal(m.amber_completed, 1);
  } finally { h.close(); }
});

test('scenario 9: an authorised reviewer clears a red claim; who, why, when and evidence are audited; nothing is paid', async () => {
  const h = await harness();
  try {
    await h.call('GET', '/overview', 'claims_manager');
    await h.drain();
    const o = (await h.call('GET', '/overview', 'claims_manager')).body;
    const item = reviewFor(o, 'SYN-TL-09', 'red_pre_payout');
    h.advance(95 * 60_000);
    const r = await h.call('POST', `/reviews/${item.review_id}/disposition`, 'claims_manager', { action: 'clear_for_normal_processing', reason: 'Account belongs to a registered burial society paying both funerals; society letter on file.', evidence_refs: ['routing-scenario:SYN-TL-09#bank-details'] });
    assert.equal(r.status, 200);
    assert.equal(r.body.review.status, 'disposed');
    assert.equal(r.body.review.outcome, 'clear_for_normal_processing');
    assert.equal(r.body.review.elapsed_minutes, 95);
    assert.match(r.body.next, /did not pay/);
    const d = (await h.call('GET', '/claims/SYN-TL-09', 'claims_manager')).body;
    const a = d.audit.find((x: any) => x.action === 'routing.red_disposition');
    assert.equal(a.actor_id, 'usr_claims_manager');
    assert.equal(a.actor_role, 'claims_manager');
    assert.match(a.details.reason, /burial society/);
    assert.deepEqual(a.details.evidence_refs, ['routing-scenario:SYN-TL-09#bank-details']);
    assert.equal(a.details.payment_executed, false);
    assert.equal(a.details.claim_status_changed, false);
    assert.equal(a.details.ppr_clock_changed, false);
    assert.ok(a.at);
    assert.equal(d.payment, null, 'clearing records no payment');
    const m = (await h.call('GET', '/overview', 'claims_manager')).body.metrics;
    assert.equal(m.red_cleared, 1);
    assert.equal(m.red_median_review_minutes, 95);
  } finally { h.close(); }
});

test('scenario 10: an unauthorised role cannot clear a red claim; nothing changes and the attempt is in the security audit', async () => {
  const h = await harness();
  try {
    await h.call('GET', '/overview', 'assessor');
    await h.drain();
    const o = (await h.call('GET', '/overview', 'assessor')).body;
    const item = reviewFor(o, 'SYN-TL-10', 'red_pre_payout');
    const before = JSON.stringify(claimRoutingState('ws_a').reviews.find((r) => r.review_id === item.review_id));
    const r = await h.call('POST', `/reviews/${item.review_id}/disposition`, 'assessor', { action: 'clear_for_normal_processing', reason: 'I would like to clear this one please.' });
    assert.equal(r.status, 403);
    assert.match(r.body.error.message, /Nothing was changed/);
    const after = claimRoutingState('ws_a');
    assert.equal(JSON.stringify(after.reviews.find((x) => x.review_id === item.review_id)), before);
    const sec = after.audit.find((x) => x.action === 'security.routing_action_denied');
    assert.ok(sec);
    assert.equal(sec!.actor_id, 'usr_assessor');
    assert.equal(sec!.details.changed, false);
    // The same assessor may still request verification (their permitted action).
    assert.equal((await h.call('POST', `/reviews/${item.review_id}/disposition`, 'assessor', { action: 'request_verification', reason: 'Asked the bank who holds the beneficiary account.' })).body.review.status, 'in_progress');
    // Finance, executives and policyholders cannot act on red reviews at all.
    for (const role of ['finance', 'executive', 'policyholder']) assert.equal((await h.call('POST', `/reviews/${item.review_id}/disposition`, role, { action: 'refer_for_investigation', reason: 'Not my permission to do this.' })).status, 403, role);
  } finally { h.close(); }
});

test('a red disposition needs a reason; escalation points to the existing decision and appeal route and is not a decline', async () => {
  const h = await harness();
  try {
    await h.call('GET', '/overview', 'senior_investigator');
    await h.drain();
    const o = (await h.call('GET', '/overview', 'senior_investigator')).body;
    const item = reviewFor(o, 'SYN-TL-06', 'red_pre_payout');
    assert.equal((await h.call('POST', `/reviews/${item.review_id}/disposition`, 'senior_investigator', { action: 'escalate_for_authorised_decision', reason: 'short' })).status, 400);
    assert.equal((await h.call('POST', `/reviews/${item.review_id}/disposition`, 'senior_investigator', { action: 'decline', reason: 'ClaimTrace must never decline anything.' })).status, 400, 'decline is not an action here');
    const r = await h.call('POST', `/reviews/${item.review_id}/disposition`, 'senior_investigator', { action: 'escalate_for_authorised_decision', reason: 'Natural death in month two; schedule confirms terms. Needs an authorised decision.' });
    assert.equal(r.status, 200);
    assert.match(r.body.next, /two-person decision and appeal route; this is not a decline/);
  } finally { h.close(); }
});

test('cross-tenant isolation: another insurer\'s review is invisible and cannot be acted on', async () => {
  const h = await harness();
  try {
    await h.call('GET', '/overview', 'claims_manager', undefined, 'ten_a');
    await h.drain();
    const a = (await h.call('GET', '/overview', 'claims_manager', undefined, 'ten_a')).body;
    const item = reviewFor(a, 'SYN-TL-04', 'red_pre_payout');
    const r = await h.call('POST', `/reviews/${item.review_id}/disposition`, 'claims_manager', { action: 'clear_for_normal_processing', reason: 'Clearing another insurer\'s claim should fail.' }, 'ten_b');
    assert.equal(r.status, 404);
    assert.equal(claimRoutingState('ws_a').reviews.find((x) => x.review_id === item.review_id)!.status, 'awaiting_review');
    const b = (await h.call('GET', '/overview', 'claims_manager', undefined, 'ten_b')).body;
    assert.ok(!b.reviews.some((x: any) => x.review_id === item.review_id));
  } finally { h.close(); }
});

test('idempotent reassessment and duplicate-task prevention', async () => {
  const h = await harness();
  try {
    await h.call('GET', '/overview', 'claims_manager');
    await h.drain();
    const s1 = claimRoutingState('ws_a');
    const again = await h.call('POST', '/assess', 'claims_manager', {});
    assert.equal(again.body.added, 0);
    assert.equal(again.body.idempotent, true);
    assert.equal(again.body.assessment_in_progress, false, 'a matching stamp means zero assessment work');
    for (let i = 0; i < 3; i++) await h.call('GET', '/overview', 'claims_manager');
    const s2 = claimRoutingState('ws_a');
    assert.equal(s2.assessments.length, s1.assessments.length);
    assert.equal(s2.reviews.length, s1.reviews.length);
    const perClaim = new Map<string, number>();
    for (const r of s2.reviews) perClaim.set(`${r.claim_ref}|${r.kind}`, (perClaim.get(`${r.claim_ref}|${r.kind}`) ?? 0) + 1);
    assert.ok([...perClaim.values()].every((n) => n === 1), 'one review per claim and kind');
    // Same Idempotency-Key and body replays; a different body is refused.
    const o = (await h.call('GET', '/overview', 'claims_manager')).body;
    const item = reviewFor(o, 'SYN-TL-05', 'red_pre_payout');
    const body = { action: 'request_verification', reason: 'Asked the network for the phone owner.' };
    const r1 = await h.call('POST', `/reviews/${item.review_id}/disposition`, 'claims_manager', body, 'ten_a', 'same-key');
    const r2 = await h.call('POST', `/reviews/${item.review_id}/disposition`, 'claims_manager', body, 'ten_a', 'same-key');
    assert.deepEqual(r2.body, r1.body);
    assert.equal(claimRoutingState('ws_a').reviews.find((x) => x.review_id === item.review_id)!.actions.length, 1);
    assert.equal((await h.call('POST', `/reviews/${item.review_id}/disposition`, 'claims_manager', { ...body, reason: 'A different reason entirely.' }, 'ten_a', 'same-key')).status, 409);
  } finally { h.close(); }
});

test('a new claim in the book is assessed once; a changed claim gets a new assessment version, the review is not duplicated', async () => {
  const h = await harness();
  try {
    await h.call('GET', '/overview', 'claims_manager');
    await h.drain();
    h.claims.push({ ...SYNTHETIC_CLAIMS_PREVIEW[4], claim_id: 'SYN-UPLOAD-77', policy_ref: 'POL-UP-77' });
    await h.call('GET', '/overview', 'claims_manager');
    await h.drain();
    await h.call('GET', '/overview', 'claims_manager');
    await h.drain();
    const s = claimRoutingState('ws_a');
    assert.equal(s.assessments.filter((a) => a.claim_ref === 'SYN-UPLOAD-77').length, 1);
    assert.equal(s.assessments.find((a) => a.claim_ref === 'SYN-UPLOAD-77')!.light, 'not_assessed', 'an upload without routing data is never green');
    // SYN-CLM-002 is red; change its book record and reassess: new version, same single red review.
    h.claims.find((c) => c.claim_id === 'SYN-CLM-002')!.agent_churn_flag = false;
    await h.call('GET', '/overview', 'claims_manager');
    await h.drain();
    const s2 = claimRoutingState('ws_a');
    assert.equal(s2.assessments.filter((a) => a.claim_ref === 'SYN-CLM-002').length, 2);
    assert.equal(s2.reviews.filter((r) => r.claim_ref === 'SYN-CLM-002').length, 1);
  } finally { h.close(); }
});

test('rule catalogue: only compliance changes rules; changes are versioned and audited; agents are refused', async () => {
  const h = await harness();
  try {
    assert.equal((await h.call('POST', '/catalogue/rules/S-06', 'claims_manager', { enabled: false, reason: 'Trying without permission' })).status, 403);
    assert.ok(claimRoutingState('ws_a').audit.some((a) => a.action === 'security.routing_action_denied' && a.details.attempted === 'rule-change:S-06'));
    const c = await h.call('POST', '/catalogue/rules/S-06', 'compliance', { enabled: false, reason: 'Agent data under review this quarter' });
    assert.equal(c.status, 200);
    assert.equal(c.body.catalogue.version, 3, 'v2 catalogue plus this change');
    assert.ok(claimRoutingState('ws_a').audit.some((a) => a.action === 'routing.rule_changed' && a.details.to_version === 3));
    // Reassessment uses the new version: SYN-TL-03 now has one counted soft indicator.
    await h.call('GET', '/overview', 'claims_manager');
    await h.drain();
    const o = (await h.call('GET', '/overview', 'claims_manager')).body;
    const row = o.claims.find((x: any) => x.claim_ref === 'SYN-TL-03');
    assert.deepEqual(row.counted_soft, ['S-02']);
    assert.equal(row.catalogue_version, 3);
    // An agent or AI caller is refused even with a compliance token, and nothing changes.
    for (const h2 of [{ 'x-claimtrace-agent': 'claims-agents' }, { 'x-ai-agent': '1' }] as Record<string, string>[]) {
      const a = await h.call('POST', '/catalogue/rules/S-02', 'compliance', { enabled: false, reason: 'An agent tries to switch a rule off' }, 'ten_a', undefined, h2);
      assert.equal(a.status, 403);
    }
    assert.equal(claimRoutingState('ws_a').catalogue.version, 3, 'agent attempts changed nothing');
    assert.equal(claimRoutingState('ws_a').catalogue.rules.find((r) => r.rule_id === 'S-02')!.enabled, true);
    // Approving a rule needs approve_model_change as well (compliance has both; claims_manager neither).
    assert.equal((await h.call('POST', '/catalogue/rules/C-01', 'claims_manager', { approval: 'approve', reason: 'Not allowed to approve rules' })).status, 403);
  } finally { h.close(); }
});

test('an unknown data mode refuses every route, with no bypass', async () => {
  for (const mode of ['live', 'production', 'insurrer']) {
    const h = await harness({ env: { CLAIMTRACE_DATA_MODE: mode, CLAIMTRACE_ALLOW_LIVE: '1' } });
    try {
      const r = await h.call('GET', '/overview', 'claims_manager');
      assert.equal(r.status, 503, mode);
      assert.equal(r.body.error.code, 'DATA_MODE_INVALID');
      assert.equal((await h.call('POST', '/assess', 'claims_manager', {})).status, 503);
    } finally { h.close(); }
  }
});

test('insurer data: routing runs on the organisation\'s own claims, with no sample scenario book mixed in', async () => {
  const h = await harness({ env: { CLAIMTRACE_DATA_MODE: 'insurer' } });
  try {
    const r = await h.call('GET', '/overview', 'claims_manager');
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.synthetic, false);
    assert.equal(JSON.stringify(r.body).includes('SYN-TL-'), false, 'no scenario-book claims on insurer data');
  } finally { h.close(); }
});

test('the claim book and the PPR clock are never touched: routing reads claims, it never writes them', async () => {
  const h = await harness();
  try {
    const before = JSON.stringify(h.claims);
    await h.call('GET', '/overview', 'claims_manager');
    await h.drain();
    const o = (await h.call('GET', '/overview', 'claims_manager')).body;
    const item = reviewFor(o, 'SYN-TL-04', 'red_pre_payout');
    await h.call('POST', `/reviews/${item.review_id}/disposition`, 'claims_manager', { action: 'clear_for_normal_processing', reason: 'Shared account is the funeral parlour, confirmed.' });
    assert.equal(JSON.stringify(h.claims), before);
    const src = fs.readFileSync(new URL('./claimRouting.ts', import.meta.url), 'utf8');
    assert.doesNotMatch(src, /clock_status\s*=|clock_paused_at\s*=|pauses\.push|status\s*=\s*['"](declined|on_hold|approved)/, 'routing never changes a claim clock or status');
    assert.doesNotMatch(src, /payment-instruction|adverse-actions|\/decision['"]/, 'routing never calls the payment, adverse-action or decision routes');
  } finally { h.close(); }
});

test('red review deadline comes from the catalogue in SA business hours; the red review never pauses anything', async () => {
  assert.equal(addBusinessHours('2026-12-14T08:00:00.000Z', 8), '2026-12-15T07:00:00.000Z', 'Mon 10:00 SAST + 8 business hours = Tue 09:00 SAST');
  assert.equal(addBusinessHours('2026-12-18T14:00:00.000Z', 2), '2026-12-21T07:00:00.000Z', 'Fri 16:00 SAST + 2h rolls over the weekend');
  const h = await harness();
  try {
    await h.call('GET', '/overview', 'claims_manager');
    await h.drain();
    const o = (await h.call('GET', '/overview', 'claims_manager')).body;
    const item = reviewFor(o, 'SYN-TL-04', 'red_pre_payout');
    assert.equal(item.deadline_at, '2026-12-15T07:00:00.000Z');
    assert.ok(claimRoutingState('ws_a').audit.some((a) => a.action === 'routing.red_review_created' && a.details.ppr_clock_paused === false));
  } finally { h.close(); }
});

test('dashboard metrics come from real records only (no assumed green rate); money kinds stay separate', async () => {
  const h = await harness();
  try {
    await h.call('GET', '/overview', 'claims_manager');
    await h.drain();
    const m = (await h.call('GET', '/overview', 'claims_manager')).body.metrics;
    const total = SYNTHETIC_CLAIMS_PREVIEW.length + 12;
    assert.equal(m.total, total);
    assert.equal(m.counts.green + m.counts.amber + m.counts.red + m.counts.not_assessed, total);
    assert.equal(m.percent.green, Math.round((m.counts.green / total) * 1000) / 10);
    assert.equal(m.red_awaiting_review, m.counts.red);
    assert.equal(m.red_median_review_minutes, null, 'no disposed reviews yet, so no median is invented');
    assert.equal(m.red_cleared_rate, null);
    assert.equal(m.confirmed_savings_cents, null);
    assert.equal(m.recovered_cents, null);
    assert.match(m.money_note, /not a saving/);
    const src = fs.readFileSync(new URL('./claimRouting.ts', import.meta.url), 'utf8');
    assert.doesNotMatch(src, /0\.9\b|90\s*%|ninety/i, 'no assumed green rate');
  } finally { h.close(); }
});

test('executives see the counts but not claim-level evidence; detail needs full access', async () => {
  const h = await harness();
  try {
    const o = (await h.call('GET', '/overview', 'executive')).body;
    assert.equal(o.metrics.total > 0, true);
    assert.deepEqual([o.claims, o.reviews], [[], []]);
    assert.equal((await h.call('GET', '/claims/SYN-TL-04', 'executive')).status, 403);
  } finally { h.close(); }
});

test('claim detail carries the OpenUI structure with only the actions this viewer may use', async () => {
  const h = await harness();
  try {
    await h.call('GET', '/overview', 'claims_manager');
    await h.drain(); // the detail route reads an assessment; make sure the pass has produced it
    const mgr = (await h.call('GET', '/claims/SYN-TL-04', 'claims_manager')).body;
    assert.equal(mgr.openui.decides, false);
    assert.deepEqual(mgr.openui.root.children.filter((n: any) => n.type === 'button').map((n: any) => n.props.action), ['open_investigation', 'red_disposition']);
    const legal = (await h.call('GET', '/claims/SYN-TL-04', 'legal')).body;
    assert.deepEqual(legal.openui.root.children.filter((n: any) => n.type === 'button').map((n: any) => n.props.action), ['open_investigation'], 'legal may view but not dispose');
  } finally { h.close(); }
});

test('a real organisation never sees the built-in scenarios: not in the overview, the metrics, the detail or any action', async () => {
  const h = await harness();
  const real = { 'x-test-real-org': '1' };
  try {
    // The same workspace first read as a sample workspace keeps scenario rows in its audit trail.
    await h.call('GET', '/overview', 'claims_manager');
    await h.drain();
    const sample = (await h.call('GET', '/overview', 'claims_manager')).body;
    assert.ok(sample.claims.some((c: any) => c.claim_ref.startsWith('SYN-TL-')), 'the sample view still has its scenarios');
    const red = reviewFor(sample, 'SYN-TL-09', 'red_pre_payout');
    assert.ok(red);
    await h.call('GET', '/overview', 'claims_manager', undefined, 'ten_a', undefined, real);
    await h.drain();
    const o = (await h.call('GET', '/overview', 'claims_manager', undefined, 'ten_a', undefined, real)).body;
    assert.equal(o.claims.filter((c: any) => c.source === 'scenario_book' || c.claim_ref.startsWith('SYN-TL-')).length, 0);
    assert.equal(o.reviews.filter((r: any) => r.claim_ref.startsWith('SYN-TL-')).length, 0);
    assert.equal(o.metrics.total, SYNTHETIC_CLAIMS_PREVIEW.length, 'metrics count only the organisation\'s own claims');
    assert.equal(o.metrics.counts.green + o.metrics.counts.amber + o.metrics.counts.red + o.metrics.counts.not_assessed, SYNTHETIC_CLAIMS_PREVIEW.length);
    assert.equal((await h.call('GET', '/claims/SYN-TL-09', 'claims_manager', undefined, 'ten_a', undefined, real)).status, 404);
    assert.equal((await h.call('POST', '/claims/SYN-TL-03/payment-recorded', 'finance', { paid_at: '2026-12-14T07:30:00.000Z', amount_paid_cents: 1, payment_ref: 'X' }, 'ten_a', undefined, real)).status, 404);
    assert.equal((await h.call('POST', `/reviews/${red.review_id}/disposition`, 'claims_manager', { action: 'clear_for_normal_processing', reason: 'A real organisation must not act on a sample scenario.' }, 'ten_a', undefined, real)).status, 404);
    // Nothing was deleted: the sample view still shows the scenario review, untouched.
    const again = (await h.call('GET', '/overview', 'claims_manager')).body;
    assert.equal(reviewFor(again, 'SYN-TL-09', 'red_pre_payout').status, red.status);
  } finally { h.close(); }
});

test('a brand-new real organisation starts empty: no scenario rows are ever created for it', async () => {
  const h = await harness({ claims: [] });
  try {
    const o = (await h.call('GET', '/overview', 'claims_manager', undefined, 'ten_b', undefined, { 'x-test-real-org': '1' })).body;
    assert.equal(o.claims.length, 0);
    assert.equal(o.reviews.length, 0);
    assert.equal(o.metrics.total, 0);
  } finally { h.close(); }
});

test('the red tile and the red list agree: ?route=red returns exactly the claims the overview puts on red', async () => {
  const h = await harness();
  try {
    await h.call('GET', '/overview', 'claims_manager');
    await h.drain();
    const all = await h.call('GET', '/overview', 'claims_manager');
    assert.equal(all.status, 200);
    const redRefs = all.body.claims.filter((c: any) => c.light === 'red').map((c: any) => c.claim_ref);
    assert.ok(redRefs.length > 0, 'the synthetic book has a red claim to open');

    const red = await h.call('GET', '/overview?route=red', 'claims_manager');
    assert.equal(red.status, 200);
    assert.equal(red.body.route, 'red');
    assert.deepEqual(red.body.claims.map((c: any) => c.claim_ref), redRefs, 'the list is the server red list, in the server order');
    // The counts stay the whole book's, so the number on the tile and the rows behind it agree.
    assert.deepEqual(red.body.metrics.counts, all.body.metrics.counts);
    assert.equal(red.body.metrics.counts.red, redRefs.length);

    // Rand exposure per light is the stored claim amount on each claim, added up. Never a rate.
    for (const light of ['red', 'amber', 'green', 'not_assessed']) {
      const expected = all.body.claims.filter((c: any) => c.light === light).reduce((t: number, c: any) => t + c.amount_cents, 0);
      assert.equal(all.body.metrics.value_cents[light], expected, light + ' exposure');
    }

    // A value that is not a light changes nothing.
    const junk = await h.call('GET', '/overview?route=purple', 'claims_manager');
    assert.equal(junk.body.route, null);
    assert.equal(junk.body.claims.length, all.body.claims.length);
  } finally { h.close(); }
});

test('one claim evidence report data carries every cited reference with its fingerprint', async () => {
  const h = await harness();
  try {
    const all = await h.call('GET', '/overview', 'claims_manager');
    await h.drain();
    const settledAll = await h.call('GET', '/overview', 'claims_manager');
    const red = settledAll.body.claims.find((c: any) => c.light === 'red');
    const d = await h.call('GET', '/claims/' + red.claim_ref, 'claims_manager');
    assert.equal(d.status, 200);
    const cited = [...new Set(d.body.assessment.checks.flatMap((c: any) => c.evidence.map((e: any) => e.ref)))];
    assert.deepEqual(d.body.evidence_index.map((e: any) => e.ref).sort(), cited.sort(), 'every cited record is in the index');
    for (const e of d.body.evidence_index) {
      assert.match(e.sha256, /^[0-9a-f]{64}$/, 'each reference has a SHA-256');
      assert.ok(Array.isArray(e.rule_ids) && e.rule_ids.length > 0, 'each reference says which rules cite it');
    }
  } finally { h.close(); }
});

test('a claim imported from an insurer file reaches the rules: each row lands on a real light', async () => {
  const base = {
    insured_name: 'Test Person', amount_zar: '50000',
    death_registered_date: '2026-11-04', document_hash: 'DOC-1', funeral_parlour: 'Test Parlour',
  };
  const rows = [
    // Natural death three months into a six-month waiting period: red from the row itself.
    { ...base, claim_ref: 'IMP-RED', phone: '0820000011', beneficiary_name: 'Beneficiary IMP-RED', policy_ref: 'POL-R1', product: 'SYN-FUN-STD', cause_of_death: 'Natural causes', bank_account: 'ACC-RED', claim_date: '2026-11-01', policy_inception_date: '2026-08-01' },
    // Well past the waiting period, nothing else wrong: green.
    { ...base, claim_ref: 'IMP-GREEN', phone: '0820000022', beneficiary_name: 'Beneficiary IMP-GREEN', policy_ref: 'POL-G1', product: 'SYN-FUN-STD', cause_of_death: 'Natural causes', bank_account: 'ACC-GREEN', claim_date: '2026-11-01', policy_inception_date: '2024-01-01' },
    // Same, but the file carries no document: not fully assessed, never green.
    { ...base, claim_ref: 'IMP-NODOC', phone: '0820000033', beneficiary_name: 'Beneficiary IMP-NODOC', policy_ref: 'POL-N1', product: 'SYN-FUN-STD', cause_of_death: 'Natural causes', bank_account: 'ACC-NODOC', claim_date: '2026-11-01', policy_inception_date: '2024-01-01', document_hash: '' },
    // Reported by word of mouth: amber.
    { ...base, claim_ref: 'IMP-AMBER', phone: '0820000044', beneficiary_name: 'Beneficiary IMP-AMBER', policy_ref: 'POL-A1', product: 'SYN-FUN-STD', cause_of_death: 'Natural causes', bank_account: 'ACC-AMBER', claim_date: '2026-11-01', policy_inception_date: '2024-01-01', informant: 'Word of mouth' },
  ];
  const { claims } = rowsToRecords(rows, new Set(), '2026-12-19T00:00:00.000Z');
  assert.equal(claims.length, 4);
  const h = await harness({ claims });
  try {
    await h.call('GET', '/overview', 'claims_manager');
    await h.drain();
    const o = await h.call('GET', '/overview', 'claims_manager');
    assert.equal(o.status, 200);
    const lightOf = (ref: string) => o.body.claims.find((c: any) => c.claim_ref === ref)?.light;
    assert.equal(lightOf('IMP-RED'), 'red');
    assert.equal(lightOf('IMP-GREEN'), 'green');
    assert.equal(lightOf('IMP-NODOC'), 'not_assessed');
    assert.equal(lightOf('IMP-AMBER'), 'amber');
    // The three working tiles are no longer empty, and each opens exactly its own claims.
    for (const [light, ref] of [['red', 'IMP-RED'], ['green', 'IMP-GREEN'], ['amber', 'IMP-AMBER'], ['not_assessed', 'IMP-NODOC']] as const) {
      const filtered = await h.call('GET', `/overview?route=${light}`, 'claims_manager');
      assert.ok(filtered.body.claims.some((c: any) => c.claim_ref === ref), `${light} opens ${ref}`);
    }
    // A green imported claim says in words that the simulated bank check was not verified.
    const green = o.body.claims.find((c: any) => c.claim_ref === 'IMP-GREEN');
    assert.match(green.line, /Not verified here: Bank account holder check/);
  } finally { h.close(); }
});

// 22 Dec 2026 live walkthrough (P0 #1): in the opted-in sample preview, opening a fictional claim
// answered "Sign in to see your organisation's claim routes", so the workspace, evidence viewer and
// dossier could not be shown. The preview may now read one fictional claim and its evidence, read-only.
// Nothing else opens, and a real insurer-data server or a request with any credential gets nothing.
test('opted-in sample preview can open one fictional claim and its evidence, read-only; nothing else opens', async () => {
  const h = await harness({ env: { NAHASHIELD_LOGIN: 'on', CLAIMTRACE_DATA_MODE: 'synthetic' } });
  const sample = { cookie: 'ct_sample=1' };
  try {
    // Wedge fix (27 Dec): the visitor preview NEVER kicks the assessment pass. On a workspace
    // nobody has assessed yet it opens and states the data gap honestly instead of showing
    // invented lights; once a signed-in person has used the workspace, the same preview shows
    // the full assessment and evidence (asserted further down via the assessed workspace).
    const d = await h.call('GET', '/claims/SYN-TL-04', null, undefined, 'ten_a', undefined, sample);
    assert.equal(d.status, 404, JSON.stringify(d.body));
    assert.equal(d.body.error.code, 'NOT_YET_ASSESSED');
    assert.match(d.body.error.message, /background assessment has not reached/);
    assert.deepEqual(claimRoutingCachedWorkspaces(), [], 'a preview read keeps no routing');
    // Still closed: the catalogue, the audit list, every change, and an unknown claim.
    assert.equal((await h.call('GET', '/catalogue', null, undefined, 'ten_a', undefined, sample)).status, 401);
    assert.equal((await h.call('GET', '/audit', null, undefined, 'ten_a', undefined, sample)).status, 401);
    assert.equal((await h.call('POST', '/ui-audit', null, { action: 'export_csv' }, 'ten_a', undefined, sample)).status, 401);
    assert.equal((await h.call('POST', '/claims/SYN-TL-04/manual-verifications', null, {}, 'ten_a', undefined, sample)).status, 401);
    assert.equal((await h.call('GET', '/claims/NOPE-1', null, undefined, 'ten_a', undefined, sample)).status, 404);
    // The preview still opens the workspace read itself, read-only, after a signed-in pass ran.
    await h.call('GET', '/overview', 'claims_manager');
    await h.drain();
    const d2 = await h.call('GET', '/claims/SYN-TL-04', null, undefined, 'ten_a', undefined, sample);
    assert.equal(d2.status, 200, JSON.stringify(d2.body));
    assert.equal(d2.body.claim.claim_ref, 'SYN-TL-04');
    assert.ok(d2.body.assessment.checks.length > 0);
    assert.deepEqual(d2.body.openui.root.children.filter((n: any) => n.type === 'button').map((n: any) => n.props.action), ['open_investigation'], 'no action for a visitor');
    const lead = d2.body.assessment.checks.find((c: any) => c.evidence?.length)?.rule_id ?? 'H-01';
    const ev = await h.call('GET', `/claims/SYN-TL-04/findings/${lead}/evidence`, null, undefined, 'ten_a', undefined, sample);
    assert.equal(ev.status, 200, 'the evidence viewer opens in the preview');
    // Any credential means "not a visitor"; a broken token is refused, never downgraded to the preview.
    assert.equal((await h.call('GET', '/claims/SYN-TL-04', null, undefined, 'ten_a', undefined, { ...sample, authorization: 'Bearer not-a-real-token' })).status, 401);
    // Only the signed-in kick is kept; the preview reads on the assessed workspace added nothing.
    assert.deepEqual(claimRoutingCachedWorkspaces(), ['ws_a'], 'preview reads create no routing');
  } finally { h.close(); }
  // A real insurer-data server never opens a claim to a signed-out request, cookie or not.
  const real = await harness({ env: { NAHASHIELD_LOGIN: 'on', CLAIMTRACE_DATA_MODE: 'insurer' } });
  try {
    assert.equal((await real.call('GET', '/claims/SYN-TL-04', null, undefined, 'ten_a', undefined, sample)).status, 401);
    assert.equal((await real.call('GET', '/overview', null, undefined, 'ten_a', undefined, sample)).status, 401);
  } finally { real.close(); }
});

test('clearing a finding needs at least one cited piece of evidence from the same claim (Step 2, F4)', async () => {
  const h = await harness();
  try {
    await h.call('GET', '/overview', 'claims_manager');
    await h.drain();
    const o = (await h.call('GET', '/overview', 'claims_manager')).body;
    const red = reviewFor(o, 'SYN-TL-10', 'red_pre_payout');
    assert.ok(red, 'the red review exists');
    // No evidence at all → refused.
    const none = await h.call('POST', `/reviews/${red.review_id}/disposition`, 'claims_manager', { action: 'clear_for_normal_processing', reason: 'Clearing this without citing anything.' });
    assert.equal(none.status, 400, JSON.stringify(none.body));
    assert.match(none.body.error.message, /cited piece of evidence/);
    // Evidence that belongs to another claim → refused.
    const foreign = await h.call('POST', `/reviews/${red.review_id}/disposition`, 'claims_manager', { action: 'clear_for_normal_processing', reason: 'Citing another claim\u2019s record to clear this one.', evidence_refs: ['claim-documents:SYN-CLM-002#documents/SYN-DOC-CLM002-01'] });
    assert.equal(foreign.status, 400, JSON.stringify(foreign.body));
    assert.match(foreign.body.error.message, /not on this claim/);
    // The claim's own attached document → accepted, and the citation is kept on the action.
    const own = claimDocuments('SYN-TL-10')[0]!.evidence_ref;
    const ok = await h.call('POST', `/reviews/${red.review_id}/disposition`, 'claims_manager', { action: 'clear_for_normal_processing', reason: 'Attached claim form checked; clearing with it cited.', evidence_refs: [own] });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.deepEqual(ok.body.review.actions.at(-1).evidence_refs, [own]);
    // An amber clearing action obeys the same rule; a non-clearing one needs no evidence.
    const amber = reviewFor(o, 'SYN-TL-07', 'amber_post_payment');
    assert.ok(amber, 'the amber review exists');
    const amberNone = await h.call('POST', `/reviews/${amber.review_id}/action`, 'claims_manager', { action: 'innocent_explanation', reason: 'Family account explained, but no evidence cited.' });
    assert.equal(amberNone.status, 400, JSON.stringify(amberNone.body));
    assert.match(amberNone.body.error.message, /cited piece of evidence/);
    const keep = await h.call('POST', `/reviews/${amber.review_id}/action`, 'claims_manager', { action: 'request_investigation', reason: 'Opening an investigation; no evidence cited yet.' });
    assert.equal(keep.status, 200, JSON.stringify(keep.body));
  } finally { h.close(); }
});

// Step 5: routing precedence holds without AVS-R, and every row carries a fictional insured
// name plus its unverified-check count for the one-line Why.
test('SYN-TL-08 stays not fully assessed and hard reds stay red without AVS-R; rows carry insured names and unverified counts', async () => {
  const h = await harness();
  try {
    await h.call('GET', '/overview', 'claims_manager');
    await h.drain();
    const ov = await h.call('GET', '/overview', 'claims_manager');
    assert.equal(ov.status, 200, JSON.stringify(ov.body));
    const row = (ref: string) => ov.body.claims.find((r: { claim_ref: string }) => r.claim_ref === ref);
    assert.equal(row('SYN-TL-08').light, 'not_assessed', 'simulated/unavailable verification is never green, never red');
    assert.ok(row('SYN-TL-08').unverified_count > 0, 'its unavailable checks are counted as unverified');
    for (const ref of ['SYN-TL-06', 'SYN-TL-11', 'SYN-TL-04', 'SYN-CLM-001']) {
      assert.equal(row(ref).light, 'red', `${ref} stays red on its hard rule alone`);
    }
    assert.equal(row('SYN-TL-06').unverified_count, 0, 'a short-circuited bank check on a complete red is not unverified');
    assert.ok(row('SYN-CLM-001').unverified_count > 0, 'its simulated bank check is unverified');
    // Every row — book and scenario alike — shows a clearly fictional person, never a dev tag.
    for (const r of ov.body.claims) {
      assert.ok(r.insured_name, `${r.claim_ref} carries an insured_name`);
      assert.doesNotMatch(r.insured_name, /\(Living Signal\)|\(Green Lane\)|\(AVS-R Mismatch\)|\(Agent Churn\)|\(Template Hash Match\)|\(Cross-Border Cluster\)|\(2-Day Clock Due\)|Not on file|Assured A-/);
    }
  } finally { h.close(); }
});

// Step 6 (F9/D3): the Head of Forensics can view routing, the evidence report and the case
// data, and can hold/escalate/request information on red and amber reviews. Clearing a red
// for normal processing and recording a payment stay with their separate roles.
test('Step 6: Head of Forensics can view, hold, escalate and work amber — but cannot clear or record payment', async () => {
  const h = await harness();
  try {
    await h.call('GET', '/overview', 'head_of_forensics');
    await h.drain();
    const ov = await h.call('GET', '/overview', 'head_of_forensics');
    assert.equal(ov.status, 200, JSON.stringify(ov.body));
    assert.deepEqual(
      { red_clear: ov.body.permissions.red_clear, red_act: ov.body.permissions.red_act, amber_act: ov.body.permissions.amber_act, record_payment: ov.body.permissions.record_payment },
      { red_clear: false, red_act: true, amber_act: true, record_payment: false },
    );
    const detail = await h.call('GET', '/claims/SYN-TL-04', 'head_of_forensics');
    assert.equal(detail.status, 200, 'the evidence report data opens for Head of Forensics');

    const hold = reviewFor(ov.body, 'SYN-TL-04', 'red_pre_payout');
    const held = await h.call('POST', `/reviews/${hold.review_id}/disposition`, 'head_of_forensics', { action: 'request_verification', reason: 'Holding for the bank statement and DHA record before any decision.' });
    assert.equal(held.status, 200, JSON.stringify(held.body));
    assert.equal(held.body.review.status, 'in_progress');
    assert.equal(held.body.review.actions.at(-1).by_role, 'head_of_forensics');

    const esc = reviewFor(ov.body, 'SYN-TL-06', 'red_pre_payout');
    const escalated = await h.call('POST', `/reviews/${esc.review_id}/disposition`, 'head_of_forensics', { action: 'escalate_for_authorised_decision', reason: 'Escalating to the claims manager: the waiting-period evidence conflicts.' });
    assert.equal(escalated.status, 200, JSON.stringify(escalated.body));
    assert.equal(escalated.body.review.outcome, 'escalate_for_authorised_decision');

    const clearTarget = reviewFor(ov.body, 'SYN-TL-11', 'red_pre_payout');
    const cleared = await h.call('POST', `/reviews/${clearTarget.review_id}/disposition`, 'head_of_forensics', { action: 'clear_for_normal_processing', reason: 'Trying to clear this red claim for normal processing.', evidence_refs: [] });
    assert.equal(cleared.status, 403, 'clearing stays with a separate role (D3)');
    assert.match(cleared.body.error.message, /cannot clear a red claim/);

    const amber = reviewFor(ov.body, 'SYN-TL-02', 'amber_post_payment');
    assert.ok(amber, 'the amber review exists');
    const worked = await h.call('POST', `/reviews/${amber.review_id}/action`, 'head_of_forensics', { action: 'request_investigation', reason: 'Opening an investigation; the account evidence does not settle it yet.' });
    assert.equal(worked.status, 200, JSON.stringify(worked.body));

    const paid = await h.call('POST', '/claims/SYN-TL-04/payment-recorded', 'head_of_forensics', { amount_cents: 100_000 });
    assert.equal(paid.status, 403, 'recording a payment stays with claims manager/finance');

    for (const action of ['download_pdf', 'print'] as const) {
      const audited = await h.call('POST', '/ui-audit', 'head_of_forensics', { action, claim_ref: 'SYN-TL-04' });
      assert.equal(audited.status, 201, `${action} audit record written for Head of Forensics`);
    }
  } finally { h.close(); }
});

// ---- Wedge fix (27 Dec): the assessment pass is off the request path, bounded, checkpointed.
// Six regression tests — the acceptance criteria for the structural ruling:
// no unbounded work on a request path, ever again. ----

/** A book of n preview records with unique ids (the stamp mixes every field, so ids matter). */
const bigBook = (n: number) => Array.from({ length: n }, (_, i) => ({
  ...SYNTHETIC_CLAIMS_PREVIEW[i % SYNTHETIC_CLAIMS_PREVIEW.length],
  claim_id: `PERF-${String(i).padStart(5, '0')}`, policy_ref: `POL-P-${i}`,
}));

test('wedge 1: on a 10k-claim book the overview responds in under 2s, and keeps answering under 2s while the pass runs', async () => {
  const h = await harness({ claims: bigBook(10_000) });
  try {
    tuneAssessmentPass({ sliceMs: 40, checkpointMs: 250 });
    const t0 = performance.now();
    const first = await h.call('GET', '/overview', 'claims_manager');
    const firstMs = performance.now() - t0;
    assert.equal(first.status, 200, JSON.stringify(first.body).slice(0, 300));
    assert.ok(firstMs < 2000, `the overview answered in ${Math.round(firstMs)}ms — the handler never waits for the pass`);
    assert.equal(first.body.assessment_in_progress, true, 'the response says the pass is running');
    assert.equal(first.body.metrics.counts.not_assessed, 10_000, 'before the pass, the whole book is the grey data gap');
    assert.equal(first.body.metrics.total, 10_000, 'the totals count the whole book, not just assessed rows');
    assert.ok(first.body.claims.every((c: any) => c.assessed_at === null), 'before the pass, every row is a grey data-gap row');
    // While the pass is still running, the overview keeps answering in well under 2s.
    let samples = 0;
    while (assessmentPassStatus().active && samples < 8) {
      const t1 = performance.now();
      const again = await h.call('GET', '/overview', 'claims_manager');
      const ms = performance.now() - t1;
      assert.equal(again.status, 200);
      assert.ok(ms < 2000, `mid-pass overview took ${Math.round(ms)}ms`);
      assert.ok(again.body.claims.some((c: any) => c.assessed_at !== null), 'assessment-backed rows appear as the pass commits');
      samples++;
    }
    await h.drain();
    const done = await h.call('GET', '/overview', 'claims_manager');
    // The engine's own not-fully-assessed lights stay in the grey bucket by design; what must
    // be zero is BOOK-ONLY greys: rows the pass never reached (no assessment backing them).
    assert.equal(done.body.claims.filter((c: any) => c.assessed_at === null).length, 0, 'after the pass, every row is assessment-backed — no data-gap rows remain');
    assert.equal(done.body.metrics.total, 10_000 + 12, 'book plus the twelve scenario claims');
    assert.equal(done.body.assessment_in_progress, false, 'nothing is in progress once the stamp matches');
  } finally { h.close(); tuneAssessmentPass({ sliceMs: 120, checkpointMs: 4000 }); }
});

test('wedge 2: the health pass-status answers in tens of milliseconds at any point of a pass (memory-only), and server.ts health reports degraded with the reason', async () => {
  const h = await harness({ claims: bigBook(10_000) });
  try {
    tuneAssessmentPass({ sliceMs: 40, checkpointMs: 250 });
    await h.call('GET', '/overview', 'claims_manager'); // kicks the pass
    let samples = 0;
    while (assessmentPassStatus().active && samples < 10) {
      const t0 = performance.now();
      const status = assessmentPassStatus();
      const ms = performance.now() - t0;
      assert.ok(ms < 200, `health status getter took ${ms.toFixed(1)}ms mid-pass`);
      assert.equal(status.active, true);
      const p = status.passes[0];
      assert.equal(p.workspace_id, 'ws_a');
      assert.ok(p.total === 10_000, 'progress is measured against the book it was kicked for');
      assert.ok(p.assessed >= 0 && p.assessed <= p.total, 'the checkpoint cursor is in range');
      assert.match(p.started_at, /^\d{4}-\d{2}-\d{2}T/);
      samples++;
    }
    assert.ok(samples >= 1, 'the pass was observable through the health hook');
    await h.drain();
    assert.equal(assessmentPassStatus().active, false, 'no pass, no degradation');
    // The health endpoint itself must ask the pass status: a health check that says fine
    // while routes answer from a half-assessed book is lying (wedge ruling, criterion 4).
    const src = fs.readFileSync(new URL('../server.ts', import.meta.url), 'utf8');
    const health = src.slice(src.indexOf("app.get('/api/health'"), src.indexOf("app.use('/api/ai'"));
    assert.match(health, /assessmentPassStatus\(\)/, 'the health handler reads the pass status');
    assert.match(health, /status: 'degraded'/, 'and reports degraded while a pass is running');
    assert.match(health, /reason:/, 'degraded carries the reason in plain words');
  } finally { h.close(); tuneAssessmentPass({ sliceMs: 120, checkpointMs: 4000 }); }
});

test('wedge 3: at the heap ceiling the pass stops claiming memory, checkpoints where it is, and resumes when the ceiling allows', async () => {
  const h = await harness({ claims: bigBook(600) });
  try {
    // A 1MB ceiling is always exceeded: the pass must hold at cursor 0, still active and
    // alive, until the ceiling is lifted. No progress, no crash, no starvation of the loop.
    tuneAssessmentPass({ sliceMs: 40, checkpointMs: 250, heapCeilingMb: 1 });
    await h.call('GET', '/overview', 'claims_manager');
    await new Promise((r) => setTimeout(r, 900)); // several at-ceiling cycles
    const held = assessmentPassStatus();
    assert.equal(held.active, true, 'the pass is alive at the ceiling');
    assert.equal(held.passes[0].assessed, 0, 'it claimed no further memory: cursor held');
    assert.equal(claimRoutingState('ws_a').assessments.length, 0, 'nothing was assessed past the ceiling');
    tuneAssessmentPass({ heapCeilingMb: 100_000 });
    await h.drain();
    const s = claimRoutingState('ws_a');
    assert.equal(s.assessments.length, 600 + 12, 'the pass completed once the ceiling allowed');
    assert.ok(s.assess_watermark, 'inputs stamped at completion');
    assert.equal(s.assess_pass, undefined, 'the checkpoint is cleared at completion');
  } finally { h.close(); tuneAssessmentPass({ sliceMs: 120, checkpointMs: 4000, heapCeilingMb: 1536 }); }
});

test('wedge 4: a pass killed at ~50% resumes from the committed checkpoint and never duplicates a single audit row', async () => {
  const file = path.join(os.tmpdir(), `ct-wedge-kill-${process.pid}-${Date.now()}.json`);
  try {
    const claims = bigBook(2000);
    const h = await harness({ claims, env: {} });
    initClaimRoutingPersistence(file); // file mode: every checkpoint commit is durable
    tuneAssessmentPass({ sliceMs: 30, checkpointMs: 40 });
    try {
      await h.call('GET', '/overview', 'claims_manager', undefined, 'ten_a', undefined, { 'x-test-real-org': '1' }); // kicks; no scenarios in the maths
      // Poll the durable file until the committed cursor crosses 50%.
      const readCursor = (): number | null => {
        try { const snap = JSON.parse(fs.readFileSync(file, 'utf8')); return snap.spaces?.[0]?.[1]?.assess_pass?.cursor ?? null; } catch { return null; }
      };
      const deadline = Date.now() + 20_000;
      let killedAt: number | null = null;
      while (Date.now() < deadline) {
        const c = readCursor();
        if (c !== null && c >= 1000) { killedAt = c; break; }
        await new Promise((r) => setTimeout(r, 15));
      }
      assert.ok(killedAt !== null && killedAt < 2000, `the pass was killed mid-way at committed cursor ${killedAt}`);
      // Simulate a process kill: drop everything, then reload the durable state from the file.
      resetClaimRouting();
      initClaimRoutingPersistence(file);
      const restored = claimRoutingState('ws_a');
      assert.ok(restored.assess_pass && restored.assess_pass.cursor === killedAt, 'the checkpoint survived the kill');
      assert.ok(restored.assessments.length >= 0);
      const auditRowsBefore = restored.audit.filter((a) => a.action === 'routing.assessed').length;
      assert.equal(auditRowsBefore, restored.assessments.length, 'committed assessments and their audit rows are 1:1');
      // The next read resumes the pass from the checkpoint, not from claim 0.
      await h.call('GET', '/overview', 'claims_manager', undefined, 'ten_a', undefined, { 'x-test-real-org': '1' });
      await h.drain();
      const s = claimRoutingState('ws_a');
      assert.equal(s.assessments.length, 2000, 'every claim assessed exactly once');
      const refs = new Map<string, number>();
      for (const a of s.assessments) refs.set(a.claim_ref, (refs.get(a.claim_ref) ?? 0) + 1);
      assert.ok([...refs.values()].every((n) => n === 1), 'no duplicate assessment rows after the resume');
      const assessedRows = s.audit.filter((a) => a.action === 'routing.assessed');
      assert.equal(assessedRows.length, 2000, 'exactly one routing.assessed audit row per claim — zero duplicates');
      const seen = new Set<string>();
      for (const a of assessedRows) {
        const key = `${a.claim_ref}|${(a.details as any).inputs_sha256}`;
        assert.ok(!seen.has(key), `duplicate audit row for ${key}`); seen.add(key);
      }
      assert.ok(s.assess_watermark && !s.assess_pass, 'the resumed pass finished and stamped its inputs');
    } finally { h.close(); }
  } finally { fs.rmSync(file, { force: true }); tuneAssessmentPass({ sliceMs: 120, checkpointMs: 4000 }); }
});

test('wedge 5: a matching stamp produces zero assessment work', async () => {
  const h = await harness({ claims: bigBook(1200) });
  try {
    tuneAssessmentPass({ sliceMs: 40, checkpointMs: 250 });
    await h.call('GET', '/overview', 'claims_manager', undefined, 'ten_a', undefined, { 'x-test-real-org': '1' });
    await h.drain();
    const s1 = claimRoutingState('ws_a');
    const wm1 = s1.assess_watermark;
    assert.ok(wm1, 'the pass stamped its inputs');
    // Same inputs, same catalogue: the stamp matches, and the answer is zero work.
    const again = await h.call('POST', '/assess', 'claims_manager', {}, 'ten_a', undefined, { 'x-test-real-org': '1' });
    assert.equal(again.status, 200);
    assert.equal(again.body.added, 0);
    assert.equal(again.body.idempotent, true);
    assert.equal(again.body.assessment_in_progress, false);
    const s2 = claimRoutingState('ws_a');
    assert.equal(s2.assessments.length, s1.assessments.length, 'no assessment rows were touched');
    assert.equal(s2.audit.length, s1.audit.length, 'no audit rows were written');
    assert.equal(s2.reviews.length, s1.reviews.length, 'no reviews were created');
    assert.equal(s2.assess_watermark?.stamp, wm1!.stamp, 'the watermark is untouched');
    assert.equal(s2.assess_pass, undefined, 'no pass was started');
    assert.equal(assessmentPassStatus().active, false, 'nothing is running');
  } finally { h.close(); tuneAssessmentPass({ sliceMs: 120, checkpointMs: 4000 }); }
});

test('wedge 6 (the durable one): the first overview on a fresh 10k book never blocks the event loop — it answers while the pass is still running, and the loop breathes throughout', async () => {
  const h = await harness({ claims: bigBook(10_000) });
  try {
    tuneAssessmentPass({ sliceMs: 40, checkpointMs: 250 });
    // Any synchronous, unbounded assessment inside a handler shows up here: a 10k sync pass
    // takes ~700ms minimum (and used to take minutes at GC peak), so a blocked loop cannot
    // answer within this budget, and setImmediate would be starved for the whole pass.
    const t0 = performance.now();
    const first = await h.call('GET', '/overview', 'claims_manager');
    const answerMs = performance.now() - t0;
    assert.equal(first.status, 200);
    assert.ok(answerMs < 1000, `the handler answered in ${Math.round(answerMs)}ms — it did not run the pass`);
    assert.equal(assessmentPassStatus().active, true, 'the pass is still running after the response went out');
    // The event loop breathes between slices for the whole pass: sample setImmediate latency.
    let maxLag = 0;
    while (assessmentPassStatus().active) {
      const lag = await new Promise<number>((resolve) => { const t1 = Date.now(); setImmediate(() => resolve(Date.now() - t1)); });
      maxLag = Math.max(maxLag, lag);
    }
    assert.ok(maxLag < 300, `the event loop was starved for ${maxLag}ms mid-pass — that is the wedge coming back`);
    await h.drain();
    assert.equal(claimRoutingState('ws_a').assessments.length, 10_000 + 12, 'the pass still completed its work');
  } finally { h.close(); tuneAssessmentPass({ sliceMs: 120, checkpointMs: 4000 }); }
});

test('wedge 7 (live-rig regression): when deps.claims() clones a 10k book on every call (as server.ts does), /overview and /claims/:ref snapshot the book once per request and answer in <800ms', async () => {
  const raw = bigBook(10_000);
  let claimsCalls = 0;
  const h = await harness({ claimsFn: () => { claimsCalls++; return structuredClone(raw); } });
  try {
    tuneAssessmentPass({ sliceMs: 40, checkpointMs: 250 });
    claimsCalls = 0;
    const kick = await h.call('GET', '/overview', 'claims_manager', undefined, 'ten_a', undefined, { 'x-test-real-org': '1' });
    assert.equal(kick.status, 200);
    assert.equal(claimsCalls, 1, 'pre-pass /overview snapshots the book once, never per row');
    await h.drain();

    // Settled 10k book (watermark hit): rowOf runs 10,000 times — it must use an O(1) index,
    // never call deps.claims() per row (which used to run 10,003 structuredClones and wedge).
    claimsCalls = 0;
    const t0 = performance.now();
    const settled = await h.call('GET', '/overview', 'claims_manager', undefined, 'ten_a', undefined, { 'x-test-real-org': '1' });
    const settledMs = performance.now() - t0;
    assert.equal(settled.status, 200);
    assert.equal(settled.body.claims.length, 10_000);
    assert.equal(claimsCalls, 1, 'settled /overview snapshots the book once, never per row');
    assert.ok(settledMs < 800, `settled 10k /overview answered in ${Math.round(settledMs)}ms`);

    claimsCalls = 0;
    const t1 = performance.now();
    const detail = await h.call('GET', `/claims/${raw[5000].claim_id}`, 'claims_manager', undefined, 'ten_a', undefined, { 'x-test-real-org': '1' });
    const detailMs = performance.now() - t1;
    assert.equal(detail.status, 200);
    assert.equal(claimsCalls, 1, '/claims/:ref snapshots the book once and never rebuilds universe(10k)');
    assert.ok(detailMs < 500, `10k /claims/:ref answered in ${Math.round(detailMs)}ms`);
  } finally { h.close(); tuneAssessmentPass({ sliceMs: 120, checkpointMs: 4000 }); }
});

