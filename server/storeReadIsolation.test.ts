import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { NahaShieldStore } from './store';
import { EvidenceOriginals } from './evidenceOriginals';

const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
async function isolated(run: (store: NahaShieldStore, file: string) => Promise<void>) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-read-isolation-'));
  try {
    const store = new NahaShieldStore('ws_' + 'd3'.repeat(16));
    const file = path.join(root, 'state.json'); (store as any).stateFile = file;
    (store as any).originals = new EvidenceOriginals(path.join(root, 'originals'));
    await store.init(); await run(store, file);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
}
const memory = (store: NahaShieldStore) => digest((store as any).state);

// Exercise every nested object/array, not just the top-level spread.
function vandalize(value: any): void {
  if (!value || typeof value !== 'object') return;
  for (const key of Object.keys(value)) {
    if (value[key] && typeof value[key] === 'object') vandalize(value[key]);
    else value[key] = 'SYNTHETIC_CALLER_EDIT';
  }
  if (Array.isArray(value)) value.length = 0;
  else value.synthetic_caller_key = true;
}

test('snapshot nested records and collections are detached from live memory', () => isolated(async store => {
  const snapshot = store.getSnapshot(); const before = memory(store);
  // Exclude module metadata here; tested separately with cleanup below.
  const { users: _users, guardrails: _guardrails, ...projection } = snapshot;
  vandalize(projection);
  assert.equal(memory(store), before);
}));

test('snapshot metadata does not let one caller alter another store users or guardrails', () => isolated(async store => {
  const view = store.getSnapshot(); const before = structuredClone({ users: view.users, guardrails: view.guardrails });
  try {
    vandalize(view.users); vandalize(view.guardrails);
    const other = new NahaShieldStore(); const next = other.getSnapshot();
    assert.equal(digest({ users: next.users, guardrails: next.guardrails }), digest(before));
  } finally {
    // Restore module-shared objects on the unfixed implementation for a valid red run.
    view.users.splice(0, view.users.length, ...before.users);
    if (Array.isArray(view.guardrails)) view.guardrails.splice(0, view.guardrails.length, ...before.guardrails);
  }
}));

test('caller edits to a snapshot cannot be saved by a later legitimate command', () => isolated(async (store, file) => {
  const view = store.getSnapshot(); const claim = view.claims_preview[0]; const before = digest(claim);
  (claim as any).synthetic_unapproved = true;
  await store.updateAnomalyThreshold(52, 'head_of_forensics', 'synthetic');
  assert.equal(digest(JSON.parse(fs.readFileSync(file, 'utf8')).claims_preview[0]), before);
}));

test('agent context claim and related collections are detached including nested audit details', () => isolated(async store => {
  const id = store.getSnapshot().claims_preview[0].claim_id;
  await store.logAudit({ actor_role: 'head_of_forensics', actor_id: 'synthetic', action: 'SYNTHETIC_READ_TEST', object_type: 'claim', object_id: id, details: { nested: { values: ['synthetic'] } } });
  await store.recordClaimAgentRun({ claim_id: id, agent_id: 'investigator_lead', prompt_text: 'synthetic only', provider_label: 'synthetic', model_label: 'synthetic', actor_role: 'head_of_forensics', actor_id: 'synthetic', brief: { case_reference: id, purpose_and_checks_run: ['synthetic'], findings: [], conflicting_or_missing_info: [], innocent_explanations: ['synthetic'], what_would_resolve: [], suggested_next_human_step: 'Review synthetic input', audit_references: [], advisory_disclaimer: 'Synthetic only', narrative_summary: 'Synthetic only', prompt_injection_warnings: [] }, proposals: [{ proposal_type: 'flag_human_review_hold', title: 'Synthetic review', rationale: 'Synthetic only', proposed_payload: { objective_reasons: ['synthetic'] }, lint_ok: true, lint_violations: [] }] });
  const view = store.getClaimAgentContext(id); const before = memory(store);
  assert.equal(view.runs.length, 1); assert.equal(view.proposals.length, 1);
  assert(Object.hasOwn(view.runs[0], 'duration_ms')); assert.equal(view.runs[0].duration_ms, undefined);
  const { adapters: _adapters, ...projection } = view; vandalize(projection);
  assert.equal(memory(store), before);
}));

