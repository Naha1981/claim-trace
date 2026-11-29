import test from'node:test';import assert from'node:assert/strict';import express from'express';import{hostedExecutorRoutes}from'./hostedExecutor';
test('hosted browser routes require a real principal, same-origin write and deny CFO mutations',async()=>{const app=express();app.use(express.json());let principal:{id:string;role:string}|null=null;app.use('/hosted',hostedExecutorRoutes(()=>principal));const s=app.listen(0,'127.0.0.1');await new Promise<void>(r=>s.once('listening',r));const base='http://127.0.0.1:'+(s.address()as any).port;const req=(p:string,b?:unknown,origin=base)=>fetch(base+'/hosted/'+p,{method:b?'POST':'GET',headers:{origin,'content-type':'application/json'},...(b?{body:JSON.stringify(b)}:{})});try{assert.equal((await req('status')).status,401);principal={id:'cfo',role:'finance_cfo'};assert.equal((await req('status')).status,200);assert.equal((await req('approve-batch',{approve:true,kind:'portal_draft',review_sha:'a'.repeat(40)})).status,403);principal={id:'thabiso',role:'head_of_forensics'};assert.equal((await req('approve-batch',{approve:true},'https://other.invalid')).status,403);assert.equal((await req('approve-batch',{approve:false,kind:'portal_draft'})).status,400);assert.equal((await req('approve-batch',{approve:true,kind:'arbitrary_url'})).status,400);assert.equal((await req('runs/not-a-uuid')).status,400);assert.equal((await req('runs/not-a-uuid/seal',{approve:true})).status,400);assert.equal((await req('runs/bad/original/bad')).status,404)}finally{s.close()}});

test('hosted worker wiring matches the checked-in workflow and runner (no silent drift)', async () => {
  const { readFileSync, existsSync } = await import('node:fs');
  const src = readFileSync(new URL('./hostedExecutor.ts', import.meta.url), 'utf8');
  const wf = readFileSync(new URL('../.github/workflows/synthetic-approved-batch.yml', import.meta.url), 'utf8');
  const m = /REPO='([^']+)',WORKFLOW='([^']+)'/.exec(src);
  assert.ok(m, 'REPO and WORKFLOW constants declared');
  assert.equal(m[1], 'Naha1981/claim-trace', 'current repo name (old name redirects and breaks POST dispatch)');
  assert.ok(existsSync(new URL('../.github/workflows/' + m[2], import.meta.url)), 'workflow file exists: ' + m[2]);
  const runPrefix = /display_title==='([^']+)' \+ ?rec\.id|display_title==='([^']+)'\+id/.exec(src);
  assert.ok(runPrefix, 'run display_title prefix used');
  const prefix = (runPrefix[1] || runPrefix[2]).replace(/-$/, '');
  assert.ok(wf.includes('run-name: ' + prefix + '-'), 'workflow run-name matches the prefix the server looks for');
  assert.ok(wf.includes('name: ' + prefix + '-'), 'workflow artifact name matches the prefix the server looks for');
  assert.ok(wf.includes('node hosted-batch.mjs'), 'workflow runs the portal runner');
  assert.ok(existsSync(new URL('../portal-runner/hosted-batch.mjs', import.meta.url)), 'portal-runner/hosted-batch.mjs is checked in');
  assert.ok(existsSync(new URL('../portal-runner/package.json', import.meta.url)), 'portal-runner/package.json is checked in');
  assert.ok(wf.includes('workflow_dispatch'), 'workflow is human-dispatched only');
});
