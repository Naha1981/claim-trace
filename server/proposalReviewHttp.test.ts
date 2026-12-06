import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { NahaShieldStore } from './store';
import { proposalReviewHandler } from './proposalReviewHttp';
import type { RoleId } from '../src/lib/engine/types';
import { assertClaimAgentReviewConfirmation } from '../src/components/claimAgentReviewConfirmation';

const actor = { role: 'head_of_forensics' as RoleId, userId: 'synthetic', displayName: 'Synthetic Reviewer' };
const route = '/api/claims/:claimId/agent-proposals/:proposalId/review';
async function serve(run: (store: NahaShieldStore, call: (body?: unknown, suffix?: string) => Promise<{ status: number; body: any; retryAfter: string | null }>, p: { claim_id: string; proposal_id: string }) => Promise<void>, role: RoleId = actor.role) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-proposal-http-'));
  const store = new NahaShieldStore('ws_' + 'e7'.repeat(16)); (store as any).stateFile = path.join(root, 'state.json');
  await store.init(); const id = store.getSnapshot().claims_preview[0].claim_id;
  const { proposals } = await store.recordClaimAgentRun({ claim_id: id, agent_id: 'investigator_lead', prompt_text: 'synthetic only', provider_label: 'synthetic', model_label: 'synthetic', actor_role: 'head_of_forensics', actor_id: actor.userId, brief: { case_reference: id, purpose_and_checks_run: ['synthetic'], findings: [], conflicting_or_missing_info: [], innocent_explanations: ['synthetic'], what_would_resolve: [], suggested_next_human_step: 'Review synthetic input', audit_references: [], advisory_disclaimer: 'Synthetic only', narrative_summary: 'Synthetic only', prompt_injection_warnings: [] }, proposals: [{ proposal_type: 'append_evidence_finding', title: 'Synthetic HTTP probe', rationale: 'Synthetic source review', proposed_payload: { evidence_summary: 'Synthetic finding only', evidence_tag: 'Inference' }, lint_ok: true, lint_violations: [] }] });
  const p = proposals[0]; const app = express(); app.use(express.json());
  // Actual production handler; callback supplies an already selected synthetic
  // actor. This harness does NOT assert production authentication acceptance.
  app.post(route, proposalReviewHandler(store, () => ({ ...actor, role })));
  const server = app.listen(0, '127.0.0.1'); await new Promise<void>(resolve => server.once('listening', resolve));
  try {
    const base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/claims/${id}/agent-proposals/`;
    await run(store, async (body = { decision: 'approve', reviewer_note: 'Synthetic source review only' }, suffix = p.proposal_id) => {
      const res = await fetch(base + suffix + '/review', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(5000) });
      return { status: res.status, body: await res.json(), retryAfter: res.headers.get('retry-after') };
    }, p);
  } finally { await new Promise<void>(resolve => server.close(() => resolve())); fs.rmSync(root, { recursive: true, force: true }); }
}

const privatePayload = 'PRIVATE_SYNTHETIC_DRIVER_DETAIL';
test('actual review handler returns redacted503/do-not-retry after a partially applied action', t => serve(async (store, call) => {
  const audit = store.logAudit.bind(store); const before = store.getSnapshot().evidence_items.length;
  const hook = t.mock.method(store, 'logAudit', async (entry: Parameters<NahaShieldStore['logAudit']>[0]) => { if (entry.action === 'EVIDENCE_APPENDED') throw Error(privatePayload); return audit(entry); });
  let result; try { result = await call(); } finally { hook.mock.restore(); }
  assert.equal((store as any).state.evidence_items.length, before + 1, 'actual action happened before rejection');
  assert.equal(result.status, 503); assert(!JSON.stringify(result.body).includes(privatePayload));
  assert.match(result.body.error, /do not (retry|submit)/i); assert.equal(result.retryAfter, null);
  assert.throws(() => store.getSnapshot(), /STORE_UNAVAILABLE/);
  assert.equal((await call({})).status, 503, 'latched availability wins over body validation');
}));

test('unknown available-store exception is500 not400 and never raw internal error text', t => serve(async (store, call) => {
  const hook = t.mock.method(store, 'reviewClaimAgentProposal', async () => { throw Error(privatePayload); });
  try { const result = await call(); assert.equal(result.status, 500); assert(!JSON.stringify(result.body).includes(privatePayload)); }
  finally { hook.mock.restore(); }
  store.assertAvailable();
}));

test('overlapping actual HTTP reviews return409 without applying the action twice', t => serve(async (store, call) => {
  const append = store.appendEvidence.bind(store); const before = store.getSnapshot().evidence_items.length;
  let release!: () => void; let reached!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; }); const entered = new Promise<void>(resolve => { reached = resolve; });
  const hook = t.mock.method(store, 'appendEvidence', async (params: Parameters<NahaShieldStore['appendEvidence']>[0]) => { reached(); await wait; return append(params); });
  const first = call();
  try { await entered; const conflict = await call(); assert.equal(conflict.status, 409); }
  finally { release(); assert.equal((await first).status, 200); hook.mock.restore(); }
  assert.equal(store.getSnapshot().evidence_items.length, before + 1);
}));

test('already reviewed proposal returns409 instead of an ordinary invalid-request status', () => serve(async (_store, call) => {
  assert.equal((await call()).status, 200); assert.equal((await call()).status, 409);
}));

test('healthy success preserves ok/proposal/context response shape', () => serve(async (_store, call, p) => {
  const result = await call(); assert.equal(result.status, 200); assert.equal(result.body.ok, true);
  assert.equal(result.body.proposal.proposal_id, p.proposal_id); assert.equal(result.body.context.claim.claim_id, p.claim_id);
}));

test('missing proposal remains404', () => serve(async (_store, call) => {
  assert.equal((await call(undefined, 'SYN-NOT-FOUND')).status, 404);
}));
for (const body of [{ reviewer_note: 'Synthetic only' }, { decision: 'approve' }]) test(`invalid decision/reason remains400: ${JSON.stringify(body)}`, () => serve(async (store, call) => {
  const before = JSON.stringify(store.getSnapshot()); assert.equal((await call(body)).status, 400);
  assert.equal(JSON.stringify(store.getSnapshot()), before);
}));


test('context failure after a returned review is503 and must not be disguised as404 or a safe retry', t => serve(async (store, call, p) => {
  const before = store.getSnapshot().evidence_items.length;
  const hook = t.mock.method(store, 'getClaimAgentContext', () => { throw Error(`Claim ${privatePayload} not found`); });
  try {
    const result = await call(); assert.equal(result.status, 503); assert(!JSON.stringify(result.body).includes(privatePayload));
    assert.match(result.body.error, /do not (retry|submit)/i); assert.equal(result.retryAfter, null);
  } finally { hook.mock.restore(); }
  assert.equal(store.getSnapshot().agent_proposals.find(x => x.proposal_id === p.proposal_id)!.status, 'approved');
  assert.equal(store.getSnapshot().evidence_items.length, before + 1);
  assert.equal((await call()).status, 409, 'returned action is not applied again');
}));

test('CFO denial still audits the selected actor and cannot use body role hints to approve', t => serve(async (store, call) => {
  let reviewCalls = 0; const original = store.reviewClaimAgentProposal.bind(store);
  const hook = t.mock.method(store, 'reviewClaimAgentProposal', async (params: Parameters<NahaShieldStore['reviewClaimAgentProposal']>[0]) => { reviewCalls++; return original(params); });
  try {
    const result = await call({ decision: 'approve', reviewer_note: 'Synthetic review only', actor_role: 'head_of_forensics' });
    assert.equal(result.status, 403); assert.equal(reviewCalls, 0);
    const audit = store.getSnapshot().audit_log.find(x => x.action === 'RBAC_DENIED_AGENT_PROPOSAL_REVIEW')!;
    assert.equal(audit.actor_role, 'finance_cfo'); assert.equal(audit.actor_id, actor.userId);
  } finally { hook.mock.restore(); }
}, 'finance_cfo'));

test('denial-audit rejection is caught and redacted, not an unhandled promise or a domain404', t => serve(async (store, call) => {
  const hook = t.mock.method(store, 'logAudit', async () => { throw Error(`Agent proposal ${privatePayload} not found`); });
  try { const result = await call(); assert.equal(result.status, 500); assert(!JSON.stringify(result.body).includes(privatePayload)); }
  finally { hook.mock.restore(); }
  store.assertAvailable();
}, 'finance_cfo'));

test('real outbound linter preflight is redacted422 with no review effect or latch', () => serve(async (store, call, p) => {
  // Explicit synthetic draft fixture, not a production mutation/recovery path.
  const pending = (store as any).state.agent_proposals.find((x: any) => x.proposal_id === p.proposal_id);
  pending.proposal_type = 'draft_basdeo_notice'; pending.proposed_payload.notice_text = 'STR';
  const before = JSON.stringify(store.getSnapshot()); const result = await call();
  assert.equal(result.status, 422); assert(!result.body.error.includes('STR'));
  assert.equal(JSON.stringify(store.getSnapshot()), before); store.assertAvailable();
}));

test('tamper-simulation preflight returns409 while existing restore then review remains usable', () => serve(async (store, call) => {
  await store.simulateTamperAttack('head_of_forensics', actor.userId);
  assert.equal((await call()).status, 409); store.assertAvailable();
  await store.restoreValidChain('head_of_forensics', actor.userId); assert.equal((await call()).status, 200);
}));

test('short human reason remains400 without changing state or latching', () => serve(async (store, call) => {
  const before = JSON.stringify(store.getSnapshot());
  assert.equal((await call({ decision: 'approve', reviewer_note: 'x' })).status, 400);
  assert.equal(JSON.stringify(store.getSnapshot()), before); store.assertAvailable();
}));

for (const hostile of [false, true]) test(`nonstandard exceptions get fixed500 without leaking payload or throwing from error inspection: ${hostile}`, t => serve(async (store, call) => {
  const error = hostile ? Object.defineProperty(new Error(), 'message', { get: () => { throw Error(privatePayload); } }) : privatePayload;
  const hook = t.mock.method(store, 'reviewClaimAgentProposal', async () => { throw error; });
  try { const result = await call(); assert.equal(result.status, 500); assert(!JSON.stringify(result.body).includes(privatePayload)); }
  finally { hook.mock.restore(); }
}));

test('server mounts the tested production handler at the existing route after workspace selection', () => {
  const source = fs.readFileSync('server.ts', 'utf8');
  assert.match(source, /app\.post\(\s*'\/api\/claims\/:claimId\/agent-proposals\/:proposalId\/review',\s*proposalReviewHandler\(store, getActorContext\),?\s*\);/);
  const middleware = source.indexOf("app.use('/api',isolation.middleware)");
  assert(middleware >= 0 && middleware < source.indexOf('proposalReviewHandler(store, getActorContext)'));
});


for (const decision of ['approve', 'reject'] as const) test(`actual ${decision} HTTP response satisfies the client review-confirmation contract`, () => serve(async (store, call, p) => {
  const before = store.getSnapshot().evidence_items.length;
  const result = await call({ decision, reviewer_note: 'Synthetic original source checked' });
  assert.equal(result.status, 200);
  assert.doesNotThrow(() => assertClaimAgentReviewConfirmation(result.body, { claimId: p.claim_id, proposalId: p.proposal_id, decision }));
  assert.throws(() => assertClaimAgentReviewConfirmation(result.body, { claimId: p.claim_id, proposalId: '', decision }));
  assert.equal(result.body.proposal.reviewed_by_id, actor.userId);
  assert.equal(store.getSnapshot().evidence_items.length, before + (decision === 'approve' ? 1 : 0));
  assert.throws(() => assertClaimAgentReviewConfirmation(result.body, { claimId: p.claim_id, proposalId: p.proposal_id, decision: decision === 'approve' ? 'reject' : 'approve' }));
}));
