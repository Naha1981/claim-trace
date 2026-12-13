import test from 'node:test';
import assert from 'node:assert/strict';
import { mapsAdapterMode, nominatimGeocode } from './mapsApi.ts';

test('mode selection: a Google key never makes this adapter record Google content; nominatim opt-in, else simulated', () => {
  assert.equal(mapsAdapterMode({ GOOGLE_MAPS_API_KEY: 'k' } as NodeJS.ProcessEnv), 'simulated');
  assert.equal(mapsAdapterMode({ GOOGLE_MAPS_API_KEY: 'k', MAPS_ADAPTER: 'nominatim' } as NodeJS.ProcessEnv), 'nominatim');
  assert.equal(mapsAdapterMode({ MAPS_ADAPTER: 'nominatim' } as NodeJS.ProcessEnv), 'nominatim');
  assert.equal(mapsAdapterMode({ NOMINATIM_URL: 'http://nom.local' } as NodeJS.ProcessEnv), 'nominatim');
  assert.equal(mapsAdapterMode({} as NodeJS.ProcessEnv), 'simulated');
});

test('nominatim adapter maps a real-shaped response and sends an identifying user agent', async () => {
  let seenUrl = '', seenUa = '';
  const fetchImpl = (async (url: string | URL, init?: RequestInit) => {
    seenUrl = String(url); seenUa = String((init?.headers as Record<string, string>)['user-agent']);
    return new Response(JSON.stringify([{ lat: '-26.1885', lon: '28.0425', display_name: 'Constitution Hill, Johannesburg', importance: 0.6 }]), { status: 200 });
  }) as typeof fetch;
  const g = await nominatimGeocode('Constitution Hill, Johannesburg', { NOMINATIM_URL: 'https://nom.test' } as NodeJS.ProcessEnv, fetchImpl, async () => undefined, () => 0);
  assert.ok(g && 'lat' in g);
  assert.equal(g!.mode, 'nominatim');
  assert.equal(g!.lat, -26.1885);
  assert.equal(g!.provider, 'nominatim (OpenStreetMap)');
  assert.equal(g!.confidence_label, 'high');
  assert.ok(seenUrl.startsWith('https://nom.test/search?format=jsonv2&limit=1'));
  assert.ok(seenUa.includes('ClaimTrace'));
});

test('nominatim adapter: no result is null (a data gap), never a fake answer', async () => {
  const fetchImpl = (async () => new Response('[]', { status: 200 })) as typeof fetch;
  const g = await nominatimGeocode('ZZZ nowhere', {} as NodeJS.ProcessEnv, fetchImpl, async () => undefined, () => 0);
  assert.equal(g, null);
});

test('nominatim adapter: requests are spaced at least 1 second apart (usage policy)', async () => {
  const calls: number[] = []; let t = 10_000;
  const fetchImpl = (async () => { calls.push(t); return new Response(JSON.stringify([{ lat: '1', lon: '2', display_name: 'x', importance: 0.9 }]), { status: 200 }); }) as typeof fetch;
  const sleep = async (ms: number) => { t += ms; };
  const now = () => t;
  await nominatimGeocode('one', {} as NodeJS.ProcessEnv, fetchImpl, sleep, now);
  await nominatimGeocode('two', {} as NodeJS.ProcessEnv, fetchImpl, sleep, now);
  assert.equal(calls.length, 2);
  assert.ok(calls[1] - calls[0] >= 1000, `spacing was ${calls[1] - calls[0]}ms`);
});

import { explanationsFor, osmBuildingFootprint } from './mapsApi';

test('production defaults to live open data, never simulated; explicit simulated still works', () => {
  assert.equal(mapsAdapterMode({ NODE_ENV: 'production' } as NodeJS.ProcessEnv), 'nominatim');
  assert.equal(mapsAdapterMode({ NODE_ENV: 'production', MAPS_ADAPTER: 'simulated' } as NodeJS.ProcessEnv), 'simulated');
  assert.equal(mapsAdapterMode({ NODE_ENV: 'production', GOOGLE_MAPS_API_KEY: 'k' } as NodeJS.ProcessEnv), 'nominatim', 'Google goes through the address check that never stores imagery, not this adapter');
});

