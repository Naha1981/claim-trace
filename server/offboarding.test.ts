// Fictional accounts only. Direct in-memory PGlite; no environment database URL is opened.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AsyncLocalStorage } from 'node:async_hooks';
import { gunzipSync } from 'node:zlib';
import { pgliteDb } from './reconciliation';
import { IdentityRepo } from './identityDb';
import { migrateCoreDb, scoped } from './coreDb';
import { identityRoutes, initIdentityDb, disableIdentityDb, resetIdentityStore, identityUserFromBearer, totp } from './identity';
import { tenantReviewArchive, offboardingRoutes } from './offboarding';
import { NahaShieldStore, type AppStateSnapshot } from './store';
import { claimRoutingState } from './claimRouting';
import { runAsAuditActor } from './auditActor';
import { auditMetadata } from './auditPrivacy';

const password = 'Fictional-D6-only-2026';
test('D6: durable erasure, immutable legacy history, hold/admin/tenant checks, and secret-free archive', async t => {
  const db = await pgliteDb(); await migrateCoreDb(db);
  await db.exec('CREATE TABLE users(user_id text PRIMARY KEY,org_id text,display_name text,active boolean)');
  resetIdentityStore(); await initIdentityDb(db);
  const context = new AsyncLocalStorage<string>();
  const ws = (t: string) => 'ws_' + t;
  const snapshots = new Map<string, AppStateSnapshot>();
  const root = fs.mkdtempSync(path.join(os.tmpdir(),'ct-d6-unit-'));
  const original = new NahaShieldStore('ws_' + 'd6'.repeat(16), { empty: true, kind: 'tenant', orgName: 'Fictional D6' });
  (original as unknown as {stateFile:string}).stateFile=path.join(root,'state.json'); await original.init();
  const snapshot = () => snapshots.get(context.getStore()!)!;
  const store = { getSnapshot: snapshot, auditForExport: async () => snapshot().audit_log, logAudit: async () => ({}) } as unknown as NahaShieldStore;
  let erasureWorkspace='';
  const app=express(); app.use(express.json()); app.use('/api/v1/auth',identityRoutes({workspace:()=>erasureWorkspace}));
  app.use((req,_res,next) => context.run(identityUserFromBearer(req.headers.authorization)?.tenant_id ?? '',next));
  app.use('/api/settings/offboarding',offboardingRoutes({store,workspace:()=>ws(context.getStore()!),workspaceForTenant:ws}));
  const server=app.listen(0);await new Promise<void>(r=>server.once('listening',r));const base=`http://127.0.0.1:${(server.address() as {port:number}).port}`;
  async function call(p:string,method='GET',body?:unknown,token?:string){const r=await fetch(base+p,{method,headers:{'content-type':'application/json',...(token?{authorization:`Bearer ${token}`}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});return {status:r.status,body:r.headers.get('content-type')?.includes('gzip')?JSON.parse(gunzipSync(Buffer.from(await r.arrayBuffer())).toString()):await r.json()};}
  const post=(p:string,b:unknown,t?:string)=>call('/api/v1/auth'+p,'POST',b,t);
  try {
    const a=await post('/signup',{email:'admin@fictional-d6.test',password,tenant_name:'Fictional Alpha',display_name:'DO-NOT-SEAL-NAME'});const at=a.body.access_token,tenant=a.body.tenant.tenant_id;
    erasureWorkspace=ws(tenant);
    const b=await post('/signup',{email:'other@fictional-d6.test',password,tenant_name:'Fictional Beta'});const bt=b.body.access_token;
    const worker=await post('/users',{email:'worker@fictional-d6.test',password,role:'investigator'},at);const id=worker.body.user.user_id;
    await db.query('INSERT INTO users VALUES($1,$2,$3,true)',[id,ws(tenant),'MUTABLE-CORE-NAME']);
    const login=await post('/login',{email:'worker@fictional-d6.test',password});const wt=login.body.access_token;
    const mfa=await post('/mfa/setup',{},wt);assert.equal((await post('/mfa/enable',{code:totp(mfa.body.secret_base32)},wt)).status,200);
    let audit=(await call('/api/v1/auth/audit','GET',undefined,at)).body.items;
    assert.doesNotMatch(JSON.stringify(audit),/DO-NOT-SEAL-NAME|fictional-d6.test|Fictional Alpha/);assert.equal(audit[0].details.actor_role,'insurer_admin');
    const legacy={name:'LEGACY-NAME-REMAINS',email:'legacy@fictional-d6.test'};
    await scoped(db,{service:true},q=>q.query("INSERT INTO identity_audit(audit_id,tenant_id,actor_id,action,details,at) VALUES('legacy_d6',$1,$2,'legacy', $3::jsonb, now())",[tenant,id,JSON.stringify(legacy)]));
    const confirmation={confirmation:'ERASE DISABLED PROFILE',hold_review_confirmed:true};
    assert.equal((await post(`/users/${id}/erase-profile`,confirmation,at)).status,409,'active user blocked');
    assert.equal((await post(`/users/${a.body.user.user_id}/erase-profile`,confirmation,at)).body.error.code,'LAST_ADMIN');
    assert.equal((await post(`/users/${id}/erase-profile`,confirmation,wt)).status,403);
    assert.equal((await post(`/users/${id}/erase-profile`,confirmation,bt)).status,404);
    await post(`/users/${id}/status`,{status:'disabled'},at);
    assert.equal((await post(`/users/${id}/erase-profile`,{},at)).status,400);
    await scoped(db,{service:true},q=>q.query('UPDATE identity_users SET profile_hold=true, display_name=$2 WHERE user_id=$1',[id,'MUTABLE-NAME']));
    assert.equal((await post(`/users/${id}/erase-profile`,confirmation,at)).body.error.code,'PROFILE_HELD');
    await scoped(db,{service:true},q=>q.query('UPDATE identity_users SET profile_hold=false WHERE user_id=$1',[id]));
    await scoped(db,{service:true},q=>q.query('UPDATE identity_tenants SET profile_hold=true WHERE tenant_id=$1',[tenant]));
    assert.equal((await post(`/users/${id}/erase-profile`,confirmation,at)).body.error.code,'PROFILE_HELD');
    await scoped(db,{service:true},q=>q.query('UPDATE identity_tenants SET profile_hold=false WHERE tenant_id=$1',[tenant]));
    const mode=process.env.CLAIMTRACE_DATA_MODE;process.env.CLAIMTRACE_DATA_MODE='insurer';
    try{assert.equal((await post(`/users/${id}/erase-profile`,confirmation,at)).body.error.code,'LEGAL_REVIEW_REQUIRED');}finally{if(mode===undefined)delete process.env.CLAIMTRACE_DATA_MODE;else process.env.CLAIMTRACE_DATA_MODE=mode;}
    // A second admin request must not reactivate a target during the awaited hold check.
    let release!: () => void; let entered!: () => void;
    const ready = new Promise<void>(r => { entered = r; }); const wait = new Promise<void>(r => { release = r; });
    const hook = t.mock.method(IdentityRepo.prototype, 'profileHeld', async () => { entered(); await wait; return false; });
    try {
      const racing = post(`/users/${id}/erase-profile`,confirmation,at); await ready;
      assert.equal((await post(`/users/${id}/status`,{status:'active'},at)).status,200);
      release(); assert.equal((await racing).status,409);
    } finally { release(); hook.mock.restore(); }
    await post(`/users/${id}/status`,{status:'disabled'},at);
    const erased=await post(`/users/${id}/erase-profile`,confirmation,at);assert.equal(erased.status,200,JSON.stringify(erased.body));
    assert.deepEqual((await db.query('SELECT display_name,active FROM users WHERE user_id=$1',[id])).rows,[{display_name:'Erased user',active:false}]);
    const rows=await scoped(db,{service:true},q=>q.query<any>('SELECT * FROM identity_users WHERE user_id=$1',[id]));const row=rows.rows[0];
    assert.equal(row.password_hash,'');assert.equal(row.display_name,null);assert.deepEqual(row.mfa,{enabled:false});assert.equal(row.status,'disabled');assert.ok(row.erased_at);assert.notEqual(row.email,'worker@fictional-d6.test');
    assert.equal(Number((await scoped(db,{service:true},q=>q.query<any>('SELECT count(*) AS n FROM identity_sessions WHERE user_id=$1',[id]))).rows[0].n),0);
    assert.equal((await call('/api/v1/auth/me','GET',undefined,wt)).status,401);
    assert.equal((await post('/refresh',{refresh_token:login.body.refresh_token})).status,401);
    assert.equal((await post(`/users/${id}/status`,{status:'active'},at)).status,409);
    assert.equal((await post(`/users/${id}/reset-link`,{},at)).status,409);
    const after=await scoped(db,{service:true},q=>q.query<any>("SELECT details FROM identity_audit WHERE audit_id='legacy_d6'"));assert.deepEqual(after.rows[0].details,legacy);
    await assert.rejects(scoped(db,{service:true},q=>q.query("UPDATE identity_audit SET action='changed' WHERE audit_id='legacy_d6'")),/AUDIT_APPEND_ONLY/);
    resetIdentityStore();await initIdentityDb(db);assert.equal((await post(`/users/${id}/status`,{status:'active'},at)).status,409,'erasure survives restart');
    const snap=structuredClone(original.getSnapshot());snap.org_id=ws(tenant);
    const seed=structuredClone(original.getSnapshot());
    // Populate deliberately secret-bearing records; only the fixed metadata projection may leave.
    snap.claims_preview=[{claim_id:'claim-a',policy_ref:'policy-a',claim_amount:100,submitted_at:'2026-11-01T00:00:00Z',status:'open',deceased_alias:'DO-NOT-EXPORT-NAME',routing_source:{api_key:'DO-NOT-EXPORT-KEY'}} as never];
    snap.evidence_items=[{org_id:ws(tenant),evidence_id:'e-a',case_ref:'claim-a',title:'DO-NOT-EXPORT-SECRET',evidence_tag:'Unknown',attachment_meta:{token:'DO-NOT-EXPORT-TOKEN'}} as never,{org_id:ws(b.body.tenant.tenant_id),evidence_id:'CROSS-TENANT',evidence_tag:'Unknown'} as never];
    snap.audit_log=[{org_id:ws(tenant),audit_id:'aa',actor_id:'legacy@fictional-d6.test',actor_role:'insurer_admin',action:'STATE_READ',object_id:'claim-a',details:{password:'DO-NOT-EXPORT-PASSWORD',mfa:'DO-NOT-EXPORT-MFA',api_key:'DO-NOT-EXPORT-KEY'}} as never];
    snap.decisions=[{org_id:ws(tenant),decision_id:'d1',target_ref:'claim-a',reviewer_id:id,reviewer_role:'insurer_admin',target_type:'claim_deferment',selected_action:'review',counsel_note:'DO-NOT-EXPORT-NOTE'} as never];
    snap.ledger_entries=[{entry_id:'l1',case_ref:'claim-a',amount_at_stake:100,description:'DO-NOT-EXPORT-NOTE',basis:'Live'} as never];
    snapshots.set(tenant,snap);snapshots.set(b.body.tenant.tenant_id,{...seed,org_id:ws(b.body.tenant.tenant_id)});
    const out=await call('/api/settings/offboarding/export','GET',undefined,at);assert.equal(out.status,200,JSON.stringify(out.body));
    const text=JSON.stringify(out.body);assert.doesNotMatch(text,/DO-NOT-EXPORT|CROSS-TENANT|legacy@|LEGACY-NAME-REMAINS|MUTABLE-NAME/);
    assert.deepEqual(out.body.manifest.included,['claims','routing','decisions','evidence_metadata','savings_ledger','audit_trail']);assert.equal(out.body.manifest.counts.claims,1);assert.equal(out.body.manifest.counts.evidence_metadata,1);assert.equal(out.body.manifest.destructive_offboarding,'blocked');assert.ok(out.body.manifest.omitted.length>=8);
    const empty=await call('/api/settings/offboarding/export','GET',undefined,bt);assert.equal(empty.body.data.claims.length,0);
    assert.equal((await call('/api/settings/offboarding/export')).status,401);
    const co=await post('/users',{email:'reader@fictional-d6.test',password,role:'investigator'},at);assert.equal(co.status,201);const reader=await post('/login',{email:'reader@fictional-d6.test',password});
    assert.equal((await call('/api/settings/offboarding/export','GET',undefined,reader.body.access_token)).status,403);
    assert.equal((await call('/api/settings/offboarding/organisation','DELETE',undefined,at)).status,409);
    assert.match(text,/FAIS s18|5-year/);assert.match(text,/POPIA legal review is required before production/);
    const safe=tenantReviewArchive(tenant,snap,claimRoutingState('no-other-workspace'),[]);assert.equal(safe.data.routing.assessments.length,0);
    audit=(await call('/api/v1/auth/audit','GET',undefined,at)).body.items;assert.ok(audit.some((a:any)=>a.action==='identity.profile_erased'));
  } finally { await new Promise<void>(r=>server.close(()=>r()));disableIdentityDb();resetIdentityStore();await db.close();fs.rmSync(root,{recursive:true,force:true}); }
});

test('D6: NEW operational writes use user_id/real role and omit raw profile fields; history is not edited', async () => {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'ct-d6-audit-'));const store=new NahaShieldStore('ws_' + 'a6'.repeat(16),{empty:true,kind:'tenant',orgName:'Fictional'});(store as unknown as {stateFile:string}).stateFile=path.join(root,'state.json');await store.init();
  try{const legacy=await store.logAudit({actor_id:'usr_old',actor_role:'underwriter',action:'OLD',object_type:'test',object_id:'old'});const before=JSON.stringify(legacy);
  const row=await runAsAuditActor({user_id:'usr_new',role:'insurer_admin',email:'new@fictional-d6.test'},()=>store.logAudit({actor_id:'new@fictional-d6.test',actor_role:'underwriter',action:'NEW',object_type:'test',object_id:'new@fictional-d6.test',details:{display_name:'RAW-PROFILE-NAME',nested:{email:'new@fictional-d6.test'},note:'by new@fictional-d6.test'}}));
  assert.equal(row.actor_id,'usr_new');assert.equal(row.actor_role,'insurer_admin');assert.doesNotMatch(JSON.stringify(row),/new@fictional-d6.test|RAW-PROFILE-NAME/);assert.equal(JSON.stringify(store.getSnapshot().audit_log.find(a=>a.audit_id===legacy.audit_id)),before);
  assert.deepEqual(auditMetadata({password:'x',api_key:'y',count:1}),{count:1});
  }finally{fs.rmSync(root,{recursive:true,force:true});}
});
