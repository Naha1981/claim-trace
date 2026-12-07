// SHIP-01 OFFLINE DESIGN ONLY. Caller-supplied fictional authority/signature
// receipts are NOT trusted identity, approval, lawful disclosure or release.
import {createHash} from 'node:crypto';
import {replaySyntheticFinancialLifecycle} from './financial-lifecycle-proposal.mjs';
export const REPORT_CONTRACT_VERSION = 'synthetic-report-release-v1';
// Specification-owned catalogue, never supplied/reduced by a report caller.
export const REPORT_FEATURES = Object.freeze(['dashboard-ledger','historical-upload','file-adapters','document-intelligence','docling','voice','whisper','claim-payment-events','evidence-vault','rbac-mfa','tenant-workspaces','portfolio-access','popia','sim-rica','maps','d3-graph','fabric-evidence','entity-resolution','fake-media','video-summary','claims-agents','workforce-alias','browser-computer','portal-fetch-fill','tools-connectors','n8n','recovery','finance','manager','logs-analytics','backups','deployment-release','checks-labs','worked-cases']);
export const REPORT_CONTROL_DOMAINS = Object.freeze(['purpose_lawful_basis','collection_notice','minimisation','special_personal_information','children_information','data_subject_rights','automated_decision_human_review','operator_contracts','cross_border_transfer','access_security_incidents','retention_legal_hold','provenance_licences','disclosure_privilege','financial_reconciliation','method_validation','fairness_complaints','data_quality_lineage','operational_resilience','regulatory_reporting']);
const BASE_ROLES = ['claims_owner','investigation','evidence_custodian','finance','compliance','information_officer_privacy','security','records_retention'];
export const REPORT_CONTEXT_ROLES = Object.freeze({underwriting:'underwriting',recovery:'recoveries',reinsurance:'reinsurance',complaint_or_appeal:'complaints_appeals',expert_method:'expert',translation:'translator',external_operator:'third_party_risk',privileged_material:'legal_counsel',model_assisted:'model_risk',pricing_or_reserving:'actuarial',cross_border:'information_officer_privacy',special_information:'information_officer_privacy',children_information:'information_officer_privacy'});
const need = (ok, code) => { if (!ok) throw Error(code); };
const own = (v,k) => Object.hasOwn(v,k);
const id = v => typeof v === 'string' && /^[A-Za-z0-9_.:-]{1,160}$/.test(v);
const sha = v => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
const text = v => typeof v === 'string' && v.trim().length > 0;
const time = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString() === v;
const version = v => Number.isSafeInteger(v) && v > 0;
function canonical(v,depth=0) {
 need(depth<45,'INVALID_SERIALIZATION');
 if (v===null || typeof v==='boolean') return v;
 if (typeof v==='string') { need(v.isWellFormed(),'INVALID_SERIALIZATION'); return v; }
 if (typeof v==='number') { need(Number.isSafeInteger(v) && !Object.is(v,-0),'INVALID_SERIALIZATION'); return v; }
 need(v && typeof v==='object' && Object.getOwnPropertySymbols(v).length===0,'INVALID_SERIALIZATION');
 if (Array.isArray(v)) {
  need(Object.getOwnPropertyNames(v).length===v.length+1,'INVALID_SERIALIZATION');
  return Array.from({length:v.length},(_,i)=>{const d=Object.getOwnPropertyDescriptor(v,String(i));need(d && d.enumerable && own(d,'value'),'INVALID_SERIALIZATION');return canonical(d.value,depth+1);});
 }
 need([Object.prototype,null].includes(Object.getPrototypeOf(v)),'INVALID_SERIALIZATION');
 return Object.fromEntries(Object.getOwnPropertyNames(v).sort().map(k=>{const d=Object.getOwnPropertyDescriptor(v,k);need(d.enumerable && own(d,'value'),'INVALID_SERIALIZATION');return [k,canonical(d.value,depth+1)];}));
}
const bytes = v => JSON.stringify(canonical(v));
const hash = v => createHash('sha256').update(bytes(v),'utf8').digest('hex');
const byteHash = v => createHash('sha256').update(v,'utf8').digest('hex');
const clone = v => JSON.parse(bytes(v));
function fields(v,keys) { need(v && typeof v==='object' && !Array.isArray(v) && Object.keys(v).sort().join('|')===[...keys].sort().join('|'),'INVALID_SHAPE'); }
function list(v,predicate,code) { need(Array.isArray(v) && v.every(predicate) && new Set(v).size===v.length,code); }
function indexed(v,code) { need(Array.isArray(v),code);const m=new Map();for(const r of v){need(r && id(r.id) && !m.has(r.id),code);m.set(r.id,r);}return m; }
const SCOPE = ['insurer_id','plane_id','case_id','portfolio_id','purpose_ref'];
function scope(v) { fields(v,SCOPE);need(SCOPE.every(k=>id(v[k])),'INVALID_SCOPE'); }
const same = (a,b) => bytes(a)===bytes(b);
function scoped(row,s) { scope(row.scope);need(same(row.scope,s),'CROSS_SCOPE'); }
function deepFreeze(v) { if(v && typeof v==='object'){Object.values(v).forEach(deepFreeze);Object.freeze(v);}return v; }
export function requiredSyntheticReportRoles(kind,contexts) {
 need(['manager','investigator','court'].includes(kind),'INVALID_REPORT_KIND');
 list(contexts,c=>own(REPORT_CONTEXT_ROLES,c),'INVALID_CONTEXTS');
 return [...new Set([...BASE_ROLES,...(kind==='court'?['legal_counsel','deponent']:[]),...contexts.map(c=>REPORT_CONTEXT_ROLES[c])])];
}