test('OSM footprint: found, not found, and data gap on failure', async () => {
  const mk = (body: unknown, ok = true) => (async () => ({ ok, status: ok ? 200 : 504, text: async () => JSON.stringify(body) })) as unknown as typeof fetch;
  assert.equal((await osmBuildingFootprint(-26.19, 28.03, {} as NodeJS.ProcessEnv, mk({ elements: [{ id: 1 }] }))).status, 'found');
  assert.equal((await osmBuildingFootprint(-26.19, 28.03, {} as NodeJS.ProcessEnv, mk({ elements: [] }))).status, 'not_found');
  assert.equal((await osmBuildingFootprint(-26.19, 28.03, {} as NodeJS.ProcessEnv, mk({}, false))).status, 'data_gap');
  const boom = (async () => { throw new Error('net'); }) as unknown as typeof fetch;
  assert.equal((await osmBuildingFootprint(-26.19, 28.03, {} as NodeJS.ProcessEnv, boom)).status, 'data_gap');
});

test('open-data explanations never call a central address rural or informal', () => {
  for (const k of ['footprint', 'street_view'] as const) {
    assert.doesNotMatch(explanationsFor(k, true).join(' '), /rural|informal/i);
  }
  assert.match(explanationsFor('footprint', true).join(' '), /OpenStreetMap/);
  assert.match(explanationsFor('footprint', false).join(' '), /Rural or informal/);
});

test('open street-level: Panoramax is used without a key and the photo bytes are what gets hashed', async () => {
  const { openStreetLevel } = await import('./mapsApi.ts');
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
  const seen: string[] = [];
  const fetchImpl = (async (url: string | URL) => {
    const u = String(url); seen.push(u);
    if (u.includes('/api/search')) return new Response(JSON.stringify({ features: [{ id: 'pic-1', properties: { datetime: '2025-03-04T10:00:00Z', license: 'CC-BY-SA-4.0', 'geovisio:producer': 'Sam' }, assets: { sd: { href: 'https://pmx.test/pic-1.jpg' } } }] }), { status: 200 });
    return new Response(jpeg, { status: 200 });
  }) as typeof fetch;
  const r = await openStreetLevel(-26.19, 28.04, { PANORAMAX_URL: 'https://pmx.test' } as NodeJS.ProcessEnv, fetchImpl);
  assert.equal(r.status, 'captured');
  assert.equal(r.provider, 'Panoramax');
  assert.equal(r.licence, 'CC-BY-SA-4.0');
  assert.equal(r.image_date, '2025-03-04');
  assert.deepEqual(r.payload, jpeg);
  assert.ok(seen[0].startsWith('https://pmx.test/api/search?bbox='));
  assert.ok(!seen.some((u) => u.includes('google')), 'never calls Google');
});

test('open street-level: Mapillary is tried first when a token is set, then Panoramax; nothing nearby is a data gap', async () => {
  const { openStreetLevel, streetLevelProviders } = await import('./mapsApi.ts');
  assert.deepEqual(streetLevelProviders({} as NodeJS.ProcessEnv), ['panoramax']);
  assert.deepEqual(streetLevelProviders({ MAPILLARY_TOKEN: 't' } as NodeJS.ProcessEnv), ['mapillary', 'panoramax']);
  assert.deepEqual(streetLevelProviders({ STREET_LEVEL_ADAPTER: 'off', MAPILLARY_TOKEN: 't' } as NodeJS.ProcessEnv), []);
  const order: string[] = [];
  const fetchImpl = (async (url: string | URL) => {
    const u = String(url); order.push(u.includes('mapillary') ? 'mapillary' : 'panoramax');
    return new Response(JSON.stringify(u.includes('mapillary') ? { data: [] } : { features: [] }), { status: 200 });
  }) as typeof fetch;
  const r = await openStreetLevel(-26.19, 28.04, { MAPILLARY_TOKEN: 't' } as NodeJS.ProcessEnv, fetchImpl);
  assert.deepEqual(order, ['mapillary', 'panoramax']);
  assert.equal(r.status, 'data_gap');
  assert.match(r.reason ?? '', /Mapillary, Panoramax/);
  const off = await openStreetLevel(-26.19, 28.04, { STREET_LEVEL_ADAPTER: 'off' } as NodeJS.ProcessEnv, fetchImpl);
  assert.equal(off.status, 'data_gap');
});
