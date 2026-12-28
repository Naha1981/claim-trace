// SYNTHETIC DATA, no real people. Every account, phone and beneficiary below is a made-up SYN value.
// Supporting Evidence panel (P1a, H-01): the read model and its route. It reads and never decides:
// tenant isolation, masking, read-audit, simulated never verified, no raw bank number in any stored
// record, and the assessment (light, inputs_sha256) unchanged by opening it.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { claimRoutingRoutes, resetClaimRouting, disableClaimRoutingPersistence, claimRoutingState, assessmentPassesIdle, type AssessmentRecord } from './claimRouting';
import { buildFindingEvidence, maskAccount, CLOSING_LINE } from './findingEvidence';
import { assessClaim } from '../src/lib/engine/routing/assess';
import { defaultCatalogue } from '../src/lib/engine/routing/catalogue';
import type { BookPolicy, Fact, PolicyBook, RoutingFacts } from '../src/lib/engine/routing/types';
import type { ClaimPreviewRecord } from '../src/lib/engine/types';
import { SYNTHETIC_CLAIMS_PREVIEW } from '../db/seeds/syntheticData';

// ---- the read model on fixtures -------------------------------------------------------------

const rec = <T,>(value: T | null, ref: string): Fact<T> => ({ value, source: 'insurer_record', evidence_ref: ref });
function facts(over: Partial<RoutingFacts> = {}): RoutingFacts {
  const ref = 'fixture:SYN-EV-01';
  return {
    claim_ref: 'SYN-EV-01', policy_ref: 'POL-EV-01', product_code: 'SYN-FUN-STD', benefit_code: 'FUNERAL-CASH', amount_cents: 2_000_000,
    commencement_date: rec('2023-03-01', `${ref}#schedule`), cover_effective_date: rec('2023-03-01', `${ref}#schedule`),
    death_date: rec('2026-11-20', `${ref}#notification`), death_type: rec('natural', `${ref}#notification`),
    reinstatement_date: rec<string>(null, `${ref}#premiums`), waiting_period_exception: rec(false, `${ref}#schedule`),
    bank_account: rec('SYN-ACC-5555', `${ref}#bank-details`), phone: rec('SYN-PHONE-0715555', `${ref}#contact`), beneficiary_id: rec('SYN-BEN-5555', `${ref}#beneficiary`),
    declared_links: [], document_inconsistencies: rec([], `${ref}#documents`),
    word_of_mouth_report: rec(false, `${ref}#notification`), registration_office_outlier: rec(false, `${ref}#registration`),
    certifier_cluster: rec<string>(null, `${ref}#certificate`), agent_pattern: rec(false, `${ref}#agents`),
    living_person_signal: rec(false, `${ref}#activity`), late_registration_days: rec(3, `${ref}#registration`),
    ...over,
  };
}
const other = (n: number, over: Partial<BookPolicy> = {}): BookPolicy => ({ policy_ref: `POL-EV-${100 + n}`, bank_account: 'SYN-ACC-5555', beneficiary_id: `SYN-BEN-${900 + n}`, evidence_ref: `policy-book:POL-EV-${100 + n}`, ...over });
const own: BookPolicy = { policy_ref: 'POL-EV-01', claim_ref: 'SYN-EV-01', bank_account: 'SYN-ACC-5555', evidence_ref: 'policy-book:POL-EV-01' };

function panel(f: RoutingFacts, book: PolicyBook, extra: Partial<Parameters<typeof buildFindingEvidence>[0]> = {}) {
  const cat = defaultCatalogue();
  const a: AssessmentRecord = { ...assessClaim(f, book, cat), assessment_id: 'asmt_fx', workspace_id: 'ws_fx', source: 'claim_book', assessed_at: '2026-12-14T08:00:00.000Z' };
  const before = JSON.stringify(a);
  const out = buildFindingEvidence({ assessment: a, history: [a], rule: cat.rules.find((r) => r.rule_id === 'H-01'), facts: f, book, claimBook: [], lightOf: () => null, reviews: [], audit: [], ...extra }, 'H-01');
  assert.equal(JSON.stringify(a), before, 'building the panel never changes the assessment');
  return { a, out };
}

