import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import { NahaShieldStore } from './store';
import type { ClaimAgentProposalRecord, ClaimAgentProposalType } from '../src/lib/engine/types';

const actor = { actor_role: 'head_of_forensics' as const, actor_id: 'synthetic', actor_name: 'Synthetic Reviewer' };
async function isolated(run: (store: NahaShieldStore, file: string) => Promise<void>) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-review-outcome-'));
  try {
    const store = new NahaShieldStore('ws_' + 'd6'.repeat(16)); const file = path.join(root, 'state.json');
    (store as any).stateFile = file; await store.init(); await run(store, file);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
}
async function proposal(store: NahaShieldStore, type: ClaimAgentProposalType = 'append_evidence_finding', notice = 'Please provide the outstanding documentation for human review.') {
  const id = store.getSnapshot().claims_preview[0].claim_id;
  const { proposals } = await store.recordClaimAgentRun({ ...actor, claim_id: id, agent_id: 'investigator_lead', prompt_text: 'synthetic only', provider_label: 'synthetic', model_label: 'synthetic', brief: { case_reference: id, purpose_and_checks_run: ['synthetic'], findings: [], conflicting_or_missing_info: [], innocent_explanations: ['synthetic'], what_would_resolve: [], suggested_next_human_step: 'Review synthetic input', audit_references: [], advisory_disclaimer: 'Synthetic only', narrative_summary: 'Synthetic only', prompt_injection_warnings: [] }, proposals: [{ proposal_type: type, title: 'Synthetic outcome probe', rationale: 'Synthetic source review only', proposed_payload: { evidence_summary: 'Synthetic finding only', evidence_tag: 'Inference', notice_text: notice, suggested_status: 'Synthetic Human Review Hold', objective_reasons: ['Synthetic source review'] }, lint_ok: true, lint_violations: [] }] });
  return proposals[0];
}
const review = (p: ClaimAgentProposalRecord, decision: 'approve' | 'reject' = 'approve') => ({ ...actor, claim_id: p.claim_id, proposal_id: p.proposal_id, decision, reviewer_note: 'Synthetic source review only' });
const actionAudit = { append_evidence_finding: 'EVIDENCE_APPENDED', draft_basdeo_notice: 'BASDEO_DISPUTE_NOTICE_ISSUED', flag_human_review_hold: 'HUMAN_DECISION_RECORDED' } as const;

for (const type of Object.keys(actionAudit) as ClaimAgentProposalType[]) test(`${type}: failure after domain publication blocks retry and dirty reads on the affected instance`, t => isolated(async (store, file) => {
  const p = await proposal(store, type); const before = store.getSnapshot(); const audit = store.logAudit.bind(store);
  const fault = Error('synthetic action audit failure');
  const hook = t.mock.method(store, 'logAudit', async (entry: Parameters<NahaShieldStore['logAudit']>[0]) => {
    if (entry.action === actionAudit[type]) throw fault; return audit(entry);
  });
  try { await assert.rejects(store.reviewClaimAgentProposal(review(p)), error => error === fault); }
  finally { hook.mock.restore(); }
  const state = (store as any).state;
  assert.equal(state.agent_proposals.find((x: any) => x.proposal_id === p.proposal_id).status, 'pending', 'failure did not manufacture an approved outcome');
  if (type === 'append_evidence_finding') assert.equal(state.evidence_items.length, before.evidence_items.length + 1);
  if (type === 'flag_human_review_hold') assert.equal(state.decisions.length, before.decisions.length + 1);
  if (type === 'draft_basdeo_notice') assert.equal(state.claims_preview.find((x: any) => x.claim_id === p.claim_id).dispute_reason, p.proposed_payload.notice_text);
  const bytes = fs.readFileSync(file, 'utf8'); const memory = JSON.stringify(state);
  await assert.rejects(store.reviewClaimAgentProposal(review(p)), /STORE_UNAVAILABLE/);
  assert.throws(() => store.getSnapshot(), /STORE_UNAVAILABLE/);
  await assert.rejects(store.init(), /STORE_UNAVAILABLE/);
  assert.equal(fs.readFileSync(file, 'utf8'), bytes); assert.equal(JSON.stringify((store as any).state), memory);
  assert.equal((store as any).proposalReviewsInFlight.size, 0, 'transient guard cleanup is not the recovery control');
}));

