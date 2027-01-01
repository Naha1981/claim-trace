import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import ts from 'typescript';
import { NahaShieldStore } from './store';
import { EvidenceOriginals } from './evidenceOriginals';
import { DEFAULT_ATTESTATION_BY_ROLE } from '../src/lib/engine/approvalWorkflow';

const actor = { actor_role: 'head_of_forensics' as const, actor_id: 'synthetic', actor_name: 'Synthetic Reviewer' };
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const memory = (store: NahaShieldStore) => digest((store as any).state);
async function isolated(run: (store: NahaShieldStore, file: string) => Promise<void>) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-command-isolation-'));
  try {
    const store = new NahaShieldStore('ws_' + 'e4'.repeat(16)); const file = path.join(root, 'state.json');
    (store as any).stateFile = file; (store as any).originals = new EvidenceOriginals(path.join(root, 'originals'));
    await store.init(); await run(store, file);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
}
function vandalize(value: any): void {
  if (!value || typeof value !== 'object') return;
  for (const key of Object.keys(value)) {
    if (value[key] && typeof value[key] === 'object') vandalize(value[key]);
    else value[key] = 'SYNTHETIC_CALLER_EDIT';
  }
  if (Array.isArray(value)) value.length = 0;
  else value.synthetic_caller_key = true;
}
const auditInput = () => ({ ...actor, action: 'SYNTHETIC_COMMAND_TEST', object_type: 'claim', object_id: 'SYN-CLAIM', details: { nested: { values: ['synthetic'] } } });
const evidenceInput = () => ({ ...actor, case_ref: 'SYN-COMMAND', evidence_binding: { kind: 'synthetic' as const }, title: 'Synthetic ownership test', content_summary: 'Synthetic only', evidence_tag: 'Inference' as const, source_adapter: 'unit', uploader_id: 'synthetic', access_authority: 'synthetic only', attachment_meta: { filename: 'synthetic.pdf', mime_type: 'application/pdf' as const, byte_size: 10, binary_sha256: 'a'.repeat(64), capture_mode: 'drag_drop' as const, document_class: 'Death Notice / BI-1663' as const, pii_redactions_count: 0, extracted_refs: ['SYN-REF'], record_count: null } });
const agentInput = (store: NahaShieldStore) => ({ ...actor, claim_id: store.getSnapshot().claims_preview[0].claim_id, agent_id: 'investigator_lead' as const, prompt_text: 'synthetic only', provider_label: 'synthetic', model_label: 'synthetic', brief: { case_reference: 'SYN-CLAIM', purpose_and_checks_run: ['synthetic'], findings: [], conflicting_or_missing_info: [], innocent_explanations: ['synthetic'], what_would_resolve: [], suggested_next_human_step: 'Review synthetic input', audit_references: [], advisory_disclaimer: 'Synthetic only', narrative_summary: 'Synthetic only', prompt_injection_warnings: [] }, proposals: [{ proposal_type: 'flag_human_review_hold' as const, title: 'Synthetic review', rationale: 'Synthetic only', proposed_payload: { objective_reasons: ['synthetic'] }, lint_ok: true, lint_violations: [] }] });
const addNote = (store: NahaShieldStore) => store.addKpiAuditNote({ ...actor, content: 'Synthetic review note only' });
const signatureInput = (store: NahaShieldStore) => ({ ...actor, entry_id: store.getSnapshot().ledger_entries[0].entry_id, target_role: 'head_of_forensics' as const, expected_challenge_code: 'NAHA-1234', entered_challenge_code: 'NAHA-1234', attestation_accepted: true, attestation_text: DEFAULT_ATTESTATION_BY_ROLE.head_of_forensics });