test('fixture: one account on seven other policies, mixed holder names: all seven listed, masked, holder names never shown', () => {
  const book: PolicyBook = { source: 'insurer_record', policies: [own, ...[1, 2, 3, 4, 5, 6, 7].map((n) => other(n))] };
  const holders = new Map([['POL-EV-01', 'Synthetic Holder A'], ['POL-EV-101', 'Synthetic Holder A'], ['POL-EV-102', 'synthetic  holder a'], ['POL-EV-103', 'Synthetic Holder B'], ['POL-EV-104', 'Synthetic Holder C']]);
  const { a, out } = panel(facts(), book, { holderNames: holders });
  assert.equal(a.light, 'red');
  assert.equal(out.header.check_status, 'done_flag');
  assert.equal(out.why.claims_sharing, 8);
  assert.equal(out.matches.length, 7);
  assert.deepEqual(out.matches.map((m) => m.holder_name_same), ['same', 'same', 'different', 'different', 'unknown', 'unknown', 'unknown']);
  assert.ok(out.matches.every((m) => m.state === 'needs_review' && m.shared.includes('bank account')));
  assert.equal(out.document.extracted_fields[0].masked_value, '•••• 5555');
  const json = JSON.stringify(out);
  assert.ok(!json.includes('SYN-ACC-5555'), 'no raw account number in the answer');
  assert.ok(!/Synthetic Holder/i.test(json), 'no account holder name in the answer');
  assert.equal(out.closing_line, CLOSING_LINE);
  assert.equal(out.closing_line, 'A repeated account is a lead for a person to review. It is not proof of anything.');
  assert.equal(out.decides, false);
});

test('fixture: a match explained by a verified funeral parlour link shows as explained, not flagged', () => {
  const book: PolicyBook = { source: 'insurer_record', policies: [own, other(1)] };
  const f = facts({ declared_links: [{ policy_ref: 'POL-EV-101', kind: 'funeral_parlour', verified: true, evidence_ref: 'fixture:SYN-EV-01#parlour-mandate' }] });
  const { a, out } = panel(f, book);
  assert.equal(a.checks.find((c) => c.rule_id === 'H-01')!.status, 'done_no_flag');
  assert.match(out.why.exemption_applied ?? '', /funeral parlour/);
  assert.equal(out.matches[0].state, 'passed');
  assert.match(out.matches[0].state_note, /verified funeral parlour/);
  assert.equal(out.status.items.find((i) => i.label.startsWith('A relationship'))!.state, 'passed');
  assert.equal(out.people.declared_links[0].verified, true);
});

test('fixture: no source record on one side is "incomplete" and shown as missing, never red from H-01', () => {
  const book: PolicyBook = { source: 'insurer_record', policies: [own, other(1, { evidence_ref: '' })] };
  const { a, out } = panel(facts(), book);
  const h01 = a.checks.find((c) => c.rule_id === 'H-01')!;
  assert.equal(h01.status, 'incomplete');
  assert.equal(h01.counted, false);
  assert.ok(!a.counted_hard.includes('H-01'));
  assert.equal(out.matches[0].state, 'missing');
  assert.equal(out.verification[0].status, 'missing');
});

test('simulated AVS-R is "simulated", never passed; a document with no file says so instead of inventing a page', () => {
  const f = facts({ bank_verification: { value: 'matched', source: 'simulated', evidence_ref: 'fixture:SYN-EV-01#avs-r-simulated' } });
  const { out } = panel(f, { source: 'insurer_record', policies: [own, other(1)] });
  const avs = out.verification.find((v) => v.check.includes('AVS-R'))!;
  assert.equal(avs.status, 'simulated');
  assert.equal(avs.checked_at, null);
  assert.equal(out.status.items.find((i) => i.label.includes('bank'))!.state, 'simulated');
  assert.equal(out.document.page, null);
  assert.equal(out.document.extracted_fields[0].box, null);
  assert.equal(out.document.extracted_fields[0].position, 'Position not recorded');
  assert.match(out.document.note, /No bank statement file is on record/);
  assert.equal(out.document.meets_requirement, 'not_checked');
});

