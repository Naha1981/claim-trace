import { createHash } from 'node:crypto';
import { REPORT_CONTRACT_VERSION, REPORT_FEATURES, REPORT_CONTROL_DOMAINS } from '../../scripts/report-release-proposal.mjs';
import { FINANCIAL_CONTRACT_VERSION } from '../../scripts/financial-lifecycle-proposal.mjs';
import { REPORT_ADAPTER_VERSION, reportProjectionDigest, reportSelectorDigest } from '../../scripts/report-generation-adapter.mjs';
export function reportAdapterFixture(kind='manager'):any {
  const scope={insurer_id:'SYN-insurer',plane_id:'SYN-plane',case_id:'SYN-case',portfolio_id:'SYN-portfolio',purpose_ref:'SYN-internal-review'};
  const source='SYNTHETIC original — café. A benign alternative, not verified fraud.';
  const snapshot:any={version:REPORT_CONTRACT_VERSION,synthetic:true,not_customer_data:true,not_actual_authority:true,report_id:'SYN-report',report_version:1,kind,scope,prepared_by:'SYN-author',build_ref:'SYN-build',renderer_ref:'SYN-placeholder-renderer',contexts:[],
    coverage:REPORT_FEATURES.map(id=>({id,scope:{...scope},capability:'SCENARIO_AVAILABLE',case_status:'APPLICABLE',mode:'SYNTHETIC',method_ref:'SYN-method-'+id,source_ids:['SYN-original'],finding_ids:['SYN-finding'],reason:null,impact:'Synthetic only; unverified original-source truth.',review_ref:'SYN-contribution-review'})),
    originals:[{id:'SYN-original',scope:{...scope},acquisition_ref:'SYN-acquisition',authority_ref:'SYN-source-authority',custody_refs:['SYN-custody'],retention_ref:'SYN-retention'}],
    findings:[{id:'SYN-finding',scope:{...scope},classification:'INFERENCE',statement:'Fictional inference <script>alert("not executed")</script>',source_ids:['SYN-original'],material:true,adverse_to_case:true,review_ref:'SYN-review',limitations:'No verified conclusion; innocent alternatives retained.',contradicts:[]}],
    disclosures:[{id:'SYN-original',decision:'WITHHOLD',artifact_id:null,reason:'Protected internal disclosure rationale.',review_ref:'SYN-disclosure-review'}],
    artifacts:[{id:'SYN-document',scope:{...scope},kind:kind+'_report',source_ids:['SYN-original'],finding_ids:['SYN-finding']}],
    controls:REPORT_CONTROL_DOMAINS.map(id=>({id,status:'REVIEWED_SCENARIO',reason:'Fictional review only.',review_ref:'SYN-domain-review'})),
    financial_postings:{version:FINANCIAL_CONTRACT_VERSION,synthetic:true,not_customer_data:true,not_actual_finance_authority:true,insurer_id:scope.insurer_id,identities:[],events:[]},financial_balances:[],supersedes_sha256:null,correction_reason:null};
  snapshot.contexts=kind==='court'?[]:['privileged_material'];
  const projection={revision:1,snapshot,original_objects:[{id:'SYN-original',object_ref:'SYN-object',sha256:createHash('sha256').update(source).digest('hex'),byte_length:Buffer.byteLength(source)}]};
  const selector={scope:{...scope},report_id:'SYN-report',report_version:1,expected_revision:1,expected_projection_sha256:reportProjectionDigest(projection)};
  const request={version:REPORT_ADAPTER_VERSION,synthetic:true,not_customer_data:true,not_actual_authority:true,selector};
  const authority={synthetic:true,decision:'ALLOW_SYNTHETIC_DRAFT',action:'prepare_internal_report_draft',scope:{...scope},actor_id:'SYN-author',session_epoch:'SYN-session1',policy_revision:1,selector_sha256:reportSelectorDigest(selector),observed_at:'2026-11-29T10:00:00.000Z',valid_until:'2026-11-29T10:30:00.000Z'};
  const counts={snapshot:0,source:0,authority:0};
  const ports={readSnapshot:async()=>{counts.snapshot++;return structuredClone(projection);},readOriginal:async()=>{counts.source++;return {id:'SYN-original',object_ref:'SYN-object',scope:{...scope},utf8:source};},readAuthority:async()=>{counts.authority++;return structuredClone(authority);}};
  const refresh=()=>{selector.expected_projection_sha256=reportProjectionDigest(projection);authority.selector_sha256=reportSelectorDigest(selector);};
  return {scope,source,projection,request,authority,ports,counts,refresh};
}