for (const decision of ['approve', 'reject'] as const) test(`${decision}: final audit failure cannot expose a terminal but incompletely recorded outcome as available`, t => isolated(async (store, file) => {
  const p = await proposal(store); const audit = store.logAudit.bind(store); const fault = Error('synthetic final review audit failure');
  const hook = t.mock.method(store, 'logAudit', async (entry: Parameters<NahaShieldStore['logAudit']>[0]) => {
    if (entry.action === `CLAIM_AGENT_PROPOSAL_${decision === 'approve' ? 'APPROVED' : 'REJECTED'}`) throw fault; return audit(entry);
  });
  try { await assert.rejects(store.reviewClaimAgentProposal(review(p, decision)), error => error === fault); }
  finally { hook.mock.restore(); }
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).agent_proposals.find((x: any) => x.proposal_id === p.proposal_id).status, decision === 'approve' ? 'approved' : 'rejected');
  assert.throws(() => store.getSnapshot(), /STORE_UNAVAILABLE/);
  await assert.rejects(store.reviewClaimAgentProposal(review(p, 'reject')), /STORE_UNAVAILABLE/);
}));

test('known linter preflight rejection leaves the instance available for an explicit rejection', () => isolated(async store => {
  const p = await proposal(store, 'draft_basdeo_notice', 'STR'); const before = JSON.stringify(store.getSnapshot());
  await assert.rejects(store.reviewClaimAgentProposal(review(p)), /Tipping-Off Linter/);
  assert.equal(JSON.stringify(store.getSnapshot()), before); store.assertAvailable();
  assert.equal((await store.reviewClaimAgentProposal(review(p, 'reject'))).status, 'rejected');
}));

test('known tamper-simulation preflight remains available for existing restore then human review', () => isolated(async store => {
  const p = await proposal(store); await store.simulateTamperAttack(actor.actor_role, actor.actor_id);
  await assert.rejects(store.reviewClaimAgentProposal(review(p)), /Tamper Simulation/);
  store.assertAvailable(); await store.restoreValidChain(actor.actor_role, actor.actor_id);
  assert.equal((await store.reviewClaimAgentProposal(review(p))).status, 'approved');
}));


async function failAfterEvidence(t: any, store: NahaShieldStore) {
  const p = await proposal(store); const audit = store.logAudit.bind(store);
  const hook = t.mock.method(store, 'logAudit', async (entry: Parameters<NahaShieldStore['logAudit']>[0]) => {
    if (entry.action === 'EVIDENCE_APPENDED') throw Error('synthetic action outcome unknown'); return audit(entry);
  });
  try { await assert.rejects(store.reviewClaimAgentProposal(review(p)), /synthetic action outcome unknown/); }
  finally { hook.mock.restore(); }
  return p;
}