test('masking keeps the last four characters only', () => {
  assert.equal(maskAccount('62 1234 5678'), '•••• 5678');
  assert.equal(maskAccount('SYN-ACC-9201'), '•••• 9201');
  assert.equal(maskAccount(''), null);
  assert.equal(maskAccount(null), null);
});

// ---- the route -------------------------------------------------------------------------------

// Workspace A: eight uploaded synthetic claims on one account (one claim plus seven). Workspace B: the sample book.
const SHARED = (n: number): ClaimPreviewRecord => ({
  ...structuredClone(SYNTHETIC_CLAIMS_PREVIEW[0]),
  claim_id: `SYN-SH-${String(n).padStart(2, '0')}`, policy_ref: `POL-SH-${String(n).padStart(2, '0')}`, deceased_alias: `Synthetic Person ${n}`,
  routing_source: { bank_account: '6200 0000 4242', phone: `SYN-PHONE-07200000${n}`, beneficiary_name: `Synthetic Beneficiary ${n}`, product_code: 'SYN-FUN-STD', claim_date: '2026-11-20', policy_inception_date: '2023-01-01', cause_of_death: 'natural' },
});

async function harness(env: NodeJS.ProcessEnv = {}) {
  resetClaimRouting(); disableClaimRoutingPersistence();
  const books: Record<string, ClaimPreviewRecord[]> = { ws_a: [1, 2, 3, 4, 5, 6, 7, 8].map(SHARED), ws_b: structuredClone(SYNTHETIC_CLAIMS_PREVIEW) };
  const app = express();
  app.use(express.json());
  let ws = 'ws_a';
  app.use((req, _res, next) => {
    const role = req.headers['x-test-role'];
    const tenant = String(req.headers['x-test-tenant'] ?? 'ten_a');
    ws = tenant === 'ten_b' ? 'ws_b' : 'ws_a';
    if (typeof role === 'string') (req as express.Request & { authUser?: unknown }).authUser = { via: 'token', user: { role, tenant_id: tenant, user_id: `usr_${role}`, email: `${role}@synthetic-insurer.test` } };
    next();
  });
  // Real organisations: no scenario book in either workspace, so each sees only its own claims.
  app.use('/r', claimRoutingRoutes({ workspace: () => ws, claims: () => books[ws], now: () => '2026-12-14T08:00:00.000Z', env, scenarios: () => false }));
  const srv = app.listen(0); await new Promise((r) => srv.once('listening', r));
  const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}/r`;
  const get = async (path: string, role: string | null, tenant = 'ten_a', extra: Record<string, string> = {}) => {
    const headers: Record<string, string> = { 'x-test-tenant': tenant, ...extra };
    if (role) headers['x-test-role'] = role;
    const res = await fetch(base + path, { headers });
    return { status: res.status, body: await res.json() as any };
  };
  return { get, close: () => srv.close() };
}

const EV = (ref: string, rule = 'H-01') => `/claims/${ref}/findings/${rule}/evidence`;

test('route: a red H-01 claim opens its panel: seven related claims linked, masked, one read-audit line, assessment unchanged', async () => {
  const h = await harness();
  try {
    await h.get('/overview', 'claims_manager');
    await assessmentPassesIdle();
    const before = await h.get('/claims/SYN-SH-01', 'claims_manager');
    assert.equal(before.status, 200);
    assert.equal(before.body.claim.light, 'red');
    const overviewBefore = (await h.get('/overview', 'claims_manager')).body.metrics;
    const r = await h.get(EV('SYN-SH-01'), 'claims_manager');
    assert.equal(r.status, 200);
    assert.equal(r.body.header.rule_id, 'H-01');
    assert.equal(r.body.why.claims_sharing, 8);
    assert.equal(r.body.matches.length, 7);
    for (const m of r.body.matches) {
      assert.match(m.claim_ref, /^SYN-SH-0[2-8]$/);
      assert.equal(m.link, `/claim-report?claim=${m.claim_ref}`);
      assert.equal(m.claim_light, 'red');
      assert.equal(m.holder_name_same, 'unknown', 'no holder-name source is connected, so never a guess');
    }
    assert.equal(r.body.document.extracted_fields[0].masked_value, '•••• 4242');
    assert.equal(r.body.masking.applied, true);
    assert.equal(r.body.closing_line, CLOSING_LINE);
    const json = JSON.stringify(r.body);
    assert.ok(!/6200\s*0000\s*4242|620000004242/.test(json), 'no raw account number in the answer');
    assert.ok(!/Synthetic Beneficiary/.test(json), 'no beneficiary name in the answer');
    // Opening the panel decided nothing: same assessment, same fingerprint, same counts.
    const after = await h.get('/claims/SYN-SH-01', 'claims_manager');
    assert.equal(after.body.assessment.inputs_sha256, before.body.assessment.inputs_sha256);
    assert.equal(after.body.assessment.assessment_id, before.body.assessment.assessment_id);
    assert.equal(after.body.history.length, before.body.history.length);
    assert.deepEqual((await h.get('/overview', 'claims_manager')).body.metrics, overviewBefore);
    // One read-audit line, by the person who opened it, and no raw bank number anywhere in the stored state.
    const st = claimRoutingState('ws_a');
    const views = st.audit.filter((x) => x.action === 'routing.finding_evidence_viewed');
    assert.equal(views.length, 1);
    assert.equal(views[0].actor_id, 'usr_claims_manager');
    assert.deepEqual(views[0].details, { rule_id: 'H-01', masked: true, assessment_id: before.body.assessment.assessment_id });
    assert.ok(!/6200\s*0000\s*4242|620000004242/.test(JSON.stringify(st)), 'no raw account number in any stored record');
  } finally { h.close(); }
});

test('route: another organisation\'s claim, an unknown claim and an unbuilt rule all answer 404 and reveal nothing', async () => {
  const h = await harness();
  try {
    const foreign = await h.get(EV('SYN-SH-01'), 'claims_manager', 'ten_b');
    assert.equal(foreign.status, 404);
    assert.equal(foreign.body.error.code, 'NOT_FOUND');
    assert.ok(!JSON.stringify(foreign.body).includes('4242'));
    assert.equal((await h.get(EV('SYN-NOPE-99'), 'claims_manager')).status, 404);
    const rule = await h.get(EV('SYN-SH-01', 'S-01'), 'claims_manager');
    assert.equal(rule.status, 404);
    assert.equal(rule.body.error.code, 'EVIDENCE_VIEW_NOT_AVAILABLE');
    assert.equal(claimRoutingState('ws_b').audit.filter((x) => x.action === 'routing.finding_evidence_viewed').length, 0);
  } finally { h.close(); }
});

test('route: sign-in, role and agent refusals; a refused agent is recorded and sees nothing', async () => {
  const h = await harness({ NAHASHIELD_LOGIN: 'on' });
  try {
    assert.equal((await h.get(EV('SYN-SH-01'), null)).status, 401);
    assert.equal((await h.get(EV('SYN-SH-01'), 'policyholder')).status, 403);
    for (const extra of [{ 'x-claimtrace-agent': 'claims-agents' }, { 'x-ai-agent': '1' }] as Record<string, string>[]) {
      const a = await h.get(EV('SYN-SH-01'), 'claims_manager', 'ten_a', extra);
      assert.equal(a.status, 403);
      assert.ok(!a.body.matches);
    }
    const st = claimRoutingState('ws_a');
    assert.equal(st.audit.filter((x) => x.action === 'security.routing_action_denied' && x.details.attempted === 'finding-evidence:H-01').length, 2);
    assert.equal(st.audit.filter((x) => x.action === 'routing.finding_evidence_viewed').length, 0);
  } finally { h.close(); }
});