const outputs: Record<string, (store: NahaShieldStore) => Promise<unknown>> = {
  auditForExport: s => s.auditForExport(),
  logAudit: s => s.logAudit(auditInput()),
  toggleLedgerSignoff: s => s.toggleLedgerSignoff({ ...actor, entry_id: s.getSnapshot().ledger_entries[0].entry_id, signoff_type: 'forensics', signed: true }),
  applyStakeholderDigitalSignature: s => s.applyStakeholderDigitalSignature(signatureInput(s)),
  revokeStakeholderDigitalSignature: async s => { await s.applyStakeholderDigitalSignature(signatureInput(s)); return s.revokeStakeholderDigitalSignature({ ...actor, entry_id: s.getSnapshot().ledger_entries[0].entry_id, target_role: 'head_of_forensics' }); },
  addRecoveryCase: s => s.addRecoveryCase({ ...s.getSnapshot().recovery_cases[0], case_id: 'SYN-NEW-CASE' }, actor.actor_role, actor.actor_id),
  recordDecision: s => s.recordDecision({ target_type: 'claim_deferment', target_ref: s.getSnapshot().claims_preview[0].claim_id, selected_action: 'Synthetic review', reviewer_id: 'synthetic', reviewer_role: actor.actor_role, objective_reasons: ['Synthetic source review'] }),
  removeClaims: s => s.removeClaims([s.getSnapshot().claims_preview[0].claim_id], 'synthetic', actor.actor_role),
  appendEvidence: s => s.appendEvidence(evidenceInput()),
  readEvidenceOriginal: async s => { const bytes = Buffer.from('synthetic retained inventory bytes'); const params = { ...evidenceInput(), original_bytes: bytes }; params.attachment_meta.binary_sha256 = createHash('sha256').update(bytes).digest('hex'); params.attachment_meta.byte_size = bytes.length; const sealed = await s.appendEvidence(params); return s.readEvidenceOriginal(sealed.evidence_id); },
  verifyEvidenceOriginal: async s => { const bytes = Buffer.from('synthetic retained verify bytes'); const params = { ...evidenceInput(), original_bytes: bytes }; params.attachment_meta.binary_sha256 = createHash('sha256').update(bytes).digest('hex'); params.attachment_meta.byte_size = bytes.length; await s.appendEvidence(params); return s.verifyEvidenceOriginal(createHash('sha256').update(bytes).digest('hex'), bytes.length); },
  simulateTamperAttack: s => s.simulateTamperAttack(actor.actor_role, actor.actor_id),
  restoreValidChain: async s => { await s.simulateTamperAttack(actor.actor_role, actor.actor_id); return s.restoreValidChain(actor.actor_role, actor.actor_id); },
  applyConsentSimulation: s => s.applyConsentSimulation({ ...actor, policy_id: s.getSnapshot().consent_policies[0].policy_id, outcome: 'confirm', independent_contact_on_file: true, language: s.getSnapshot().consent_policies[0].preferred_language }),
  resolveConsentConflict: async s => { const first = s.getSnapshot().consent_policies[0]; await s.addUploadedClaims({ claims: [{ ...s.getSnapshot().claims_preview[0], claim_id: 'SYN-CONF-CLAIM', policy_ref: 'SYN-CONFLICT' }], ledger: [], consent_policies: [{ ...first, policy_id: 'SYN-CONFLICT', payer_ne_assured: null, conflict_review: { status: 'open', detected_at: '2026-01-01T00:00:00.000Z', source: 'same_file_rows', observations: [{ source: 'SYN-R1', claim_ref: 'SYN-R1', facts: { payer_ne_assured: true } }, { source: 'SYN-R2', claim_ref: 'SYN-R2', facts: { payer_ne_assured: false } }], disputed_fields: ['payer_ne_assured'] } }], actor_role: actor.actor_role, actor_id: actor.actor_id, file_name: 'synthetic.csv' }); return s.resolveConsentConflict({ policy_id: 'SYN-CONFLICT', values: { payer_ne_assured: true }, reason: 'synthetic ownership test', actor_role: actor.actor_role, actor_id: actor.actor_id }); },
  addUploadedClaims: s => { const first = s.getSnapshot().consent_policies[0]; return s.addUploadedClaims({ claims: [{ ...s.getSnapshot().claims_preview[0], claim_id: 'SYN-UPLOAD-OUT', policy_ref: first.policy_id }], ledger: [], consent_policies: [{ ...first, consent_record_exists: !first.consent_record_exists }], actor_role: actor.actor_role, actor_id: actor.actor_id, file_name: 'synthetic.csv' }); },
  removeImportedRecords: async s => { const first = s.getSnapshot().consent_policies[0]; await s.addUploadedClaims({ claims: [{ ...s.getSnapshot().claims_preview[0], claim_id: 'SYN-REMOVE-CLAIM', policy_ref: 'SYN-REMOVE-POL', status: 'UPLOADED_SAMPLE', sample_book: false }], ledger: [], consent_policies: [{ ...first, policy_id: 'SYN-REMOVE-POL', contact_source: 'Claims file import' }], actor_role: actor.actor_role, actor_id: actor.actor_id, file_name: 'synthetic.csv' }); return s.removeImportedRecords({ claim_id: 'SYN-REMOVE-CLAIM', remove_policy: true, reason: 'synthetic removal ownership test', actor_role: actor.actor_role, actor_id: actor.actor_id }); },
  recordConsentLocationCapture: s => s.recordConsentLocationCapture({ policy_id: s.getSnapshot().consent_policies[0].policy_id, latitude: -26.2041, longitude: 28.0473, accuracy_m: 12, status: 'consistent', distance_m: 40, photo_sha256: 'a'.repeat(64), evidence_id: 'EVD-0001', captured_at: '2026-12-01T08:00:00.000Z', actor_role: actor.actor_role, actor_id: actor.actor_id }),
  setConsentAddressReference: s => s.setConsentAddressReference({ policy_id: s.getSnapshot().consent_policies[0].policy_id, address: 'Synthetic test street address', latitude: -26.2041, longitude: 28.0473, accuracy_m: 10, source: 'Synthetic test source', actor_role: actor.actor_role, actor_id: actor.actor_id }),
  updateAnomalyThreshold: s => s.updateAnomalyThreshold(52, actor.actor_role, actor.actor_id),
  acknowledgeAnomalyAlert: s => s.acknowledgeAnomalyAlert('all', actor.actor_role, actor.actor_id, actor.actor_name),
  openClaimDisputeNotice: s => s.openClaimDisputeNotice({ ...actor, claim_id: s.getSnapshot().claims_preview[0].claim_id, notice_text: 'Synthetic source review only' }),
  addKpiAuditNote: addNote,
  toggleKpiAuditNotePdf: async s => { const { note } = await addNote(s); return s.toggleKpiAuditNotePdf({ ...actor, note_id: note.note_id, include_in_pdf: false }); },
  deleteKpiAuditNote: async s => { const { note } = await addNote(s); await addNote(s); return s.deleteKpiAuditNote({ ...actor, note_id: note.note_id }); },
  recordClaimAgentRun: s => s.recordClaimAgentRun(agentInput(s)),
  reviewClaimAgentProposal: async s => { const { proposals } = await s.recordClaimAgentRun(agentInput(s)); return s.reviewClaimAgentProposal({ ...actor, claim_id: proposals[0].claim_id, proposal_id: proposals[0].proposal_id, decision: 'reject', reviewer_note: 'Synthetic source review only' }); },
};
for (const [name, call] of Object.entries(outputs)) test(`${name} returns no live state references`, () => isolated(async (store, file) => {
  const result = await call(store); const before = memory(store); const bytes = fs.readFileSync(file, 'utf8');
  vandalize(result);
  assert.equal(memory(store), before, name); assert.equal(fs.readFileSync(file, 'utf8'), bytes);
}));

