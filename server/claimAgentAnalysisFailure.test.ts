import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import { NahaShieldStore } from './store';

const actor = { actor_role: 'head_of_forensics' as const, actor_id: 'SYN-reviewer' };
async function isolated(run: (store: NahaShieldStore, file: string) => Promise<void>) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(),'ct-analysis-failure-'));
  try { const file = path.join(root,'state.json'); const store = new NahaShieldStore('ws_'+'e9'.repeat(16)); (store as any).stateFile=file; await store.init(); await run(store,file); }
  finally { fs.rmSync(root,{ recursive:true,force:true }); }
}
function input(store: NahaShieldStore): Parameters<NahaShieldStore['recordClaimAgentRun']>[0] {
  const id = store.getSnapshot().claims_preview[0].claim_id;
  return { ...actor,claim_id:id,agent_id:'investigator_lead',prompt_text:'SYN only',provider_label:'SYN',model_label:'SYN',brief:{ case_reference:id,purpose_and_checks_run:['SYN'],findings:[],conflicting_or_missing_info:[],innocent_explanations:['SYN'],what_would_resolve:[],suggested_next_human_step:'Check original source',audit_references:[],advisory_disclaimer:'Synthetic only',narrative_summary:'Synthetic only',prompt_injection_warnings:[] },proposals:[{ proposal_type:'append_evidence_finding',title:'SYN proposal',rationale:'Synthetic only',proposed_payload:{ evidence_summary:'Synthetic only',evidence_tag:'Inference' },lint_ok:true,lint_violations:[] }] };
}
async function failAudit(t: any, store: NahaShieldStore) {
  const params = input(store); const fault = Error('SYN analysis audit outcome unknown'); const audit = store.logAudit.bind(store);
  const hook = t.mock.method(store,'logAudit',async (entry: Parameters<typeof audit>[0]) => { if (entry.action==='CLAIM_AGENT_ANALYSIS_RUN') throw fault; return audit(entry); });
  try { await assert.rejects(store.recordClaimAgentRun(params),e => e===fault,'first internal exception is preserved'); }
  finally { hook.mock.restore(); }
  return params;
}

test('analysis audit failure after actual publication refuses dirty reads and same-instance retry', t => isolated(async (store,file) => {
  const params = await failAudit(t,store); const state = (store as any).state; const disk = JSON.parse(fs.readFileSync(file,'utf8'));
  assert.equal(state.agent_runs[0].claim_id,params.claim_id); assert.equal(disk.agent_runs[0].run_id,state.agent_runs[0].run_id);
  assert(state.agent_proposals.filter((p: any) => p.run_id===state.agent_runs[0].run_id).every((p: any) => p.status==='pending'));
  const bytes = fs.readFileSync(file,'utf8'); const memory = JSON.stringify(state);
  assert.throws(() => store.getSnapshot(),/STORE_UNAVAILABLE/);
  await assert.rejects(store.recordClaimAgentRun(params),/STORE_UNAVAILABLE/); await assert.rejects(store.init(),/STORE_UNAVAILABLE/);
  assert.equal(fs.readFileSync(file,'utf8'),bytes); assert.equal(JSON.stringify((store as any).state),memory);
}));
test('an audit that persisted before rejecting cannot expose its run as a completed available command', t => isolated(async (store,file) => {
  const params = input(store); const audit = store.logAudit.bind(store); const fault = Error('SYN after audit persisted');
  const hook = t.mock.method(store,'logAudit',async (entry: Parameters<typeof audit>[0]) => { const result = await audit(entry); if (entry.action==='CLAIM_AGENT_ANALYSIS_RUN') throw fault; return result; });
  try { await assert.rejects(store.recordClaimAgentRun(params),e => e===fault); } finally { hook.mock.restore(); }
  const disk = JSON.parse(fs.readFileSync(file,'utf8')); assert(disk.audit_log.some((a: any) => a.action==='CLAIM_AGENT_ANALYSIS_RUN' && a.details?.run_id===disk.agent_runs[0].run_id));
  assert.throws(() => store.assertAvailable(),/STORE_UNAVAILABLE/);
}));
test('result detachment failure after analysis and audit publication also latches the instance', t => isolated(async store => {
  const params = input(store); const clone = globalThis.structuredClone; const fault = Error('SYN result detachment failed');
  const hook = t.mock.method(globalThis,'structuredClone',((value: any, options?: any) => { if (value?.run && value?.proposals) throw fault; return clone(value,options); }) as typeof structuredClone);
  try { await assert.rejects(store.recordClaimAgentRun(params),e => e===fault); } finally { hook.mock.restore(); }
  assert((store as any).state.audit_log.some((a: any) => a.action==='CLAIM_AGENT_ANALYSIS_RUN'));
  assert.throws(() => store.getSnapshot(),/STORE_UNAVAILABLE/);
}));
test('all 34 public methods and private persistence backstop refuse after failed analysis before arguments or IO', t => isolated(async (store,file) => {
  await failAudit(t,store); const source = ts.createSourceFile('store.ts',fs.readFileSync('server/store.ts','utf8'),ts.ScriptTarget.Latest,true);
  const cls = source.statements.find(n => ts.isClassDeclaration(n) && n.name?.text==='NahaShieldStore') as ts.ClassDeclaration;
  const methods = cls.members.filter((m): m is ts.MethodDeclaration => ts.isMethodDeclaration(m) && !m.modifiers?.some(x => x.kind===ts.SyntaxKind.PrivateKeyword || x.kind===ts.SyntaxKind.ProtectedKeyword)); assert.equal(methods.length,34); // 31st: auditForExport (D6, guarded detached read); 32nd: resolveConsentConflict; 33rd: removeImportedRecords; GEO-01 consent methods included; 34th: verifyEvidenceOriginal (sealed-originals durability, guarded)
  const bytes = fs.readFileSync(file,'utf8'); const memory = JSON.stringify((store as any).state);
  for (const m of methods) await assert.rejects(async () => { await (store as any)[m.name.getText(source)](undefined); },/STORE_UNAVAILABLE/);
  assert.throws(() => (store as any).persistLocal(),/STORE_UNAVAILABLE/);
  assert.equal(fs.readFileSync(file,'utf8'),bytes); assert.equal(JSON.stringify((store as any).state),memory);
}));
test('published pending proposals from failed analysis cannot be approved on the affected instance', t => isolated(async store => {
  await failAudit(t,store); const state = (store as any).state; const p = state.agent_proposals.find((p: any) => p.run_id===state.agent_runs[0].run_id); assert(p);
  const evidence = state.evidence_items.length;
  await assert.rejects(store.reviewClaimAgentProposal({ ...actor,actor_name:'SYN Reviewer',claim_id:p.claim_id,proposal_id:p.proposal_id,decision:'approve',reviewer_note:'SYN original checked' }),/STORE_UNAVAILABLE/);
  assert.equal(state.evidence_items.length,evidence); assert.equal(p.status,'pending');
}));
test('input ownership rejection before publication stays available with unchanged state and disk', () => isolated(async (store,file) => {
  const params = input(store); (params.brief as any).shared = new SharedArrayBuffer(8); const before = JSON.stringify(store.getSnapshot()); const bytes=fs.readFileSync(file,'utf8');
  await assert.rejects(store.recordClaimAgentRun(params),/STORE_SHARED_MEMORY_NOT_SUPPORTED/);
  store.assertAvailable(); assert.equal(JSON.stringify(store.getSnapshot()),before); assert.equal(fs.readFileSync(file,'utf8'),bytes);
}));
test('proposal preparation failure before publication does not latch or alter state', () => isolated(async (store,file) => {
  const params = input(store); (params as any).proposals=null; const before=JSON.stringify(store.getSnapshot()); const bytes=fs.readFileSync(file,'utf8');
  await assert.rejects(store.recordClaimAgentRun(params),TypeError); store.assertAvailable();
  assert.equal(JSON.stringify(store.getSnapshot()),before); assert.equal(fs.readFileSync(file,'utf8'),bytes);
}));

