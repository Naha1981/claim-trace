// Synthetic design counterexamples only. No real identities, grants or signatures.
import test from'node:test';import assert from'node:assert/strict';
import{CONTRACT_VERSION,COMMANDS,proposalCommandDigest,proposalGrantDigest,proposalSnapshot,appendProposalRecord,verifyProposalHistory,evaluateSyntheticCommit}from'../../scripts/command-authority-proposal.mjs';
function fixture(options:any={}):any{
 const kind=options.kind??'recognise_financial_value';const spec=COMMANDS[kind as keyof typeof COMMANDS];const scope={insurer_id:'SYN-insurer-A',claim_id:'SYN-claim-A',portfolio_id:'SYN-portfolio-A',purpose_ref:'SYN-purpose-A',target_kind:spec.target,target_id:'SYN-target-A'};
 const snapshot=proposalSnapshot({...scope,record_version:2,facts:{evidence_sha256:'a'.repeat(64),source_revision:3,amount_minor:'10000',contradiction_refs:['SYN-contradiction-A']}});
 const command={id:'SYN-command-A',kind,actor_id:'SYN-maker',...scope,expected_version:2,snapshot_sha256:snapshot.snapshot_sha256,approval_id:'SYN-approval-A',authority_revision:7,amount_minor:spec.money?(options.amount_minor??'10000'):null,currency:spec.money?'ZAR':null};
 const grants=['execute','approve'].map((effect,i)=>({id:'SYN-grant-'+i,subject_id:i?'SYN-checker':'SYN-maker',issuer_id:'SYN-issuer',...scope,command_kind:kind,effect,record_version:1,not_before:'2026-11-01T00:00:00.000Z',expires_at:'2026-12-01T00:00:00.000Z',max_amount_minor:spec.money?(options.max_amount_minor??'20000'):null,currency:spec.money?'ZAR':null}));
 options.grants?.(grants);
 const approval={command_sha256:proposalCommandDigest(command),maker_id:'SYN-maker',checker_id:'SYN-checker',created_at:'2026-11-02T00:00:00.000Z',expires_at:'2026-11-30T00:00:00.000Z',decision:'approve',actor_grant_id:grants[0].id,checker_grant_id:grants[1].id,actor_grant_sha256:proposalGrantDigest(grants[0]),checker_grant_sha256:proposalGrantDigest(grants[1]),snapshot_record_id:'SYN-snapshot-A',authority_record_id:'SYN-authority-A',approved_command:structuredClone(command)};
 const issuer={id:'SYN-issuer',insurer_id:scope.insurer_id,active:true};const subjects=[{id:'SYN-maker',insurer_id:scope.insurer_id,active:true,mfa:true},{id:'SYN-checker',insurer_id:scope.insurer_id,active:true,mfa:true}];
 options.approval?.(approval);
 let history=appendProposalRecord([],{insurer_id:scope.insurer_id,kind:'target_snapshot',id:'SYN-snapshot-A',payload:snapshot});history=appendProposalRecord(history,{insurer_id:scope.insurer_id,kind:'authority_snapshot',id:'SYN-authority-A',payload:{authority_revision:7,issuer,subjects,grants}});history=appendProposalRecord(history,{insurer_id:scope.insurer_id,kind:'approval',id:command.approval_id,payload:approval});
 return{synthetic:true,not_customer_data:true,not_actual_authority:true,phase:'commit',now:'2026-11-29T12:00:00.000Z',authenticated_actor_id:'SYN-maker',authority_revision:7,command,current_target:{...scope,record_version:2,snapshot_sha256:snapshot.snapshot_sha256},history,expected_history_head:history.at(-1)!.sha256,issuer,subjects,grants};
}
const held=(f:any,reason?:string)=>{const before=JSON.stringify(f);const r=evaluateSyntheticCommit(f);assert.equal(r.status,'HELD');assert.equal(r.runtime_authorised,false);assert.equal(r.receipt_proposal,null);if(reason)assert.equal(r.reason,reason);assert.equal(JSON.stringify(f),before);};
function revoke(f:any,kind:string,id:string,effective_at=f.now){f.history=appendProposalRecord(f.history,{insurer_id:f.command.insurer_id,kind:'revocation',id:'SYN-revocation-'+f.history.length,payload:{kind,id,effective_at,reason_ref:'SYN-policy-change'}});f.expected_history_head=f.history.at(-1).sha256;}
for(const kind of Object.keys(COMMANDS))test(`explicit command ${kind} has a scoped positive scenario but never grants runtime authority`,()=>{
 const f=fixture({kind});const before=JSON.stringify(f);const r=evaluateSyntheticCommit(f);assert.equal(r.status,'PROPOSAL_SCENARIO_CONSISTENT');assert.equal(r.runtime_authorised,false);assert.equal(r.receipt_proposal?.command_sha256,proposalCommandDigest(f.command));assert.equal(r.receipt_proposal?.observed_history_head,f.expected_history_head);assert.equal(JSON.stringify(f),before);
});
test('synthetic acknowledgments, commit-phase view and explicit authenticated actor are mandatory',()=>{
 for(const flag of['synthetic','not_customer_data','not_actual_authority']){const f=fixture();f[flag]=false;held(f,'SYNTHETIC_ACK_REQUIRED');}const pre=fixture();pre.phase='preflight';held(pre,'COMMIT_VIEW_REQUIRED');const actor=fixture();actor.authenticated_actor_id='SYN-body-maker';held(actor,'ACTOR_MISMATCH');
});
test('internal report review approval cannot be used for report release, even on the same artifact bytes',()=>{
 const f=fixture({kind:'review_report_artifact'});f.command.kind='release_report_artifact';held(f,'COMMAND_BINDING_MISMATCH');
 const demand=fixture({kind:'approve_recovery_demand'});demand.command.kind='issue_recovery_demand';held(demand,'COMMAND_BINDING_MISMATCH');
});
for(const[key,value]of Object.entries({id:'SYN-new-command',claim_id:'SYN-new-claim',portfolio_id:'SYN-new-portfolio',purpose_ref:'SYN-new-purpose',target_id:'SYN-new-target',expected_version:3,amount_minor:'10001',currency:'USD',actor_id:'SYN-other-maker'}))test(`approval cannot float across changed command ${key}`,()=>{
 const f=fixture();(f.command as any)[key]=value;if(key==='actor_id')f.authenticated_actor_id=String(value);held(f,'COMMAND_BINDING_MISMATCH');
});
test('approval insurer, target kind and command registry are fail closed',()=>{
 const f=fixture();f.command.insurer_id='SYN-other-insurer';held(f,'HISTORY_SCOPE');const k=fixture();k.command.target_kind='users';held(k,'UNSUPPORTED_COMMAND');for(const kind of['send_payment','constructor','__proto__']){const g=fixture();g.command.kind=kind;held(g,'UNSUPPORTED_COMMAND');}
});
test('changed policy revision, mutable target version or current snapshot blocks a new commit',()=>{
 const policy=fixture();policy.authority_revision++;held(policy,'AUTHORITY_REVISION_CHANGED');const target=fixture();target.current_target.record_version++;held(target,'CURRENT_TARGET_CHANGED');const digest=fixture();digest.current_target.snapshot_sha256='f'.repeat(64);held(digest,'CURRENT_TARGET_CHANGED');
});
test('maker checker identity must be distinct and a rejection is never a positive approval',()=>{
 held(fixture({approval:(a:any)=>{a.checker_id=a.maker_id;}}),'MAKER_CHECKER');held(fixture({approval:(a:any)=>{a.decision='reject';}}),'APPROVAL_NOT_POSITIVE');
});
test('approval time uses the supplied commit observation with inclusive creation and exclusive expiry',()=>{
 const first=fixture();first.now='2026-11-02T00:00:00.000Z';assert.equal(evaluateSyntheticCommit(first).status,'PROPOSAL_SCENARIO_CONSISTENT');const expiry=fixture();expiry.now='2026-11-30T00:00:00.000Z';held(expiry,'APPROVAL_TIME');const before=fixture();before.now='2026-11-01T23:59:59.999Z';held(before,'APPROVAL_TIME');for(const now of['2026-02-30T00:00:00.000Z','2026-11-29','2026-11-29T12:00:00+00:00']){const f=fixture();f.now=now;held(f,'INVALID_CLOCK');}
});
for(const kind of['approval','grant','issuer'])test(`${kind} revocation effective at commit invalidates a previously consistent scenario`,()=>{
 const f=fixture();assert.equal(evaluateSyntheticCommit(f).status,'PROPOSAL_SCENARIO_CONSISTENT');revoke(f,kind,kind==='approval'?f.command.approval_id:kind==='grant'?f.grants[1].id:f.issuer.id);held(f,kind==='approval'?'APPROVAL_REVOKED':kind==='grant'?'GRANT_REVOKED':'ISSUER_UNAVAILABLE');
});
test('future revocation is retained and takes effect exactly at its recorded boundary',()=>{
 const f=fixture();revoke(f,'grant',f.grants[0].id,'2026-11-29T12:00:00.001Z');assert.equal(evaluateSyntheticCommit(f).status,'PROPOSAL_SCENARIO_CONSISTENT');f.now='2026-11-29T12:00:00.001Z';held(f,'GRANT_REVOKED');
});
for(const field of['claim_id','portfolio_id','purpose_ref','target_id','subject_id','issuer_id','command_kind','effect'])test(`a freshly bound but wrong ${field} grant is insufficient`,()=>{
 held(fixture({grants:(g:any[])=>{g[1][field]='SYN-wrong-scope';}}),'GRANT_SCOPE');
});
test('grant edits after approval invalidate its exact grant binding rather than silently upgrading authority',()=>{
 const f=fixture();f.grants[1].record_version++;held(f,'GRANT_CHANGED');const amount=fixture();amount.grants[0].max_amount_minor='99999';held(amount,'GRANT_CHANGED');
});
test('actor and checker both need enabled MFA subjects, distinct exact grants and an active pinned issuer',()=>{
 for(const i of[0,1])for(const field of['active','mfa']){const f=fixture();f.subjects[i][field]=false;held(f,'SUBJECT_UNAVAILABLE');}
 const duplicate=fixture();duplicate.grants.push({...duplicate.grants[0]});held(duplicate,'GRANT_MISSING_OR_AMBIGUOUS');const issuer=fixture();issuer.issuer.active=false;held(issuer,'ISSUER_UNAVAILABLE');const cross=fixture();cross.subjects[1].insurer_id='SYN-other-insurer';held(cross,'SUBJECT_UNAVAILABLE');
});
test('both grants must cover approval and commit time; an expired or not-yet-valid grant cannot authorise commit',()=>{
 held(fixture({grants:(g:any[])=>{g[1].expires_at='2026-11-29T12:00:00.000Z';}}),'GRANT_TIME');held(fixture({grants:(g:any[])=>{g[0].not_before='2026-11-03T00:00:00.000Z';}}),'GRANT_TIME');
});
test('exact BIGINT money limits and currency apply to each grant without coercion or FX',()=>{
 for(const i of[0,1])held(fixture({grants:(g:any[])=>{g[i].max_amount_minor='9999';}}),'GRANT_AMOUNT');held(fixture({grants:(g:any[])=>{g[1].currency='USD';}}),'GRANT_AMOUNT');for(const amount of['1e4','0','-1','0.5','9223372036854775808']){const f=fixture();f.command.amount_minor=amount;held(f,'INVALID_AMOUNT');}
});
test('history bytes remain verifiable after mutable projections change; old approval is not rewritten or reusable',()=>{
 const f=fixture();const original=JSON.stringify(f.history);f.current_target.record_version++;f.current_target.snapshot_sha256='b'.repeat(64);held(f,'CURRENT_TARGET_CHANGED');assert.equal(JSON.stringify(f.history),original);assert.deepEqual(verifyProposalHistory(f.history,f.expected_history_head),f.history);
});
test('history cannot overwrite an existing record or accept tamper, reorder, deletion or a reanchored rewrite',()=>{
 const f=fixture();assert.throws(()=>appendProposalRecord(f.history,{insurer_id:f.command.insurer_id,kind:'approval',id:f.command.approval_id,payload:{}}),/DUPLICATE_HISTORY_ID/);
 for(const mutate of[(h:any[])=>{h[0].payload.facts.amount_minor='1';},(h:any[])=>h.reverse(),(h:any[])=>h.pop()]){const g=fixture();mutate(g.history);held(g);}
 const {snapshot_version:_,snapshot_sha256:__,...raw}=structuredClone(f.history[0].payload);void _;void __;raw.facts.amount_minor='1';
 let replacement=appendProposalRecord([],{insurer_id:f.command.insurer_id,kind:'target_snapshot',id:'SYN-snapshot-A',payload:proposalSnapshot(raw)});replacement=appendProposalRecord(replacement,{insurer_id:f.command.insurer_id,kind:'approval',id:f.command.approval_id,payload:f.history.find((r:any)=>r.kind==='approval').payload});f.history=replacement;held(f,'HISTORY_HEAD_MISMATCH');
});
test('changed approval or snapshot record serializer versions are refused, not regenerated',()=>{
 const f=fixture();f.history[0].version='synthetic-command-authority-v2';held(f,'INVALID_HISTORY');assert.equal(CONTRACT_VERSION,'synthetic-command-authority-v1');
});
test('serialization is order stable, preserves exact snapshot facts and rejects non-JSON ambiguity',()=>{
 const f=fixture();const reverse=Object.fromEntries(Object.entries(f.command).reverse());assert.equal(proposalCommandDigest(reverse),proposalCommandDigest(f.command));for(const value of[undefined,NaN,Infinity,1.5,new Date(),{get surprise(){throw Error('SYN-private');}}]){assert.throws(()=>proposalSnapshot({...f.current_target,facts:value}));}
 const malformed:any=fixture();malformed.history[0].payload.facts.secret=()=>{};held(malformed,'INVALID_SERIALIZATION');
});

