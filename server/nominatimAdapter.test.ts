import test from 'node:test';
import assert from 'node:assert/strict';
import { mapsAdapterMode, nominatimGeocode } from './mapsApi.ts';

test('mode selection: google key wins, then nominatim opt-in, else simulated', () => {
  assert.equal(mapsAdapterMode({ GOOGLE_MAPS_API_KEY: 'k' } as NodeJS.ProcessEnv), 'live');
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

import { osmBuildingFootprint } from './mapsApi';

test('production defaults to live open data, never simulated; explicit simulated still works', () => {
  assert.equal(mapsAdapterMode({ NODE_ENV: 'production' } as NodeJS.ProcessEnv), 'nominatim');
  assert.equal(mapsAdapterMode({ NODE_ENV: 'production', MAPS_ADAPTER: 'simulated' } as NodeJS.ProcessEnv), 'simulated');
  assert.equal(mapsAdapterMode({ NODE_ENV: 'production', GOOGLE_MAPS_API_KEY: 'k' } as NodeJS.ProcessEnv), 'live');
});

test('OSM footprint: found, not found, and data gap on failure', async () => {
  const mk = (body: unknown, ok = true) => (async () => ({ ok, status: ok ? 200 : 504, text: async () => JSON.stringify(body) })) as unknown as typeof fetch;
  assert.equal((await osmBuildingFootprint(-26.19, 28.03, {} as NodeJS.ProcessEnv, mk({ elements: [{ id: 1 }] }))).status, 'found');
  assert.equal((await osmBuildingFootprint(-26.19, 28.03, {} as NodeJS.ProcessEnv, mk({ elements: [] }))).status, 'not_found');
  assert.equal((await osmBuildingFootprint(-26.19, 28.03, {} as NodeJS.ProcessEnv, mk({}, false))).status, 'data_gap');
  const boom = (async () => { throw new Error('net'); }) as unknown as typeof fetch;
  assert.equal((await osmBuildingFootprint(-26.19, 28.03, {} as NodeJS.ProcessEnv, boom)).status, 'data_gap');
});

import { explanationsFor } from './mapsApi';
test('open-data explanations never call a central address rural or informal', () => {
  for (const k of ['footprint', 'street_view'] as const) {
    assert.doesNotMatch(explanationsFor(k, true).join(' '), /rural|informal/i);
  }
  assert.match(explanationsFor('footprint', true).join(' '), /OpenStreetMap/);
  assert.match(explanationsFor('footprint', false).join(' '), /Rural or informal/);
});
