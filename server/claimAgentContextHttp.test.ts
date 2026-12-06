import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { NahaShieldStore } from './store';
import { claimAgentContextHandler } from './claimAgentContextHttp';

const actor={ role:'head_of_forensics' as const,userId:'SYN-reader',displayName:'Synthetic Reader' };
const privateText='PRIVATE_SYNTHETIC_CONTEXT_DETAIL';
async function fixture(run: (store: NahaShieldStore,id: string) => Promise<void>) {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'ct-context-http-'));
  try { const store=new NahaShieldStore('ws_'+'eb'.repeat(16)); (store as any).stateFile=path.join(root,'state.json'); await store.init(); await run(store,store.getSnapshot().claims_preview[0].claim_id); }
  finally { fs.rmSync(root,{ recursive:true,force:true }); }
}
async function http(handler: express.RequestHandler,id: string,run: (call: (query?: string,target?: string) => Promise<{ status:number;body:any;cache:string|null;retry:string|null }>) => Promise<void>) {
  const app=express(); app.get('/api/claims/:claimId/agent-context',handler);
  const server=app.listen(0,'127.0.0.1'); await new Promise<void>(resolve => server.once('listening',resolve));
  try { await run(async (query='',target=id) => {
    const res=await fetch(`http://127.0.0.1:${(server.address() as { port:number }).port}/api/claims/${encodeURIComponent(target)}/agent-context${query}`,{ signal:AbortSignal.timeout(5000) });
    return { status:res.status,body:await res.json(),cache:res.headers.get('cache-control'),retry:res.headers.get('retry-after') };
  }); } finally { await new Promise<void>(resolve => server.close(() => resolve())); }
}
function failure(result: {status:number;body:any},status: number) { assert.equal(result.status,status); assert.deepEqual(Object.keys(result.body),['error']); assert(!JSON.stringify(result.body).includes(privateText)); }

test('unknown preflight context failure is redacted500 not raw404',t => fixture(async (store,id) => {
  const hook=t.mock.method(store,'getClaimAgentContext',() => { throw Error(privateText); });
  try { await http(claimAgentContextHandler(store,() => actor),id,async call => { failure(await call(),500); }); } finally { hook.mock.restore(); }
}));
test('unavailable store outranks missing claim and returns503',t => fixture(async (store,id) => {
  const hook=t.mock.method(store,'assertAvailable',() => { throw Error(privateText); });
  try { await http(claimAgentContextHandler(store,() => actor),id,async call => { failure(await call('',privateText),503); }); } finally { hook.mock.restore(); }
}));
test('audited refresh failure is503 not misleading404 or an internal disclosure',t => fixture(async (store,id) => {
  const hook=t.mock.method(store,'logAudit',async () => { throw Error(privateText); });
  try { await http(claimAgentContextHandler(store,() => actor),id,async call => { const result=await call('?audit=1'); failure(result,503); assert.match(result.body.error,/audit/i); }); } finally { hook.mock.restore(); }
}));
test('context failure after successful audit is503 even with a missing-claim-looking error',t => fixture(async (store,id) => {
  const read=store.getClaimAgentContext.bind(store); let reads=0;
  const hook=t.mock.method(store,'getClaimAgentContext',(target: string) => { if(++reads>1) throw Error(`Claim ${privateText} not found`); return read(target); });
  try { await http(claimAgentContextHandler(store,() => actor),id,async call => { failure(await call('?audit=1'),503); }); } finally { hook.mock.restore(); }
  assert(store.getSnapshot().audit_log.some(a => a.action==='CLAIM_AGENT_CONTEXT_FETCHED' && a.object_id===id));
}));
test('actor failure is caught as fixed500 without an escaped async rejection',() => fixture(async (store,id) => {
  const out={ status:200,body:undefined as any }; const res={ headersSent:false,setHeader:()=>{},status:(n:number) => { out.status=n;return res; },json:(v:unknown) => { out.body=v;return res; } };
  await assert.doesNotReject(async () => { await claimAgentContextHandler(store,() => { throw Error(privateText); })({ params:{ claimId:id },query:{} } as any,res as any,()=>{}); }); failure(out,500);
}));
test('known missing initial claim stays404 with fixed workspace text and no identifier disclosure',() => fixture(async (store,id) => {
  await http(claimAgentContextHandler(store,() => actor),id,async call => { failure(await call('',privateText),404); });
}));
test('healthy unaudited read retains top-level context and does not write a run/proposal/audit',() => fixture(async (store,id) => {
  const before=JSON.stringify(store.getSnapshot());
  await http(claimAgentContextHandler(store,() => actor),id,async call => { const result=await call(); assert.equal(result.status,200); assert.equal(result.body.ok,true); assert.equal(result.body.claim.claim_id,id); for(const key of ['proposals','runs','related_evidence','claim_audit_trail']) assert(Array.isArray(result.body[key])); });
  assert.equal(JSON.stringify(store.getSnapshot()),before);
}));
test('healthy audited refresh records selected actor once and includes its event in final context',() => fixture(async (store,id) => {
  const before=store.getSnapshot().audit_log.filter(a => a.action==='CLAIM_AGENT_CONTEXT_FETCHED').length;
  await http(claimAgentContextHandler(store,() => actor),id,async call => { const result=await call('?audit=1'); assert.equal(result.status,200); const event=result.body.claim_audit_trail.find((a:any) => a.action==='CLAIM_AGENT_CONTEXT_FETCHED'); assert(event); assert.equal(event.actor_id,actor.userId); assert.equal(event.actor_role,actor.role); assert.equal(event.details.claim_id,id); });
  assert.equal(store.getSnapshot().audit_log.filter(a => a.action==='CLAIM_AGENT_CONTEXT_FETCHED').length,before+1);
}));

