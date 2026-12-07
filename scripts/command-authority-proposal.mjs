// SHIP-01 OFFLINE DESIGN PROTOTYPE ONLY. No runtime imports, IO, DB, clock,
// signatures, user authentication, locks, authority service or side effects.
import {createHash} from 'node:crypto';
export const CONTRACT_VERSION='synthetic-command-authority-v1';
export const COMMANDS=Object.freeze({
 record_review_decision:{target:'review_decisions',money:false},
 activate_adverse_action:{target:'adverse_actions',money:false},
 clear_reconciliation:{target:'reconciliations',money:true},
 recognise_financial_value:{target:'financial_recognitions',money:true},
 approve_recovery_demand:{target:'recovery_demands',money:true},
 issue_recovery_demand:{target:'recovery_demands',money:true},
 review_report_artifact:{target:'report_artifacts',money:false},
 release_report_artifact:{target:'report_artifacts',money:false},
});
const need=(ok,code)=>{if(!ok)throw Error(code);};
const own=(v,k)=>Object.hasOwn(v,k);
function json(value,depth=0){
 need(depth<40,'INVALID_SERIALIZATION');
 if(value===null||typeof value==='string'||typeof value==='boolean')return value;
 if(typeof value==='number'){need(Number.isSafeInteger(value),'INVALID_SERIALIZATION');return value;}
 need(value&&typeof value==='object'&&Object.getOwnPropertySymbols(value).length===0,'INVALID_SERIALIZATION');
 if(Array.isArray(value)){
  need(Object.keys(value).length===value.length,'INVALID_SERIALIZATION');
  return Array.from({length:value.length},(_,i)=>{const d=Object.getOwnPropertyDescriptor(value,String(i));need(d&&own(d,'value'),'INVALID_SERIALIZATION');return json(d.value,depth+1);});
 }
 need([Object.prototype,null].includes(Object.getPrototypeOf(value)),'INVALID_SERIALIZATION');
 return Object.fromEntries(Object.keys(Object.getOwnPropertyDescriptors(value)).sort().map(k=>{
  const d=Object.getOwnPropertyDescriptor(value,k);need(d.enumerable&&own(d,'value'),'INVALID_SERIALIZATION');return[k,json(d.value,depth+1)];
 }));
}
const bytes=v=>JSON.stringify(json(v));
const hash=v=>createHash('sha256').update(bytes(v)).digest('hex');
const clone=v=>JSON.parse(bytes(v));
const text=v=>typeof v==='string'&&/^[A-Za-z0-9_.:-]{1,160}$/.test(v);
const sha=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const version=v=>Number.isSafeInteger(v)&&v>0;
const time=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const minor=v=>typeof v==='string'&&/^[1-9]\d{0,18}$/.test(v)&&BigInt(v)<=9223372036854775807n;
const scopeKeys=['insurer_id','claim_id','portfolio_id','purpose_ref','target_kind','target_id'];
function fields(value,keys){need(value&&typeof value==='object'&&!Array.isArray(value),'INVALID_SHAPE');need(Object.keys(value).sort().join('|')===[...keys].sort().join('|'),'INVALID_SHAPE');}
function scope(value){for(const k of scopeKeys)need(text(value[k]),'INVALID_SCOPE');}
function command(value){
 fields(value,['id','kind','actor_id',...scopeKeys,'expected_version','snapshot_sha256','approval_id','authority_revision','amount_minor','currency']);
 need(text(value.id)&&text(value.actor_id)&&text(value.approval_id),'INVALID_COMMAND');scope(value);
 need(own(COMMANDS,value.kind)&&COMMANDS[value.kind].target===value.target_kind,'UNSUPPORTED_COMMAND');
 need(version(value.expected_version)&&version(value.authority_revision)&&sha(value.snapshot_sha256),'INVALID_COMMAND');
 need(COMMANDS[value.kind].money?minor(value.amount_minor)&&/^[A-Z]{3}$/.test(value.currency):value.amount_minor===null&&value.currency===null,'INVALID_AMOUNT');
}
export function proposalCommandDigest(value){
 const c=clone(value);command(c);
 // The only exclusion breaks the command -> approval -> command cycle.
 const{approval_id:_,...intent}=c;void _;
 return hash({contract_version:CONTRACT_VERSION,command:intent});
}
export function proposalGrantDigest(value){return hash({contract_version:CONTRACT_VERSION,grant:value});}
function recordId(kind,id){return kind+':'+id;}
export function verifyProposalHistory(input,expectedHead){
 const history=clone(input);need(Array.isArray(history),'INVALID_HISTORY');let previous=null;const seen=new Set();
 for(let i=0;i<history.length;i++){
  const r=history[i];fields(r,['version','sequence','insurer_id','kind','id','payload','previous_sha256','sha256']);
  need(r.version===CONTRACT_VERSION&&r.sequence===i+1&&text(r.insurer_id)&&r.insurer_id===history[0].insurer_id&&['target_snapshot','authority_snapshot','approval','revocation'].includes(r.kind)&&text(r.id),'INVALID_HISTORY');
  need(!seen.has(recordId(r.kind,r.id)),'DUPLICATE_HISTORY_ID');seen.add(recordId(r.kind,r.id));
  const{sha256,...body}=r;need(r.previous_sha256===previous&&sha(sha256)&&hash(body)===sha256,'HISTORY_INTEGRITY');previous=sha256;
 }
 need(expectedHead===previous,'HISTORY_HEAD_MISMATCH');return history;
}
export function appendProposalRecord(input,{kind,id,insurer_id,payload}){
 const history=verifyProposalHistory(input,input.at(-1)?.sha256??null);
 need(['target_snapshot','authority_snapshot','approval','revocation'].includes(kind)&&text(id)&&text(insurer_id)&&(history.length===0||history[0].insurer_id===insurer_id),'INVALID_HISTORY');
 need(!history.some(r=>r.kind===kind&&r.id===id),'DUPLICATE_HISTORY_ID');
 const body={version:CONTRACT_VERSION,sequence:history.length+1,insurer_id,kind,id,payload:clone(payload),previous_sha256:history.at(-1)?.sha256??null};
 // Detached canonical bytes/objects, not an immutable DB or trusted anchor.
 return [...history,{...body,sha256:hash(body)}];
}
export function proposalSnapshot(value){
 const s=clone(value);fields(s,[...scopeKeys,'record_version','facts']);scope(s);need(version(s.record_version),'INVALID_SNAPSHOT');
 return{...s,snapshot_version:CONTRACT_VERSION,snapshot_sha256:hash({snapshot_version:CONTRACT_VERSION,...s})};
}
function checkedSnapshot(s){
 fields(s,[...scopeKeys,'record_version','facts','snapshot_version','snapshot_sha256']);
 const{snapshot_version,snapshot_sha256,...raw}=s;need(snapshot_version===CONTRACT_VERSION&&proposalSnapshot(raw).snapshot_sha256===snapshot_sha256,'SNAPSHOT_INTEGRITY');
}
function sameScope(a,b){return scopeKeys.every(k=>a[k]===b[k]);}