const inputs: Record<string, (store: NahaShieldStore) => { value: any; submit: () => Promise<unknown> }> = {
  logAudit: s => { const value = auditInput(); return { value, submit: () => s.logAudit(value) }; },
  addRecoveryCase: s => { const value = { ...s.getSnapshot().recovery_cases[0], case_id: 'SYN-NEW-CASE' }; return { value, submit: () => s.addRecoveryCase(value, actor.actor_role, actor.actor_id) }; },
  addUploadedClaims: s => { const snap = s.getSnapshot(); const value = { ...actor, file_name: 'synthetic.csv', claims: [{ ...snap.claims_preview[0], claim_id: 'SYN-UPLOAD' }], ledger: [{ ...snap.ledger_entries[0], entry_id: 'SYN-UPLOAD-LEDGER' }] }; return { value, submit: () => s.addUploadedClaims(value) }; },
  appendEvidence: s => { const value = evidenceInput(); return { value, submit: () => s.appendEvidence(value) }; },
  recordClaimAgentRun: s => { const value = agentInput(s); return { value, submit: () => s.recordClaimAgentRun(value) }; },
};
for (const [name, build] of Object.entries(inputs)) test(`${name} takes ownership of nested input before returning`, () => isolated(async (store, file) => {
  const { value, submit } = build(store); await submit(); const before = memory(store);
  vandalize(value); assert.equal(memory(store), before, name);
  await store.updateAnomalyThreshold(52, actor.actor_role, actor.actor_id);
  assert(!fs.readFileSync(file, 'utf8').includes('SYNTHETIC_CALLER_EDIT'));
}));

