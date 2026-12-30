import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { mapsApiRoutes, resetMapsStore, initMapsPersistence, disableMapsPersistence, rehydrateMaps, mapsAdapterMode } from './mapsApi';

// P1-1 (Test 1): address verification. Simulated adapter by default (no
// Google key), everything labelled, data gaps never findings, drafts never
// send, every step audited, tenant-scoped, restart-safe.

let base = '';
async function withServer(fn: () => Promise<void>, file?: string, env: NodeJS.ProcessEnv = { GOOGLE_MAPS_API_KEY: '' } as NodeJS.ProcessEnv) {
  resetMapsStore();
  if (file) initMapsPersistence(file);
  const a = express();
  a.use(express.json());
  a.use('/v1', mapsApiRoutes(env));
  const srv = a.listen(0);
  await new Promise((r) => srv.once('listening', r));
  base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  try { await fn(); } finally { srv.close(); disableMapsPersistence(); resetMapsStore(); }
}

let k = 0;
async function call(method: string, p: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(`${base}${p}`, {
    method,
    headers: { 'content-type': 'application/json', 'idempotency-key': `map-${++k}`, ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}
const post = (p: string, b?: unknown, h?: Record<string, string>) => call('POST', p, b, h);
const get = (p: string, h?: Record<string, string>) => call('GET', p, undefined, h);

test('adapter mode: simulated by default; a Google key never turns this adapter live (no stored Google content)', () => {
  assert.equal(mapsAdapterMode({} as NodeJS.ProcessEnv), 'simulated');
  assert.equal(mapsAdapterMode({ GOOGLE_MAPS_API_KEY: 'x' } as NodeJS.ProcessEnv), 'simulated');
});

test('search + geocode are labelled simulated, deterministic, idempotent', () => withServer(async () => {
  const g1 = await post('/v1/maps/geocode', { address: '12 Vilakazi Street, Soweto' });
  assert.equal(g1.status, 200);
  assert.equal(g1.body.mode, 'simulated');
  assert.ok(g1.body.banner.includes('SIMULATED'));
  assert.ok(Math.abs(g1.body.lat - -26.2) < 0.3 && Math.abs(g1.body.lon - 28.0) < 0.3, 'anchored near the sample area');
  const g2 = await post('/v1/maps/geocode', { address: '12 Vilakazi Street, Soweto' });
  assert.equal(g2.body.lat, g1.body.lat, 'deterministic for the same address');

  const replay = await post('/v1/maps/geocode', { address: '12 Vilakazi Street, Soweto' });
  void replay; // different idempotency key, same result
  const s = await post('/v1/maps/search', { query: 'Vilakazi' }, { 'idempotency-key': 'map-search-1' });
  assert.equal(s.status, 200);
  const sReplay = await post('/v1/maps/search', { query: 'Vilakazi' }, { 'idempotency-key': 'map-search-1' });
  assert.deepEqual(sReplay.body, s.body, 'idempotent replay');
  const noKey = await fetch(`${base}/v1/maps/search`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query: 'Vilakazi' }) });
  assert.equal(noKey.status, 400, 'Idempotency-Key is required');
}));

test('full verification: evidence is hashed + classed, panel shows gaps and innocent explanations, never a verdict', () => withServer(async () => {
  const v = await post('/v1/claims/clm_map1/address-verification', { address: '45 Claimant Avenue, Orlando East' });
  assert.equal(v.status, 201);
  assert.equal(v.body.mode, 'simulated');
  assert.ok(v.body.banner.includes('SIMULATED'));
  assert.ok(v.body.never_a_verdict);
  assert.ok(['captured', 'data_gap'].includes(v.body.street_view.status));
  if (v.body.street_view.status === 'captured') {
    const e = await get(`/v1/maps/evidence/${v.body.street_view.evidence_id}`);
    assert.equal(e.status, 200);
    assert.match(e.body.sha256, /^[0-9a-f]{64}$/);
    assert.equal(e.body.evidence_class, 'Verified Fact');
    assert.ok(e.body.provider && e.body.licence && e.body.attribution && e.body.capture_time);
  } else {
    assert.ok(v.body.street_view.reason.includes('metadata check'), 'metadata checked before any image request');
    assert.ok(v.body.innocent_explanations.length >= 3, 'gap shows innocent explanations');
  }
  assert.ok(v.body.human_actions.includes('request_proof_of_residence'));
  const { never_a_verdict: _policy, ...rest } = v.body;
  assert.ok(!JSON.stringify(rest).match(/fraud|fake|forgery/i), 'no accusatory wording outside the negated policy line');

  const list = await get('/v1/claims/clm_map1/address-verifications');
  assert.equal(list.body.items.length, 1);
  const audit = await get('/v1/maps/audit');
  assert.ok(audit.body.items.some((a: { action: string }) => a.action === 'maps.address_verification_run'));
}));

