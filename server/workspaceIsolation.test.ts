import test from 'node:test';import assert from'node:assert/strict';import express from'express';import{NahaShieldStore}from'./store';import{workspaceIsolation}from'./workspaceIsolation';
test('server signed workspaces separate data, ignore tenant headers and reject foreign writes',async()=>{const seeded=new NahaShieldStore('ws_'+ 'f'.repeat(32));assert.equal(seeded.getSnapshot().vault_verification.valid,true);const original=new NahaShieldStore();const iso=workspaceIsolation(original);const app=express();app.use('/api',iso.middleware);app.get('/api/probe',(_q,s)=>s.json({org:iso.store.getSnapshot().org_id,threshold:iso.store.getSnapshot().anomaly_threshold_pct}));app.post('/api/probe',async(_q,s)=>{await iso.store.updateAnomalyThreshold(34,'head_of_forensics','synthetic');s.json({ok:true})});const server=app.listen(0);try{const port=(server.address() as any).port,base='http://127.0.0.1:'+port;const a=await fetch(base+'/api/probe'),ca=a.headers.get('set-cookie')!.split(';')[0],ja=await a.json();const b=await fetch(base+'/api/probe'),cb=b.headers.get('set-cookie')!.split(';')[0],jb=await b.json();assert.notEqual(ja.org,jb.org);assert.match(ja.org,/^ws_/);assert.notEqual(ja.org,original.getSnapshot().org_id);assert.equal((await(await fetch(base+'/api/probe',{headers:{cookie:ca,'x-tenant-id':jb.org}})).json()).org,ja.org);await fetch(base+'/api/probe',{method:'POST',headers:{cookie:ca,origin:base}});assert.equal((await(await fetch(base+'/api/probe',{headers:{cookie:ca}})).json()).org,ja.org);assert.equal((await fetch(base+'/api/workforce/status',{headers:{cookie:cb}})).status,401);assert.equal((await fetch(base+'/api/probe',{method:'POST',headers:{origin:'https://bad.invalid',cookie:ca}})).status,403);const tampered=await(await fetch(base+'/api/probe',{headers:{cookie:'nahashield_workspace=original.'+'0'.repeat(64)}})).json();assert.match(tampered.org,/^ws_/);assert.equal((await(await fetch(base+'/api/probe',{headers:{cookie:cb}})).json()).threshold,75);assert.equal((await(await fetch(base+'/api/probe',{headers:{cookie:ca}})).json()).threshold,34);await Promise.all(Array.from({length:10},(_,i)=>fetch(base+'/api/probe',{headers:{cookie:i%2?ca:cb}}).then(r=>r.json()).then(j=>assert.equal(j.org,i%2?ja.org:jb.org))));}finally{await new Promise<void>(r=>server.close(()=>r()))}});

test('capacity: the oldest idle sample workspace is evicted, new visitors are never refused', async () => {
  const iso = workspaceIsolation(new NahaShieldStore());
  const app = express();
  app.use('/api', iso.middleware);
  app.get('/api/probe', (_q, s) => s.json({ org: iso.store.getSnapshot().org_id }));
  const server = app.listen(0);
  try {
    const base = 'http://127.0.0.1:' + (server.address() as any).port;
    const first = await fetch(base + '/api/probe');
    const firstCookie = first.headers.get('set-cookie')!.split(';')[0];
    const firstOrg = (await first.json()).org;
    for (let i = 0; i < 210; i++) {
      const r = await fetch(base + '/api/probe');
      assert.equal(r.status, 200, `visitor ${i} refused with ${r.status}`);
      await r.json();
    }
    // The evicted visitor keeps working under the same signed cookie.
    const again = await fetch(base + '/api/probe', { headers: { cookie: firstCookie } });
    assert.equal(again.status, 200);
    assert.equal((await again.json()).org, firstOrg);
  } finally { server.close(); }
});

test('signed-in bearer requests with no cookie land in ONE stable workspace per tenant, ignoring unrelated cookies', async () => {
  const { signToken, authSecret } = await import('./auth.ts');
  const iso = workspaceIsolation(new NahaShieldStore());
  const app = express();
  app.use('/api', iso.middleware);
  app.get('/api/probe', (_q, s) => s.json({ org: iso.store.getSnapshot().org_id }));
  const server = app.listen(0);
  try {
    const base = 'http://127.0.0.1:' + (server.address() as any).port;
    const secret = authSecret();
    const t1 = signToken({ user_id: 'usr_a', tenant_id: 'ten_x', email: 'a@example.invalid', role: 'claims_manager', name: 'A' } as any, secret);
    const t2 = signToken({ user_id: 'usr_b', tenant_id: 'ten_x', email: 'b@example.invalid', role: 'claims_manager', name: 'B' } as any, secret);
    // The regression: two cookie-less requests by the same user used to mint
    // two different workspaces, so an original sealed in request 1 404'd in
    // request 2. Now they must resolve to one stable workspace.
    const r1 = await (await fetch(base + '/api/probe', { headers: { authorization: `Bearer ${t1}` } })).json();
    const r2 = await (await fetch(base + '/api/probe', { headers: { authorization: `Bearer ${t1}` } })).json();
    assert.equal(r1.org, r2.org);
    assert.match(r1.org, /^ws_[a-f0-9]{32}$/);
    // Authorised colleagues share the tenant, not separate per-user copies.
    const r3 = await (await fetch(base + '/api/probe', { headers: { authorization: `Bearer ${t2}` } })).json();
    assert.equal(r3.org, r1.org);
    // A bad token is not trusted: falls back to a random visitor workspace.
    const r4 = await fetch(base + '/api/probe', { headers: { authorization: 'Bearer invalid' } });
    assert.equal(r4.status, 401);
    const foreign = await fetch(base + '/api/probe');
    const cookie = foreign.headers.get('set-cookie')!.split(';')[0];
    const r5 = await (await fetch(base + '/api/probe', { headers: { authorization: `Bearer ${t1}`, cookie } })).json();
    assert.equal(r5.org, r1.org, 'visitor cookie cannot override authenticated tenant');
    const otherToken = signToken({ user_id: 'usr_c', tenant_id: 'ten_y', email: 'c@example.invalid', role: 'claims_manager' }, secret);
    const other = await (await fetch(base + '/api/probe', { headers: { authorization: `Bearer ${otherToken}`, cookie } })).json();
    assert.notEqual(other.org, r1.org, 'switching account in one browser changes tenant scope');
    const signed = await fetch(base + '/api/probe', { headers: { authorization: `Bearer ${t1}` } });
    assert.equal(signed.headers.get('set-cookie'), null, 'tenant identity must not become a visitor capability cookie');
  } finally { server.close(); }
});
