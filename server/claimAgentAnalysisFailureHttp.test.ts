import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';

// Own middleware key/workspace state even outside the diagnostic baseline runner.
const root=fs.mkdtempSync(path.join(os.tmpdir(),'ct-analysis-latch-http-'));
const previous=process.env.NAHASHIELD_DATA_DIR;
process.env.NAHASHIELD_DATA_DIR=path.join(root,'data');
after(() => { fs.rmSync(root,{ recursive:true,force:true }); if(previous===undefined) delete process.env.NAHASHIELD_DATA_DIR; else process.env.NAHASHIELD_DATA_DIR=previous; });
const { NahaShieldStore }=await import('./store');
const { workspaceIsolation }=await import('./workspaceIsolation');

test('analysis-outcome failure cannot pass original-store health; another selected synthetic workspace remains available', async t => {
  const original=new NahaShieldStore('ws_'+'ea'.repeat(16)); await original.init();
  const snapshot=original.getSnapshot(); const run=snapshot.agent_runs[0]; assert(run,'seeded synthetic analysis fixture');
  const fault=t.mock.method(original,'logAudit',async () => { throw Error('PRIVATE_SYNTHETIC_ANALYSIS_FAILURE'); });
  try { await assert.rejects(original.recordClaimAgentRun({ claim_id:run.claim_id,agent_id:run.agent_id,prompt_text:'SYN',provider_label:'SYN',model_label:'SYN',brief:run.brief,proposals:[],actor_role:'head_of_forensics',actor_id:'SYN-reviewer' }),/PRIVATE_SYNTHETIC_ANALYSIS_FAILURE/); }
  finally { fault.mock.restore(); }
  const isolated=workspaceIsolation(original); const app=express(); let healthCalls=0;
  app.use('/api',isolated.middleware); app.get('/api/health',(_req,res) => { healthCalls++; res.json({ ok:true }); }); app.get('/api/probe',(_req,res) => res.json({ org:isolated.store.getSnapshot().org_id }));
  const server=app.listen(0,'127.0.0.1'); await new Promise<void>(resolve => server.once('listening',resolve));
  try {
    const url=`http://127.0.0.1:${(server.address() as { port:number }).port}`;
    const health=await fetch(url+'/api/health',{ signal:AbortSignal.timeout(5000) }); assert.equal(health.status,503); assert.deepEqual(await health.json(),{ error:'Workspace unavailable. No shared fallback was used.' }); assert.equal(healthCalls,0);
    const other=await fetch(url+'/api/probe',{ signal:AbortSignal.timeout(5000) }); assert.equal(other.status,200); assert.notEqual((await other.json()).org,snapshot.org_id);
  } finally { await new Promise<void>(resolve => server.close(() => resolve())); }
});
