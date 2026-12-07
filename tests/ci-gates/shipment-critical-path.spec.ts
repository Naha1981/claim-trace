// Planning consistency only, not feature/DB/release acceptance.
import test from'node:test';import assert from'node:assert/strict';import fs from'node:fs';
const read=(name:string)=>JSON.parse(fs.readFileSync('docs/delivery/'+name,'utf8'));
const plan=()=>read('shipment-critical-path.json');
test('shipment plan retains every required capability and all-feature report contribution without reclassifying acceptance',()=>{
 const p=plan(),inventory=read('feature-inventory.json'),shipment=read('shipment-requirements.json'),architecture=read('target-architecture.json');
 const ids=(rows:any[],key='id')=>rows.map(r=>r[key]).sort();
 assert.deepEqual(ids(p.features),ids(inventory.features));assert.deepEqual(ids(p.features),ids(shipment.capability_dispositions));assert.deepEqual(ids(p.features),ids(architecture.feature_report_matrix,'feature_id'));assert.equal(new Set(ids(p.features)).size,p.features.length);
 const packages=new Set(p.packages.map((r:any)=>r.id));for(const f of p.features){assert(packages.has(f.primary_completion_package));assert.equal(f.required_report_package,'SHIP-05');assert.equal(f.historical_classification_not_reaudited,inventory.features.find((r:any)=>r.id===f.id).status);assert(f.remaining_acceptance_work.length>20);for(const ref of f.current_checked_source_refs)assert(fs.statSync(ref).isFile(),ref);}
});
test('shipment plan has a finite acyclic seven-package path with explicit tasks, dependencies, owners and finish conditions',()=>{
 const p=plan();assert.deepEqual(p.packages.map((r:any)=>r.id),['SHIP-01','SHIP-02','SHIP-03','SHIP-04','SHIP-05','SHIP-06','SHIP-07']);const seen=new Set();
 for(const r of p.packages){for(const dep of r.depends_on)assert(seen.has(dep),'unknown or forward/cyclic dependency '+dep);assert(r.tasks.length>=3);assert(r.done_when.length>=2);assert(r.acceptance_owners.length>=2);assert(r.engineering_owner);assert(r.engineering_can_start);for(const ref of r.code_refs)assert(fs.statSync(ref).isFile(),ref);seen.add(r.id);}
 assert.equal(p.next_engineering_package,'SHIP-01');assert.deepEqual(p.packages.at(-1).depends_on,['SHIP-06']);assert.equal(p.features.find((f:any)=>f.id==='maps').primary_completion_package,'SHIP-07');
});
test('shipment plan assigns every production DB gate exactly once and preserves both six-month stages',()=>{
 const p=plan(),db=read('persistence-readiness.json'),shipment=read('shipment-requirements.json');const assigned=p.packages.flatMap((r:any)=>r.db_gate_ids);assert.equal(new Set(assigned).size,assigned.length);assert.deepEqual(assigned.sort(),db.acceptance_requirements.map((r:any)=>r.id).sort());assert.deepEqual(p.stage_contract.required_stage_ids,shipment.stages.map((r:any)=>r.id));assert.equal(p.stage_contract.historical_review_months,6);assert.equal(p.stage_contract.live_pilot_months,6);assert.equal(p.stage_contract.future_outcomes_already_completed,false);
});
test('shipment source trace is explicitly historical existence evidence rather than a new functional audit',()=>{
 const p=plan(),inventory=read('feature-inventory.json');const refs=[...new Set(inventory.features.flatMap((f:any)=>f.source_paths))].sort();assert.deepEqual(Object.keys(p.source_trace_check.source_sha256).sort(),refs);assert.equal(p.source_trace_check.checked_unique_source_file_count,refs.length);assert.match(p.source_commit,/^[a-f0-9]{40}$/);for(const [ref,hash]of Object.entries(p.source_trace_check.source_sha256)){assert(fs.statSync(ref).isFile(),ref);assert.match(String(hash),/^[a-f0-9]{64}$/);}assert.match(p.source_trace_check.method,/not an end-to-end feature audit/);
});
test('shipment plan cannot declare implementation approval, a delivery date or future pilot outcomes',()=>{
 const p=plan();assert.equal(p.schema_version,1);assert.equal(p.design_disposition,'CHANGES_REQUIRED_NOT_APPROVED');assert.equal(p.calendar_forecast,null);assert.match(p.forecast_status,/NOT_BASELINED/);assert.equal(p.release_authorised_by_this_plan,false);assert.equal(p.production_or_live_change_made,false);assert(p.external_decision_handoff.length>=4);for(const r of p.external_decision_handoff){assert.equal(r.assigned_person,null);assert(r.owner_function&&r.decision);}assert.match(fs.readFileSync('server/releasePolicy.ts','utf8'),/LIVE_DATA_RELEASE_BLOCKED/);
});