test('monetary limits stay exact beyond JavaScript safe integers through signed BIGINT maximum',()=>{
 for(const amount of['9007199254740993','9223372036854775807'])assert.equal(evaluateSyntheticCommit(fixture({amount_minor:amount,max_amount_minor:amount})).status,'PROPOSAL_SCENARIO_CONSISTENT');
 held(fixture({amount_minor:'9007199254740994',max_amount_minor:'9007199254740993'}),'GRANT_AMOUNT');
});
test('one object/version cannot be assigned different immutable snapshot bytes or a new scope alias',()=>{
 const f=fixture();const{snapshot_version:_,snapshot_sha256:__,...raw}=structuredClone(f.history[0].payload);void _;void __;raw.purpose_ref='SYN-other-purpose';raw.facts.amount_minor='1';f.history=appendProposalRecord(f.history,{insurer_id:f.command.insurer_id,kind:'target_snapshot',id:'SYN-second-snapshot',payload:proposalSnapshot(raw)});f.expected_history_head=f.history.at(-1)!.sha256;held(f,'SNAPSHOT_VERSION_REUSED');
});
test('missing history approval or immutable target record never becomes default permission',()=>{
 const f=fixture();f.command.approval_id='SYN-absent';held(f,'APPROVAL_MISSING');const g=fixture({approval:(a:any)=>{a.snapshot_record_id='SYN-absent';}});held(g,'SNAPSHOT_MISSING');
});
test('cross-insurer append, unknown payload fields and malformed future revocation fail closed',()=>{
 const f=fixture();assert.throws(()=>appendProposalRecord(f.history,{insurer_id:'SYN-insurer-B',kind:'approval',id:'SYN-other',payload:{}}),/INVALID_HISTORY/);const g:any=fixture();g.caller_says_authorised=true;held(g,'INVALID_SHAPE');const h=fixture();revoke(h,'unknown',h.command.approval_id,'2026-12-01T00:00:00.000Z');held(h,'INVALID_REVOCATION');
});
test('historical authority and command bytes remain reconstructible after current grants change',()=>{
 const f=fixture();const old=JSON.stringify(f.history);f.grants[1].record_version++;held(f,'GRANT_CHANGED');const history=verifyProposalHistory(f.history,f.expected_history_head);const authority=history.find((r:any)=>r.kind==='authority_snapshot')!.payload;const approval=history.find((r:any)=>r.kind==='approval')!.payload;assert.equal(authority.grants[1].record_version,1);assert.equal(approval.approved_command.expected_version,2);assert.equal(approval.approved_command.amount_minor,'10000');assert.equal(JSON.stringify(f.history),old);
});
test('a missing archived authority view is not reconstructed from mutable current grants',()=>{
 held(fixture({approval:(a:any)=>{a.authority_record_id='SYN-missing-authority';}}),'AUTHORITY_SNAPSHOT_MISSING');
});
test('an internally inconsistent newly authored archive cannot substitute different grant bytes',()=>{
 const f=fixture();let history:any[]=[];for(const r of f.history){const payload=structuredClone(r.payload);if(r.kind==='authority_snapshot')payload.grants[1].max_amount_minor='99999';history=appendProposalRecord(history,{insurer_id:r.insurer_id,kind:r.kind,id:r.id,payload});}f.history=history;f.expected_history_head=history.at(-1).sha256;held(f,'ARCHIVED_AUTHORITY_MISMATCH');
});