test('every public command with a result is exercised by the output ownership inventory', () => {
  const source = ts.createSourceFile('store.ts', fs.readFileSync('server/store.ts', 'utf8'), ts.ScriptTarget.Latest, true);
  const cls = source.statements.find(n => ts.isClassDeclaration(n) && n.name?.text === 'NahaShieldStore') as ts.ClassDeclaration;
  const names = cls.members.filter((m): m is ts.MethodDeclaration => ts.isMethodDeclaration(m) && m.modifiers?.some(x => x.kind === ts.SyntaxKind.AsyncKeyword) === true && !m.modifiers?.some(x => x.kind === ts.SyntaxKind.PrivateKeyword) && !['init', 'pingStore'].includes(m.name.getText(source))).map(m => m.name.getText(source));
  assert.deepEqual(Object.keys(outputs).sort(), names.sort());
});

const source = ts.createSourceFile('store.ts', fs.readFileSync('server/store.ts', 'utf8'), ts.ScriptTarget.Latest, true);
const declaration = source.statements.find(n => ts.isClassDeclaration(n) && n.name?.text === 'NahaShieldStore') as ts.ClassDeclaration;
const commands = declaration.members.filter((m): m is ts.MethodDeclaration => ts.isMethodDeclaration(m) && m.modifiers?.some(x => x.kind === ts.SyntaxKind.AsyncKeyword) === true && !m.modifiers?.some(x => x.kind === ts.SyntaxKind.PrivateKeyword) && !['init', 'pingStore'].includes(m.name.getText(source)));
const inputMethods = commands.filter(m => m.parameters.some(p => p.type && (ts.isTypeLiteralNode(p.type) || p.type.getText(source) === 'RecoveryCaseInput')));

test('all 19 object-input command boundaries clone immediately after availability guard', () => {
  assert.equal(inputMethods.length, 19);
  for (const method of inputMethods) {
    const parameter = method.parameters[0].name.getText(source);
    assert.equal(method.body?.statements[0].getText(source), 'this.assertUsable();');
    assert.equal(method.body?.statements[1].getText(source), `${parameter} = cloneCommandData(${parameter});`, method.name.getText(source));
  }
});

function ownedReturns(body: ts.Node): ts.ReturnStatement[] {
  const returns: ts.ReturnStatement[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isFunctionLike(node)) return;
    if (ts.isReturnStatement(node)) returns.push(node);
    else ts.forEachChild(node, visit);
  };
  visit(body); return returns;
}

test('all command result returns have a detached graph boundary', () => {
  let count = 0;
  for (const method of commands) for (const statement of method.body ? ownedReturns(method.body) : []) {
    if (!ts.isReturnStatement(statement) || !statement.expression) continue;
    assert(ts.isCallExpression(statement.expression) && statement.expression.expression.getText(source) === 'cloneCommandData', method.name.getText(source)); count++;
  }
  assert.equal(count, 30); // Includes the detached D6 audit export read, the addUploadedClaims merge outcome, the consent-conflict decision, the imported-record removal, and the retained-original reads (Phase 2.2).
});

test('noncloneable input is rejected before mutation/IO by every object-input command, without latching', () => isolated(async (store, file) => {
  const before = memory(store); const disk = fs.readFileSync(file, 'utf8');
  for (const method of inputMethods) {
    await assert.rejects((store as any)[method.name.getText(source)]({ synthetic_noncloneable: () => 'synthetic' }), { name: 'DataCloneError' });
    assert.equal(memory(store), before, method.name.getText(source)); assert.equal(fs.readFileSync(file, 'utf8'), disk);
    store.assertAvailable();
  }
  await store.updateAnomalyThreshold(52, actor.actor_role, actor.actor_id);
}));