/** All inputs are acknowledged fictional stand-ins for a committing transaction's
 * trusted reads. A positive result is NEVER a runtime permission or DB proof. */
export function evaluateSyntheticCommit(input){
 const held=reason=>({status:'HELD',runtime_authorised:false,reason,receipt_proposal:null});
 try{
  const f=clone(input);
  fields(f,['synthetic','not_customer_data','not_actual_authority','phase','now','authenticated_actor_id','authority_revision','command','current_target','history','expected_history_head','issuer','subjects','grants']);
  need(f.synthetic===true&&f.not_customer_data===true&&f.not_actual_authority===true,'SYNTHETIC_ACK_REQUIRED');
  need(f.phase==='commit','COMMIT_VIEW_REQUIRED');need(time(f.now),'INVALID_CLOCK');
  const c=f.command;command(c);need(f.authenticated_actor_id===c.actor_id,'ACTOR_MISMATCH');
  need(version(f.authority_revision)&&c.authority_revision===f.authority_revision,'AUTHORITY_REVISION_CHANGED');
  const history=verifyProposalHistory(f.history,f.expected_history_head);
  need(history.every(r=>r.insurer_id===c.insurer_id),'HISTORY_SCOPE');
  const aRecord=history.find(r=>r.kind==='approval'&&r.id===c.approval_id);need(aRecord,'APPROVAL_MISSING');
  const a=aRecord.payload;
  fields(a,['command_sha256','maker_id','checker_id','created_at','expires_at','decision','actor_grant_id','checker_grant_id','actor_grant_sha256','checker_grant_sha256','snapshot_record_id','authority_record_id','approved_command']);
  need(a.command_sha256===proposalCommandDigest(c)&&proposalCommandDigest(a.approved_command)===a.command_sha256&&bytes(a.approved_command)===bytes(c),'COMMAND_BINDING_MISMATCH');
  need(a.decision==='approve','APPROVAL_NOT_POSITIVE');need(a.maker_id===c.actor_id&&text(a.checker_id)&&a.checker_id!==a.maker_id,'MAKER_CHECKER');
  need(time(a.created_at)&&time(a.expires_at)&&a.created_at<a.expires_at&&a.created_at<=f.now&&f.now<a.expires_at,'APPROVAL_TIME');
  const revoked=(kind,id)=>history.some(r=>r.kind==='revocation'&&r.payload.kind===kind&&r.payload.id===id&&r.payload.effective_at<=f.now);
  // Validate every revocation rather than treating malformed metadata as absent.
  for(const r of history.filter(r=>r.kind==='revocation')){
   fields(r.payload,['kind','id','effective_at','reason_ref']);need(['approval','grant','issuer'].includes(r.payload.kind)&&text(r.payload.id)&&text(r.payload.reason_ref)&&time(r.payload.effective_at),'INVALID_REVOCATION');
  }
  need(!revoked('approval',c.approval_id),'APPROVAL_REVOKED');
  const snapshots=history.filter(r=>r.kind==='target_snapshot');const versions=new Set();for(const r of snapshots){checkedSnapshot(r.payload);need(r.payload.insurer_id===r.insurer_id,'HISTORY_SCOPE');const key=bytes([r.payload.insurer_id,r.payload.target_kind,r.payload.target_id,r.payload.record_version]);need(!versions.has(key),'SNAPSHOT_VERSION_REUSED');versions.add(key);}
  const snapshot=history.find(r=>r.kind==='target_snapshot'&&r.id===a.snapshot_record_id);need(snapshot,'SNAPSHOT_MISSING');
  const s=snapshot.payload;need(sameScope(s,c)&&s.record_version===c.expected_version&&s.snapshot_sha256===c.snapshot_sha256,'APPROVED_SNAPSHOT_MISMATCH');
  const current=f.current_target;fields(current,[...scopeKeys,'record_version','snapshot_sha256']);scope(current);
  need(sameScope(current,c)&&current.record_version===c.expected_version&&current.snapshot_sha256===c.snapshot_sha256,'CURRENT_TARGET_CHANGED');
  const archived=history.find(r=>r.kind==='authority_snapshot'&&r.id===a.authority_record_id);need(archived,'AUTHORITY_SNAPSHOT_MISSING');const approvedAuthority=archived.payload;fields(approvedAuthority,['authority_revision','issuer','subjects','grants']);
  need(approvedAuthority.authority_revision===c.authority_revision&&Array.isArray(approvedAuthority.subjects)&&Array.isArray(approvedAuthority.grants),'INVALID_AUTHORITY_VIEW');
  need(Array.isArray(f.subjects)&&Array.isArray(f.grants),'INVALID_AUTHORITY_VIEW');
  const issuer=f.issuer;fields(issuer,['id','insurer_id','active']);need(text(issuer.id)&&issuer.insurer_id===c.insurer_id&&issuer.active===true&&!revoked('issuer',issuer.id),'ISSUER_UNAVAILABLE');
  need(bytes(approvedAuthority.issuer)===bytes(issuer),'ARCHIVED_AUTHORITY_MISMATCH');
  for(const[subject,id,digest,effect]of[[c.actor_id,a.actor_grant_id,a.actor_grant_sha256,'execute'],[a.checker_id,a.checker_grant_id,a.checker_grant_sha256,'approve']]){
   const users=f.subjects.filter(u=>u.id===subject&&u.insurer_id===c.insurer_id);need(users.length===1&&users[0].active===true&&users[0].mfa===true,'SUBJECT_UNAVAILABLE');fields(users[0],['id','insurer_id','active','mfa']);
   const approvedUsers=approvedAuthority.subjects.filter(u=>u.id===subject&&u.insurer_id===c.insurer_id);need(approvedUsers.length===1&&bytes(approvedUsers[0])===bytes(users[0]),'ARCHIVED_AUTHORITY_MISMATCH');
   const grants=f.grants.filter(g=>g.id===id);need(grants.length===1,'GRANT_MISSING_OR_AMBIGUOUS');const g=grants[0];
   fields(g,['id','subject_id','issuer_id',...scopeKeys,'command_kind','effect','record_version','not_before','expires_at','max_amount_minor','currency']);scope(g);
   need(text(g.id)&&g.subject_id===subject&&g.issuer_id===issuer.id&&g.command_kind===c.kind&&g.effect===effect&&sameScope(g,c)&&version(g.record_version),'GRANT_SCOPE');
   need(sha(digest)&&proposalGrantDigest(g)===digest,'GRANT_CHANGED');
   const approvedGrants=approvedAuthority.grants.filter(v=>v.id===id);need(approvedGrants.length===1&&proposalGrantDigest(approvedGrants[0])===digest,'ARCHIVED_AUTHORITY_MISMATCH');
   need(time(g.not_before)&&time(g.expires_at)&&g.not_before<g.expires_at&&g.not_before<=a.created_at&&a.created_at<g.expires_at&&g.not_before<=f.now&&f.now<g.expires_at,'GRANT_TIME');
   need(!revoked('grant',g.id),'GRANT_REVOKED');
   need(COMMANDS[c.kind].money?minor(g.max_amount_minor)&&g.currency===c.currency&&BigInt(c.amount_minor)<=BigInt(g.max_amount_minor):g.max_amount_minor===null&&g.currency===null,'GRANT_AMOUNT');
  }
  return{status:'PROPOSAL_SCENARIO_CONSISTENT',runtime_authorised:false,reason:null,receipt_proposal:{version:CONTRACT_VERSION,command_id:c.id,command_sha256:proposalCommandDigest(c),approval_record_sha256:aRecord.sha256,snapshot_record_sha256:snapshot.sha256,observed_history_head:f.expected_history_head,authority_revision:f.authority_revision,evaluated_at:f.now}};
 }catch(error){
  const known=new Set(['INVALID_SERIALIZATION','INVALID_SHAPE','INVALID_SCOPE','INVALID_COMMAND','UNSUPPORTED_COMMAND','INVALID_AMOUNT','INVALID_HISTORY','DUPLICATE_HISTORY_ID','HISTORY_INTEGRITY','HISTORY_HEAD_MISMATCH','HISTORY_SCOPE','SNAPSHOT_VERSION_REUSED','INVALID_SNAPSHOT','SNAPSHOT_INTEGRITY','SYNTHETIC_ACK_REQUIRED','COMMIT_VIEW_REQUIRED','INVALID_CLOCK','ACTOR_MISMATCH','AUTHORITY_REVISION_CHANGED','APPROVAL_MISSING','COMMAND_BINDING_MISMATCH','APPROVAL_NOT_POSITIVE','MAKER_CHECKER','APPROVAL_TIME','INVALID_REVOCATION','APPROVAL_REVOKED','SNAPSHOT_MISSING','APPROVED_SNAPSHOT_MISMATCH','CURRENT_TARGET_CHANGED','INVALID_AUTHORITY_VIEW','AUTHORITY_SNAPSHOT_MISSING','ARCHIVED_AUTHORITY_MISMATCH','ISSUER_UNAVAILABLE','SUBJECT_UNAVAILABLE','GRANT_MISSING_OR_AMBIGUOUS','GRANT_SCOPE','GRANT_CHANGED','GRANT_TIME','GRANT_REVOKED','GRANT_AMOUNT']);
  return held(error instanceof Error&&known.has(error.message)?error.message:'MALFORMED_PROPOSAL');
 }
}