test('all public methods and persistence backstop reject after an uncertain review without further IO/mutation', t => isolated(async (store, file) => {
  await failAfterEvidence(t, store);
  const source = ts.createSourceFile('store.ts', fs.readFileSync('server/store.ts', 'utf8'), ts.ScriptTarget.Latest, true);
  const declaration = source.statements.find(n => ts.isClassDeclaration(n) && n.name?.text === 'NahaShieldStore') as ts.ClassDeclaration;
  const methods = declaration.members.filter((m): m is ts.MethodDeclaration => ts.isMethodDeclaration(m) && !m.modifiers?.some(x => x.kind === ts.SyntaxKind.PrivateKeyword || x.kind === ts.SyntaxKind.ProtectedKeyword));
  assert.equal(methods.length, 34); // 31st: auditForExport (D6, guarded detached read); 32nd: resolveConsentConflict; 33rd: removeImportedRecords; GEO-01 consent methods included; 34th: verifyEvidenceOriginal (sealed-originals durability, guarded)
  const memory = JSON.stringify((store as any).state); const disk = fs.readFileSync(file, 'utf8');
  for (const method of methods) await assert.rejects(async () => { await (store as any)[method.name.getText(source)](undefined); }, /STORE_UNAVAILABLE/);
  assert.throws(() => (store as any).persistLocal(), /STORE_UNAVAILABLE/);
  assert.equal(JSON.stringify((store as any).state), memory); assert.equal(fs.readFileSync(file, 'utf8'), disk);
}));

test('query-shaped failure after hold mutation latches the instance before any further query', () => isolated(async (store, file) => {
  const p = await proposal(store, 'flag_human_review_hold'); const disk = fs.readFileSync(file, 'utf8'); let queries = 0;
  const failure = Error('synthetic query outcome unknown');
  // No real connection or PostgreSQL transaction proof: schedule a rejection at the existing await.
  (store as any).pool = { query: async () => { queries++; throw failure; } };
  await assert.rejects(store.reviewClaimAgentProposal(review(p)), error => error === failure);
  assert.equal((store as any).state.claims_preview.find((x: any) => x.claim_id === p.claim_id).status, p.proposed_payload.suggested_status);
  await assert.rejects(store.reviewClaimAgentProposal(review(p)), /STORE_UNAVAILABLE/);
  await assert.rejects(store.pingStore(), /STORE_UNAVAILABLE/); assert.equal(queries, 1);
  assert.equal(fs.readFileSync(file, 'utf8'), disk, 'no invented file rollback or commit');
}));

test('scope control: a new instance can still load a visible partial outcome, without durable recovery authorisation', t => isolated(async (store, file) => {
  const before = store.getSnapshot().evidence_items.length; const p = await failAfterEvidence(t, store);
  const fresh = new NahaShieldStore('ws_' + 'd6'.repeat(16)); (fresh as any).stateFile = file; await fresh.init();
  const state = fresh.getSnapshot();
  assert.equal(state.evidence_items.length, before + 1);
  assert.equal(state.agent_proposals.find(x => x.proposal_id === p.proposal_id)!.status, 'pending');
  // Do NOT retry: this control demonstrates the missing durable quarantine/recovery gate.
  assert.throws(() => store.getSnapshot(), /STORE_UNAVAILABLE/);
}));

test('missing claim rejected before a hold action does not quarantine unrelated valid rejection', () => isolated(async store => {
  const p = await proposal(store, 'flag_human_review_hold'); (store as any).state.claims_preview = [];
  const before = JSON.stringify((store as any).state);
  await assert.rejects(store.reviewClaimAgentProposal(review(p)), /not found/);
  assert.equal(JSON.stringify((store as any).state), before); store.assertAvailable();
  assert.equal((await store.reviewClaimAgentProposal(review(p, 'reject'))).status, 'rejected');
}));

test('views obtained before a failed review remain detached and do not undo partial effects or clear unavailability', t => isolated(async (store, file) => {
  const before = store.getSnapshot(); const id = before.claims_preview[0].claim_id; const context = store.getClaimAgentContext(id);
  await failAfterEvidence(t, store); const memory = JSON.stringify((store as any).state); const disk = fs.readFileSync(file, 'utf8');
  before.evidence_items.length = 0; context.claim.status = 'SYN-CALLER-EDIT';
  assert.equal(JSON.stringify((store as any).state), memory); assert.equal(fs.readFileSync(file, 'utf8'), disk);
  assert.throws(() => store.assertAvailable(), /STORE_UNAVAILABLE/);
}));