/** Exact UTF-8 fixtures only; not a PDF renderer, binary vault or content/fact
 * verifier. All protected originals and exclusions are bound, not all exported. */
export function sealSyntheticReport(input) {
 const s=clone(input);
 fields(s,['version','synthetic','not_customer_data','not_actual_authority','report_id','report_version','kind','scope','prepared_by','build_ref','renderer_ref','contexts','coverage','originals','findings','disclosures','artifacts','controls','financial_postings','financial_balances','supersedes_sha256','correction_reason']);
 need(s.version===REPORT_CONTRACT_VERSION,'UNSUPPORTED_VERSION');
 need(s.synthetic===true && s.not_customer_data===true && s.not_actual_authority===true,'SYNTHETIC_ACK_REQUIRED');
 scope(s.scope);need(id(s.report_id) && version(s.report_version) && id(s.prepared_by) && id(s.build_ref) && id(s.renderer_ref),'INVALID_REPORT');
 requiredSyntheticReportRoles(s.kind,s.contexts);
 need(s.supersedes_sha256===null ? s.report_version===1 && s.correction_reason===null : sha(s.supersedes_sha256) && s.report_version>1 && text(s.correction_reason),'INVALID_CORRECTION');
 const coverage=indexed(s.coverage,'INVALID_COVERAGE');
 need(s.coverage.length===REPORT_FEATURES.length && REPORT_FEATURES.every(f=>coverage.has(f)),'INCOMPLETE_FEATURE_CATALOGUE');
 for(const c of coverage.values()) {
  fields(c,['id','scope','capability','case_status','mode','method_ref','source_ids','finding_ids','reason','impact','review_ref']);scoped(c,s.scope);
  need(c.capability==='SCENARIO_AVAILABLE','CAPABILITY_HELD');need(c.mode==='SYNTHETIC','SOURCE_MODE');
  need(['APPLICABLE','NOT_APPLICABLE','NOT_RUN'].includes(c.case_status) && id(c.method_ref) && id(c.review_ref) && text(c.impact),'UNREVIEWED_COVERAGE');
  need(c.case_status==='APPLICABLE' ? c.reason===null : text(c.reason),'UNREVIEWED_CASE_EXCEPTION');
 }
 const originals=indexed(s.originals,'INVALID_ORIGINALS');need(originals.size>0,'MISSING_ORIGINAL');
 for(const o of originals.values()) {
  fields(o,['id','scope','utf8','acquisition_ref','authority_ref','custody_refs','retention_ref']);scoped(o,s.scope);
  need(text(o.utf8) && id(o.acquisition_ref) && id(o.authority_ref) && id(o.retention_ref),'MISSING_ORIGINAL');
  list(o.custody_refs,id,'MISSING_CUSTODY');need(o.custody_refs.length>0,'MISSING_CUSTODY');
 }
 const findings=indexed(s.findings,'INVALID_FINDINGS');
 for(const f of findings.values()) {
  fields(f,['id','scope','classification','statement','source_ids','material','adverse_to_case','review_ref','limitations','contradicts']);scoped(f,s.scope);
  need(['OBSERVATION','ALLEGATION','INFERENCE','UNKNOWN'].includes(f.classification) && text(f.statement) && typeof f.material==='boolean' && typeof f.adverse_to_case==='boolean' && id(f.review_ref) && text(f.limitations),'UNREVIEWED_FINDING');
  list(f.source_ids,x=>originals.has(x),'MISSING_FINDING_SOURCE');need(f.source_ids.length>0,'MISSING_FINDING_SOURCE');
  list(f.contradicts,x=>findings.has(x) && x!==f.id,'INVALID_CONTRADICTION');
 }
 for(const c of coverage.values()) {list(c.source_ids,x=>originals.has(x),'MISSING_CONTRIBUTION_SOURCE');list(c.finding_ids,x=>findings.has(x),'MISSING_CONTRIBUTION_FINDING');need(c.case_status!=='APPLICABLE' || c.source_ids.length>0,'MISSING_CONTRIBUTION_SOURCE');}
 const artifacts=indexed(s.artifacts,'INVALID_ARTIFACTS');need(artifacts.size>0,'MISSING_REPORT_ARTIFACT');
 const main=[...artifacts.values()].filter(a=>a.kind===s.kind+'_report');need(main.length===1,'MISSING_REPORT_ARTIFACT');
 for(const a of artifacts.values()) {
  fields(a,['id','scope','kind','utf8','source_ids','finding_ids']);scoped(a,s.scope);
  need([s.kind+'_report','annexure','redacted_copy'].includes(a.kind) && text(a.utf8),'INVALID_ARTIFACT');
  list(a.source_ids,x=>originals.has(x),'MISSING_ARTIFACT_SOURCE');list(a.finding_ids,x=>findings.has(x),'MISSING_ARTIFACT_FINDING');
 }
 const disclosures=indexed(s.disclosures,'INVALID_DISCLOSURES');
 need(disclosures.size===originals.size && [...originals.keys()].every(k=>disclosures.has(k)),'INCOMPLETE_DISCLOSURES');
 for(const d of disclosures.values()) {
  fields(d,['id','decision','artifact_id','reason','review_ref']);need(['INCLUDE','REDACT','WITHHOLD'].includes(d.decision) && text(d.reason) && id(d.review_ref),'UNREVIEWED_DISCLOSURE');
  if(d.decision==='WITHHOLD') {need(d.artifact_id===null,'INVALID_DISCLOSURE');need(s.kind==='court' || s.contexts.includes('privileged_material'),'MISSING_LEGAL_CONTEXT');}
  else {
   const a=artifacts.get(d.artifact_id);need(a && a.source_ids.includes(d.id),'INVALID_DISCLOSURE');
   need(d.decision==='INCLUDE' ? a.utf8===originals.get(d.id).utf8 && a.kind==='annexure' : a.kind==='redacted_copy' && a.utf8!==originals.get(d.id).utf8,'INVALID_DISCLOSURE');
  }
 }
 for(const a of artifacts.values()) for(const source of a.source_ids) need(disclosures.get(source).decision!=='WITHHOLD' || (a.kind===s.kind+'_report' && a.utf8!==originals.get(source).utf8),'WITHHELD_SOURCE_EXPORTED');
 for(const f of findings.values()) if(f.material) {
  need(main[0].finding_ids.includes(f.id),'MATERIAL_FINDING_OMITTED');
  // Even adverse/contradictory material must have explicit reviewed disclosure
  // disposition and appear in the report coverage, never quietly disappear.
  need(f.contradicts.every(k=>main[0].finding_ids.includes(k)),'CONTRADICTION_OMITTED');
 }
 const controls=indexed(s.controls,'INVALID_CONTROLS');
 need(controls.size===REPORT_CONTROL_DOMAINS.length && REPORT_CONTROL_DOMAINS.every(k=>controls.has(k)),'MISSING_GOVERNANCE_DOMAIN');
 const conditionalDomains=new Set(['special_personal_information','children_information','operator_contracts','cross_border_transfer']);
 for(const c of controls.values()) {fields(c,['id','status','reason','review_ref']);need(['REVIEWED_SCENARIO','NOT_APPLICABLE'].includes(c.status) && text(c.reason) && id(c.review_ref),'UNREVIEWED_GOVERNANCE');need(c.status!=='NOT_APPLICABLE' || conditionalDomains.has(c.id),'MANDATORY_GOVERNANCE');}
 for(const [flag,domain] of [['external_operator','operator_contracts'],['cross_border','cross_border_transfer'],['special_information','special_personal_information'],['children_information','children_information']]) need(!s.contexts.includes(flag) || controls.get(domain).status==='REVIEWED_SCENARIO','CONTEXT_GOVERNANCE');
 const finance=replaySyntheticFinancialLifecycle(s.financial_postings);
 need(finance.status==='PROPOSAL_SCENARIO_CONSISTENT','FINANCIAL_LIFECYCLE_HELD');
 need(s.financial_postings.insurer_id===s.scope.insurer_id && s.financial_postings.events.every(e=>e.claim_id===s.scope.case_id),'FINANCIAL_SCOPE');
 need(same(finance.balances,s.financial_balances),'FINANCIAL_SCHEDULE_MISMATCH');
 for(const e of s.financial_postings.events) need(originals.has(e.evidence_ref) && (!own(e,'bank_evidence_ref') || originals.has(e.bank_evidence_ref)),'MISSING_FINANCIAL_SOURCE');
 const artifactManifest=[...artifacts.values()].map(a=>({id:a.id,kind:a.kind,sha256:byteHash(a.utf8),byte_length:Buffer.byteLength(a.utf8,'utf8')}));
 const manifest={version:REPORT_CONTRACT_VERSION,classification:'PROTECTED_INTERNAL_SYNTHETIC_DRAFT',scope:s.scope,report_id:s.report_id,report_version:s.report_version,snapshot_sha256:hash(s),financial_posting_sha256:finance.posting_snapshot_sha256,originals:[...originals.values()].map(o=>({id:o.id,sha256:byteHash(o.utf8),byte_length:Buffer.byteLength(o.utf8,'utf8')})),artifacts:artifactManifest};
 // The external payload descriptor NEVER contains protected original hashes,
 // custody, findings or exclusion reasons. A separate authorised export adapter
 // must enforce this allowlist; this prototype sends nothing.
 const disclosureManifest={version:REPORT_CONTRACT_VERSION,classification:'SYNTHETIC_DISCLOSURE_DESCRIPTOR_NOT_RELEASED',scope:s.scope,report_id:s.report_id,report_version:s.report_version,artifacts:artifactManifest};
 return deepFreeze({snapshot:s,manifest,manifest_sha256:hash(manifest),disclosure_manifest:disclosureManifest,disclosure_manifest_sha256:hash(disclosureManifest),runtime_authorised:false,release_authorised:false});
}
export function verifySyntheticReport(input) {
 const c=clone(input);fields(c,['snapshot','manifest','manifest_sha256','disclosure_manifest','disclosure_manifest_sha256','runtime_authorised','release_authorised']);
 const rebuilt=sealSyntheticReport(c.snapshot);need(same(c,rebuilt),'REPORT_INTEGRITY');return rebuilt;
}
function context(c,s) {
 fields(c,['scope','actor_id','authority_ref','authority_revision','observed_at']);scoped(c,s);
 need(id(c.actor_id) && id(c.authority_ref) && version(c.authority_revision) && time(c.observed_at),'INVALID_AUTHORITY_CONTEXT');
}
function release(candidate,operation,ctx) {
 const s=candidate.snapshot;fields(operation,['kind','candidate_sha256','reviews','signatures','delivery']);
 const roles=requiredSyntheticReportRoles(s.kind,s.contexts),seen=new Set(),actors=new Set();need(Array.isArray(operation.reviews),'MISSING_REVIEWS');
 for(const r of operation.reviews) {
  fields(r,['role','actor_id','scope','manifest_sha256','disclosure_manifest_sha256','authority_revision','authority_ref','review_ref','valid_from','valid_until','revoked']);scoped(r,s.scope);
  need(roles.includes(r.role) && !seen.has(r.role),'INVALID_REVIEW_ROLE');seen.add(r.role);
  need(id(r.actor_id) && r.actor_id!==s.prepared_by && r.actor_id!==ctx.actor_id && !actors.has(r.actor_id),'MAKER_CHECKER');actors.add(r.actor_id);
  need(r.manifest_sha256===candidate.manifest_sha256 && r.disclosure_manifest_sha256===candidate.disclosure_manifest_sha256,'REVIEW_BINDING');
  need(r.authority_revision===ctx.authority_revision && id(r.authority_ref) && id(r.review_ref) && r.revoked===false && time(r.valid_from) && time(r.valid_until) && r.valid_from<=ctx.observed_at && ctx.observed_at<r.valid_until,'REVIEW_AUTHORITY');
 }
 need(roles.every(r=>seen.has(r)),'MISSING_REVIEWS');need(ctx.actor_id!==s.prepared_by,'MAKER_CHECKER');
 const signRoles=s.kind==='court'?['legal_counsel','deponent',...(s.contexts.includes('expert_method')?['expert']:[]),...(s.contexts.includes('translation')?['translator']:[])]:[];
 need(Array.isArray(operation.signatures) && operation.signatures.length===signRoles.length,'MISSING_SIGNATURES');const signed=new Set();
 for(const r of operation.signatures) {
  fields(r,['role','actor_id','manifest_sha256','disclosure_manifest_sha256','signature_ref']);
  need(signRoles.includes(r.role) && !signed.has(r.role) && operation.reviews.some(v=>v.role===r.role && v.actor_id===r.actor_id) && id(r.signature_ref),'MISSING_SIGNATURES');signed.add(r.role);
  need(r.manifest_sha256===candidate.manifest_sha256 && r.disclosure_manifest_sha256===candidate.disclosure_manifest_sha256,'SIGNATURE_BINDING');
 }
 const d=operation.delivery;fields(d,['scope','recipient_ids','artifact_ids','manifest_sha256','disclosure_manifest_sha256','human_release_ref']);scoped(d,s.scope);
 list(d.recipient_ids,id,'INVALID_RECIPIENTS');need(d.recipient_ids.length>0 && id(d.human_release_ref),'INVALID_RECIPIENTS');
 list(d.artifact_ids,id,'INVALID_EXPORT_ALLOWLIST');need(same([...d.artifact_ids].sort(),candidate.disclosure_manifest.artifacts.map(a=>a.id).sort()),'INVALID_EXPORT_ALLOWLIST');
 need(d.manifest_sha256===candidate.manifest_sha256 && d.disclosure_manifest_sha256===candidate.disclosure_manifest_sha256,'DELIVERY_BINDING');
 // Recipient list is approved by every role too, not chosen after review.
 for(const r of operation.reviews) need(r.review_ref===syntheticDeliveryReviewRef(d),'DELIVERY_REVIEW_BINDING');
}
// Review reference ends in a digest of exact recipients, purpose and allowlist.
// This is synthetic binding, NOT a cryptographic signature/issuer validation.
export const syntheticDeliveryReviewRef = delivery => 'SYN-review:'+hash(delivery);
const ack = i => {need(i.version===REPORT_CONTRACT_VERSION,'UNSUPPORTED_VERSION');need(i.synthetic===true && i.not_customer_data===true && i.not_actual_authority===true,'SYNTHETIC_ACK_REQUIRED');};

