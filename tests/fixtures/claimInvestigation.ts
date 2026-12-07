import {SYNTHETIC_CLAIMS_PREVIEW,SYNTHETIC_RECOVERY_CASES,DEFAULT_ORG_ID} from '../../db/seeds/syntheticData';
import {selectInvestigationSources,type SourceInvestigationReply} from '../../src/lib/engine/sourceInvestigation';
import {investigationSurfaceMessage,INVESTIGATION_PANELS} from '../../src/lib/engine/investigationSurface';
export function sourceSnapshot():any {
 const claim=structuredClone(SYNTHETIC_CLAIMS_PREVIEW[0]);
 const evidence=(id:string,summary:string)=>({evidence_id:id,org_id:DEFAULT_ORG_ID,case_ref:claim.claim_id,title:'Synthetic '+id,content_summary:summary,evidence_tag:'Unknown',source_adapter:'simulated-source',sha256_content:'a'.repeat(64),original_stored:false,unknown_secret:'DO_NOT_COPY'});
 return {org_id:DEFAULT_ORG_ID,claims_preview:[claim],evidence_items:[evidence('SYN-E1','Name: fictional A\nAmount: 100'),evidence('SYN-E2','Name: fictional B\nAmount: 100')],recovery_cases:[{...structuredClone(SYNTHETIC_RECOVERY_CASES[0]),case_id:'SYN-R1',claim_ref:claim.claim_id,policy_ref:claim.policy_ref}]};
}
export function sourceReply(body:{request_id:string;surface_id:string},snapshot=sourceSnapshot()):SourceInvestigationReply {
 return {version:1,claim_id:snapshot.claims_preview[0].claim_id,request_id:body.request_id,scope_fingerprint:'b'.repeat(64),snapshot_sha256:'c'.repeat(64),execution:{mode:'rules_only',provider:'ClaimTrace local rules',model:'layout-rules-v1',reason:'No model was called.'},layout_wire:investigationSurfaceMessage(body.surface_id,INVESTIGATION_PANELS),sources:selectInvestigationSources(snapshot,snapshot.claims_preview[0].claim_id),release_authorised:false,real_outcome_proven:false};
}
