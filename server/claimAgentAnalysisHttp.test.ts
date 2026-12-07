import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { NahaShieldStore } from './store';
import { claimAgentAnalysisHandler } from './claimAgentAnalysisHttp';
import type { FreeModelChainReply } from './freeModelChain';

const actor = { role: 'head_of_forensics' as const, userId: 'SYN-reviewer', displayName: 'Synthetic Reviewer' };
const privateText = 'PRIVATE_SYNTHETIC_ANALYSIS_DRIVER_DETAIL';
const offline = async (): Promise<FreeModelChainReply> => { throw Error('SYN model offline'); };
async function fixture(run: (store: NahaShieldStore, claimId: string) => Promise<void>) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-analysis-http-'));
  const store = new NahaShieldStore('ws_' + 'e8'.repeat(16));
  (store as any).stateFile = path.join(root, 'state.json');
  try { await store.init(); await run(store, store.getSnapshot().claims_preview[0].claim_id); }
  finally { fs.rmSync(root, { recursive: true, force: true }); }
}
async function invoke(handler: express.RequestHandler, claimId: string, body: unknown = {}) {
  const out = { status: 200, body: undefined as any, headers: {} as Record<string, unknown> };
  const res = {
    headersSent: false,
    setHeader: (key: string, value: unknown) => { out.headers[key.toLowerCase()] = value; },
    status: (code: number) => { out.status = code; return res; },
    json: (value: unknown) => { out.body = value; return res; },
  };
  // Await the actual async production handler directly for red tests, so the
  // old rejected promise is observed rather than crashing an Express4 server.
  await handler({ params: { claimId }, body } as any, res as any, () => { throw Error('Unexpected next'); });
  return out;
}
function failure(result: Awaited<ReturnType<typeof invoke>>, status: number) {
  assert.equal(result.status, status); assert.deepEqual(Object.keys(result.body), ['error']);
  assert(!JSON.stringify(result.body).includes(privateText));
}

test('analysis recording failure after actual run publication is caught as redacted503', t => fixture(async (store, id) => {
  const before = store.getSnapshot().agent_runs.length;
  const audit = store.logAudit.bind(store);
  const hook = t.mock.method(store, 'logAudit', async (entry: Parameters<NahaShieldStore['logAudit']>[0]) => { if (entry.action === 'CLAIM_AGENT_ANALYSIS_RUN') throw Error(privateText); return audit(entry); });
  try {
    let result!: Awaited<ReturnType<typeof invoke>>;
    await assert.doesNotReject(async () => { result = await invoke(claimAgentAnalysisHandler(store, () => actor, offline),id); });
    failure(result,503); assert.match(result.body.error,/do not (retry|submit)/i);
  } finally { hook.mock.restore(); }
  assert.equal((store as any).state.agent_runs.length,before+1,'actual publication survives; no rollback');
  assert.throws(() => store.getSnapshot(),/STORE_UNAVAILABLE/);
}));
test('post-record context failure is caught503 even with a not-found-looking message', t => fixture(async (store,id) => {
  const get = store.getClaimAgentContext.bind(store); let reads = 0;
  const hook = t.mock.method(store,'getClaimAgentContext',(claimId: string) => { if (++reads > 1) throw Error(`Claim ${privateText} not found`); return get(claimId); });
  try { let result!: Awaited<ReturnType<typeof invoke>>; await assert.doesNotReject(async () => { result = await invoke(claimAgentAnalysisHandler(store,() => actor,offline),id); }); failure(result,503); }
  finally { hook.mock.restore(); }
}));
test('unknown preflight read failure is redacted500 not raw404', t => fixture(async (store,id) => {
  const hook = t.mock.method(store,'getClaimAgentContext',() => { throw Error(privateText); });
  try { failure(await invoke(claimAgentAnalysisHandler(store,() => actor,offline),id),500); } finally { hook.mock.restore(); }
}));
test('unavailable instance wins over missing claim and is503', t => fixture(async (store) => {
  const hook = t.mock.method(store,'assertAvailable',() => { throw Error(privateText); });
  try { failure(await invoke(claimAgentAnalysisHandler(store,() => actor,offline),'SYN-missing'),503); } finally { hook.mock.restore(); }
}));
test('actor lookup failure is caught and redacted500, not an unhandled async rejection', () => fixture(async (store,id) => {
  let result!: Awaited<ReturnType<typeof invoke>>;
  await assert.doesNotReject(async () => { result = await invoke(claimAgentAnalysisHandler(store,() => { throw Error(privateText); },offline),id); }); failure(result,500);
}));
test('known missing preflight claim remains404 with fixed text', () => fixture(async store => {
  const result = await invoke(claimAgentAnalysisHandler(store,() => actor,offline),privateText);
  failure(result,404);
}));
test('deterministic fallback still returns201 and pending human-gated proposals', () => fixture(async (store,id) => {
  const result = await invoke(claimAgentAnalysisHandler(store,() => actor,offline),id);
  assert.equal(result.status,201); assert.equal(result.body.ok,true);
  assert.equal(result.body.run.provider_label,'Deterministic NahaShield Engine');
  assert.equal(result.body.run.model_label,'claims-rules-v1'); assert.equal(result.body.context.claim.claim_id,id);
  assert(result.body.created_proposals.every((p: any) => p.status==='pending' && p.committed_ref===null));
}));
test('successful model synthesis retains201 response labels and recorded selected actor', () => fixture(async (store,id) => {
  const model = async (): Promise<FreeModelChainReply> => ({ text: 'SYN narrative only', provider: 'SYN-provider', model: 'SYN-model', attempts: [] });
  const result = await invoke(claimAgentAnalysisHandler(store,() => actor,model),id,{ agent_id: 'investigator_lead',prompt:'SYN prompt' });
  assert.equal(result.status,201); assert.equal(result.body.run.brief.narrative_summary,'SYN narrative only');
  assert.equal(result.body.run.provider_label,'SYN-provider + Deterministic Engine'); assert.equal(result.body.run.requested_by_id,actor.userId);
}));