function apply(state,command) {
 fields(command,['context','operation']);const ctx=command.context,op=command.operation;scope(ctx.scope);context(ctx,ctx.scope);
 need(op && ['freeze','release','withdraw','acknowledge_notice'].includes(op.kind),'UNSUPPORTED_OPERATION');
 if(op.kind==='freeze') {
  fields(op,['kind','candidate']);const c=verifySyntheticReport(op.candidate),s=c.snapshot;need(same(ctx.scope,s.scope),'CROSS_SCOPE');
  need(ctx.actor_id===s.prepared_by,'PREPARER_BINDING');need(!state.reports.has(c.manifest_sha256),'DUPLICATE_REPORT');
  const lineage=[...state.reports.values()].filter(r=>r.c.snapshot.report_id===s.report_id && same(r.c.snapshot.scope,s.scope));
  if(!s.supersedes_sha256) need(lineage.length===0,'FORKED_REPORT_LINEAGE');
  else {
   const old=state.reports.get(s.supersedes_sha256);need(old && same(old.c.snapshot.scope,s.scope) && old.c.snapshot.report_id===s.report_id && old.c.snapshot.kind===s.kind && old.c.snapshot.report_version+1===s.report_version,'INVALID_PREDECESSOR');
   need(old.status==='WITHDRAWN' && !old.replacement,'CORRECTION_REQUIRES_WITHDRAWAL');old.replacement=c.manifest_sha256;
  }
  state.reports.set(c.manifest_sha256,{c,status:'FROZEN_DRAFT',replacement:null,recipients:[],notices:[]});return;
 }
 need(sha(op.candidate_sha256) && state.reports.has(op.candidate_sha256),'UNKNOWN_REPORT');const r=state.reports.get(op.candidate_sha256);need(same(ctx.scope,r.c.snapshot.scope),'CROSS_SCOPE');
 if(op.kind==='release') {
  need(r.status==='FROZEN_DRAFT','REPORT_NOT_RELEASABLE');
  let ancestor=r.c.snapshot.supersedes_sha256;
  while(ancestor){const previous=state.reports.get(ancestor);need(previous && previous.notices.every(n=>n.ack_ref!==null),'CORRECTION_NOTICE_PENDING');ancestor=previous.c.snapshot.supersedes_sha256;}
  release(r.c,op,ctx);r.status='SCENARIO_RELEASE_RECORDED_NOT_AUTHORISED';r.recipients=[...op.delivery.recipient_ids];return;
 }
 if(op.kind==='withdraw') {
  fields(op,['kind','candidate_sha256','reason']);need(text(op.reason),'MISSING_WITHDRAWAL_REASON');need(['FROZEN_DRAFT','SCENARIO_RELEASE_RECORDED_NOT_AUTHORISED'].includes(r.status),'INVALID_WITHDRAWAL');
  r.status='WITHDRAWN';r.notices=r.recipients.map(recipient_id=>({recipient_id,ack_ref:null}));return;
 }
 fields(op,['kind','candidate_sha256','recipient_id','notice_ref']);need(r.status==='WITHDRAWN' && id(op.notice_ref),'INVALID_NOTICE');
 const n=r.notices.find(n=>n.recipient_id===op.recipient_id);need(n && n.ack_ref===null,'INVALID_NOTICE');n.ack_ref=op.notice_ref;
}
function replay(history,expectedHead) {
 need(Array.isArray(history),'INVALID_HISTORY');let previous=null;const state={reports:new Map()};let priorTime=null,planeScope=null,priorRevision=0;
 for(let i=0;i<history.length;i++) {
  const r=history[i];fields(r,['version','sequence','previous_sha256','command','sha256']);need(r.version===REPORT_CONTRACT_VERSION && r.sequence===i+1 && r.previous_sha256===previous,'HISTORY_INTEGRITY');
  const {sha256,...body}=r;need(sha(sha256) && hash(body)===sha256,'HISTORY_INTEGRITY');
  const ctx=r.command.context;need(!priorTime || ctx.observed_at>=priorTime,'HISTORY_TIME_ORDER');priorTime=ctx.observed_at;
  if(planeScope) need(same(ctx.scope,planeScope),'CROSS_SCOPE');else planeScope=ctx.scope;
  need(ctx.authority_revision>=priorRevision,'AUTHORITY_REVISION_ROLLBACK');priorRevision=ctx.authority_revision;
  apply(state,r.command);previous=sha256;
 }
 need(expectedHead===previous,'HISTORY_HEAD_MISMATCH');return state;
}
/** Offline append/replay. expected_head is a fictional protected-head stand-in,
 * not a durable WORM store, trusted clock, signature or transaction lock. */
