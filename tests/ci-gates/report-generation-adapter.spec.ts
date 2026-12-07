import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {prepareSyntheticCanonicalReport as prepare, renderSyntheticReportHtml} from '../../scripts/report-generation-adapter.mjs';
import {REPORT_FEATURES} from '../../scripts/report-release-proposal.mjs';
import {reportAdapterFixture as fixture} from '../fixtures/reportAdapter';
const held=async(f:any,reason?:string)=>{const r=await prepare(f.request,f.ports);assert.equal(r.status,'HELD',JSON.stringify(r));assert.equal(r.runtime_authorised,false);assert.equal(r.release_authorised,false);assert.equal(r.external_disclosure_eligible,false);assert.equal(r.internal_html,null);assert.equal(r.internal_snapshot,null);assert.equal(r.internal_manifest,null);if(reason)assert.equal(r.reason,reason);return r;};
for(const kind of ['manager','investigator'])test(kind+' projection → verified original → rendered HTML → immutable internal manifest',async()=>{const f=fixture(kind),before=JSON.stringify(f.projection),r=await prepare(f.request,f.ports);assert.equal(r.status,'SYNTHETIC_INTERNAL_REPORT_PREPARED',r.reason!);assert.equal(r.release_authorised,false);assert.equal(r.runtime_authorised,false);assert.equal(r.external_disclosure_eligible,false);assert.equal('candidate' in r,false);assert.equal('disclosure_manifest' in r,false);assert.equal(r.internal_snapshot!.renderer_ref,'claimtrace-internal-html-v1');assert.deepEqual(f.counts,{snapshot:2,source:1,authority:2});assert.equal(JSON.stringify(f.projection),before);for(const feature of REPORT_FEATURES)assert(r.internal_html!.includes(feature));const artifact=r.internal_manifest!.artifacts[0];assert.equal(artifact.sha256,createHash('sha256').update(r.internal_html!).digest('hex'));assert.equal(artifact.byte_length,Buffer.byteLength(r.internal_html!));});
test('rendered output is deterministic and escapes untrusted strings, without external resources or executable markup',async()=>{const f=fixture(),a=await prepare(f.request,f.ports),b=await prepare(f.request,f.ports);assert.equal(a.internal_html,b.internal_html);assert.equal(a.internal_manifest_sha256,b.internal_manifest_sha256);assert.match(a.internal_html!,/&lt;script&gt;/);assert.doesNotMatch(a.internal_html!,/<script|<iframe|src=|href=|onclick=/i);assert.match(a.internal_html!,/Content-Security-Policy/);assert.match(a.internal_html!,/No financial postings. No zero-value result/);assert.match(a.internal_html!,/SYNTHETIC DRAFT NOT RELEASED/);});
test('court renderer refuses until the case/forum/template/signature design is approved',async()=>{await held(fixture('court'),'COURT_RENDERER_NOT_APPROVED');});
for(const [name,mutate,reason]of[
 ['unacknowledged customer data',(f:any)=>f.request.not_customer_data=false,'SYNTHETIC_ACK_REQUIRED'],
 ['wrong report identity',(f:any)=>{f.request.selector.report_id='SYN-other';f.authority.selector_sha256='0'.repeat(64);},'AUTHORITY_BINDING'],
 ['revoked draft access',(f:any)=>f.authority.decision='DENY','DRAFT_AUTHORITY_HELD'],
 ['authority for release, not internal drafting',(f:any)=>f.authority.action='release_report_artifact','DRAFT_AUTHORITY_HELD'],
 ['cross-case authority',(f:any)=>f.authority.scope.case_id='SYN-other','AUTHORITY_BINDING'],
 ['expiry at equality',(f:any)=>f.authority.valid_until=f.authority.observed_at,'AUTHORITY_EXPIRED'],
 ['wrong preparer',(f:any)=>f.authority.actor_id='SYN-other','PREPARER_BINDING'],
 ['projection changed',(f:any)=>f.projection.snapshot.findings[0].statement='Changed source','SNAPSHOT_CHANGED'],
 ['missing original descriptor',(f:any)=>{f.projection.original_objects=[];f.refresh();},'SOURCE_LIMIT'],
 ['original bytes smuggled into metadata',(f:any)=>{f.projection.snapshot.originals[0].utf8='fabricated';f.refresh();},'SOURCE_BYTES_IN_PROJECTION'],
 ['duplicate source descriptor',(f:any)=>{f.projection.original_objects.push({...f.projection.original_objects[0]});f.refresh();},'SOURCE_COMPLETENESS'],
 ['rendered bytes smuggled into snapshot',(f:any)=>{f.projection.snapshot.artifacts[0].utf8='<h1>invented</h1>';f.refresh();},'RENDER_TARGET'],
 ['missing required capability',(f:any)=>{f.projection.snapshot.coverage.pop();f.refresh();},'INCOMPLETE_FEATURE_CATALOGUE'],
 ['unbound financial cash',(f:any)=>{f.projection.snapshot.financial_balances=[{recognised_recovery_minor:'999999'}];f.refresh();},'FINANCIAL_SCHEDULE_MISMATCH'],
 ['oversize descriptor',(f:any)=>{f.projection.original_objects[0].byte_length=2097153;f.refresh();},'INVALID_SOURCE_DESCRIPTOR'],
 ['unknown request field',(f:any)=>f.request.release=true,'INVALID_SHAPE'],
]as const)test('adapter holds '+name,async()=>{const f=fixture();mutate(f);await held(f,reason);});
test('wrong source bytes/hash/length/scope/id/object are held without partial report output',async()=>{for(const change of [(o:any)=>o.utf8+='tamper',(o:any)=>o.scope.insurer_id='SYN-other',(o:any)=>o.id='SYN-wrong',(o:any)=>o.object_ref='SYN-wrong']){const f=fixture(),read=f.ports.readOriginal;f.ports.readOriginal=async()=>{const o=await read();change(o);return o;};await held(f);}});
test('snapshot revision drift during asynchronous source reads is detected',async()=>{const f=fixture(),read=f.ports.readOriginal;f.ports.readOriginal=async()=>{const o=await read();f.projection.revision++;return o;};await held(f,'SNAPSHOT_CHANGED');});
for(const field of ['session_epoch','policy_revision','actor_id','valid_until'])test('late authority drift '+field+' withholds all generated output',async()=>{const f=fixture(),read=f.ports.readAuthority;f.ports.readAuthority=async()=>{const a:any=await read();if(f.counts.authority===2)a[field]=field==='policy_revision'?2:field==='valid_until'?'2026-11-29T10:31:00.000Z':'SYN-changed';return a;};await held(f,'AUTHORITY_CHANGED');});
test('abort before read and while an original is in flight withholds result',async()=>{for(const early of [true,false]){const f=fixture(),c=new AbortController();f.request.signal=c.signal;if(early)c.abort();else {const read=f.ports.readOriginal;f.ports.readOriginal=async()=>{const o=await read();c.abort();return o;};}await held(f,'ABORTED');if(early)assert.deepEqual(f.counts,{snapshot:0,source:0,authority:0});}});
test('read-port failures fail closed without error data or partial artifact fields',async()=>{for(const key of ['readSnapshot','readOriginal','readAuthority']){const f=fixture();f.ports[key]=async()=>{throw Error('Fictional read unavailable');};await held(f);}});
test('missing material/adverse finding coverage is not replaced with plausible generated prose',async()=>{const f=fixture();f.projection.snapshot.artifacts[0].finding_ids=[];f.refresh();await held(f,'MATERIAL_FINDING_OMITTED');});
test('standalone renderer is not a legal/source/authority validator',()=>{const f=fixture();const s=f.projection.snapshot;assert.match(renderSyntheticReportHtml(s),/fictional review references only/i);assert.equal(f.counts.authority,0);});
test('standalone renderer cannot bypass the court-renderer hold',()=>{assert.throws(()=>renderSyntheticReportHtml(fixture('court').projection.snapshot),/COURT_RENDERER_NOT_APPROVED/);});
