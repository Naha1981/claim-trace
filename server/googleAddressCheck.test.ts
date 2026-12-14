import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  addressCheckRoutes, resetAddressChecks, initAddressCheckPersistence, precisionOf, captureDateText, verdictLines,
  geocodeAddress, STORED_FIELDS,
} from './googleAddressCheck';

// Google address check: three server-side calls, honest verdict lines, images streamed and never
// stored, tenant-scoped, a named person records the conclusion. Responses below follow the shapes
// Google documents for Geocoding v4 and Street View metadata. Synthetic key, no network.

const KEY = 'Synthetic-google-maps-key-0000000000';
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8]);

interface Call { url: string; headers: Record<string, string> }
type Scene = { geocode: unknown; geocodeStatus?: number; meta?: unknown; imageStatus?: number };
function fakeGoogle(scene: Scene) {
  const calls: Call[] = [];
  const impl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, headers: Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v])) });
    if (url.includes('/v4/geocode/address/')) return new Response(JSON.stringify(scene.geocode), { status: scene.geocodeStatus ?? 200, headers: { 'content-type': 'application/json' } });
    if (url.includes('/maps/api/streetview/metadata')) return new Response(JSON.stringify(scene.meta), { status: 200, headers: { 'content-type': 'application/json' } });
    if (url.includes('/maps/api/streetview?')) return (scene.imageStatus ?? 200) === 200 ? new Response(new Uint8Array(JPEG), { status: 200, headers: { 'content-type': 'image/jpeg' } }) : new Response('', { status: scene.imageStatus });
    return new Response('not found', { status: 404 });
  }) as typeof fetch;
  return { impl, calls };
}

const ROOFTOP = { results: [{ place: 'places/ChIJsynthetic1', placeId: 'ChIJsynthetic1', location: { latitude: -26.23842, longitude: 27.90795 }, granularity: 'ROOFTOP', formattedAddress: '8115 Vilakazi St, Orlando West, Soweto, 1804, South Africa' }] };
const META_OK = { copyright: '© Google', date: '2019-03', location: { lat: -26.23841, lng: 27.90801 }, pano_id: 'SyntheticPanoId_abc123', status: 'OK' };

// Stand-in for the server's sign-in middleware: the test headers become the signed-in account.
const signedIn: express.RequestHandler = (req, _res, next) => {
  const role = req.headers['x-test-role'];
  if (typeof role === 'string') (req as express.Request & { authUser?: unknown }).authUser = { via: 'token', user: { role, tenant_id: String(req.headers['x-test-tenant']), user_id: String(req.headers['x-test-user']), email: `${String(req.headers['x-test-user'])}@insurer.test` } };
  next();
};