test('agent adapter metadata cannot be overwritten through a returned context', () => isolated(async store => {
  const id = store.getSnapshot().claims_preview[0].claim_id;
  const adapters = store.getClaimAgentContext(id).adapters; const before = structuredClone(adapters);
  try { vandalize(adapters); assert.equal(digest(store.getClaimAgentContext(id).adapters), digest(before)); }
  finally { adapters.splice(0, adapters.length, ...before); }
}));

test('retained original read returns detached metadata and independent verified bytes', () => isolated(async store => {
  const bytes = Buffer.from('synthetic retained read-isolation document');
  const binary_sha256 = createHash('sha256').update(bytes).digest('hex');
  const item = await store.appendEvidence({ case_ref: 'SYN-READ', evidence_binding: { kind: 'synthetic' }, title: 'Synthetic read test', content_summary: 'Synthetic only', evidence_tag: 'Inference', source_adapter: 'unit', uploader_id: 'synthetic', actor_role: 'head_of_forensics', access_authority: 'synthetic only', original_bytes: bytes, attachment_meta: { filename: 'synthetic.pdf', mime_type: 'application/pdf', byte_size: bytes.length, binary_sha256, capture_mode: 'drag_drop', document_class: 'Death Notice / BI-1663', pii_redactions_count: 0, extracted_refs: [], record_count: null } });
  const view = await store.readEvidenceOriginal(item.evidence_id); const before = memory(store);
  view.bytes.fill(0); vandalize(view.item);
  assert.equal(memory(store), before);
  assert.deepEqual((await store.readEvidenceOriginal(item.evidence_id)).bytes, bytes);
  assert(Buffer.isBuffer(view.bytes), 'download bytes retain Buffer API');
}));

test('previous read views cannot mutate memory after a persistence failure latches the instance', t => isolated(async store => {
  const view = store.getSnapshot(); const id = view.claims_preview[0].claim_id; const context = store.getClaimAgentContext(id);
  const fault = t.mock.method(fs, 'fsyncSync', () => { throw Error('synthetic failure'); });
  try { await assert.rejects(store.updateAnomalyThreshold(48, 'head_of_forensics', 'synthetic'), /LOCAL_STATE_WRITE_FAILED/); }
  finally { fault.mock.restore(); }
  const before = memory(store); view.claims_preview.length = 0; context.claim.claim_id = 'SYN-EDIT';
  assert.equal(memory(store), before); assert.throws(() => store.getSnapshot(), /STORE_UNAVAILABLE/);
}));

test('separate read calls have separate nested identities', () => isolated(async store => {
  const first = store.getSnapshot(); const second = store.getSnapshot();
  assert.equal(digest(first), digest(second));
  assert.notEqual(first.claims_preview, second.claims_preview);
  assert.notEqual(first.evidence_items[0].custody_log, second.evidence_items[0].custody_log);
  const claim = store.getClaimAgentContext(first.claims_preview[0].claim_id).claim;
  assert.notEqual(claim, second.claims_preview[0]);
}));


test('reads do not persist projections or require a writable filesystem', t => isolated(async (store, file) => {
  const before = fs.readFileSync(file, 'utf8'); const id = store.getSnapshot().claims_preview[0].claim_id;
  const fault = t.mock.method(fs, 'writeFileSync', () => { throw Error('synthetic unexpected write'); });
  try { assert(store.getSnapshot().claims_preview.length > 0); assert.equal(store.getClaimAgentContext(id).claim.claim_id, id); }
  finally { fault.mock.restore(); }
  assert.equal(fs.readFileSync(file, 'utf8'), before); await store.pingStore();
}));

test('detached views remain historical values after an ordinary command, not live subscriptions', () => isolated(async store => {
  const before = store.getSnapshot(); const hash = digest(before);
  await store.updateAnomalyThreshold(52, 'head_of_forensics', 'synthetic');
  assert.equal(digest(before), hash); assert.equal(store.getSnapshot().anomaly_threshold_pct, 52);
}));

test('claim agent context SLA timers follow the store clock, which tests can fix', () => isolated(async store => {
  const id = store.getSnapshot().claims_preview[0].claim_id;
  store.now = () => new Date('2026-11-25T12:00:00Z');
  const early = digest(store.getClaimAgentContext(id).timer);
  assert.equal(digest(store.getClaimAgentContext(id).timer), early, 'a fixed clock is reproducible');
  store.now = () => new Date('2027-03-01T12:00:00Z');
  assert.notEqual(digest(store.getClaimAgentContext(id).timer), early, 'timers move with the clock, not a hard-coded date');
}));