test('query-shaped audit rejection after memory publication refuses further queries without a file fallback', () => isolated(async (store,file) => {
  const params=input(store); const bytes=fs.readFileSync(file,'utf8'); let queries=0; const fault=Error('SYN query outcome unknown');
  (store as any).pool={ query:async () => { queries++; throw fault; } }; // Scheduling double, NOT real PostgreSQL acceptance.
  await assert.rejects(store.recordClaimAgentRun(params),e => e===fault);
  assert.equal((store as any).state.agent_runs[0].claim_id,params.claim_id); assert.equal(queries,1);
  await assert.rejects(store.recordClaimAgentRun(params),/STORE_UNAVAILABLE/); await assert.rejects(store.pingStore(),/STORE_UNAVAILABLE/);
  assert.equal(queries,1); assert.equal(fs.readFileSync(file,'utf8'),bytes,'no invented PostgreSQL-to-file fallback or rollback');
}));
test('scope control: fresh instance can reload partial analysis without reviewed durable recovery authority', t => isolated(async (store,file) => {
  const params=await failAudit(t,store); const fresh=new NahaShieldStore('ws_'+'e9'.repeat(16)); (fresh as any).stateFile=file; await fresh.init();
  const snapshot=fresh.getSnapshot(); assert.equal(snapshot.agent_runs[0].claim_id,params.claim_id);
  assert(snapshot.agent_proposals.filter(p => p.run_id===snapshot.agent_runs[0].run_id).every(p => p.status==='pending'));
  assert(!snapshot.audit_log.some(a => a.action==='CLAIM_AGENT_ANALYSIS_RUN' && a.details?.run_id===snapshot.agent_runs[0].run_id));
  assert.throws(() => store.assertAvailable(),/STORE_UNAVAILABLE/);
  // No retry or approval: this demonstrates the missing durable recovery gate.
}));
test('views retained before failure stay detached and cannot clear the same-instance refusal', t => isolated(async (store,file) => {
  const before=store.getSnapshot(); const context=store.getClaimAgentContext(before.claims_preview[0].claim_id); await failAudit(t,store);
  const memory=JSON.stringify((store as any).state); const bytes=fs.readFileSync(file,'utf8'); before.agent_runs.length=0; context.proposals.length=0; context.claim.status='SYN caller edit';
  assert.equal(JSON.stringify((store as any).state),memory); assert.equal(fs.readFileSync(file,'utf8'),bytes); assert.throws(() => store.getClaimAgentContext(before.claims_preview[0].claim_id),/STORE_UNAVAILABLE/);
}));
test('exception preparing audit metadata after publication latches even before audit dispatch', () => isolated(async (store,file) => {
  const params=input(store); (params.brief as any).findings=null;
  await assert.rejects(store.recordClaimAgentRun(params),TypeError);
  assert.equal(JSON.parse(fs.readFileSync(file,'utf8')).agent_runs[0].claim_id,params.claim_id);
  assert.throws(() => store.getSnapshot(),/STORE_UNAVAILABLE/);
}));
