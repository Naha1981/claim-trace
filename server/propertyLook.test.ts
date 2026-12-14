import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { addressCheckRoutes, initAddressCheckPersistence, resetAddressChecks } from './googleAddressCheck';
import { resetProviderQueues } from './addressProviders';
import type { AgentInput, AgentRun, PropertyAgent } from './propertyAgent';

// The property look through the address-check routes. A fake browser agent stands in for Chromium
// (it writes a small file per step); the map and OpenStreetMap answers are faked. Synthetic places.
const PLACES: Record<string, { lat: number; lng: number }> = { '12 mabaso street': { lat: -26.2385, lng: 27.908 }, '3 koma road': { lat: -26.2465, lng: 27.874 } };
const fakeFetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = String(input);
  if (url.includes('/geocode')) {
    const q = decodeURIComponent(new URL(url).searchParams.get('address') ?? '').toLowerCase().replace(/[.,]/g, '').replace(/\bst\b/g, 'street').replace(/\brd\b/g, 'road');
    const hit = Object.entries(PLACES).find(([k]) => q.includes(k));
    return hit ? Response.json({ precision: 'rooftop', lat: hit[1].lat, lng: hit[1].lng, types: ['premise'] }) : new Response('{}', { status: 404 });
  }
  if (url.includes('/overpass')) {
    const data = new URLSearchParams(String(init?.body)).get('data') ?? '';
    const onMabaso = data.includes('-26.2385000');
    const d = 0.00004;
    return Response.json({ elements: onMabaso
      ? [{ type: 'way', tags: { building: 'house' }, geometry: [[0, 0], [0, d], [d, d], [d, 0], [0, 0]].map(([a, b]) => ({ lat: -26.2385 + a - d / 2, lon: 27.908 + b - d / 2 })) }]
      : [{ type: 'area', tags: { landuse: 'grass' } }] });
  }
  throw new Error(`unexpected network call in test: ${url}`);
}) as typeof fetch;
const ENV = { CLAIMTRACE_GEOCODER: 'http', CLAIMTRACE_GEOCODER_URL: 'http://127.0.0.1:9/geocode', CLAIMTRACE_OVERPASS_URL: 'http://127.0.0.1:9/overpass' } as NodeJS.ProcessEnv;

const runs: AgentInput[] = [];
const fakeAgent: PropertyAgent = async (input): Promise<AgentRun> => {
  runs.push(input);
  fs.mkdirSync(input.dir, { recursive: true });
  const steps = [1, 2, 3].map((n) => {
    const bytes = Buffer.from(`synthetic screenshot ${n} for ${input.point.lat}`);
    fs.writeFileSync(path.join(input.dir, `step-${n}.jpg`), bytes);
    return { n, action: `Step ${n}`, result: `Result ${n}.`, site: 'www.openstreetmap.org', ok: true, at: new Date().toISOString(), shot: { file: `step-${n}.jpg`, sha256: crypto.createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length } };
  });
  return { browser: 'ran', browser_note: 'The agent finished 3 of 3 steps in a real browser.', steps, osm_search: { found: true, results: 1, name: 'Synthetic result', distance_m: 4 }, blocked_hosts: ['www.google-analytics.com'] };
};