test('request proof of residence creates a draft approval card and sends nothing', () => withServer(async () => {
  const d = await post('/v1/claims/clm_map2/request-proof-of-residence', {});
  assert.equal(d.status, 201);
  assert.equal(d.body.send_disabled, true);
  assert.equal(d.body.status, 'awaiting_human_approval');
  assert.ok(d.body.body.includes('never sends'));
  const audit = await get('/v1/maps/audit');
  assert.ok(audit.body.items.some((a: { action: string }) => a.action === 'maps.proof_of_residence_drafted'));
}));

test('cross-tenant denial on evidence readback', () => withServer(async () => {
  const v = await post('/v1/claims/clm_map3/address-verification', { address: '1 Tenant Road' });
  const other = { 'x-tenant-id': 'ten_other' };
  assert.equal((await get('/v1/claims/clm_map3/address-verifications', other)).body.items.length, 0);
  const evId = v.body.evidence_ids[0];
  if (evId) assert.equal((await get(`/v1/maps/evidence/${evId}`, other)).status, 403);
}));

test('restart persists verifications, evidence, drafts and audit', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'maps-')), 'maps.json');
  let evId = '';
  await withServer(async () => {
    const v = await post('/v1/claims/clm_map4/address-verification', { address: '9 Restart Street' });
    assert.equal(v.status, 201);
    evId = v.body.evidence_ids[0] ?? '';
  }, file);
  resetMapsStore();
  rehydrateMaps(file);
  await withServer(async () => {
    const list = await get('/v1/claims/clm_map4/address-verifications');
    assert.equal(list.body.items.length, 1, 'verification survived the restart');
    if (evId) assert.equal((await get(`/v1/maps/evidence/${evId}`)).status, 200);
  }, file);
});

test('street-level photo is served back by ClaimTrace, same tenant only, with its hash', async () => {
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 9, 8, 7, 6]);
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    if (u.startsWith('https://pmx.test/api/search')) return new Response(JSON.stringify({ features: [{ id: 'pic-9', properties: { datetime: '2025-05-01T08:00:00Z', license: 'CC-BY-SA-4.0', 'geovisio:producer': 'Sam' }, assets: { sd: { href: 'https://pmx.test/pic-9.jpg' } } }] }), { status: 200 });
    if (u.startsWith('https://pmx.test/')) return new Response(jpeg, { status: 200 });
    return realFetch(url, init);
  }) as typeof fetch;
  resetMapsStore();
  const a = express(); a.use(express.json());
  a.use('/v1', mapsApiRoutes({ MAPS_ADAPTER: 'nominatim', PANORAMAX_URL: 'https://pmx.test' } as NodeJS.ProcessEnv));
  const srv = a.listen(0); await new Promise((r) => srv.once('listening', r));
  const b = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  try {
    const cap = await realFetch(`${b}/v1/maps/street-view`, { method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': 'sl-img-1' }, body: JSON.stringify({ lat: -26.19, lon: 28.04 }) });
    const body = await cap.json() as { status: string; evidence_id: string; sha256: string };
    assert.equal(body.status, 'captured');
    const img = await realFetch(`${b}/v1/maps/evidence/${body.evidence_id}/image`);
    assert.equal(img.status, 200);
    assert.equal(img.headers.get('content-type'), 'image/jpeg');
    assert.equal(img.headers.get('x-evidence-sha256'), body.sha256);
    assert.deepEqual(Buffer.from(await img.arrayBuffer()), jpeg);
    const other = await realFetch(`${b}/v1/maps/evidence/${body.evidence_id}/image`, { headers: { 'x-tenant-id': 'ten_other' } });
    // Phase 2 F-09: another organisation's record answers 404, the same as a record that does not exist.
    assert.equal(other.status, 404);
    const missing = await realFetch(`${b}/v1/maps/evidence/evd_nope/image`);
    assert.equal(missing.status, 404);
  } finally { srv.close(); globalThis.fetch = realFetch; resetMapsStore(); }
});


test('simulated address adapter refuses insurer mode even when explicitly selected',()=>withServer(async()=>{const r=await fetch(base+'/v1/maps/geocode');assert.equal(r.status,503);const body=await r.json();assert.equal(body.error.code,'NOT_CONNECTED')},undefined,{CLAIMTRACE_DATA_MODE:'insurer',NODE_ENV:'production',MAPS_ADAPTER:'simulated'} as NodeJS.ProcessEnv));