async function http(handler: express.RequestHandler, id: string, run: (call: (body?: unknown, target?: string) => Promise<{ status: number; body: any; cache: string | null; retry: string | null }>) => Promise<void>) {
  const app = express(); app.use(express.json()); app.post('/api/claims/:claimId/agent-analyze',handler);
  const server = app.listen(0,'127.0.0.1'); await new Promise<void>(resolve => server.once('listening',resolve));
  try { await run(async (body = {}, target = id) => {
    const response = await fetch(`http://127.0.0.1:${(server.address() as { port: number }).port}/api/claims/${encodeURIComponent(target)}/agent-analyze`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(5000) });
    return { status: response.status, body: await response.json(), cache: response.headers.get('cache-control'), retry: response.headers.get('retry-after') };
  }); } finally { await new Promise<void>(resolve => server.close(() => resolve())); }
}
test('real HTTP catches post-publication audit failure503 without leaking or applying proposals', t => fixture(async (store,id) => {
  const before = store.getSnapshot(); const audit = store.logAudit.bind(store);
  const hook = t.mock.method(store,'logAudit',async (entry: Parameters<NahaShieldStore['logAudit']>[0]) => { if (entry.action==='CLAIM_AGENT_ANALYSIS_RUN') throw Error(privateText); return audit(entry); });
  try { await http(claimAgentAnalysisHandler(store,() => actor,offline),id,async call => {
    const result = await call(); assert.equal(result.status,503); assert.match(result.body.error,/do not (retry|submit)/i); assert(!JSON.stringify(result.body).includes(privateText));
    assert.equal(result.cache,'private, no-store'); assert.equal(result.retry,null);
  }); } finally { hook.mock.restore(); }
  const after = (store as any).state; assert.equal(after.agent_runs.length,before.agent_runs.length+1);
  assert.equal(after.evidence_items.length,before.evidence_items.length);
  const disk = JSON.parse(fs.readFileSync((store as any).stateFile,'utf8')); assert.equal(disk.agent_runs[0].run_id,after.agent_runs[0].run_id);
  assert(after.agent_proposals.filter((p: any) => p.run_id===after.agent_runs[0].run_id).every((p: any) => p.status==='pending'));
  assert.throws(() => store.assertAvailable(),/STORE_UNAVAILABLE/); // Same-instance refusal, NOT durable quarantine/recovery authority.
}));
test('real HTTP catches response context failure after a recorded analysis', t => fixture(async (store,id) => {
  const get = store.getClaimAgentContext.bind(store); let count = 0;
  const hook = t.mock.method(store,'getClaimAgentContext',(target: string) => { if (++count>1) throw Error(`Claim ${privateText} not found`); return get(target); });
  try { await http(claimAgentAnalysisHandler(store,() => actor,offline),id,async call => { const result = await call(); assert.equal(result.status,503); assert(!JSON.stringify(result.body).includes(privateText)); }); }
  finally { hook.mock.restore(); }
  assert(store.getSnapshot().agent_runs.length>0);
}));
test('real HTTP missing preflight claim404 has fixed text and never calls model or recorder', t => fixture(async (store,id) => {
  let models = 0; let writes = 0; const record = store.recordClaimAgentRun.bind(store);
  const hook = t.mock.method(store,'recordClaimAgentRun',async (p: Parameters<typeof record>[0]) => { writes++; return record(p); });
  try { await http(claimAgentAnalysisHandler(store,() => actor,async () => { models++; return offline(); }),id,async call => { const result = await call({},privateText); assert.equal(result.status,404); assert(!JSON.stringify(result.body).includes(privateText)); }); }
  finally { hook.mock.restore(); }
  assert.equal(models,0); assert.equal(writes,0);
}));
test('selected CFO can still analyze but body actor hints cannot replace selected identity; defaults and400character trim retained', () => fixture(async (store,id) => {
  const result = await invoke(claimAgentAnalysisHandler(store,() => ({ ...actor,role:'finance_cfo' }),offline),id,{ agent_id:'SYN-unknown',prompt:'  '+'s'.repeat(450)+'  ',actor_id:'SYN-spoof',role:'head_of_forensics' });
  assert.equal(result.status,201); assert.equal(result.body.run.agent_id,'investigator_lead'); assert.equal(result.body.run.prompt_text,'s'.repeat(400));
  assert.equal(result.body.run.requested_by_role,'finance_cfo'); assert.equal(result.body.run.requested_by_id,actor.userId);
  assert(result.body.created_proposals.every((p: any) => p.status==='pending' && p.committed_ref===null));
}));
test('availability lost while model settles prevents recording even when model failure falls back', t => fixture(async (store,id) => {
  let unavailable = false; let writes = 0;
  const hook = t.mock.method(store,'assertAvailable',() => { if (unavailable) throw Error(privateText); });
  const record = t.mock.method(store,'recordClaimAgentRun',async () => { writes++; throw Error('Should not record'); });
  try { const result = await invoke(claimAgentAnalysisHandler(store,() => actor,async () => { unavailable=true; throw Error('SYN provider offline'); }),id); failure(result,503); assert.equal(writes,0); }
  finally { hook.mock.restore(); record.mock.restore(); }
}));
for (const unusual of [false,true]) test(`unusual preflight exception gets fixed500, not a disclosure or secondary rejection: ${unusual}`, t => fixture(async (store,id) => {
  const error = unusual ? Object.defineProperty(new Error(),'message',{ get: () => { throw Error(privateText); } }) : privateText;
  const hook = t.mock.method(store,'getClaimAgentContext',() => { throw error; });
  try { failure(await invoke(claimAgentAnalysisHandler(store,() => actor,offline),id),500); } finally { hook.mock.restore(); }
}));
test('not-found-looking actor failure is not classified as a missing claim', () => fixture(async (store,id) => {
  failure(await invoke(claimAgentAnalysisHandler(store,() => { throw Error(`Claim ${privateText} not found`); },offline),id),500);
}));
test('already-sent headers do not cause another JSON response or unhandled header error', () => fixture(async (store,id) => {
  let jsonCalls = 0; const res = { headersSent:true,setHeader:() => { throw Error(privateText); },status:() => { throw Error('No second response'); },json:() => { jsonCalls++; } };
  await assert.doesNotReject(async () => { await claimAgentAnalysisHandler(store,() => actor,offline)({ params:{ claimId:id },body:{} } as any,res as any,() => {}); }); assert.equal(jsonCalls,0);
}));
test('empty optional model reply retains deterministic labels and success201', () => fixture(async (store,id) => {
  const result = await invoke(claimAgentAnalysisHandler(store,() => actor,async () => ({ text:'  ',provider:'SYN-provider',model:'SYN-model',attempts:[] })),id);
  assert.equal(result.status,201); assert.equal(result.body.run.provider_label,'Deterministic NahaShield Engine');
}));
test('dispatched recorder error is conservatively503 even if the stub performed no known effect', t => fixture(async (store,id) => {
  const before = JSON.stringify(store.getSnapshot()); const hook = t.mock.method(store,'recordClaimAgentRun',async () => { throw Error(`Claim ${privateText} not found`); });
  try { failure(await invoke(claimAgentAnalysisHandler(store,() => actor,offline),id),503); } finally { hook.mock.restore(); }
  assert.equal(JSON.stringify(store.getSnapshot()),before); store.assertAvailable();
}));
test('production mounts the tested factory after workspace selection and holds unreviewed model narratives', () => {
  const source = fs.readFileSync('server.ts','utf8');
  const at = source.indexOf("app.post('/api/claims/:claimId/agent-analyze', claimAgentAnalysisHandler(store, getActorContext, holdClaimAffectingModelReply))");
  assert(at>source.indexOf("app.use('/api',isolation.middleware)")); assert(at>0);
});
