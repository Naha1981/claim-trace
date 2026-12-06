import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NahaShieldStore } from './store';
import type { ClaimAgentProposalType, ClaimAgentProposalRecord } from '../src/lib/engine/types';

const actor = { actor_role: 'head_of_forensics' as const, actor_id: 'synthetic-first', actor_name: 'Synthetic First Reviewer' };
async function isolated(run: (store: NahaShieldStore, file: string) => Promise<void>) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-proposal-race-'));
  try {
    const store = new NahaShieldStore('ws_' + 'f5'.repeat(16)); const file = path.join(root, 'state.json');
    (store as any).stateFile = file; await store.init(); await run(store, file);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
}
async function proposal(store: NahaShieldStore, type: ClaimAgentProposalType = 'append_evidence_finding') {
  const id = store.getSnapshot().claims_preview[0].claim_id;
  const { proposals } = await store.recordClaimAgentRun({ ...actor, claim_id: id, agent_id: 'investigator_lead', prompt_text: 'synthetic only', provider_label: 'synthetic', model_label: 'synthetic', brief: { case_reference: id, purpose_and_checks_run: ['synthetic'], findings: [], conflicting_or_missing_info: [], innocent_explanations: ['synthetic'], what_would_resolve: [], suggested_next_human_step: 'Review synthetic input', audit_references: [], advisory_disclaimer: 'Synthetic only', narrative_summary: 'Synthetic only', prompt_injection_warnings: [] }, proposals: [{ proposal_type: type, title: 'Synthetic concurrency probe', rationale: 'Synthetic source review only', proposed_payload: { evidence_summary: 'Synthetic finding only', evidence_tag: 'Inference', notice_text: 'Please provide the outstanding documentation for human review.', suggested_status: 'Synthetic Human Review Hold', objective_reasons: ['Synthetic source review'] }, lint_ok: true, lint_violations: [] }] });
  return proposals[0];
}
const review = (p: ClaimAgentProposalRecord, decision: 'approve' | 'reject' = 'approve') => ({ ...actor, claim_id: p.claim_id, proposal_id: p.proposal_id, decision, reviewer_note: 'Synthetic first source review only' });
function effectCount(store: NahaShieldStore, type: ClaimAgentProposalType) {
  const s = store.getSnapshot();
  if (type === 'append_evidence_finding') return s.evidence_items.length;
  if (type === 'flag_human_review_hold') return s.decisions.length;
  return s.audit_log.filter(a => a.action === 'BASDEO_DISPUTE_NOTICE_ISSUED').length;
}
const types: ClaimAgentProposalType[] = ['append_evidence_finding', 'draft_basdeo_notice', 'flag_human_review_hold'];
for (const type of types) for (const competing of ['approve', 'reject'] as const) {
  test(`${type}: concurrent approve/${competing} has only one winner and one effect`, () => isolated(async (store, file) => {
    const p = await proposal(store, type); const before = effectCount(store, type);
    const results = await Promise.allSettled([
      store.reviewClaimAgentProposal(review(p)),
      store.reviewClaimAgentProposal({ ...review(p, competing), actor_id: 'synthetic-second', actor_name: 'Synthetic Second', reviewer_note: 'Synthetic second source review' }),
    ]);
    assert.equal(results[0].status, 'fulfilled'); assert.equal(results[1].status, 'rejected');
    if (results[1].status === 'rejected') assert.match(String(results[1].reason), /PROPOSAL_REVIEW_IN_PROGRESS/);
    assert.equal(effectCount(store, type), before + 1);
    const saved = JSON.parse(fs.readFileSync(file, 'utf8')).agent_proposals.find((x: any) => x.proposal_id === p.proposal_id);
    assert.equal(saved.status, 'approved'); assert.equal(saved.reviewed_by_id, actor.actor_id);
    const trail = store.getSnapshot().audit_log.filter(a => a.object_id === p.proposal_id && /^CLAIM_AGENT_PROPOSAL_(APPROVED|REJECTED)$/.test(a.action));
    assert.equal(trail.length, 1); assert.equal(trail[0].actor_id, actor.actor_id);
    await assert.rejects(store.reviewClaimAgentProposal(review(p, 'reject')), /already been approved/);
  }));
}

test('a burst of competing approvals cannot append the same proposal finding repeatedly', () => isolated(async store => {
  const p = await proposal(store); const before = effectCount(store, p.proposal_type);
  const results = await Promise.allSettled(Array.from({ length: 20 }, () => store.reviewClaimAgentProposal(review(p))));
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal(results.filter(r => r.status === 'rejected').length, 19);
  assert.equal(effectCount(store, p.proposal_type), before + 1);
}));

