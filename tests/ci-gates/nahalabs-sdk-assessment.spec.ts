import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {assessPinnedSdk} from '../../scripts/assess-nahalabs-sdk.mjs';
const read=(name:string)=>JSON.parse(fs.readFileSync('docs/delivery/'+name,'utf8'));
const hash=(text:string)=>createHash('sha256').update(text).digest('hex');
const pin=()=>read('nahalabs-sdk-source-pin.json');
const assessment=()=>read('nahalabs-sdk-assessment.json');

test('real SDK revision and upstream tests are pinned, public visibility is not FOSS or runtime approval',()=>{
 const p=pin(),a=assessment();assert.equal(p.commit,'384b713e40c06a4590871c43e2073f3ca06bb73e');assert.equal(a.source_commit,p.commit);assert.match(p.archive_sha256,/^[a-f0-9]{64}$/);
 assert.equal(p.package,'@nahalabs/intelligence');assert.equal(p.package_license,'UNLICENSED');assert.equal(p.standalone_license_file_present,false);
 for(const file of ['package.json','package-lock.json','src/index.ts','src/providers/router.ts','src/runtime.ts','src/config/products.ts','src/governance/audit.ts','src/governance/permissions.ts','src/queue/offlineQueue.ts','src/providers/local.ts'])assert.match(p.source_sha256[file],/^[a-f0-9]{64}$/,file);
 assert.deepEqual(a.sdk_native_tests,{tests:20,pass:20,fail:0,skipped:0,real_models_or_network:false});
 assert.equal(a.status,'BLOCKED');assert.equal(a.runtime_activation_authorised,false);assert.equal(a.live_model_executed,false);assert.equal(a.real_claim_effects,0);assert.equal(a.network_requests,0);
});
test('all12 observed integration controls are explicit:2pass,10blocked, none promoted to approval',()=>{
 const a=assessment(),rows=a.controls;assert.equal(rows.length,12);assert.equal(new Set(rows.map((r:any)=>r.id)).size,12);assert.equal(rows.filter((r:any)=>r.status==='PASS').length,2);assert.equal(rows.filter((r:any)=>r.status==='BLOCKED').length,10);
 const ids=['FOSS_LICENSE','CLAIMTRACE_ACTIVATION','SENSITIVE_LOCAL_ROUTING','NO_SENSITIVE_CLOUD_FAILOVER','CLAIM_RESULT_APPROVAL','DURABLE_APPROVAL_AUDIT_BARRIER','EXACT_RESULT_REVIEW_BINDING','CORRUPT_QUEUE_HOLD','QUEUE_CONCURRENT_LEASE','AMBIGUOUS_CAPTURE_RECONCILIATION','ENCRYPTED_CAPTURE_STORAGE','LOCAL_RUNTIME_READINESS_AND_ABORT'];assert.deepEqual(rows.map((r:any)=>r.id),ids);
});
test('sensitive routing probes report no cloud completion or availability check, including local outage',()=>{
 const a=assessment(),routes=a.controls.find((r:any)=>r.id==='SENSITIVE_LOCAL_ROUTING').observation.routes;assert.deepEqual(routes.map((r:any)=>r.dataClass),['internal','personal','special','evidence']);for(const r of routes){assert.equal(r.local,true);assert.equal(r.cloud_calls,0);assert.equal(r.cloud_checks,0);}
 const out=a.controls.find((r:any)=>r.id==='NO_SENSITIVE_CLOUD_FAILOVER').observation;assert.equal(out.unavailable_code,'LOCAL_REQUIRED');assert.equal(out.cloud_calls,0);assert.equal(out.cloud_checks,0);
});
test('evidence preserves unsafe observed behaviours rather than testing an invented hardened SDK',()=>{
 const rows=assessment().controls,obs=(id:string)=>rows.find((r:any)=>r.id===id).observation;
 assert.equal(obs('CLAIMTRACE_ACTIVATION').built_in_claimtrace_frozen,true);assert.equal(obs('CLAIMTRACE_ACTIVATION').bypass_used,false);
 assert.equal(obs('CLAIM_RESULT_APPROVAL').approval_calls,0);assert.equal(obs('DURABLE_APPROVAL_AUDIT_BARRIER').synthetic_effects_before_audit_ack,1);assert.equal(obs('DURABLE_APPROVAL_AUDIT_BARRIER').sdk_chain_verifies,true);
 assert.equal(obs('EXACT_RESULT_REVIEW_BINDING').summary_contains_result_digest_value,false);assert.equal(obs('EXACT_RESULT_REVIEW_BINDING').denial_blocks_tool,true);
 assert.equal(obs('CORRUPT_QUEUE_HOLD').original_bytes_preserved,false);assert.equal(obs('QUEUE_CONCURRENT_LEASE').synthetic_handler_invocations_for_one_task,2);assert.equal(obs('AMBIGUOUS_CAPTURE_RECONCILIATION').synthetic_effects_after_restart,2);assert.equal(obs('ENCRYPTED_CAPTURE_STORAGE').default_store_retains_plaintext_payload,true);assert.equal(obs('LOCAL_RUNTIME_READINESS_AND_ABORT').already_aborted_completion_invocations,1);
});
async function fixture(fn:(root:string)=>Promise<void>){fs.mkdirSync('.cache',{recursive:true});const root=fs.mkdtempSync(path.resolve('.cache/sdk-assessment-guard-'));try{await fn(root);}finally{fs.rmSync(root,{recursive:true,force:true});}}
test('changed pinned source is refused before compilation or importing executable code',()=>fixture(async root=>{
 fs.mkdirSync(path.join(root,'src'));fs.writeFileSync(path.join(root,'src/index.ts'),"throw Error('must not import this changed source');");
 await assert.rejects(()=>assessPinnedSdk(root,{source_sha256:{'src/index.ts':hash('different reviewed code')}}),/differs from reviewed pin/);
}));
test('source-path traversal and absolute pin paths are refused',()=>fixture(async root=>{
 for(const relative of ['../synthetic.ts',path.resolve(root,'synthetic.ts')])await assert.rejects(()=>assessPinnedSdk(root,{source_sha256:{[relative]:'a'.repeat(64)}}),/Invalid pinned source path/);
}));
test('symlinked source outside reviewed tree cannot be compiled or imported',()=>fixture(async root=>{
 fs.mkdirSync(path.join(root,'sdk'));fs.writeFileSync(path.join(root,'outside.ts'),'export const synthetic=true;');fs.symlinkSync(path.join(root,'outside.ts'),path.join(root,'sdk/index.ts'));
 await assert.rejects(()=>assessPinnedSdk(path.join(root,'sdk'),{source_sha256:{'index.ts':hash('export const synthetic=true;')}}),/differs from reviewed pin/);
}));
test('SDK source outside supplied workspace is refused before reading source files',()=>fixture(async root=>{
 fs.mkdirSync(path.join(root,'workspace'));fs.mkdirSync(path.join(root,'elsewhere'));await assert.rejects(()=>assessPinnedSdk(path.join(root,'elsewhere'),{source_sha256:{}},path.join(root,'workspace')),/inside the workspace/);
}));
test('current access note supersedes source-paste request, separates real probes from ordinary CI fixture checks',()=>{
 const doc=fs.readFileSync('docs/delivery/NAHALABS-SDK-ASSESSMENT.md','utf8'),plan=fs.readFileSync('docs/delivery/NAHALABS-OFFLINE-AI-MIGRATION.md','utf8');
 assert(doc.includes('no further source paste is needed'));assert(plan.includes('Access restored; SDK source reviewed'));for(const term of ['UNLICENSED','PRODUCT_FROZEN','idempotency','deterministic','20 actual upstream SDK tests PASS','does **not** silently'])assert(doc.includes(term),term);
});