test('audit persisted before rejection is uncertain503 with retained event, not rollback or a new store latch',t => fixture(async (store,id) => {
  const audit=store.logAudit.bind(store); const hook=t.mock.method(store,'logAudit',async (entry:Parameters<typeof audit>[0]) => { const result=await audit(entry); if(entry.action==='CLAIM_AGENT_CONTEXT_FETCHED') throw Error(privateText); return result; });
  try { await http(claimAgentContextHandler(store,() => actor),id,async call => { const result=await call('?audit=1'); failure(result,503); assert.match(result.body.error,/may already have been recorded/); assert.equal(result.cache,'private, no-store'); assert.equal(result.retry,null); }); }
  finally { hook.mock.restore(); }
  const state=JSON.parse(fs.readFileSync((store as any).stateFile,'utf8')); assert(state.audit_log.some((a:any) => a.action==='CLAIM_AGENT_CONTEXT_FETCHED' && a.object_id===id)); store.assertAvailable();
}));
test('unaudited final-read failure500 is not a missing initial claim404',t => fixture(async (store,id) => {
  const read=store.getClaimAgentContext.bind(store); let reads=0;
  const hook=t.mock.method(store,'getClaimAgentContext',(target:string) => { if(++reads>1) throw Error(`Claim ${privateText} not found`); return read(target); });
  try { await http(claimAgentContextHandler(store,() => actor),id,async call => { failure(await call(),500); }); } finally { hook.mock.restore(); }
}));
for(const unusual of [false,true]) test(`unusual initial-read exception uses fixed500 without secondary error or disclosure: ${unusual}`,t => fixture(async (store,id) => {
  const error=unusual ? Object.defineProperty(new Error(),'message',{ get:() => { throw Error(privateText); } }) : privateText;
  const hook=t.mock.method(store,'getClaimAgentContext',() => { throw error; });
  try { await http(claimAgentContextHandler(store,() => actor),id,async call => { failure(await call(),500); }); } finally { hook.mock.restore(); }
}));
test('actor error resembling missing claim is500 not domain404',() => fixture(async (store,id) => {
  const out={ status:200,body:undefined as any }; const res={ headersSent:false,setHeader:()=>{},status:(n:number) => { out.status=n;return res; },json:(v:unknown) => { out.body=v;return res; } };
  await claimAgentContextHandler(store,() => { throw Error(`Claim ${privateText} not found`); })({ params:{ claimId:id },query:{} } as any,res as any,()=>{}); failure(out,500);
}));
test('audit query remains strict and selected CFO actor is not replaced by hints; successes are private-no-store',() => fixture(async (store,id) => {
  const before=store.getSnapshot().audit_log.filter(a => a.action==='CLAIM_AGENT_CONTEXT_FETCHED').length;
  await http(claimAgentContextHandler(store,() => ({ ...actor,role:'finance_cfo' })),id,async call => {
    for(const query of ['?audit=0','?audit=true','?audit=','?audit=1&audit=1']) { const result=await call(query); assert.equal(result.status,200); assert.equal(result.cache,'private, no-store'); assert.equal(result.retry,null); assert.equal(store.getSnapshot().audit_log.filter(a => a.action==='CLAIM_AGENT_CONTEXT_FETCHED').length,before); }
    const result=await call('?audit=1&actor_id=SYN-spoof&role=head_of_forensics'); assert.equal(result.status,200);
    const event=result.body.claim_audit_trail.find((a:any) => a.action==='CLAIM_AGENT_CONTEXT_FETCHED'); assert.equal(event.actor_role,'finance_cfo'); assert.equal(event.actor_id,actor.userId);
  });
  assert.equal(store.getSnapshot().audit_log.filter(a => a.action==='CLAIM_AGENT_CONTEXT_FETCHED').length,before+1);
}));
test('already-sent headers do not trigger another response or escaped header exception',() => fixture(async (store,id) => {
  let sends=0; const res={ headersSent:true,setHeader:() => { throw Error(privateText); },status:() => { sends++;throw Error('Unexpected second response'); } };
  await assert.doesNotReject(async () => { await claimAgentContextHandler(store,() => actor)({ params:{ claimId:id },query:{} } as any,res as any,()=>{}); }); assert.equal(sends,0);
}));
test('availability lost while audit settles prevents final context read and returns audit uncertainty503',t => fixture(async (store,id) => {
  let unavailable=false; let reads=0; const read=store.getClaimAgentContext.bind(store); const audit=store.logAudit.bind(store);
  const available=t.mock.method(store,'assertAvailable',() => { if(unavailable) throw Error(privateText); });
  const reader=t.mock.method(store,'getClaimAgentContext',(target:string) => { reads++;return read(target); });
  const writer=t.mock.method(store,'logAudit',async (entry:Parameters<typeof audit>[0]) => { const result=await audit(entry); unavailable=true;return result; });
  try { await http(claimAgentContextHandler(store,() => actor),id,async call => { const result=await call('?audit=1'); failure(result,503); assert.match(result.body.error,/access-audit/); }); assert.equal(reads,1); }
  finally { available.mock.restore();reader.mock.restore();writer.mock.restore(); }
}));
test('production mounts tested context factory on unchanged GET path after workspace middleware',() => {
  const source=fs.readFileSync('server.ts','utf8'); const at=source.indexOf("app.get('/api/claims/:claimId/agent-context', claimAgentContextHandler(store, getActorContext))"); assert(at>0); assert(at>source.indexOf("app.use('/api',isolation.middleware)"));
});