export function advanceSyntheticReportHistory(input) {
 try {
  const i=clone(input);fields(i,['version','synthetic','not_customer_data','not_actual_authority','history','expected_head','command']);ack(i);
  const state=replay(i.history,i.expected_head);
  const tail=i.history.at(-1);if(tail){need(same(tail.command.context.scope,i.command.context.scope),'CROSS_SCOPE');need(i.command.context.observed_at>=tail.command.context.observed_at,'HISTORY_TIME_ORDER');need(i.command.context.authority_revision>=tail.command.context.authority_revision,'AUTHORITY_REVISION_ROLLBACK');}
  apply(state,i.command);
  const body={version:REPORT_CONTRACT_VERSION,sequence:i.history.length+1,previous_sha256:i.expected_head,command:i.command};
  const history=[...i.history,{...body,sha256:hash(body)}];
  return {status:'PROPOSAL_SCENARIO_CONSISTENT',runtime_authorised:false,release_authorised:false,reason:null,history,head:history.at(-1).sha256,reports:[...state.reports].map(([manifest_sha256,r])=>({manifest_sha256,status:r.status,replacement_sha256:r.replacement,notification_work_items:r.notices}))};
 } catch(error) { return {status:'HELD',runtime_authorised:false,release_authorised:false,reason:error instanceof Error?error.message:'MALFORMED_PROPOSAL',history:null,head:null,reports:null}; }
}
