import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { addressCheckRoutes, resetAddressChecks, initAddressCheckPersistence, STORED_FIELDS, PARLOUR_FIELDS, addressReportsForClaim } from './googleAddressCheck';
import { buildAddressReport, classifyAddressType, compareAddresses, distanceKm, normaliseAddress, otherClaimsWithAddress, parseAddress, type Precision } from './addressReport';
import { geocoderFor, osmPrecision, resetProviderQueues, sourceUrl } from './addressProviders';

// The address report: five checks and the reviewer line. Synthetic addresses and a fake geocoder
// shaped like Google Geocoding v4; no network. One test per check, then storage, tenancy, the
// provider adapter and Street View staying off by default.

const KEY = 'Synthetic-google-maps-key-0000000000';
// Synthetic places. Points are near real towns so distances read sensibly; no real person is linked.
const PLACES: Record<string, { lat: number; lng: number; granularity: string; types: string[] }> = {
  '12 mabaso street': { lat: -26.2385, lng: 27.9080, granularity: 'ROOFTOP', types: ['premise', 'street_address'] },
  '40 khumalo road': { lat: -26.2501, lng: 27.8702, granularity: 'RANGE_INTERPOLATED', types: ['street_address'] },
  'orlando west': { lat: -26.2380, lng: 27.9100, granularity: 'APPROXIMATE', types: ['sublocality', 'political'] },
  'thandeka funeral home': { lat: -26.2400, lng: 27.9050, granularity: 'ROOFTOP', types: ['funeral_home', 'establishment', 'point_of_interest'] },
  'po box 77': { lat: -26.2041, lng: 28.0473, granularity: 'APPROXIMATE', types: ['locality', 'political'] },
  '5 church street polokwane': { lat: -23.9045, lng: 29.4689, granularity: 'ROOFTOP', types: ['premise'] },
  '3 vilakazi street': { lat: -26.2390, lng: 27.9070, granularity: 'ROOFTOP', types: ['premise'] },
};
function fakeGoogle() {
  const calls: string[] = [];
  const impl = (async (input: string | URL | Request) => {
    const url = String(input); calls.push(url);
    if (url.includes('/v4/geocode/address/')) {
      const q = decodeURIComponent(url.split('/v4/geocode/address/')[1]).toLowerCase();
      const hit = Object.entries(PLACES).find(([k]) => q.replace(/\bst\b/g, 'street').replace(/[.,]/g, '').includes(k));
      if (!hit) return Response.json({ results: [] });
      const [, p] = hit;
      return Response.json({ results: [{ placeId: 'ChIJsynthetic', location: { latitude: p.lat, longitude: p.lng }, granularity: p.granularity, types: p.types, formattedAddress: `${hit[0]} (as Google wrote it), South Africa` }] });
    }
    if (url.includes('/maps/api/streetview')) return Response.json({ status: 'OK', pano_id: 'SyntheticPano', date: '2020-01' });
    return new Response('not found', { status: 404 });
  }) as typeof fetch;
  return { impl, calls };
}