test('a held reservation refuses competitors without changing pending snapshot, and does not block another proposal', t => isolated(async store => {
  const p = await proposal(store); const other = await proposal(store);
  const original = store.appendEvidence.bind(store); let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; }); let entered = 0;
  const pause = t.mock.method(store, 'appendEvidence', async (params: Parameters<NahaShieldStore['appendEvidence']>[0]) => { entered++; await wait; return original(params); });
  const first = store.reviewClaimAgentProposal(review(p));
  try {
    assert.equal(entered, 1); const before = JSON.stringify(store.getSnapshot());
    await assert.rejects(store.reviewClaimAgentProposal(review(p, 'reject')), /PROPOSAL_REVIEW_IN_PROGRESS/);
    assert.equal(JSON.stringify(store.getSnapshot()), before, 'competitor has no effect');
    const otherResult = await store.reviewClaimAgentProposal(review(other, 'reject')); assert.equal(otherResult.status, 'rejected');
    assert.equal(store.getSnapshot().agent_proposals.find(x => x.proposal_id === p.proposal_id)!.status, 'pending');
  } finally { release(); await first; pause.mock.restore(); }
}));

test('action-dispatch rejection releases reservation but conservatively refuses same-instance retry, even if a test hook did no work', t => isolated(async store => {
  const p = await proposal(store); const before = JSON.stringify((store as any).state);
  const reject = t.mock.method(store, 'appendEvidence', async () => { throw Error('synthetic rejection before any effect'); });
  try { await assert.rejects(store.reviewClaimAgentProposal(review(p)), /synthetic rejection before any effect/); }
  finally { reject.mock.restore(); }
  // Once dispatched, the caller cannot prove that a real helper did no work.
  assert.equal(JSON.stringify((store as any).state), before);
  assert.throws(() => store.getSnapshot(), /STORE_UNAVAILABLE/);
  await assert.rejects(store.reviewClaimAgentProposal(review(p)), /STORE_UNAVAILABLE/);
}));

test('validation and RBAC failures do not reserve a proposal or change state', () => isolated(async store => {
  const p = await proposal(store); const before = JSON.stringify(store.getSnapshot());
  await assert.rejects(store.reviewClaimAgentProposal({ ...review(p), actor_role: 'finance_cfo' }), /RBAC/);
  await assert.rejects(store.reviewClaimAgentProposal({ ...review(p), reviewer_note: 'x' }), /min 5/);
  assert.equal(JSON.stringify(store.getSnapshot()), before);
  assert.equal((await store.reviewClaimAgentProposal(review(p, 'reject'))).status, 'rejected');
}));

test('local publication failure releases the transient guard but cannot bypass the store failure latch', t => isolated(async store => {
  const p = await proposal(store);
  const fault = t.mock.method(fs, 'fsyncSync', () => { throw Error('synthetic write failure'); });
  try { await assert.rejects(store.reviewClaimAgentProposal(review(p)), /LOCAL_STATE_WRITE_FAILED/); }
  finally { fault.mock.restore(); }
  assert.equal((store as any).proposalReviewsInFlight.size, 0);
  await assert.rejects(store.reviewClaimAgentProposal(review(p)), /STORE_UNAVAILABLE/);
}));


test('reservation lasts through final audit await, is never persisted, and is released on success', t => isolated(async (store, file) => {
  const p = await proposal(store); const audit = store.logAudit.bind(store);
  let release!: () => void; let entered!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  const reached = new Promise<void>(resolve => { entered = resolve; });
  const pause = t.mock.method(store, 'logAudit', async (entry: Parameters<NahaShieldStore['logAudit']>[0]) => {
    if (entry.action === 'CLAIM_AGENT_PROPOSAL_APPROVED') { entered(); await wait; }
    return audit(entry);
  });
  const first = store.reviewClaimAgentProposal(review(p));
  try {
    await reached; assert.equal((store as any).proposalReviewsInFlight.size, 1);
    assert(!fs.readFileSync(file, 'utf8').includes('proposalReviewsInFlight'));
    await assert.rejects(store.reviewClaimAgentProposal(review(p, 'reject')), /already been approved/);
  } finally { release(); await first; pause.mock.restore(); }
  assert.equal((store as any).proposalReviewsInFlight.size, 0);
}));

test('scope control: independently backed store instances do not share reservations', t => isolated(async firstStore => isolated(async secondStore => {
  const p = await proposal(firstStore);
  // Explicit scope fixture, not a migration or distributed-lock proof: same opaque
  // proposal identity in two independently backed objects, with no shared registry.
  (secondStore as any).state.agent_proposals = [structuredClone(p)];
  const append = firstStore.appendEvidence.bind(firstStore); let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  const pause = t.mock.method(firstStore, 'appendEvidence', async (params: Parameters<NahaShieldStore['appendEvidence']>[0]) => { await wait; return append(params); });
  const first = firstStore.reviewClaimAgentProposal(review(p));
  try {
    const second = await secondStore.reviewClaimAgentProposal(review(p, 'reject'));
    assert.equal(second.status, 'rejected');
  } finally { release(); await first; pause.mock.restore(); }
})));