test('recovery input cannot change during a suspended synthetic database query', () => isolated(async store => {
  const value = { ...store.getSnapshot().recovery_cases[0], case_id: 'SYN-PENDING', original_payout: 123 };
  let release!: () => void; const wait = new Promise<void>(resolve => { release = resolve; });
  let queries = 0;
  // Query-shaped fake only: proves JS input ownership across await, NOT PostgreSQL persistence/transaction behavior.
  (store as any).pool = { query: async () => { if (++queries === 1) await wait; return { rows: [] }; } };
  const pending = store.addRecoveryCase(value, actor.actor_role, actor.actor_id);
  assert.equal(queries, 1); value.original_payout = 999; value.case_id = 'SYN-EDIT'; release();
  const result = await pending;
  assert.equal(result.case_id, 'SYN-PENDING'); assert.equal(result.original_payout, 123);
  assert.equal(store.getSnapshot().recovery_cases[0].original_payout, 123);
}));

test('retained original input bytes remain supported after ownership cloning', () => isolated(async store => {
  const bytes = Buffer.from('synthetic command ownership bytes'); const original = Buffer.from(bytes);
  const params = { ...evidenceInput(), original_bytes: bytes };
  params.attachment_meta.binary_sha256 = createHash('sha256').update(bytes).digest('hex'); params.attachment_meta.byte_size = bytes.length;
  const result = await store.appendEvidence(params); const before = memory(store);
  bytes.fill(0); vandalize(params.attachment_meta); vandalize(result.attachment_meta);
  assert.equal(memory(store), before);
  assert.deepEqual((await store.readEvidenceOriginal(result.evidence_id)).bytes, original);
}));

test('retained command inputs/results cannot edit failed-instance memory or leak edits into the next save', t => isolated(async (store, file) => {
  const params = auditInput(); const result = await store.logAudit(params);
  const fault = t.mock.method(fs, 'fsyncSync', () => { throw Error('synthetic failure'); });
  try { await assert.rejects(store.updateAnomalyThreshold(48, actor.actor_role, actor.actor_id), /LOCAL_STATE_WRITE_FAILED/); }
  finally { fault.mock.restore(); }
  const before = memory(store); const disk = fs.readFileSync(file, 'utf8');
  vandalize(params); vandalize(result); assert.equal(memory(store), before);
  await assert.rejects(store.updateAnomalyThreshold(52, actor.actor_role, actor.actor_id), /STORE_UNAVAILABLE/);
  assert.equal(fs.readFileSync(file, 'utf8'), disk);
}));


test('shared-memory graphs are rejected before storing audit details, including Map/Set/view nesting', () => isolated(async (store, file) => {
  const shared = new SharedArrayBuffer(8);
  const values = [shared, new Uint8Array(shared), new DataView(shared), new Map([[new Set([shared]), 'synthetic']]), new Map([['synthetic', new Set([new Uint8Array(shared)])]]), new WebAssembly.Memory({ initial: 1, maximum: 1, shared: true })];
  const before = memory(store); const disk = fs.readFileSync(file, 'utf8');
  for (const value of values) {
    const entry = { ...auditInput(), details: { nested: value } };
    await assert.rejects(store.logAudit(entry), /STORE_SHARED_MEMORY_NOT_SUPPORTED/);
    assert.equal(memory(store), before); assert.equal(fs.readFileSync(file, 'utf8'), disk); store.assertAvailable();
  }
}));


test('unsupported native objects reject before audit storage without a false unavailable latch', () => isolated(async (store, file) => {
  const before = memory(store); const disk = fs.readFileSync(file, 'utf8');
  await assert.rejects(store.logAudit({ ...auditInput(), details: { error: new Error('synthetic', { cause: new SharedArrayBuffer(8) }) } }), /STORE_DATA_TYPE_NOT_SUPPORTED/);
  assert.equal(memory(store), before); assert.equal(fs.readFileSync(file, 'utf8'), disk); store.assertAvailable();
}));
