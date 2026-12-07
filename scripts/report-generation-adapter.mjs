// OFFLINE canonical read-port integration candidate. No production adapters,
// database, filesystem, wall clock, signer, network or authority service.
import {createHash} from 'node:crypto';
import {sealSyntheticReport,REPORT_CONTRACT_VERSION} from './report-release-proposal.mjs';
export const REPORT_ADAPTER_VERSION='synthetic-report-adapter-v1';
const need=(ok,code)=>{if(!ok)throw Error(code);};
const SAFE_CODES=new Set(['ABORTED', 'ADAPTER_FAILURE', 'ALLEGATION', 'APPLICABLE', 'AUTHORITY_BINDING', 'AUTHORITY_CHANGED', 'AUTHORITY_EXPIRED', 'AUTHORITY_REVISION_ROLLBACK', 'CAPABILITY_HELD', 'CONTEXT_GOVERNANCE', 'CONTRADICTION_OMITTED', 'CORRECTION_NOTICE_PENDING', 'CORRECTION_REQUIRES_WITHDRAWAL', 'COURT_RENDERER_NOT_APPROVED', 'CROSS_SCOPE', 'DELIVERY_BINDING', 'DELIVERY_REVIEW_BINDING', 'DRAFT_AUTHORITY_HELD', 'DUPLICATE_REPORT', 'FINANCIAL_LIFECYCLE_HELD', 'FINANCIAL_SCHEDULE_MISMATCH', 'FINANCIAL_SCOPE', 'FORKED_REPORT_LINEAGE', 'FROZEN_DRAFT', 'HELD', 'HISTORY_HEAD_MISMATCH', 'HISTORY_INTEGRITY', 'HISTORY_TIME_ORDER', 'INCOMPLETE_DISCLOSURES', 'INCOMPLETE_FEATURE_CATALOGUE', 'INFERENCE', 'INVALID_ARTIFACT', 'INVALID_ARTIFACTS', 'INVALID_AUTHORITY_CONTEXT', 'INVALID_CONTEXTS', 'INVALID_CONTRADICTION', 'INVALID_CONTROLS', 'INVALID_CORRECTION', 'INVALID_COVERAGE', 'INVALID_DISCLOSURE', 'INVALID_DISCLOSURES', 'INVALID_EXPORT_ALLOWLIST', 'INVALID_FINDINGS', 'INVALID_HISTORY', 'INVALID_NOTICE', 'INVALID_ORIGINALS', 'INVALID_PREDECESSOR', 'INVALID_RECIPIENTS', 'INVALID_REPORT', 'INVALID_REPORT_KIND', 'INVALID_REVIEW_ROLE', 'INVALID_SCOPE', 'INVALID_SELECTOR', 'INVALID_SERIALIZATION', 'INVALID_SHAPE', 'INVALID_SOURCE_DESCRIPTOR', 'INVALID_WITHDRAWAL', 'MAKER_CHECKER', 'MALFORMED_PROPOSAL', 'MANDATORY_GOVERNANCE', 'MATERIAL_FINDING_OMITTED', 'MISSING_ARTIFACT_FINDING', 'MISSING_ARTIFACT_SOURCE', 'MISSING_CONTRIBUTION_FINDING', 'MISSING_CONTRIBUTION_SOURCE', 'MISSING_CUSTODY', 'MISSING_FINANCIAL_SOURCE', 'MISSING_FINDING_SOURCE', 'MISSING_GOVERNANCE_DOMAIN', 'MISSING_LEGAL_CONTEXT', 'MISSING_ORIGINAL', 'MISSING_REPORT_ARTIFACT', 'MISSING_REVIEWS', 'MISSING_SIGNATURES', 'MISSING_WITHDRAWAL_REASON', 'NOT_APPLICABLE', 'NOT_RUN', 'OBSERVATION', 'PREPARER_BINDING', 'PROPOSAL_SCENARIO_CONSISTENT', 'PROTECTED_INTERNAL_SYNTHETIC_DRAFT', 'RENDER_LIMIT', 'RENDER_TARGET', 'REPORT_INTEGRITY', 'REPORT_NOT_RELEASABLE', 'REVIEWED_SCENARIO', 'REVIEW_AUTHORITY', 'REVIEW_BINDING', 'SCENARIO_AVAILABLE', 'SCENARIO_RELEASE_RECORDED_NOT_AUTHORISED', 'SIGNATURE_BINDING', 'SNAPSHOT_CHANGED', 'SNAPSHOT_LIMIT', 'SNAPSHOT_SCOPE', 'SOURCE_BYTES_IN_PROJECTION', 'SOURCE_COMPLETENESS', 'SOURCE_INTEGRITY', 'SOURCE_LIMIT', 'SOURCE_MODE', 'SOURCE_SCOPE', 'SYNTHETIC_ACK_REQUIRED', 'SYNTHETIC_DISCLOSURE_DESCRIPTOR_NOT_RELEASED', 'SYNTHETIC_INTERNAL_REPORT_PREPARED', 'UNKNOWN', 'UNKNOWN_REPORT', 'UNREVIEWED_CASE_EXCEPTION', 'UNREVIEWED_COVERAGE', 'UNREVIEWED_DISCLOSURE', 'UNREVIEWED_FINDING', 'UNREVIEWED_GOVERNANCE', 'UNSUPPORTED_OPERATION', 'UNSUPPORTED_VERSION', 'WITHDRAWN', 'WITHHELD_SOURCE_EXPORTED']);
const id=v=>typeof v==='string'&&/^[A-Za-z0-9_.:-]{1,160}$/.test(v);
const sha=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
function canonical(v,depth=0){
 need(depth<40,'INVALID_SERIALIZATION');
 if(v===null||typeof v==='boolean')return v;
 if(typeof v==='string'){need(v.isWellFormed(),'INVALID_SERIALIZATION');return v;}
 if(typeof v==='number'){need(Number.isSafeInteger(v)&&!Object.is(v,-0),'INVALID_SERIALIZATION');return v;}
 need(v&&typeof v==='object'&&Object.getOwnPropertySymbols(v).length===0,'INVALID_SERIALIZATION');
 if(Array.isArray(v)){need(Object.getOwnPropertyNames(v).length===v.length+1,'INVALID_SERIALIZATION');return Array.from({length:v.length},(_,i)=>{const d=Object.getOwnPropertyDescriptor(v,String(i));need(d&&d.enumerable&&Object.hasOwn(d,'value'),'INVALID_SERIALIZATION');return canonical(d.value,depth+1);});}
 need([Object.prototype,null].includes(Object.getPrototypeOf(v)),'INVALID_SERIALIZATION');
 return Object.fromEntries(Object.getOwnPropertyNames(v).sort().map(k=>{const d=Object.getOwnPropertyDescriptor(v,k);need(d.enumerable&&Object.hasOwn(d,'value'),'INVALID_SERIALIZATION');return[k,canonical(d.value,depth+1)];}));
}
const bytes=v=>JSON.stringify(canonical(v));
const clone=v=>JSON.parse(bytes(v));
const digest=v=>createHash('sha256').update(bytes(v),'utf8').digest('hex');
const rawDigest=v=>createHash('sha256').update(v,'utf8').digest('hex');
const equal=(a,b)=>bytes(a)===bytes(b);
function fields(v,keys){need(v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join('|')===[...keys].sort().join('|'),'INVALID_SHAPE');}
function scope(s){fields(s,['insurer_id','plane_id','case_id','portfolio_id','purpose_ref']);need(Object.values(s).every(id),'INVALID_SCOPE');}
function bounded(v,max,code){need(Buffer.byteLength(v,'utf8')<=max,code);}
const iso=v=>typeof v==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
export const reportProjectionDigest=v=>digest(v);
export const reportSelectorDigest=v=>digest(v);
const escape=v=>String(v??'Unknown / not supplied').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function table(headers,rows){return '<table><thead><tr>'+headers.map(h=>'<th scope="col">'+escape(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(cell=>'<td>'+escape(cell)+'</td>').join('')+'</tr>').join('')+'</tbody></table>';}
/** Host-owned deterministic renderer. No LLM prose, remote fonts, links,
 * scripts, embedded source bytes or current-clock dependence. Not a court PDF. */
export function renderSyntheticReportHtml(snapshot){
 const s=clone(snapshot);need(s.version===REPORT_CONTRACT_VERSION,'UNSUPPORTED_VERSION');need(['manager','investigator'].includes(s.kind),'COURT_RENDERER_NOT_APPROVED');
 const h='<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; base-uri \'none\'; form-action \'none\'"><title>ClaimTrace synthetic internal draft</title></head><body>';
 const section=(name,html)=>'<section><h2>'+escape(name)+'</h2>'+html+'</section>';
 const out=h+'<h1>'+escape(s.kind)+' report — SYNTHETIC DRAFT NOT RELEASED</h1><p>Not verified facts, bank proof, lawful disclosure, legal advice, signed testimony, court compliance or release authority.</p>'+
 section('Scope and immutable version',table(['Insurer','Plane','Case','Portfolio','Purpose','Report','Version','Build','Renderer'],[[s.scope.insurer_id,s.scope.plane_id,s.scope.case_id,s.scope.portfolio_id,s.scope.purpose_ref,s.report_id,s.report_version,s.build_ref,s.renderer_ref]]))+
 section('Complete feature contribution ledger',table(['Feature','Capability fixture','Case status','Mode','Method','Sources','Findings','Reason','Impact','Review reference'],s.coverage.map(c=>[c.id,c.capability,c.case_status,c.mode,c.method_ref,c.source_ids.join(', '),c.finding_ids.join(', '),c.reason,c.impact,c.review_ref])))+
 section('Sourced findings, uncertainty and adverse material',table(['Finding','Class, not adjudication','Statement','Sources','Material','Adverse to case','Contradicts','Limitations','Review reference'],s.findings.map(f=>[f.id,f.classification,f.statement,f.source_ids.join(', '),f.material,f.adverse_to_case,f.contradicts.join(', '),f.limitations,f.review_ref])))+
 section('Financial lifecycle schedule — fictional minor units, currencies separate',s.financial_balances.length?table(['Claim','Currency','Net settled','Active incorrect','Net receipts','Allocated receipts','Bank reconciled','Recognised recovery','Outstanding after cleared receipts'],s.financial_balances.map(b=>[b.claim_id,b.currency,b.net_settled_minor,b.active_incorrect_minor,b.net_receipts_minor,b.allocated_receipts_minor,b.bank_reconciled_minor,b.recognised_recovery_minor,b.outstanding_after_cleared_receipts_minor])):'<p>No financial postings. No zero-value result, cash recovery, prevention or ROI is inferred.</p>')+
 section('Protected internal disclosure schedule',table(['Original','Disposition','Derivative','Reason','Review reference'],s.disclosures.map(d=>[d.id,d.decision,d.artifact_id,d.reason,d.review_ref])))+
 section('Governance and rights — fictional review references only',table(['Domain','Disposition','Reason','Review reference'],s.controls.map(c=>[c.id,c.status,c.reason,c.review_ref])))+
 section('Correction and release limits',table(['Supersedes manifest','Correction reason'],[[s.supersedes_sha256,s.correction_reason]])+'<p>All actual approvals/signatures and controlled release remain required. No filing, claimant effect, payment, notification or disclosure is performed.</p>')+'</body></html>';
 bounded(out,2*1024*1024,'RENDER_LIMIT');return out;
}
function authority(a,selector){
 fields(a,['synthetic','decision','action','scope','actor_id','session_epoch','policy_revision','selector_sha256','observed_at','valid_until']);scope(a.scope);
 need(a.synthetic===true&&a.decision==='ALLOW_SYNTHETIC_DRAFT'&&a.action==='prepare_internal_report_draft','DRAFT_AUTHORITY_HELD');
 need(equal(a.scope,selector.scope)&&a.selector_sha256===digest(selector)&&id(a.actor_id)&&id(a.session_epoch)&&Number.isSafeInteger(a.policy_revision)&&a.policy_revision>0,'AUTHORITY_BINDING');
 need(iso(a.observed_at)&&iso(a.valid_until)&&a.observed_at<a.valid_until,'AUTHORITY_EXPIRED');
}
/** Ports must eventually be implemented by approved canonical repositories and
 * authenticated command-time authority. Injected tests are NOT those services.
 * Entire source/authority/projection completeness and real locking remain open. */
export async function prepareSyntheticCanonicalReport(input,ports){
 try{
  fields(input,['version','synthetic','not_customer_data','not_actual_authority','selector',...(Object.hasOwn(input,'signal')?['signal']:[])]);
  const i=clone({version:input.version,synthetic:input.synthetic,not_customer_data:input.not_customer_data,not_actual_authority:input.not_actual_authority,selector:input.selector});
  need(i.version===REPORT_ADAPTER_VERSION,'UNSUPPORTED_VERSION');need(i.synthetic===true&&i.not_customer_data===true&&i.not_actual_authority===true,'SYNTHETIC_ACK_REQUIRED');
  const selector=i.selector;fields(selector,['scope','report_id','report_version','expected_revision','expected_projection_sha256']);scope(selector.scope);
  need(id(selector.report_id)&&Number.isSafeInteger(selector.report_version)&&selector.report_version>0&&Number.isSafeInteger(selector.expected_revision)&&selector.expected_revision>0&&sha(selector.expected_projection_sha256),'INVALID_SELECTOR');
  const check=()=>need(!input.signal?.aborted,'ABORTED');check();
  const before=clone(await ports.readAuthority(selector,input.signal));check();authority(before,selector);
  const projection=clone(await ports.readSnapshot(selector,input.signal));check();bounded(bytes(projection),1024*1024,'SNAPSHOT_LIMIT');
  fields(projection,['revision','snapshot','original_objects']);need(projection.revision===selector.expected_revision&&digest(projection)===selector.expected_projection_sha256,'SNAPSHOT_CHANGED');
  const s=projection.snapshot;need(equal(s.scope,selector.scope)&&s.report_id===selector.report_id&&s.report_version===selector.report_version,'SNAPSHOT_SCOPE');
  need(s.prepared_by===before.actor_id,'PREPARER_BINDING');need(Array.isArray(projection.original_objects)&&projection.original_objects.length>0&&projection.original_objects.length<=128,'SOURCE_LIMIT');
  need(Array.isArray(s.originals)&&s.originals.length===projection.original_objects.length,'SOURCE_COMPLETENESS');
  const seen=new Set();let total=0;const loaded=[];
  for(const descriptor of projection.original_objects){
   fields(descriptor,['id','object_ref','sha256','byte_length']);need(id(descriptor.id)&&id(descriptor.object_ref)&&sha(descriptor.sha256)&&Number.isSafeInteger(descriptor.byte_length)&&descriptor.byte_length>0&&descriptor.byte_length<=2*1024*1024&&!seen.has(descriptor.id),'INVALID_SOURCE_DESCRIPTOR');seen.add(descriptor.id);
   const rows=s.originals.filter(o=>o.id===descriptor.id);need(rows.length===1,'SOURCE_COMPLETENESS');const meta=rows[0];need(!Object.hasOwn(meta,'utf8'),'SOURCE_BYTES_IN_PROJECTION');
   const object=clone(await ports.readOriginal({scope:selector.scope,...descriptor},input.signal));check();fields(object,['scope','id','object_ref','utf8']);
   need(equal(object.scope,selector.scope)&&object.id===descriptor.id&&object.object_ref===descriptor.object_ref,'SOURCE_SCOPE');
   need(typeof object.utf8==='string'&&Buffer.byteLength(object.utf8,'utf8')===descriptor.byte_length&&rawDigest(object.utf8)===descriptor.sha256,'SOURCE_INTEGRITY');total+=descriptor.byte_length;need(total<=8*1024*1024,'SOURCE_LIMIT');loaded.push({...meta,utf8:object.utf8});
  }
  s.originals=loaded;
  const main=s.artifacts.filter(a=>a.kind===s.kind+'_report');need(main.length===1&&!Object.hasOwn(main[0],'utf8'),'RENDER_TARGET');
  // This renderer includes protected disclosure reasons. Its candidate stays
  // within this offline internal-review adapter, never an external exporter.
  // A separate minimised renderer/reviewed disclosure adapter is required.
  need(s.kind!=='court','COURT_RENDERER_NOT_APPROVED');
  s.renderer_ref='claimtrace-internal-html-v1';main[0].utf8=renderSyntheticReportHtml(s);
  const candidate=sealSyntheticReport(s);
  const rechecked=clone(await ports.readSnapshot(selector,input.signal));check();need(digest(rechecked)===selector.expected_projection_sha256,'SNAPSHOT_CHANGED');
  const after=clone(await ports.readAuthority(selector,input.signal));check();authority(after,selector);
  const {observed_at:oldAt,...oldAuthority}=before;const {observed_at:newAt,...newAuthority}=after;
  need(equal(oldAuthority,newAuthority)&&newAt>=oldAt,'AUTHORITY_CHANGED');
  return{status:'SYNTHETIC_INTERNAL_REPORT_PREPARED',runtime_authorised:false,release_authorised:false,external_disclosure_eligible:false,projection_sha256:selector.expected_projection_sha256,internal_snapshot:candidate.snapshot,internal_manifest:candidate.manifest,internal_manifest_sha256:candidate.manifest_sha256,internal_html:main[0].utf8,reason:null};
 }catch(error){return{status:'HELD',runtime_authorised:false,release_authorised:false,external_disclosure_eligible:false,projection_sha256:null,internal_snapshot:null,internal_manifest:null,internal_manifest_sha256:null,internal_html:null,reason:error instanceof Error&&SAFE_CODES.has(error.message)?error.message:'READ_PORT_OR_ADAPTER_FAILURE'};}
}
