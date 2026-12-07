// Fictional contract counterexamples, not insurer/counsel/POPIA acceptance.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {REPORT_CONTRACT_VERSION as V,REPORT_FEATURES,REPORT_CONTROL_DOMAINS,requiredSyntheticReportRoles as roles,sealSyntheticReport as seal,verifySyntheticReport as verify,advanceSyntheticReportHistory as advance,syntheticDeliveryReviewRef} from '../../scripts/report-release-proposal.mjs';
import {FINANCIAL_CONTRACT_VERSION,replaySyntheticFinancialLifecycle as financeReplay} from '../../scripts/financial-lifecycle-proposal.mjs';
const scope = () => ({insurer_id:'SYN-insurer',plane_id:'SYN-plane',case_id:'SYN-case',portfolio_id:'SYN-portfolio',purpose_ref:'SYN-purpose'});
const now='2026-11-29T10:00:00.000Z';
const ack=()=>({version:V,synthetic:true,not_customer_data:true,not_actual_authority:true});
function snapshot(kind='court'):any {
 const financial_postings={version:FINANCIAL_CONTRACT_VERSION,synthetic:true,not_customer_data:true,not_actual_finance_authority:true,insurer_id:scope().insurer_id,identities:[],events:[]};
 return {...ack(),report_id:'SYN-report',report_version:1,kind,scope:scope(),prepared_by:'SYN-preparer',build_ref:'SYN-build',renderer_ref:'SYN-renderer',contexts:[],
 coverage:REPORT_FEATURES.map(id=>({id,scope:scope(),capability:'SCENARIO_AVAILABLE',case_status:'APPLICABLE',mode:'SYNTHETIC',method_ref:'SYN-method-'+id,source_ids:['SYN-original'],finding_ids:['SYN-observation'],reason:null,impact:'Synthetic control/lead only, not proof of wrongdoing.',review_ref:'SYN-coverage-review'})),
 originals:[{id:'SYN-original',scope:scope(),utf8:'Fictional original: café, 日本語 and benign alternative.\n',acquisition_ref:'SYN-acquisition',authority_ref:'SYN-source-authority',custody_refs:['SYN-custody'],retention_ref:'SYN-retention'}],
 findings:[{id:'SYN-observation',scope:scope(),classification:'OBSERVATION',statement:'A fictional inconsistency; not an authenticity verdict.',source_ids:['SYN-original'],material:true,adverse_to_case:false,review_ref:'SYN-finding-review',limitations:'Synthetic; needs original-source and human verification.',contradicts:[]}],
 disclosures:[{id:'SYN-original',decision:'INCLUDE',artifact_id:'SYN-annexure',reason:'Fictional minimisation/disclosure review.',review_ref:'SYN-disclosure-review'}],
 artifacts:[{id:'SYN-document',scope:scope(),kind:kind+'_report',utf8:'SYNTHETIC DRAFT. Observation plus limitations; no court approval.\n',source_ids:['SYN-original'],finding_ids:['SYN-observation']},{id:'SYN-annexure',scope:scope(),kind:'annexure',utf8:'Fictional original: café, 日本語 and benign alternative.\n',source_ids:['SYN-original'],finding_ids:[]}],
 controls:REPORT_CONTROL_DOMAINS.map(id=>({id,status:'REVIEWED_SCENARIO',reason:'Fictional control considered, not actual legal clearance.',review_ref:'SYN-domain-review'})),
 financial_postings,financial_balances:[],supersedes_sha256:null,correction_reason:null};
}
function context(candidate:any,actor='SYN-operator'):any {return {scope:structuredClone(candidate.snapshot.scope),actor_id:actor,authority_ref:'SYN-grant',authority_revision:1,observed_at:now};}
function release(candidate:any):any {
 const delivery={scope:structuredClone(candidate.snapshot.scope),recipient_ids:['SYN-recipient'],artifact_ids:candidate.disclosure_manifest.artifacts.map((a:any)=>a.id),manifest_sha256:candidate.manifest_sha256,disclosure_manifest_sha256:candidate.disclosure_manifest_sha256,human_release_ref:'SYN-human-intent'};
 const reviews=roles(candidate.snapshot.kind,candidate.snapshot.contexts).map(role=>({role,actor_id:'SYN-reviewer-'+role,scope:scope(),manifest_sha256:candidate.manifest_sha256,disclosure_manifest_sha256:candidate.disclosure_manifest_sha256,authority_revision:1,authority_ref:'SYN-grant-'+role,review_ref:syntheticDeliveryReviewRef(delivery),valid_from:'2026-11-29T09:00:00.000Z',valid_until:'2026-11-29T11:00:00.000Z',revoked:false}));
 const signRoles=candidate.snapshot.kind==='court'?['legal_counsel','deponent',...(candidate.snapshot.contexts.includes('expert_method')?['expert']:[]),...(candidate.snapshot.contexts.includes('translation')?['translator']:[])]:[];
 const signatures=signRoles.map(role=>({role,actor_id:'SYN-reviewer-'+role,manifest_sha256:candidate.manifest_sha256,disclosure_manifest_sha256:candidate.disclosure_manifest_sha256,signature_ref:'SYN-signature-'+role}));
 return {kind:'release',candidate_sha256:candidate.manifest_sha256,reviews,signatures,delivery};
}
function input(candidate:any,operation:any,history:any[]=[]):any {return {...ack(),history,expected_head:history.at(-1)?.sha256??null,command:{context:context(candidate,operation.kind==='freeze'?candidate.snapshot.prepared_by:'SYN-operator'),operation}};}
function frozen(candidate=seal(snapshot())):any {const r=advance(input(candidate,{kind:'freeze',candidate}));assert.equal(r.status,'PROPOSAL_SCENARIO_CONSISTENT',r.reason!);return r;}
function passed(i:any):any {const before=JSON.stringify(i),r=advance(i);assert.equal(r.status,'PROPOSAL_SCENARIO_CONSISTENT',r.reason!);assert.equal(r.runtime_authorised,false);assert.equal(r.release_authorised,false);assert.equal(JSON.stringify(i),before);return r;}
function held(i:any,reason?:string):any {const before=JSON.stringify(i),r=advance(i);assert.equal(r.status,'HELD',JSON.stringify(r));assert.equal(r.runtime_authorised,false);assert.equal(r.release_authorised,false);assert.equal(r.history,null);assert.equal(r.reports,null);if(reason)assert.equal(r.reason,reason);assert.equal(JSON.stringify(i),before);return r;}
function ready(kind='court'):any {const c=seal(snapshot(kind)),h=frozen(c);return {c,i:input(c,release(c),h.history)};}
function withdrawn():any {const {c,i}=ready();const r=passed(i);const w=passed(input(c,{kind:'withdraw',candidate_sha256:c.manifest_sha256,reason:'Source corrected; preserve old signed bytes.'},r.history));return {c,w};}
function replacement(old:any):any {const s=structuredClone(old.snapshot);s.report_version++;s.supersedes_sha256=old.manifest_sha256;s.correction_reason='Fictional source/representation correction.';s.artifacts[0].utf8+='Correction version.\n';return seal(s);}