let base = '';
async function withServer(scene: Scene, fn: (calls: Call[]) => Promise<void>, opts: { env?: NodeJS.ProcessEnv; file?: string } = {}) {
  resetAddressChecks();
  if (opts.file) initAddressCheckPersistence(opts.file);
  const g = fakeGoogle(scene);
  const a = express();
  a.use(express.json());
  a.use(signedIn);
  a.use('/v1', addressCheckRoutes(opts.env ?? ({ GOOGLE_MAPS_API_KEY: KEY, CLAIMTRACE_STREETVIEW_ENABLED: 'true' } as NodeJS.ProcessEnv), g.impl));
  const srv = a.listen(0);
  await new Promise((r) => srv.once('listening', r));
  base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  try { await fn(g.calls); } finally { srv.close(); resetAddressChecks(); }
}
const H = (role = 'claims_manager', tenant = 'ten_a', user = 'usr_lerato') => ({ 'content-type': 'application/json', 'x-test-role': role, 'x-test-tenant': tenant, 'x-test-user': user });
async function call(method: string, p: string, body?: unknown, headers = H()) {
  const r = await fetch(`${base}${p}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* binary */ }
  return { status: r.status, body: json, text, headers: r.headers };
}

test('granularity maps to three precision classes; capture dates read plainly', () => {
  assert.equal(precisionOf('ROOFTOP'), 'rooftop');
  assert.equal(precisionOf('RANGE_INTERPOLATED'), 'street_range');
  assert.equal(precisionOf('GEOMETRIC_CENTER'), 'suburb_only');
  assert.equal(precisionOf('APPROXIMATE'), 'suburb_only');
  assert.equal(precisionOf(undefined), 'suburb_only');
  assert.equal(captureDateText('2019-03'), 'in March 2019');
  assert.equal(captureDateText('2014'), 'in 2014');
  assert.equal(captureDateText(null), 'on an undisclosed date');
});

test('no verdict line ever says "verified", in any state', () => {
  const precisions = ['rooftop', 'street_range', 'suburb_only', 'not_resolved'] as const;
  const imagery = ['exists', 'none', 'address_not_resolved', 'unavailable'] as const;
  const conclusions = [null, 'matches_schedule', 'does_not_match', 'cannot_tell'] as const;
  for (const p of precisions) for (const i of imagery) for (const c of conclusions) {
    const lines = verdictLines({ precision: p, imagery: { status: i, pano_id: i === 'exists' ? 'x' : null, capture_date: '2020-01' }, conclusion: c ? { decision: c, note: '', by: 'lerato@insurer.test', by_user_id: 'u', at: '2026-12-14T08:00:00.000Z' } : null });
    assert.equal(lines.length, 3);
    for (const l of lines) assert.doesNotMatch(l, /verif/i, l);
  }
});

test('without a key the check says it is not switched on and calls nobody', () => withServer({ geocode: ROOFTOP, meta: META_OK }, async (calls) => {
  const st = await call('GET', '/v1/address-checks/status');
  assert.equal(st.body.configured, false);
  assert.equal(st.body.signed_in, true);
  const r = await call('POST', '/v1/address-checks', { address: '8115 Vilakazi Street, Soweto' });
  assert.equal(r.status, 503);
  assert.equal(r.body.error.code, 'GOOGLE_KEY_MISSING');
  assert.equal(calls.length, 0);
}, { env: {} as NodeJS.ProcessEnv }));

test('imagery exists: rooftop, capture date, pano stored; key only in a header for geocoding; nothing Google-owned persisted', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adc-'));
  const file = path.join(dir, 'address-checks.json');
  await withServer({ geocode: ROOFTOP, meta: META_OK }, async (calls) => {
    const r = await call('POST', '/v1/address-checks', { address: '8115 Vilakazi Street, Orlando West, Soweto', claim_ref: 'CLM-2026-00421' });
    assert.equal(r.status, 201);
    assert.equal(r.body.precision, 'rooftop');
    assert.deepEqual(r.body.point, { lat: -26.23842, lng: 27.90795 });
    assert.deepEqual(r.body.imagery, { status: 'exists', pano_id: 'SyntheticPanoId_abc123', capture_date: '2019-03' });
    assert.equal(r.body.verdict[0], 'Address matched to the rooftop of a single property.');
    assert.equal(r.body.verdict[1], 'Street View imagery exists at that point, captured in March 2019.');
    assert.match(r.body.verdict[2], /^Not yet confirmed/);
    assert.ok(!r.text.includes(KEY), 'the key never reaches the browser');

    // Exactly two calls: geocode then metadata. No image is fetched by the check itself.
    assert.equal(calls.length, 2);
    assert.match(calls[0].url, /\/v4\/geocode\/address\/8115%20Vilakazi%20Street/);
    assert.ok(!calls[0].url.includes(KEY), 'geocode key is not in the URL');
    assert.equal(calls[0].headers['x-goog-api-key'], KEY);
    const meta = new URL(calls[1].url);
    assert.equal(meta.pathname, '/maps/api/streetview/metadata');
    assert.equal(meta.searchParams.get('location'), '-26.23842,27.90795');
    assert.equal(meta.searchParams.get('radius'), '50');
    assert.equal(meta.searchParams.get('source'), 'outdoor');
    assert.equal(meta.hostname, 'maps.googleapis.com');
    assert.equal(new URL(calls[0].url).hostname, 'geocode.googleapis.com');

    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(saved.checks.length, 1);
    assert.deepEqual(Object.keys(saved.checks[0]).sort(), [...STORED_FIELDS].sort());
    const raw = fs.readFileSync(file, 'utf8');
    for (const banned of ['formattedAddress', 'formatted_address', 'ChIJsynthetic1', '8115 Vilakazi St, Orlando West, Soweto, 1804', 'granularity', KEY]) assert.ok(!raw.includes(banned), `not stored: ${banned}`);
  }, { file });
});

test('the Street View image is streamed per view with no-store and never written anywhere', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adc-'));
  const file = path.join(dir, 'address-checks.json');
  await withServer({ geocode: ROOFTOP, meta: META_OK }, async (calls) => {
    const r = await call('POST', '/v1/address-checks', { address: '8115 Vilakazi Street, Soweto' });
    const before = fs.readFileSync(file, 'utf8');
    const img = await fetch(`${base}/v1/address-checks/${r.body.check_id}/street-view`, { headers: H() });
    assert.equal(img.status, 200);
    assert.equal(img.headers.get('content-type'), 'image/jpeg');
    assert.equal(img.headers.get('cache-control'), 'no-store, private, max-age=0');
    assert.equal(img.headers.get('x-claimtrace-storage'), 'not-stored');
    assert.deepEqual(Buffer.from(await img.arrayBuffer()), JPEG);
    const u = new URL(calls[2].url);
    assert.equal(u.pathname, '/maps/api/streetview');
    assert.equal(u.searchParams.get('pano'), 'SyntheticPanoId_abc123');
    assert.equal(u.searchParams.get('size'), '640x640');
    assert.equal(u.searchParams.get('fov'), '40');
    assert.equal(u.searchParams.get('return_error_code'), 'true');
    // A second view goes back to Google: there is no cache to serve it from.
    await fetch(`${base}/v1/address-checks/${r.body.check_id}/street-view`, { headers: H() });
    assert.equal(calls.filter((c) => c.url.includes('/maps/api/streetview?')).length, 2);
    // The saved state is untouched by viewing (only the usage counter moves), and holds no image bytes.
    const after = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.deepEqual(after.checks, JSON.parse(before).checks);
    assert.ok(!fs.readFileSync(file).includes(JPEG));
    assert.deepEqual(fs.readdirSync(dir).sort(), ['address-checks.json']);
  }, { file });
});

test('no imagery (ZERO_RESULTS): honest line, no image call, image route says so', () => withServer({ geocode: { results: [{ ...ROOFTOP.results[0], granularity: 'RANGE_INTERPOLATED' }] }, meta: { status: 'ZERO_RESULTS' } }, async (calls) => {
  const r = await call('POST', '/v1/address-checks', { address: 'Farm 112, Sutherland' });
  assert.equal(r.status, 201);
  assert.equal(r.body.precision, 'street_range');
  assert.deepEqual(r.body.imagery, { status: 'none', pano_id: null, capture_date: null });
  assert.equal(r.body.verdict[0], 'Address matched to a street range only, not to a single property.');
  assert.equal(r.body.verdict[1], 'There is no Street View imagery within 50 m of that point.');
  const img = await call('GET', `/v1/address-checks/${r.body.check_id}/street-view`);
  assert.equal(img.status, 404);
  assert.equal(img.body.error.code, 'NO_IMAGERY');
  assert.equal(calls.filter((c) => c.url.includes('/maps/api/streetview?')).length, 0);
}));

test('address that does not resolve: no metadata call, plain line; metadata NOT_FOUND reads the same', async () => {
  await withServer({ geocode: { results: [] } }, async (calls) => {
    const r = await call('POST', '/v1/address-checks', { address: 'No such street, Nowhere' });
    assert.equal(r.body.precision, 'not_resolved');
    assert.equal(r.body.point, null);
    assert.equal(r.body.imagery.status, 'address_not_resolved');
    assert.equal(r.body.verdict[0], 'The address did not resolve to a location.');
    assert.equal(calls.length, 1, 'metadata is skipped when there is no point');
    const c = await call('POST', `/v1/address-checks/${r.body.check_id}/conclusion`, { decision: 'matches_schedule' });
    assert.equal(c.status, 409);
  });
  await withServer({ geocode: { results: [{ ...ROOFTOP.results[0], granularity: 'APPROXIMATE' }] }, meta: { status: 'NOT_FOUND' } }, async () => {
    const r = await call('POST', '/v1/address-checks', { address: 'Orlando West, Soweto' });
    assert.equal(r.body.precision, 'suburb_only');
    assert.equal(r.body.imagery.status, 'address_not_resolved');
    assert.equal(r.body.verdict[0], 'Address matched to the suburb or area only, not to the street or property.');
  });
  await withServer({ geocode: ROOFTOP, meta: { status: 'REQUEST_DENIED' } }, async () => {
    const r = await call('POST', '/v1/address-checks', { address: '8115 Vilakazi Street, Soweto' });
    assert.equal(r.body.imagery.status, 'unavailable');
    assert.match(r.body.verdict[1], /could not run \(Street View answered REQUEST_DENIED\)\. This is a data gap, not a finding\./);
  });
});

test('a named person records the conclusion; who and when are kept; roles and tenants are enforced', () => withServer({ geocode: ROOFTOP, meta: META_OK }, async () => {
  const r = await call('POST', '/v1/address-checks', { address: '8115 Vilakazi Street, Soweto', claim_ref: 'CLM-1' });
  // An insurer admin manages users; it does not run checks or conclude them.
  assert.equal((await call('POST', '/v1/address-checks', { address: '8115 Vilakazi Street, Soweto' }, H('insurer_admin'))).status, 403);
  assert.equal((await call('POST', `/v1/address-checks/${r.body.check_id}/conclusion`, { decision: 'matches_schedule' }, H('insurer_admin'))).status, 403);
  assert.equal((await call('GET', `/v1/address-checks/${r.body.check_id}`, undefined, H('insurer_admin'))).status, 200, 'admin can read');
  // Another organisation cannot see, conclude or view the image of this check.
  assert.equal((await call('GET', `/v1/address-checks/${r.body.check_id}`, undefined, H('claims_manager', 'ten_b'))).status, 404);
  assert.equal((await call('GET', `/v1/address-checks/${r.body.check_id}/street-view`, undefined, H('claims_manager', 'ten_b'))).status, 404);
  assert.equal((await call('POST', `/v1/address-checks/${r.body.check_id}/conclusion`, { decision: 'matches_schedule' }, H('claims_manager', 'ten_b'))).status, 404);
  assert.equal((await call('GET', '/v1/address-checks', undefined, H('claims_manager', 'ten_b'))).body.items.length, 0);

  assert.equal((await call('POST', `/v1/address-checks/${r.body.check_id}/conclusion`, { decision: 'yes' })).status, 400);
  const c = await call('POST', `/v1/address-checks/${r.body.check_id}/conclusion`, { decision: 'matches_schedule', note: 'Double-storey, face brick, as on the schedule.' }, H('investigator', 'ten_a', 'usr_thabo'));
  assert.equal(c.status, 200);
  assert.equal(c.body.conclusion.decision, 'matches_schedule');
  assert.equal(c.body.conclusion.by_user_id, 'usr_thabo');
  assert.equal(c.body.conclusion.by, 'usr_thabo@insurer.test');
  assert.ok(Date.now() - Date.parse(c.body.conclusion.at) < 10_000);
  assert.match(c.body.verdict[2], /^usr_thabo@insurer\.test confirmed the property matches the policy schedule on \d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC\./);
  const list = await call('GET', '/v1/address-checks?claim_ref=CLM-1');
  assert.equal(list.body.items.length, 1);
  assert.equal(list.body.items[0].conclusion.decision, 'matches_schedule');
}));

test('signed out: refused even on a host with login off (it spends the insurer\'s Google allowance)', () => withServer({ geocode: ROOFTOP, meta: META_OK }, async (calls) => {
  const r = await call('POST', '/v1/address-checks', { address: '8115 Vilakazi Street, Soweto' }, { 'content-type': 'application/json', 'x-nahashield-demo-role': 'claims_manager', 'x-tenant-id': 'ten_a' } as never);
  assert.equal(r.status, 401);
  assert.equal(r.body.error.code, 'SIGN_IN_REQUIRED');
  assert.equal(calls.length, 0);
}));

test('a test stand-in address is honoured only on loopback, so the key never leaves for another host', async () => {
  const seen: string[] = [];
  const impl = (async (u: string | URL | Request) => { seen.push(String(u)); return new Response(JSON.stringify({ results: [] }), { status: 200 }); }) as typeof fetch;
  await geocodeAddress('1 Main Road', { GOOGLE_MAPS_API_KEY: KEY, CLAIMTRACE_GOOGLE_GEOCODE_URL: 'https://evil.example' } as NodeJS.ProcessEnv, impl);
  await geocodeAddress('1 Main Road', { GOOGLE_MAPS_API_KEY: KEY, CLAIMTRACE_GOOGLE_GEOCODE_URL: 'http://127.0.0.1:3199' } as NodeJS.ProcessEnv, impl);
  assert.match(seen[0], /^https:\/\/geocode\.googleapis\.com\//);
  assert.match(seen[1], /^http:\/\/127\.0\.0\.1:3199\/v4\/geocode\/address\//);
});

test('monthly ceiling stops billable calls before Google\'s free allowance', () => withServer({ geocode: ROOFTOP, meta: META_OK }, async (calls) => {
  assert.equal((await call('POST', '/v1/address-checks', { address: '8115 Vilakazi Street, Soweto' })).status, 201);
  const second = await call('POST', '/v1/address-checks', { address: '8115 Vilakazi Street, Soweto' });
  assert.equal(second.status, 429);
  assert.equal(second.body.error.code, 'MONTHLY_CEILING');
  assert.equal(calls.length, 2);
}, { env: { GOOGLE_MAPS_API_KEY: KEY, CLAIMTRACE_STREETVIEW_ENABLED: 'true', CLAIMTRACE_GOOGLE_GEOCODE_MONTHLY_CAP: '1' } as NodeJS.ProcessEnv }));

test('restart-safe: checks and this month\'s usage reload from the saved state; nothing else is merged in', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adc-'));
  const file = path.join(dir, 'address-checks.json');
  const month = new Date().toISOString().slice(0, 7);
  fs.writeFileSync(file, JSON.stringify({ version: 1, usage: { month, geocode: 1, image: 0, extra: 'ignored' }, checks: [{ check_id: 'adc_saved', tenant_id: 'ten_a', claim_ref: 'CLM-9', address_input: '1 Main Road, Soweto', precision: 'rooftop', point: { lat: -26.2, lng: 27.9 }, imagery: { status: 'none', pano_id: null, capture_date: null }, run_by: 'a@insurer.test', run_at: '2026-12-01T08:00:00.000Z', conclusion: null, formatted_address: 'should not survive' }] }));
  await withServer({ geocode: ROOFTOP, meta: META_OK }, async () => {
    const r = await call('GET', '/v1/address-checks/adc_saved');
    assert.equal(r.status, 200);
    assert.equal(r.body.formatted_address, undefined);
    // The saved counter (1) plus a cap of 1 means the next billable call is refused.
    assert.equal((await call('POST', '/v1/address-checks', { address: '8115 Vilakazi Street, Soweto' })).status, 429);
  }, { file, env: { GOOGLE_MAPS_API_KEY: KEY, CLAIMTRACE_STREETVIEW_ENABLED: 'true', CLAIMTRACE_GOOGLE_GEOCODE_MONTHLY_CAP: '1' } as NodeJS.ProcessEnv });
});