const signedIn: express.RequestHandler = (req, _res, next) => {
  const role = req.headers['x-test-role'];
  if (typeof role === 'string') (req as express.Request & { authUser?: unknown }).authUser = { via: 'token', user: { role, tenant_id: String(req.headers['x-test-tenant']), user_id: 'usr_x', email: `${role}@synthetic-insurer.test` } };
  next();
};
let base = '';
let screens = '';
async function withServer(fn: () => Promise<void>, file?: string) {
  resetAddressChecks(); resetProviderQueues(); runs.length = 0;
  if (file) initAddressCheckPersistence(file);
  screens = fs.mkdtempSync(path.join(os.tmpdir(), 'screens-'));
  const a = express(); a.use(express.json()); a.use(signedIn);
  a.use('/api/v1', addressCheckRoutes(ENV, fakeFetch, { sleep: async () => undefined, agent: fakeAgent, screensRoot: screens }));
  const srv = a.listen(0); await new Promise((r) => srv.once('listening', r));
  base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  try { await fn(); } finally { srv.close(); resetAddressChecks(); }
}
const H = (tenant = 'ten_a', role = 'claims_manager') => ({ 'content-type': 'application/json', 'x-test-role': role, 'x-test-tenant': tenant });
async function call(method: string, p: string, body?: unknown, headers: Record<string, string> = H()) {
  const r = await fetch(`${base}${p}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const buf = Buffer.from(await r.arrayBuffer()); let json: any = null; try { json = JSON.parse(buf.toString('utf8')); } catch { /* binary */ }
  return { status: r.status, body: json, buf, headers: r.headers };
}
const line = (body: any) => body.report.lines.find((l: { key: string }) => l.key === 'property');

test('look: open land comes back "no building found", with three screenshots served to the same organisation only', () => withServer(async () => {
  const c = await call('POST', '/api/v1/address-checks', { address: '3 Koma Road, Jabavu, Soweto', claim_ref: 'SYN-CLM-L1' });
  assert.equal(c.status, 201);
  assert.equal(line(c.body).severity, 'check', 'nobody has looked yet');
  const look = await call('POST', `/api/v1/address-checks/${c.body.check_id}/look`, {});
  assert.equal(look.status, 200);
  assert.equal(look.body.property.outcome, 'cannot_tell', 'OpenStreetMap alone never calls open land');
  assert.match(look.body.property.sentence, /OpenStreetMap marks this spot as grass\. That points to open land\./);
  assert.match(runs[0].address, /^3 koma road jabavu soweto$/i, 'the agent searches the address it was given');
  assert.equal(look.body.property.agent.steps.length, 3);
  const url = look.body.property.agent.steps[2].screen_url;
  assert.equal(url, `/api/v1/address-checks/${c.body.check_id}/screens/3`);
  const own = await call('GET', url);
  assert.equal(own.status, 200);
  assert.equal(own.headers.get('content-type'), 'image/jpeg');
  assert.equal(own.headers.get('x-claimtrace-sha256'), look.body.property.agent.steps[2].shot.sha256);
  assert.equal((await call('GET', url, undefined, H('ten_b'))).status, 404, 'another organisation cannot see it');
  assert.equal((await call('GET', url, undefined, { 'content-type': 'application/json' })).status, 401);
  assert.equal((await call('GET', `/api/v1/address-checks/${c.body.check_id}/screens/9`)).status, 404);
  assert.equal((await call('POST', `/api/v1/address-checks/${c.body.check_id}/look`, {}, H('ten_b'))).status, 404);
  assert.equal((await call('POST', `/api/v1/address-checks/${c.body.check_id}/look`, {}, H('ten_a', 'policyholder'))).status, 403);
}));

test('look: a house at the point is "building found"; the ring marks and screenshots stay in the organisation\'s folder', () => withServer(async () => {
  const c = await call('POST', '/api/v1/address-checks', { address: '12 Mabaso St, Orlando West', claim_ref: 'SYN-CLM-L2', look: true });
  assert.equal(c.status, 201, 'look: true runs the agent as the check is made (the AI room\'s Approve)');
  assert.equal(c.body.property.outcome, 'building_found');
  assert.match(c.body.property.sentence, /^Within 25 m: 1 building in OpenStreetMap; the address point falls on a building\./);
  assert.equal(line(c.body).severity, 'clear');
  assert.equal(runs[0].marks.length, 1);
  assert.ok(runs[0].dir.startsWith(path.join(screens, 'ten_a')), 'screenshots sit under the organisation\'s own folder');
}));

test('screenshots are served only while they match the fingerprint recorded when taken', () => withServer(async () => {
  const c = await call('POST', '/api/v1/address-checks', { address: '3 Koma Road, Jabavu', claim_ref: 'SYN-CLM-L3', look: true });
  fs.writeFileSync(path.join(runs[0].dir, 'step-1.jpg'), 'changed afterwards');
  const r = await call('GET', `/api/v1/address-checks/${c.body.check_id}/screens/1`);
  assert.equal(r.status, 409);
  assert.equal(r.body.error.code, 'SCREENSHOT_CHANGED');
}));

test('the person records what they saw; that sets the report line, with name and time', () => withServer(async () => {
  const c = await call('POST', '/api/v1/address-checks', { address: '3 Koma Road, Jabavu', claim_ref: 'SYN-CLM-L4' });
  const early = await call('POST', `/api/v1/address-checks/${c.body.check_id}/look/person`, { decision: 'open_land' });
  assert.equal(early.status, 409, 'the agent looks first');
  await call('POST', `/api/v1/address-checks/${c.body.check_id}/look`, {});
  assert.equal((await call('POST', `/api/v1/address-checks/${c.body.check_id}/look/person`, { decision: 'maybe' })).status, 400);
  const p = await call('POST', `/api/v1/address-checks/${c.body.check_id}/look/person`, { decision: 'open_land', note: 'Grass inside the ring' });
  assert.equal(p.status, 200);
  assert.equal(line(p.body).severity, 'high');
  assert.match(line(p.body).sentence, /^claims_manager@synthetic-insurer\.test looked on .* UTC: the address is open land\. \(Agent: Cannot tell: /);
  assert.equal(p.body.property.person.note, 'Grass inside the ring');
  assert.ok(p.body.flags.includes('property:high'));
}));

test('saved: the answer, counts, steps and fingerprints; never the typed address or building points; reloads after a restart', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plook-'));
  const file = path.join(dir, 'address-checks.json');
  let id = '';
  await withServer(async () => {
    const c = await call('POST', '/api/v1/address-checks', { address: '12 Mabaso St, Orlando West', claim_ref: 'SYN-CLM-L5', look: true });
    id = c.body.check_id;
    await call('POST', `/api/v1/address-checks/${id}/look/person`, { decision: 'building_there' });
  }, file);
  const saved = fs.readFileSync(file, 'utf8');
  assert.ok(saved.includes('"outcome":"building_found"'));
  assert.ok(saved.includes('"sha256"'));
  assert.ok(!saved.includes('12 Mabaso St'), 'the typed address is not kept');
  assert.ok(!/27\.9080[0-9]{3}/.test(saved.replace(/"point":\{[^}]*\}/g, '')), 'no building coordinates beyond the address point');
  assert.ok(!saved.includes('screen_url'), 'links are built when shown, not stored');
  await withServer(async () => {
    const r = await call('GET', `/api/v1/address-checks/${id}`);
    assert.equal(r.body.property.outcome, 'building_found');
    assert.equal(r.body.property.person.decision, 'building_there');
    assert.equal(r.body.property.agent.steps.length, 3);
    assert.equal(line(r.body).severity, 'clear');
  }, file);
});

test('status says whether the agent\'s browser is ready, which sites it may open, and which building data is connected', () => withServer(async () => {
  const s = await call('GET', '/api/v1/address-checks/status');
  assert.ok(['ready', 'not_installed'].includes(s.body.property.browser));
  assert.deepEqual(s.body.property.approved_sites.sort(), ['tile.openstreetmap.org', 'www.openstreetmap.org']);
  assert.equal(s.body.property.radius_m, 25);
  assert.equal(s.body.property.sources.find((x: { id: string }) => x.id === 'osm').connected, true);
}));