const signedIn: express.RequestHandler = (req, _res, next) => {
  const role = req.headers['x-test-role'];
  if (typeof role === 'string') (req as express.Request & { authUser?: unknown }).authUser = { via: 'token', user: { role, tenant_id: String(req.headers['x-test-tenant']), user_id: 'usr_x', email: `${String(req.headers['x-test-user'] ?? 'lerato')}@insurer.test` } };
  next();
};
let base = '';
async function withServer(fn: (calls: string[]) => Promise<void>, opts: { env?: NodeJS.ProcessEnv; file?: string; fetchImpl?: typeof fetch } = {}) {
  resetAddressChecks(); resetProviderQueues();
  if (opts.file) initAddressCheckPersistence(opts.file);
  const g = fakeGoogle();
  const a = express(); a.use(express.json()); a.use(signedIn);
  a.use('/v1', addressCheckRoutes(opts.env ?? ({ GOOGLE_MAPS_API_KEY: KEY } as NodeJS.ProcessEnv), opts.fetchImpl ?? g.impl, { sleep: async () => undefined }));
  const srv = a.listen(0); await new Promise((r) => srv.once('listening', r));
  base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  try { await fn(g.calls); } finally { srv.close(); resetAddressChecks(); }
}
const H = (tenant = 'ten_a', role = 'claims_manager') => ({ 'content-type': 'application/json', 'x-test-role': role, 'x-test-tenant': tenant });
async function call(method: string, p: string, body?: unknown, headers: Record<string, string> = H()) {
  const r = await fetch(`${base}${p}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text(); let json: any = null; try { json = JSON.parse(text); } catch { /* none */ }
  return { status: r.status, body: json, text };
}
const line = (body: any, key: string) => body.report.lines.find((l: { key: string }) => l.key === key);

// ---------------- the seven lines ----------------

test('report has seven lines in a fixed order, each with a severity and one sentence, never "verified"', () => {
  const precisions: Precision[] = ['rooftop', 'street_range', 'suburb_only', 'not_resolved'];
  for (const p of precisions) for (const seen of [[], ['CLM-1'], ['CLM-1', 'CLM-2']]) for (const d of [[], [{ document: 'Death certificate', match: 'different' as const }]]) {
    const r = buildAddressReport({ precision: p, address_type: classifyAddressType('12 mabaso street orlando west'), seen_on: seen, point: { lat: -26.2, lng: 27.9 }, parlour: { name: 'Thandeka Funeral Home', point: { lat: -26.24, lng: 27.9 }, precision: 'rooftop' }, documents: d, conclusion: null });
    assert.deepEqual(r.lines.map((l) => l.label), ['Address match', 'Seen on', 'Address type', 'Building on the spot', 'Distance from parlour', 'Documents', 'Reviewed by']);
    for (const l of r.lines) {
      assert.ok(['clear', 'check', 'high'].includes(l.severity));
      assert.doesNotMatch(l.sentence, /verif|fraud|proof|proven/i, l.sentence);
      assert.match(l.sentence, /\.$/, 'ends with a full stop');
    }
  }
});

// Check 1: precision.
test('check 1, address match: a suburb-only address is High; a rooftop match is Clear', () => withServer(async () => {
  const fake = await call('POST', '/v1/address-checks', { address: 'Orlando West, Soweto', claim_ref: 'CLM-F1' });
  assert.equal(fake.status, 201);
  assert.equal(fake.body.precision, 'suburb_only');
  assert.equal(line(fake.body, 'address_match').severity, 'high');
  assert.equal(line(fake.body, 'address_match').sentence, 'Found only as a suburb or town; no street or house at this address could be found.');
  assert.equal(fake.body.report.overall, 'high');
  const ok = await call('POST', '/v1/address-checks', { address: '12 Mabaso Street, Orlando West, Soweto', claim_ref: 'CLM-C1' });
  assert.equal(line(ok.body, 'address_match').severity, 'clear');
  const range = await call('POST', '/v1/address-checks', { address: '40 Khumalo Road, Soweto', claim_ref: 'CLM-C2' });
  assert.equal(line(range.body, 'address_match').severity, 'check');
}));

// Check 2: reuse, within one organisation only.
test('check 2, seen on: the same address on two other claims is High with both refs; another organisation never counts', () => withServer(async () => {
  assert.equal((await call('POST', '/v1/address-checks', { address: '12 Mabaso St, Orlando West, Soweto', claim_ref: 'CLM-A1' })).status, 201);
  assert.equal((await call('POST', '/v1/address-checks', { address: '12 MABASO STREET  Orlando West Soweto', claim_ref: 'CLM-A2' })).status, 201);
  // The same address in another insurer's workspace.
  assert.equal((await call('POST', '/v1/address-checks', { address: '12 Mabaso Street, Orlando West, Soweto', claim_ref: 'CLM-B9' }, H('ten_b'))).status, 201);
  const r = await call('POST', '/v1/address-checks', { address: '12 Mabaso Street, Orlando West, Soweto', claim_ref: 'CLM-A3' });
  assert.deepEqual(r.body.report.seen_on, ['CLM-A1', 'CLM-A2']);
  assert.equal(line(r.body, 'seen_on').severity, 'high');
  assert.equal(line(r.body, 'seen_on').sentence, 'Also on 2 other claims in your organisation: CLM-A1 and CLM-A2.');
  assert.ok(!r.text.includes('CLM-B9'), 'another organisation\'s claim is never named');
  // Seen from the other organisation: nothing of ten_a's.
  const b = await call('GET', '/v1/address-checks', undefined, H('ten_b'));
  assert.deepEqual(b.body.items[0].report.seen_on, []);
  assert.equal(line(b.body.items[0], 'seen_on').sentence, 'Not seen on any other claim in your organisation.');
  // A re-check of the same claim is not "another claim"; earlier checks now see the later ones too.
  const again = await call('POST', '/v1/address-checks', { address: '12 Mabaso Street, Orlando West, Soweto', claim_ref: 'CLM-A1' });
  assert.deepEqual(again.body.report.seen_on, ['CLM-A2', 'CLM-A3']);
}));

test('reuse rules: abbreviations normalise; precise points a few metres apart match; suburb centres never match by distance', () => {
  assert.equal(normaliseAddress('12 Mabaso St., Orlando West, Soweto, South Africa'), normaliseAddress('12 mabaso street orlando west soweto'));
  assert.equal(normaliseAddress('P.O. Box 77, JHB'), 'po box 77 johannesburg');
  const cur = { check_id: 'x', claim_ref: 'C0', address_normalised: 'unit 2 12 mabaso street', precision: 'rooftop' as const, point: { lat: -26.2385, lng: 27.9080 } };
  const near = { check_id: 'y', claim_ref: 'C1', address_normalised: '12 mabaso street', precision: 'rooftop' as const, point: { lat: -26.23852, lng: 27.90801 } };
  const suburbA = { ...cur, check_id: 'a', precision: 'suburb_only' as const, address_normalised: 'orlando west', point: { lat: -26.238, lng: 27.91 } };
  const suburbB = { check_id: 'b', claim_ref: 'C2', precision: 'suburb_only' as const, address_normalised: '99 some street orlando west', point: { lat: -26.238, lng: 27.91 } };
  assert.deepEqual(otherClaimsWithAddress(cur, [near]), ['C1']);
  assert.deepEqual(otherClaimsWithAddress(suburbA, [suburbB]), []);
});

// Check 3: address type.
test('check 3, address type: a post box and a funeral home are High; a house is Clear; a business is Check', () => withServer(async () => {
  const box = await call('POST', '/v1/address-checks', { address: 'PO Box 77, Johannesburg', claim_ref: 'CLM-T1' });
  assert.equal(box.body.address_type.type, 'postal');
  assert.equal(line(box.body, 'address_type').severity, 'high');
  assert.match(line(box.body, 'address_type').sentence, /^A postal address, not a place where someone lives: /);
  // Nothing in the words says funeral home here: the geocoder's place type does.
  const inst = await call('POST', '/v1/address-checks', { address: 'Thandeka Funeral Home, Soweto', claim_ref: 'CLM-T2' });
  assert.equal(inst.body.address_type.type, 'institution');
  assert.equal(line(inst.body, 'address_type').severity, 'high');
  const house = await call('POST', '/v1/address-checks', { address: '12 Mabaso Street, Orlando West, Soweto', claim_ref: 'CLM-T3' });
  assert.equal(house.body.address_type.type, 'residential');
  assert.equal(line(house.body, 'address_type').severity, 'clear');
  assert.equal(classifyAddressType('shop 4 maponya mall soweto').type, 'business');
  assert.equal(classifyAddressType('erf 1123 tembisa').type, 'stand_or_farm');
  assert.equal(classifyAddressType('frail care centre 4 oak avenue').type, 'institution');
}));

// Check 4: distance from the parlour.
test('check 4, distance from parlour: from the organisation\'s own list; about 300 km is High, under 1 km is Clear; unknown is Check', () => withServer(async () => {
  const p = await call('POST', '/v1/address-checks/parlours', { name: 'Thandeka Funeral Home', address: 'Thandeka Funeral Home, Soweto' });
  assert.equal(p.status, 201);
  assert.match(p.body.parlour_id, /^plr_/);
  const near = await call('POST', '/v1/address-checks', { address: '12 Mabaso Street, Orlando West, Soweto', claim_ref: 'CLM-D1', parlour: { parlour_id: p.body.parlour_id } });
  assert.equal(line(near.body, 'parlour_distance').severity, 'clear');
  assert.match(line(near.body, 'parlour_distance').sentence, /^0\.\d km in a straight line from Thandeka Funeral Home\.$/);
  // Chosen by name: the organisation's list is checked first.
  const far = await call('POST', '/v1/address-checks', { address: '5 Church Street Polokwane', claim_ref: 'CLM-D2', parlour: { name: 'thandeka funeral home' } });
  assert.equal(far.body.parlour.source, 'your_list');
  assert.equal(line(far.body, 'parlour_distance').severity, 'high');
  assert.match(line(far.body, 'parlour_distance').sentence, /^3\d\d km in a straight line from Thandeka Funeral Home\. That is further than 150 km/);
  const unknown = await call('POST', '/v1/address-checks', { address: '12 Mabaso Street, Orlando West', claim_ref: 'CLM-D3', parlour: { name: 'Unlisted Parlour' } });
  assert.equal(line(unknown.body, 'parlour_distance').severity, 'check');
  assert.equal(line(unknown.body, 'parlour_distance').sentence, 'The location of Unlisted Parlour is not on record, so the distance was not measured.');
  // Another organisation can neither see nor use this parlour.
  assert.equal((await call('GET', '/v1/address-checks/parlours', undefined, H('ten_b'))).body.items.length, 0);
  assert.equal((await call('POST', '/v1/address-checks', { address: '12 Mabaso Street', parlour: { parlour_id: p.body.parlour_id } }, H('ten_b'))).status, 404);
  assert.equal((await call('DELETE', `/v1/address-checks/parlours/${p.body.parlour_id}`, undefined, H('ten_b'))).status, 404);
  assert.equal((await call('POST', '/v1/address-checks/parlours', { name: 'Thandeka Funeral Home', address: 'x 12345' })).status, 409, 'no duplicates');
  assert.ok(Math.abs(distanceKm({ lat: -26.2041, lng: 28.0473 }, { lat: -33.9249, lng: 18.4241 }) - 1263) < 10, 'Johannesburg to Cape Town is about 1,263 km');
}, { env: { GOOGLE_MAPS_API_KEY: KEY } as NodeJS.ProcessEnv }));

// Check 5: document mismatch.
test('check 5, documents: a different address on the death certificate is High; same street, other number is Check; later documents update it', () => withServer(async () => {
  const r = await call('POST', '/v1/address-checks', { address: '12 Mabaso Street, Orlando West, Soweto', claim_ref: 'CLM-M1', documents: [
    { document: 'Death certificate', address: '5 Church Street, Polokwane' },
    { document: 'ID copy', address: '12 Mabaso St, Orlando West' },
  ] });
  assert.deepEqual(r.body.documents.map((d: { match: string }) => d.match), ['different', 'same']);
  assert.equal(line(r.body, 'documents').severity, 'high');
  assert.equal(line(r.body, 'documents').sentence, 'Death certificate shows a different address from the policy.');
  const up = await call('POST', `/v1/address-checks/${r.body.check_id}/documents`, { documents: [{ document: 'Proof of residence', address: '14 Mabaso Street, Orlando West' }] });
  assert.equal(up.status, 200);
  assert.equal(line(up.body, 'documents').severity, 'check');
  assert.equal(line(up.body, 'documents').sentence, 'Proof of residence shows the same street but a different or missing house number.');
  assert.ok(up.body.flags.includes('documents:check'));
  const none = await call('POST', `/v1/address-checks/${r.body.check_id}/documents`, { documents: [] });
  assert.equal(line(none.body, 'documents').sentence, 'No address from a document has been added yet, so nothing was compared.');
  assert.equal((await call('POST', `/v1/address-checks/${r.body.check_id}/documents`, { documents: [{ document: 'X', address: 'ab' }] })).status, 400);
  assert.equal((await call('POST', `/v1/address-checks/${r.body.check_id}/documents`, { documents: [] }, H('ten_b'))).status, 404);
  assert.equal(compareAddresses('12 mabaso street orlando west', '12 mabaso street orlando west soweto 1804'), 'same');
  assert.equal(compareAddresses('12 mabaso street orlando west', '30 vundla street orlando west'), 'same_area');
  assert.deepEqual(parseAddress('unit 4 12 mabaso street orlando west 1804'), { number: '12', street: 'mabaso street', area: ['orlando'], postcode: '1804' });
}));

test('reviewed by: the person\'s decision becomes the last line, named and timed', () => withServer(async () => {
  const r = await call('POST', '/v1/address-checks', { address: '12 Mabaso Street, Orlando West', claim_ref: 'CLM-R1' });
  assert.equal(line(r.body, 'reviewed_by').sentence, 'Not reviewed yet. A person must compare the property with the policy schedule.');
  const c = await call('POST', `/v1/address-checks/${r.body.check_id}/conclusion`, { decision: 'does_not_match' }, { ...H(), 'x-test-user': 'thabo' });
  assert.equal(line(c.body, 'reviewed_by').severity, 'high');
  assert.match(line(c.body, 'reviewed_by').sentence, /^thabo@insurer\.test on \d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC: the property does not match the policy schedule\.$/);
}));

// ---------------- storage ----------------

test('stored: only the normalised address, point, precision, type, parlour, document addresses, flags and the decision; nothing the geocoder wrote', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adr-'));
  const file = path.join(dir, 'address-checks.json');
  await withServer(async () => {
    await call('POST', '/v1/address-checks/parlours', { name: 'Thandeka Funeral Home', address: 'Thandeka Funeral Home, Soweto' });
    const r = await call('POST', '/v1/address-checks', { address: '12 Mabaso St., Orlando West, Soweto', claim_ref: 'CLM-S1', parlour: { name: 'Thandeka Funeral Home' }, documents: [{ document: 'Death certificate', address: 'PO Box 77, Johannesburg' }] });
    assert.equal(r.body.address_input, '12 Mabaso St., Orlando West, Soweto', 'shown once');
    assert.equal(r.body.address, '12 Mabaso Street Orlando West Soweto');
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.deepEqual(Object.keys(saved.checks[0]).sort(), [...STORED_FIELDS].sort());
    assert.deepEqual(Object.keys(saved.parlours[0]).sort(), [...PARLOUR_FIELDS].sort());
    assert.equal(saved.checks[0].address_normalised, '12 mabaso street orlando west soweto');
    assert.deepEqual(saved.checks[0].documents, [{ document: 'Death certificate', address_normalised: 'po box 77 johannesburg', match: 'different' }]);
    assert.ok(saved.checks[0].flags.includes('documents:high'));
    const raw = fs.readFileSync(file, 'utf8');
    for (const banned of ['12 Mabaso St.,', 'as Google wrote it', 'ChIJsynthetic', 'PO Box 77, Johannesburg', 'address_input', 'formatted', KEY]) assert.ok(!raw.includes(banned), `not stored: ${banned}`);
  }, { file });
  // Restart: the report rebuilds from what was stored.
  await withServer(async () => {
    const items = (await call('GET', '/v1/address-checks?claim_ref=CLM-S1')).body.items;
    assert.equal(items.length, 1);
    assert.equal(line(items[0], 'documents').severity, 'high');
    assert.equal(items[0].parlour.name, 'Thandeka Funeral Home');
  }, { file });
});

test('a check saved before this version (typed address) is normalised on load and the typed form is dropped', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adr-'));
  const file = path.join(dir, 'address-checks.json');
  fs.writeFileSync(file, JSON.stringify({ version: 1, checks: [{ check_id: 'adc_old', tenant_id: 'ten_a', claim_ref: 'CLM-OLD', address_input: '12 Mabaso St, Soweto', precision: 'rooftop', point: { lat: -26.2385, lng: 27.908 }, imagery: { status: 'none', pano_id: null, capture_date: null }, run_by: 'a@insurer.test', run_at: '2026-12-01T08:00:00.000Z', conclusion: null }] }));
  await withServer(async () => {
    const r = await call('GET', '/v1/address-checks/adc_old');
    assert.equal(r.body.address_normalised, '12 mabaso street soweto');
    assert.equal(r.body.address_input, undefined);
    assert.equal(r.body.report.lines.length, 7);
    // Any write saves the new shape only.
    await call('POST', '/v1/address-checks/adc_old/conclusion', { decision: 'cannot_tell' });
    assert.ok(!fs.readFileSync(file, 'utf8').includes('address_input'));
  }, { file });
});

test('evidence pack hand-over: reports for one claim in one organisation only, newest first', () => withServer(async () => {
  await call('POST', '/v1/address-checks', { address: '12 Mabaso Street', claim_ref: 'CLM-P1' });
  await new Promise((r) => setTimeout(r, 5));
  await call('POST', '/v1/address-checks', { address: 'Orlando West', claim_ref: 'CLM-P1' });
  await call('POST', '/v1/address-checks', { address: '12 Mabaso Street', claim_ref: 'CLM-P1' }, H('ten_b'));
  const a = addressReportsForClaim('ten_a', 'CLM-P1');
  assert.equal(a.length, 2);
  assert.equal(a[0].address, 'Orlando West');
  assert.equal(a[0].report.lines[0].severity, 'high');
  assert.equal(addressReportsForClaim('ten_b', 'CLM-P1').length, 1);
  assert.equal(addressReportsForClaim('ten_c', 'CLM-P1').length, 0);
}));

// ---------------- Street View off by default ----------------

test('Street View is off unless CLAIMTRACE_STREETVIEW_ENABLED=true: no Street View call at all, plain line', () => withServer(async (calls) => {
  const r = await call('POST', '/v1/address-checks', { address: '12 Mabaso Street, Orlando West' });
  assert.equal(r.body.imagery.status, 'off');
  assert.equal(r.body.verdict[1], 'Street View is switched off on this server, so no imagery check was made.');
  assert.equal(calls.filter((u) => u.includes('streetview')).length, 0);
  assert.equal((await call('GET', '/v1/address-checks/status')).body.sources.street_view.enabled, false);
}));

// ---------------- the provider adapter ----------------

test('free OpenStreetMap geocoder: chosen by setting, one request a second, precision and place types mapped', async () => {
  const seen: Array<{ url: string; ua: string }> = [];
  const nominatim = (async (u: string | URL | Request, init?: RequestInit) => {
    seen.push({ url: String(u), ua: String((init?.headers as Record<string, string>)['user-agent']) });
    const q = new URL(String(u)).searchParams.get('q') ?? '';
    if (q.includes('Funeral')) return Response.json([{ lat: '-26.24', lon: '27.905', place_rank: 30, category: 'amenity', type: 'funeral_hall', addresstype: 'amenity', display_name: 'x', address: {} }]);
    if (q.includes('Orlando')) return Response.json([{ lat: '-26.238', lon: '27.91', place_rank: 20, category: 'place', type: 'suburb', addresstype: 'suburb', display_name: 'Orlando West', address: {} }]);
    return Response.json([{ lat: '-26.2385', lon: '27.908', place_rank: 30, category: 'building', type: 'house', addresstype: 'building', display_name: '12', address: { house_number: '12' } }]);
  }) as typeof fetch;
  const waits: number[] = [];
  const g = geocoderFor({ CLAIMTRACE_GEOCODER: 'osm' } as NodeJS.ProcessEnv, nominatim, async () => { throw new Error('google not used'); }, async (ms) => { waits.push(ms); });
  resetProviderQueues();
  assert.equal(g.id, 'osm'); assert.equal(g.billable, false);
  const house = await g.geocode('12 Mabaso Street, Soweto');
  const suburb = await g.geocode('Orlando West');
  const parlour = await g.geocode('Thandeka Funeral Home');
  assert.equal(house.precision, 'rooftop'); assert.deepEqual(house.types, ['premise']);
  assert.equal(suburb.precision, 'suburb_only'); assert.deepEqual(suburb.types, ['locality']);
  assert.deepEqual(parlour.types, ['funeral_home']);
  assert.equal(classifyAddressType('thandeka funeral home soweto', parlour.types).type, 'institution');
  assert.match(seen[0].url, /^https:\/\/nominatim\.openstreetmap\.org\/search\?/);
  assert.equal(new URL(seen[0].url).searchParams.get('countrycodes'), 'za');
  assert.match(seen[0].ua, /^ClaimTrace address check/);
  assert.ok(waits.length >= 2 && waits.every((w) => w > 0 && w <= 1000), 'requests are spaced up to one second apart');
  assert.equal(osmPrecision(26, false, 'highway'), 'street_range');
  // Production with no Google key falls back to the free map, like the older map page.
  assert.equal(geocoderFor({ NODE_ENV: 'production' } as NodeJS.ProcessEnv, nominatim, async () => { throw new Error('x'); }).id, 'osm');
  assert.equal(geocoderFor({ GOOGLE_MAPS_API_KEY: KEY } as NodeJS.ProcessEnv, nominatim, async () => { throw new Error('x'); }).id, 'google');
});

test('outside geocoder, address-type source, parlour registry and document service plug in by setting; keys go in a header; https only', async () => {
  const seen: Array<{ url: string; auth: string; body?: string }> = [];
  const outside = (async (u: string | URL | Request, init?: RequestInit) => {
    const url = String(u); seen.push({ url, auth: String((init?.headers as Record<string, string>)?.authorization ?? ''), body: init?.body as string | undefined });
    if (url.startsWith('https://geo.vendor.test/')) return Response.json({ precision: 'rooftop', lat: -26.2385, lng: 27.908, types: ['premise', '<script>'], formatted_address: 'vendor text' });
    if (url.startsWith('https://types.vendor.test/')) return Response.json({ type: 'business', basis: 'Registered as a spaza shop in the vendor\'s property data.' });
    if (url.startsWith('https://parlours.vendor.test/')) return Response.json({ name: 'Registry Parlour', lat: -26.24, lng: 27.905 });
    if (url.startsWith('https://docs.vendor.test/')) return Response.json({ documents: [{ document: 'Death certificate', address: '5 Church Street, Polokwane' }, { document: 'bad' }] });
    return new Response('', { status: 404 });
  }) as typeof fetch;
  const env = {
    CLAIMTRACE_GEOCODER: 'http', CLAIMTRACE_GEOCODER_URL: 'https://geo.vendor.test/geocode', CLAIMTRACE_GEOCODER_KEY: 'Synthetic-vendor-key-000000', CLAIMTRACE_GEOCODER_NAME: 'Vendor Geo',
    CLAIMTRACE_ADDRESS_TYPE_URL: 'https://types.vendor.test/classify', CLAIMTRACE_ADDRESS_TYPE_KEY: 'Synthetic-types-key-0000000',
    CLAIMTRACE_PARLOUR_REGISTRY_URL: 'https://parlours.vendor.test/find', CLAIMTRACE_DOCUMENT_ADDRESS_URL: 'https://docs.vendor.test/addresses',
  } as NodeJS.ProcessEnv;
  await withServer(async () => {
    const st = await call('GET', '/v1/address-checks/status');
    assert.equal(st.body.configured, true);
    assert.equal(st.body.sources.geocoder.label, 'Vendor Geo');
    assert.equal(st.body.sources.address_type.connected, true);
    assert.ok(!st.text.includes('vendor.test') && !st.text.includes('Synthetic-'), 'status names sources, never their addresses or keys');
    const r = await call('POST', '/v1/address-checks', { address: '12 Mabaso Street, Soweto', claim_ref: 'CLM-V1', parlour: { name: 'Registry Parlour' } });
    assert.equal(r.status, 201);
    assert.equal(r.body.precision, 'rooftop');
    assert.equal(r.body.address_type.type, 'business');
    assert.match(line(r.body, 'address_type').sentence, /spaza shop in the vendor's property data \(outside address-type source\)\.$/);
    assert.equal(r.body.parlour.source, 'outside_registry');
    assert.equal(line(r.body, 'parlour_distance').severity, 'clear');
    assert.deepEqual(r.body.documents.map((d: { document: string }) => d.document), ['Death certificate']);
    assert.equal(line(r.body, 'documents').severity, 'high');
    const geo = seen.find((s) => s.url.startsWith('https://geo.vendor.test/'))!;
    assert.equal(new URL(geo.url).searchParams.get('address'), '12 Mabaso Street, Soweto');
    assert.ok(!geo.url.includes('Synthetic-vendor-key'), 'key is not in the URL');
    assert.equal(geo.auth, 'Bearer Synthetic-vendor-key-000000');
    assert.ok(!r.text.includes('Synthetic-'), 'no key reaches the browser');
  }, { env, fetchImpl: outside });
  // A plain-http outside address is refused (only this machine may use http), so the check is not switched on.
  assert.equal(sourceUrl('http://geo.vendor.test/x'), null);
  assert.equal(sourceUrl('https://user:pw@geo.vendor.test/x'), null);
  await withServer(async () => {
    const r = await call('POST', '/v1/address-checks', { address: '12 Mabaso Street' });
    assert.equal(r.status, 503);
    assert.equal(r.body.error.code, 'GEOCODER_MISSING');
  }, { env: { CLAIMTRACE_GEOCODER: 'http', CLAIMTRACE_GEOCODER_URL: 'http://geo.vendor.test/x' } as NodeJS.ProcessEnv, fetchImpl: outside });
});

test('an outside address-type source that fails is a data gap: the built-in rules answer and say so', () => withServer(async () => {
  const r = await call('POST', '/v1/address-checks', { address: 'PO Box 77, Johannesburg' });
  assert.equal(r.body.address_type.type, 'postal');
  assert.match(r.body.address_type.basis, /the outside address-type source answered HTTP 404, so the built-in rules were used/);
}, { env: { GOOGLE_MAPS_API_KEY: KEY, CLAIMTRACE_ADDRESS_TYPE_URL: 'https://types.vendor.test/down' } as NodeJS.ProcessEnv }));

test('thresholds can be set per server; parlour list needs a role that may change it', () => withServer(async () => {
  await call('POST', '/v1/address-checks/parlours', { name: 'Near Parlour', lat: -26.2400, lng: 27.9050 });
  const r = await call('POST', '/v1/address-checks', { address: '40 Khumalo Road, Soweto', parlour: { name: 'Near Parlour' } });
  assert.equal(line(r.body, 'parlour_distance').severity, 'high', '4 km is over a 1 km high threshold');
  assert.equal((await call('POST', '/v1/address-checks/parlours', { name: 'X Parlour', lat: -26, lng: 28 }, H('ten_a', 'finance'))).status, 403);
  assert.equal((await call('POST', '/v1/address-checks/parlours', { name: 'Admin Parlour', lat: -26, lng: 28 }, H('ten_a', 'insurer_admin'))).status, 201, 'the admin sets up integrations');
  assert.equal((await call('POST', '/v1/address-checks/parlours', { name: 'Signed out', lat: -26, lng: 28 }, { 'content-type': 'application/json' })).status, 401);
}, { env: { GOOGLE_MAPS_API_KEY: KEY, CLAIMTRACE_PARLOUR_CHECK_KM: '0.5', CLAIMTRACE_PARLOUR_HIGH_KM: '1' } as NodeJS.ProcessEnv }));