// Catalogue expectations are read independently, not derived from the caller.
test('catalogue pins all34 required features against architecture, inventory and shipment scope',()=>{
 const read=(f:string)=>JSON.parse(fs.readFileSync('docs/delivery/'+f,'utf8'));
 assert.equal(REPORT_FEATURES.length,34);
 for(const ids of [read('feature-inventory.json').features.map((f:any)=>f.id),read('target-architecture.json').feature_report_matrix.map((f:any)=>f.feature_id),read('shipment-critical-path.json').features.map((f:any)=>f.id)]) assert.deepEqual([...REPORT_FEATURES].sort(),ids.sort());
 assert(Object.isFrozen(REPORT_FEATURES));assert.equal(new Set(REPORT_FEATURES).size,34);
});
for(const kind of ['manager','investigator','court']) test(kind+' scenario binds complete frozen coverage and never authorises release',()=>{const {c,i}=ready(kind);const r=passed(i);assert.equal(c.runtime_authorised,false);assert.equal(c.release_authorised,false);assert.equal(r.reports[0].status,'SCENARIO_RELEASE_RECORDED_NOT_AUTHORISED');assert(Object.isFrozen(c.snapshot.artifacts[0]));});
test('UTF8 manifest uses exact bytes, not JavaScript length or re-rendered text',()=>{const c=seal(snapshot()),o=c.snapshot.originals[0],m=c.manifest.originals[0];assert.equal(m.byte_length,Buffer.byteLength(o.utf8));assert.notEqual(m.byte_length,o.utf8.length);assert.equal(m.sha256,createHash('sha256').update(o.utf8).digest('hex'));assert.deepEqual(verify(c),c);});
test('detached frozen report cannot be changed through the caller input',()=>{const s=snapshot(),c=seal(s);s.originals[0].utf8='changed';s.coverage.length=0;assert.equal(c.snapshot.coverage.length,34);assert.notEqual(c.snapshot.originals[0].utf8,'changed');});
test('security/privacy/records/compliance obligations are not reduced to IT and CFO',()=>{const r=roles('court',Object.keys({underwriting:1,recovery:1,reinsurance:1,complaint_or_appeal:1,expert_method:1,translation:1,external_operator:1}));for(const role of ['claims_owner','investigation','finance','compliance','information_officer_privacy','security','records_retention','legal_counsel','deponent','underwriting','recoveries','reinsurance','complaints_appeals','expert','translator','third_party_risk'])assert(r.includes(role),role);assert(REPORT_CONTROL_DOMAINS.includes('cross_border_transfer'));assert(REPORT_CONTROL_DOMAINS.includes('data_subject_rights'));});
test('contextual expert/translator and insurer roles are required when applicable',()=>{const s=snapshot();s.contexts=['expert_method','translation','underwriting','recovery','reinsurance','complaint_or_appeal','external_operator'];const c=seal(s),h=frozen(c);passed(input(c,release(c),h.history));const op=release(c);op.signatures.pop();held(input(c,op,h.history),'MISSING_SIGNATURES');});
for(const [name,mutate,reason] of [
 ['missing feature',(s:any)=>s.coverage.pop(),'INCOMPLETE_FEATURE_CATALOGUE'],
 ['duplicate feature',(s:any)=>s.coverage[1].id=s.coverage[0].id,'INVALID_COVERAGE'],
 ['invented feature',(s:any)=>s.coverage[0].id='optional-made-up','INCOMPLETE_FEATURE_CATALOGUE'],
 ['licence-held capability disguised by case N/A',(s:any)=>Object.assign(s.coverage[0],{capability:'HELD',case_status:'NOT_APPLICABLE',reason:'Not applicable'}),'CAPABILITY_HELD'],
 ['N/A without reason',(s:any)=>s.coverage[0].case_status='NOT_APPLICABLE','UNREVIEWED_CASE_EXCEPTION'],
 ['not-run without impact',(s:any)=>Object.assign(s.coverage[0],{case_status:'NOT_RUN',reason:'Source absent',impact:''}),'UNREVIEWED_COVERAGE'],
 ['unreviewed contribution',(s:any)=>s.coverage[0].review_ref=null,'UNREVIEWED_COVERAGE'],
 ['fake live source',(s:any)=>s.coverage[0].mode='LIVE','SOURCE_MODE'],
 ['missing original',(s:any)=>s.originals=[],'MISSING_ORIGINAL'],
 ['missing custody',(s:any)=>s.originals[0].custody_refs=[],'MISSING_CUSTODY'],
 ['cross-case source',(s:any)=>s.originals[0].scope.case_id='SYN-other','CROSS_SCOPE'],
 ['cross-plane contribution',(s:any)=>s.coverage[0].scope.plane_id='SYN-other','CROSS_SCOPE'],
 ['missing finding source',(s:any)=>s.findings[0].source_ids=['SYN-absent'],'MISSING_FINDING_SOURCE'],
 ['unreviewed finding',(s:any)=>s.findings[0].review_ref=null,'UNREVIEWED_FINDING'],
 ['unsupported fact verdict',(s:any)=>s.findings[0].classification='PROVEN_FRAUD','UNREVIEWED_FINDING'],
 ['missing limitation',(s:any)=>s.findings[0].limitations='','UNREVIEWED_FINDING'],
 ['material finding omitted',(s:any)=>s.artifacts[0].finding_ids=[],'MATERIAL_FINDING_OMITTED'],
 ['missing disclosure entry',(s:any)=>s.disclosures=[],'INCOMPLETE_DISCLOSURES'],
 ['unreviewed exclusion',(s:any)=>Object.assign(s.disclosures[0],{decision:'WITHHOLD',artifact_id:null,reason:''}),'UNREVIEWED_DISCLOSURE'],
 ['changed unredacted annexure',(s:any)=>s.artifacts[1].utf8='Altered original','INVALID_DISCLOSURE'],
 ['missing privacy domain',(s:any)=>s.controls=s.controls.filter((c:any)=>c.id!=='data_subject_rights'),'MISSING_GOVERNANCE_DOMAIN'],
 ['held legal-hold control',(s:any)=>s.controls.find((c:any)=>c.id==='retention_legal_hold').status='HELD','UNREVIEWED_GOVERNANCE'],
 ['unknown context',(s:any)=>s.contexts=['invented-bypass'],'INVALID_CONTEXTS'],
 ['wrong finance schedule',(s:any)=>s.financial_balances=[{bank_reconciled_minor:'999999'}],'FINANCIAL_SCHEDULE_MISMATCH'],
 ['wrong finance insurer',(s:any)=>s.financial_postings.insurer_id='SYN-other','FINANCIAL_SCOPE'],
 ['unacknowledged real data',(s:any)=>s.synthetic=false,'SYNTHETIC_ACK_REQUIRED'],
 ['unknown format version',(s:any)=>s.version='next','UNSUPPORTED_VERSION'],
 ['unknown snapshot field',(s:any)=>s.secret='must not silently include','INVALID_SHAPE'],
 ['version2 without predecessor',(s:any)=>s.report_version=2,'INVALID_CORRECTION'],
] as const) test('snapshot refuses '+name,()=>{const s=snapshot();mutate(s);assert.throws(()=>seal(s),new RegExp(reason));});
test('case-specific not-run preserves complete capability coverage and explicit impact',()=>{const s=snapshot();Object.assign(s.coverage[0],{case_status:'NOT_RUN',reason:'No applicable source for this fictional case',impact:'No method result available, excluded from assertions.'});const c=seal(s);assert.equal(c.snapshot.coverage.length,34);assert.equal(c.snapshot.coverage[0].capability,'SCENARIO_AVAILABLE');});
test('reviewed adverse material and contradictions remain in main report coverage',()=>{const s=snapshot();s.findings.push({...structuredClone(s.findings[0]),id:'SYN-benign',statement:'Benign explanation conflicts with inference.',classification:'INFERENCE',adverse_to_case:true,contradicts:['SYN-observation']});s.findings[0].contradicts=['SYN-benign'];assert.throws(()=>seal(s),/CONTRADICTION_OMITTED|MATERIAL_FINDING_OMITTED/);s.artifacts[0].finding_ids.push('SYN-benign');assert.equal(seal(s).snapshot.findings.length,2);});
test('internal original/custody hashes are not in the disclosure descriptor',()=>{const s=snapshot();s.disclosures[0]={id:'SYN-original',decision:'WITHHOLD',artifact_id:null,reason:'Fictional protected privilege; summary reviewed without annexure.',review_ref:'SYN-privilege'};s.artifacts.pop();const c=seal(s);assert.equal(c.manifest.originals.length,1);assert.equal('originals' in c.disclosure_manifest,false);assert.equal('snapshot_sha256' in c.disclosure_manifest,false);assert(!JSON.stringify(c.disclosure_manifest).includes(c.manifest.originals[0].sha256));});
test('withheld source cannot slip into an annexure',()=>{const s=snapshot();Object.assign(s.disclosures[0],{decision:'WITHHOLD',artifact_id:null});assert.throws(()=>seal(s),/WITHHELD_SOURCE_EXPORTED/);});
for(const [name,mutate,reason] of [
 ['missing counsel',(i:any)=>i.command.operation.reviews=i.command.operation.reviews.filter((r:any)=>r.role!=='legal_counsel'),'MISSING_REVIEWS'],
 ['missing Information Officer',(i:any)=>i.command.operation.reviews=i.command.operation.reviews.filter((r:any)=>r.role!=='information_officer_privacy'),'MISSING_REVIEWS'],
 ['blank witness signature',(i:any)=>i.command.operation.signatures[1].signature_ref='','MISSING_SIGNATURES'],
 ['missing witness signature',(i:any)=>i.command.operation.signatures.pop(),'MISSING_SIGNATURES'],
 ['modified after signature',(i:any)=>i.command.operation.signatures[0].manifest_sha256='0'.repeat(64),'SIGNATURE_BINDING'],
 ['review for different bytes',(i:any)=>i.command.operation.reviews[0].manifest_sha256='0'.repeat(64),'REVIEW_BINDING'],
 ['review for different disclosure',(i:any)=>i.command.operation.reviews[0].disclosure_manifest_sha256='0'.repeat(64),'REVIEW_BINDING'],
 ['expired review at equality',(i:any)=>i.command.operation.reviews[0].valid_until=now,'REVIEW_AUTHORITY'],
 ['not-yet-valid review',(i:any)=>i.command.operation.reviews[0].valid_from='2026-11-29T10:00:00.001Z','REVIEW_AUTHORITY'],
 ['revoked review',(i:any)=>i.command.operation.reviews[0].revoked=true,'REVIEW_AUTHORITY'],
 ['policy revision drift',(i:any)=>i.command.context.authority_revision=2,'REVIEW_AUTHORITY'],
 ['preparer self review',(i:any)=>i.command.operation.reviews[0].actor_id='SYN-preparer','MAKER_CHECKER'],
 ['operator self review',(i:any)=>i.command.operation.reviews[0].actor_id='SYN-operator','MAKER_CHECKER'],
 ['one actor masquerading as two independent domains',(i:any)=>i.command.operation.reviews[1].actor_id=i.command.operation.reviews[0].actor_id,'MAKER_CHECKER'],
 ['cross-insurer review',(i:any)=>i.command.operation.reviews[0].scope.insurer_id='SYN-other','CROSS_SCOPE'],
 ['wrong audience after review',(i:any)=>i.command.operation.delivery.recipient_ids.push('SYN-new-recipient'),'DELIVERY_REVIEW_BINDING'],
 ['empty recipients',(i:any)=>i.command.operation.delivery.recipient_ids=[],'INVALID_RECIPIENTS'],
 ['extra exported original',(i:any)=>i.command.operation.delivery.artifact_ids.push('SYN-original'),'INVALID_EXPORT_ALLOWLIST'],
 ['incomplete export',(i:any)=>i.command.operation.delivery.artifact_ids.pop(),'INVALID_EXPORT_ALLOWLIST'],
 ['cross-purpose delivery',(i:any)=>i.command.operation.delivery.scope.purpose_ref='SYN-marketing','CROSS_SCOPE'],
 ['missing human release intent',(i:any)=>i.command.operation.delivery.human_release_ref='','INVALID_RECIPIENTS'],
 ['unknown report',(i:any)=>i.command.operation.candidate_sha256='0'.repeat(64),'UNKNOWN_REPORT'],
 ['history truncation',(i:any)=>i.history=[],'HISTORY_HEAD_MISMATCH'],
 ['history modification',(i:any)=>i.history[0].command.operation.candidate.snapshot.artifacts[0].utf8+='altered','HISTORY_INTEGRITY'],
 ['wrong protected head',(i:any)=>i.expected_head='0'.repeat(64),'HISTORY_HEAD_MISMATCH'],
 ['historical time rollback',(i:any)=>i.command.context.observed_at='2026-11-29T09:59:59.999Z','HISTORY_TIME_ORDER'],
 ['cross-plane command',(i:any)=>i.command.context.scope.plane_id='SYN-other','CROSS_SCOPE'],
 ['unacknowledged authority',(i:any)=>i.not_actual_authority=false,'SYNTHETIC_ACK_REQUIRED'],
] as const) test('release refuses '+name,()=>{const {i}=ready();mutate(i);held(i,reason);});
test('cannot upgrade a valid draft to authorised by flipping output flags',()=>{const c=structuredClone(seal(snapshot()));c.release_authorised=true;assert.throws(()=>verify(c),/REPORT_INTEGRITY/);});
test('changing rendered bytes requires a new digest and all new approvals',()=>{const {c,i}=ready();const s=structuredClone(c.snapshot);s.artifacts[0].utf8+='New text';const changed=seal(s);const h=frozen(changed);i.history=h.history;i.expected_head=h.head;i.command.operation.candidate_sha256=changed.manifest_sha256;held(i,'REVIEW_BINDING');});
test('old self-consistent history cannot be reanchored under protected original head',()=>{const {i}=ready();const altered=structuredClone(i.history[0].command.operation.candidate.snapshot);altered.artifacts[0].utf8+='Tampered';const h=frozen(seal(altered));i.history=h.history;held(i,'HISTORY_HEAD_MISMATCH');});
test('a report release is not replayed as a second release',()=>{const {c,i}=ready(),r=passed(i);held(input(c,release(c),r.history),'REPORT_NOT_RELEASABLE');});
test('withdrawal preserves old bytes and creates every-recipient pending work, not sent messages',()=>{const {c,w}=withdrawn();assert.equal(w.reports[0].status,'WITHDRAWN');assert.deepEqual(w.reports[0].notification_work_items,[{recipient_id:'SYN-recipient',ack_ref:null}]);assert.deepEqual(w.history[0].command.operation.candidate,c);held(input(c,release(c),w.history),'REPORT_NOT_RELEASABLE');});
test('correction cannot overwrite an already released version',()=>{const {c,i}=ready(),r=passed(i),next=replacement(c);held(input(next,{kind:'freeze',candidate:next},r.history),'CORRECTION_REQUIRES_WITHDRAWAL');});
test('replacement release blocks until actual-recipient scenario notice evidence is recorded',()=>{const {c,w}=withdrawn(),next=replacement(c);const f=passed(input(next,{kind:'freeze',candidate:next},w.history));held(input(next,release(next),f.history),'CORRECTION_NOTICE_PENDING');const n=passed(input(c,{kind:'acknowledge_notice',candidate_sha256:c.manifest_sha256,recipient_id:'SYN-recipient',notice_ref:'SYN-notice-receipt'},f.history));const r=passed(input(next,release(next),n.history));assert.equal(r.reports[0].replacement_sha256,next.manifest_sha256);assert.equal(r.reports[1].status,'SCENARIO_RELEASE_RECORDED_NOT_AUTHORISED');});
test('notice to another recipient or missing proof cannot clear correction hold',()=>{const {c,w}=withdrawn();for(const [recipient_id,notice_ref] of [['SYN-other','SYN-notice'],['SYN-recipient','']])held(input(c,{kind:'acknowledge_notice',candidate_sha256:c.manifest_sha256,recipient_id,notice_ref},w.history),'INVALID_NOTICE');});
test('cannot evade ancestor notices through an unreleased intermediate replacement',()=>{const {c,w}=withdrawn(),second=replacement(c);const f=passed(input(second,{kind:'freeze',candidate:second},w.history));const w2=passed(input(second,{kind:'withdraw',candidate_sha256:second.manifest_sha256,reason:'Another correction.'},f.history));const third=replacement(second),f3=passed(input(third,{kind:'freeze',candidate:third},w2.history));held(input(third,release(third),f3.history),'CORRECTION_NOTICE_PENDING');});
test('a predecessor cannot fork into two replacement versions',()=>{const {c,w}=withdrawn(),second=replacement(c);const f=passed(input(second,{kind:'freeze',candidate:second},w.history));const s=structuredClone(second.snapshot);s.artifacts[0].utf8+='Fork';const fork=seal(s);held(input(fork,{kind:'freeze',candidate:fork},f.history),'CORRECTION_REQUIRES_WITHDRAWAL');});
test('version1 cannot restart an existing report lineage',()=>{const c=seal(snapshot()),f=frozen(c);const s=structuredClone(c.snapshot);s.artifacts[0].utf8+='Different version1';const fork=seal(s);held(input(fork,{kind:'freeze',candidate:fork},f.history),'FORKED_REPORT_LINEAGE');});
test('replacement must preserve case, kind and adjacent version',()=>{const {c,w}=withdrawn();for(const mutate of [(s:any)=>s.scope.case_id='SYN-other',(s:any)=>s.report_version=4,(s:any)=>{s.kind='manager';s.artifacts[0].kind='manager_report';}]){const s=structuredClone(replacement(c).snapshot);mutate(s);if(s.scope.case_id==='SYN-other'){for(const row of [...s.coverage,...s.originals,...s.findings,...s.artifacts])row.scope.case_id='SYN-other';}const next=seal(s);held(input(next,{kind:'freeze',candidate:next},w.history),s.scope.case_id==='SYN-other'?'CROSS_SCOPE':'INVALID_PREDECESSOR');}});
test('revision rollback cannot resurrect earlier grants in later history',()=>{const {c,w}=withdrawn();const next=replacement(c),i=input(next,{kind:'freeze',candidate:next},w.history);i.command.context.authority_revision=2;const f=passed(i);held(input(next,release(next),f.history),'AUTHORITY_REVISION_ROLLBACK');});
test('financial schedule is derived from exact lifecycle and requires original source links',()=>{const s=snapshot();s.financial_postings.identities=[{id:'SYN-pay',insurer_id:scope().insurer_id,kind:'settlement',namespace:'SYN-bank',reference:'SYN-tx',currency:'ZAR',principal_minor:'10000',resolution:'resolved'}];s.financial_postings.events=[{id:'SYN-payment',kind:'settlement',insurer_id:scope().insurer_id,claim_id:scope().case_id,currency:'ZAR',amount_minor:'10000',evidence_ref:'SYN-original',command_receipt_ref:'SYN-command',identity_id:'SYN-pay',source_event_key:'SYN-source-event'}];s.financial_balances=financeReplay(s.financial_postings).balances;const c=seal(s);assert.equal(c.snapshot.financial_balances[0].bank_reconciled_minor,'0');s.financial_postings.events[0].evidence_ref='SYN-missing';s.financial_balances=financeReplay(s.financial_postings).balances;assert.throws(()=>seal(s),/MISSING_FINANCIAL_SOURCE/);});
test('unsupported serialization refuses hidden accessors, sparse arrays, invalid unicode and fractional money',()=>{for(const change of [(s:any)=>Object.defineProperty(s,'hidden',{value:true}),(s:any)=>{Object.defineProperty(s,'prepared_by',{get(){throw Error('Accessor executed');},enumerable:true});},(s:any)=>s.artifacts[0].utf8='\ud800',(s:any)=>s.coverage[0].source_ids=Array(1),(s:any)=>s.report_version=1.5]){const s=snapshot();change(s);assert.throws(()=>seal(s),/INVALID_SERIALIZATION/);}});
test('all caller-owned receipts can be fabricated: positive output still cannot be trusted runtime authority',()=>{const {c,i}=ready();assert(i.command.operation.signatures.every((s:any)=>s.signature_ref.startsWith('SYN-')));const r=passed(i);assert.equal(r.release_authorised,false);assert.equal(r.runtime_authorised,false);assert.equal(c.manifest.classification,'PROTECTED_INTERNAL_SYNTHETIC_DRAFT');});
test('prototype has no runtime import, storage, network, real clock, signer or automatic filing',()=>{const s=fs.readFileSync('scripts/report-release-proposal.mjs','utf8');for(const forbidden of [/from ['"]node:fs/,/fetch\(/,/Date\.now\(/,/process\.env/,/from ['"].*server/,/from ['"].*src\//,/createSign\(/,/\.writeFile/])assert(!forbidden.test(s),String(forbidden));});
for(const domain of ['purpose_lawful_basis','access_security_incidents','retention_legal_hold','financial_reconciliation','fairness_complaints']) test('mandatory '+domain+' cannot be made N/A to evade review',()=>{const s=snapshot();s.controls.find((c:any)=>c.id===domain).status='NOT_APPLICABLE';assert.throws(()=>seal(s),/MANDATORY_GOVERNANCE/);});
for(const [flag,domain] of [['external_operator','operator_contracts'],['cross_border','cross_border_transfer'],['special_information','special_personal_information'],['children_information','children_information']]) test(flag+' context prevents contradictory privacy N/A',()=>{const s=snapshot();s.contexts=[flag];s.controls.find((c:any)=>c.id===domain).status='NOT_APPLICABLE';assert.throws(()=>seal(s),/CONTEXT_GOVERNANCE/);});
test('model risk and actuarial owners join the review set when models/pricing/reserving apply',()=>{const s=snapshot();s.contexts=['model_assisted','pricing_or_reserving','cross_border','special_information','children_information'];const c=seal(s),h=frozen(c),op=release(c);assert(op.reviews.some((r:any)=>r.role==='actuarial'));assert(op.reviews.some((r:any)=>r.role==='model_risk'));assert.equal(op.reviews.filter((r:any)=>r.role==='information_officer_privacy').length,1);passed(input(c,op,h.history));op.reviews=op.reviews.filter((r:any)=>r.role!=='model_risk');held(input(c,op,h.history),'MISSING_REVIEWS');});
test('non-court withheld material requires counsel review context as well as privacy',()=>{const s=snapshot('investigator');s.disclosures[0]={id:'SYN-original',decision:'WITHHOLD',artifact_id:null,reason:'Fictional privilege review',review_ref:'SYN-privilege'};s.artifacts.pop();assert.throws(()=>seal(s),/MISSING_LEGAL_CONTEXT/);s.contexts=['privileged_material'];const c=seal(s),h=frozen(c);const op=release(c);passed(input(c,op,h.history));op.reviews=op.reviews.filter((r:any)=>r.role!=='legal_counsel');held(input(c,op,h.history),'MISSING_REVIEWS');});
for(const [name,mutate] of [
 ['original bytes',(c:any)=>c.snapshot.originals[0].utf8+='tampered'],
 ['manifest hash',(c:any)=>c.manifest_sha256='0'.repeat(64)],
 ['artifact size',(c:any)=>c.manifest.artifacts[0].byte_length++],
 ['protected original omitted',(c:any)=>c.manifest.originals=[]],
 ['disclosure descriptor',(c:any)=>c.disclosure_manifest.artifacts.pop()],
 ['extra candidate property',(c:any)=>c.unknown='not part of contract'],
] as const) test('independent rebuild rejects '+name,()=>{const c=structuredClone(seal(snapshot()));mutate(c);assert.throws(()=>verify(c),/REPORT_INTEGRITY|INVALID_DISCLOSURE|INVALID_SHAPE/);});
test('corrected version cannot reuse the original signatures or recipient approvals',()=>{const {c,w}=withdrawn(),next=replacement(c);const f=passed(input(next,{kind:'freeze',candidate:next},w.history));const n=passed(input(c,{kind:'acknowledge_notice',candidate_sha256:c.manifest_sha256,recipient_id:'SYN-recipient',notice_ref:'SYN-notice'},f.history));const op=release(next);op.signatures=release(c).signatures;held(input(next,op,n.history),'SIGNATURE_BINDING');});
test('missing correction reason cannot create a superseding version',()=>{const c=seal(snapshot()),s=structuredClone(replacement(c).snapshot);s.correction_reason='';assert.throws(()=>seal(s),/INVALID_CORRECTION/);});
test('empty or unsupported consequential operations cannot cause external actions',()=>{const c=seal(snapshot()),f=frozen(c);for(const kind of ['file_in_court','send_demand','delete_original','submit_portal','overwrite_report'])held(input(c,{kind,candidate_sha256:c.manifest_sha256},f.history),'UNSUPPORTED_OPERATION');});
test('calling an unchanged original a redacted copy is refused',()=>{const s=snapshot();s.artifacts[1].kind='redacted_copy';s.disclosures[0].decision='REDACT';assert.throws(()=>seal(s),/INVALID_DISCLOSURE/);s.artifacts[1].utf8='Fictional reviewed minimised extract, still not automatically safe.';assert.equal(seal(s).snapshot.disclosures[0].decision,'REDACT');});
test('exact withheld original bytes cannot masquerade as the main report',()=>{const s=snapshot();s.disclosures[0]={id:'SYN-original',decision:'WITHHOLD',artifact_id:null,reason:'Fictional privilege decision',review_ref:'SYN-privilege'};s.artifacts.pop();s.artifacts[0].utf8=s.originals[0].utf8;assert.throws(()=>seal(s),/WITHHELD_SOURCE_EXPORTED/);});
