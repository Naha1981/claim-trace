import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { aerialPage, approvedOrigins, browserPlan, escapeMarkup, mapSite, metresPerPixel, overlaySvg, pixelOffset, requestAllowed } from './propertyAgent';
import { buildingSourcesStatus, lookForBuildings, overpassQuery, parseOverpass, ringCentre } from './buildingSources';
import { distanceKm } from './addressReport';
import { encodeBuildings, resetBuildingsFiles } from './buildingIndex';

// The property agent's safety rules and the building sources. No browser and no network here.
const OSM = new URL('https://www.openstreetmap.org/');
const ORIGINS = approvedOrigins({});

test('approved sites only: the open map and its tiles; everything else is blocked', () => {
  assert.deepEqual(ORIGINS.sort(), ['https://tile.openstreetmap.org', 'https://www.openstreetmap.org']);
  assert.equal(requestAllowed('https://www.openstreetmap.org/assets/app.js', 'GET', ORIGINS, OSM).ok, true);
  assert.equal(requestAllowed('https://tile.openstreetmap.org/19/1/2.png', 'GET', ORIGINS, OSM).ok, true);
  assert.deepEqual(requestAllowed('https://www.google.com/maps', 'GET', ORIGINS, OSM), { ok: false, why: 'site' });
  assert.deepEqual(requestAllowed('https://matomo.openstreetmap.org/x.js', 'GET', ORIGINS, OSM), { ok: false, why: 'site' });
  assert.deepEqual(requestAllowed('https://user:pw@www.openstreetmap.org/', 'GET', ORIGINS, OSM), { ok: false, why: 'site' });
  assert.equal(requestAllowed('data:image/png;base64,AAAA', 'GET', ORIGINS, OSM).ok, true);
});

test('read only: the only write allowed is the map site\'s own search lookup', () => {
  assert.equal(requestAllowed('https://www.openstreetmap.org/search/nominatim_queries?query=x', 'POST', ORIGINS, OSM).ok, true);
  assert.deepEqual(requestAllowed('https://www.openstreetmap.org/session', 'POST', ORIGINS, OSM), { ok: false, why: 'write' });
  assert.deepEqual(requestAllowed('https://www.openstreetmap.org/api/0.6/changeset/create', 'PUT', ORIGINS, OSM), { ok: false, why: 'write' });
  assert.deepEqual(requestAllowed('https://www.openstreetmap.org/search/../session', 'POST', ORIGINS, OSM), { ok: false, why: 'write' });
  assert.deepEqual(requestAllowed('https://tile.openstreetmap.org/search/x', 'POST', ORIGINS, OSM), { ok: false, why: 'write' });
  assert.deepEqual(requestAllowed('https://www.openstreetmap.org/search/x', 'DELETE', ORIGINS, OSM), { ok: false, why: 'write' });
});

test('a stand-in map site is honoured only on this machine; extra sites must be https', () => {
  assert.equal(mapSite({ CLAIMTRACE_OSM_SITE_URL: 'http://127.0.0.1:3199/osm/' }).toString(), 'http://127.0.0.1:3199/osm/');
  assert.equal(mapSite({ CLAIMTRACE_OSM_SITE_URL: 'http://maps.synthetic-insurer.test/' }).origin, 'https://www.openstreetmap.org');
  const extra = approvedOrigins({ CLAIMTRACE_PROPERTY_SITES: 'https://imagery.synthetic-insurer.test, http://plain.example, not a url', CLAIMTRACE_AERIAL_TILES_URL: 'https://aerial.synthetic.test/{z}/{x}/{y}.jpg' });
  assert.ok(extra.includes('https://imagery.synthetic-insurer.test') && extra.includes('https://aerial.synthetic.test'));
  assert.ok(!extra.some((o) => o.startsWith('http://')));
});

test('finding a browser: switched off, a remote browser (wss only), a set path, or an honest "not installed"', () => {
  assert.deepEqual(browserPlan({ CLAIMTRACE_PROPERTY_AGENT: 'off' }), { kind: 'off' });
  assert.deepEqual(browserPlan({ CLAIMTRACE_BROWSER_WS: 'wss://browser.synthetic.test/?token=Synthetic' }), { kind: 'ws', endpoint: 'wss://browser.synthetic.test/?token=Synthetic' });
  // A plain (unencrypted) browser address is refused: only wss:// is accepted.
  assert.equal(browserPlan({ CLAIMTRACE_BROWSER_WS: ['ws', '://browser.synthetic.test/'].join('') }).kind, 'none');
  assert.equal(browserPlan({ CLAIMTRACE_BROWSER_PATH: '/no/such/chrome' }).kind, 'none');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pw-'));
  const shell = path.join(dir, 'node_modules', 'playwright-core', '.local-browsers', 'chromium_headless_shell-1200', 'chrome-headless-shell-linux64', 'chrome-headless-shell');
  fs.mkdirSync(path.dirname(shell), { recursive: true }); fs.writeFileSync(shell, '');
  assert.deepEqual(browserPlan({ HOME: dir }, dir), { kind: 'path', path: shell }, 'finds the browser npm run build downloads');
  const none = browserPlan({ HOME: path.join(dir, 'nothing') }, path.join(dir, 'nothing'));
  if (none.kind === 'none') assert.match(none.reason, /no browser is installed/);
});

test('the ring is drawn to scale around the address point, with a dot per building and a legend', () => {
  const at = { lat: -26.2465, lng: 27.874 };
  const mpp = metresPerPixel(at.lat);
  assert.ok(mpp > 0.2 && mpp < 0.3, 'zoom 19 in Soweto is about a quarter metre a pixel');
  const east = pixelOffset(at, { lat: at.lat, lng: at.lng + 10 / (111_320 * Math.cos((at.lat * Math.PI) / 180)) });
  assert.ok(Math.abs(east.dx * mpp - 10) < 0.2 && Math.abs(east.dy) < 0.01);
  const svg = overlaySvg({ point: at, radiusM: 25, marks: [{ ...at, source: 'osm' }, { ...at, source: 'open_buildings' }] }, 800, 600);
  assert.match(svg, new RegExp(`r="${(25 / mpp).toFixed(1)}"`));
  assert.match(svg, /red ring = 25 m around the address point/);
  assert.match(svg, /OpenStreetMap building/);
  assert.match(svg, /Footprints file building/);
  assert.doesNotMatch(svg, /<script/i);
});

test('the aerial page escapes the tile address and the credit line; nothing can add a script', () => {
  const page = aerialPage('https://aerial.synthetic.test/{z}/{x}/{y}.jpg?a=1&b="><script>x</script>', 'Synthetic <img src=x onerror=alert(1)> & co', { lat: -26.2465, lng: 27.874 }, 400, 300);
  assert.doesNotMatch(page, /<script|<img src=x/i);
  assert.match(page, /Aerial photo: Synthetic &lt;img src=x onerror=alert\(1\)&gt; &amp; co/);
  assert.match(page, /src="https:\/\/aerial\.synthetic\.test\/19\/\d+\/\d+\.jpg\?a=1&amp;b=&quot;&gt;&lt;script&gt;/);
  assert.equal(escapeMarkup(`<a href="x" title='y'>&`), '&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;');
});

test('OpenStreetMap answer: buildings with areas from their outlines, and the land use at the spot', () => {
  assert.match(overpassQuery({ lat: -26.2, lng: 27.9 }, 25), /way\["building"\]\(around:25,-26\.2000000,27\.9000000\)/);
  const d = 0.00005;
  const parsed = parseOverpass({ elements: [
    { type: 'way', tags: { building: 'house' }, geometry: [{ lat: 0, lon: 0 }, { lat: 0, lon: d }, { lat: d, lon: d }, { lat: d, lon: 0 }, { lat: 0, lon: 0 }] },
    { type: 'way', tags: { highway: 'residential' }, geometry: [{ lat: 0, lon: 0 }] },
    { type: 'area', tags: { leisure: 'park', landuse: 'grass', name: 'Anything <b>' } },
    { type: 'way', tags: { building: 'yes' }, bounds: { minlat: 1, minlon: 1, maxlat: 1.0001, maxlon: 1.0001 } },
    'not an element',
  ] });
  assert.equal(parsed.buildings.length, 2);
  assert.ok(parsed.buildings[0].area_m2! > 25 && parsed.buildings[0].area_m2! < 35, 'about 5.5 x 5.5 m');
  assert.deepEqual(parsed.landuse.sort(), ['grass', 'park']);
  assert.deepEqual(parsed.kinds, ['house']);
});

test('a small house in Soweto is placed on its own centre, not tens of metres away by rounding', () => {
  const at = { lat: -26.2385, lng: 27.908 }; const d = 0.00004;
  const c = ringCentre([[0, 0], [0, d], [d, d], [d, 0], [0, 0]].map(([a, b]) => [at.lng + b - d / 2, at.lat + a - d / 2] as [number, number]))!;
  assert.ok(distanceKm(at, c) * 1000 < 0.5, `centre ${(distanceKm(at, c) * 1000).toFixed(1)} m away`);
  assert.ok(c.area > 15 && c.area < 22, 'about 4.5 x 4.4 m');
});

test('sources: OpenStreetMap can be switched off; a buildings file that does not cover the area is a gap; outside answers are checked', async () => {
  resetBuildingsFiles();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'src-'));
  const file = path.join(dir, 'capetown.ctb');
  fs.writeFileSync(file, encodeBuildings([{ lat: -33.92, lng: 18.42, area_m2: 80, confidence: 0.9, dataset: 'google_open_buildings' }], { label: 'Open Buildings (Cape Town)', licence: 'CC BY 4.0', attribution: 'x' }));
  const fakeFetch = (async (u: string | URL | Request) => {
    const url = String(u);
    if (url.startsWith('https://buildings.synthetic-insurer.test/')) {
      assert.match(url, /lat=-26\.2465000&lng=27\.8740000&radius_m=25/);
      return Response.json({ coverage: 'complete', buildings: [{ lat: -26.2465, lng: 27.874, area_m2: 80, confidence: 0.95 }, { lat: 'x', lng: 1 }, { lat: 200, lng: 1 }] });
    }
    throw new Error('no other network in this test');
  }) as typeof fetch;
  const env = { CLAIMTRACE_OVERPASS_URL: 'off', CLAIMTRACE_BUILDINGS_FILE: file, CLAIMTRACE_BUILDINGS_URL: 'https://buildings.synthetic-insurer.test/near', CLAIMTRACE_BUILDINGS_NAME: 'Synthetic insurer buildings' };
  const r = await lookForBuildings({ lat: -26.2465, lng: 27.874 }, 25, env, fakeFetch);
  const by = Object.fromEntries(r.sources.map((s) => [s.id, s]));
  assert.deepEqual([by.osm.ran, by.osm.gap], [false, 'switched off on this server']);
  assert.deepEqual([by.open_buildings.ran, by.open_buildings.gap, by.open_buildings.label], [false, 'does not cover this area', 'Open Buildings (Cape Town)']);
  assert.equal(by.http.ran, true);
  assert.equal(by.http.coverage, 'complete');
  assert.equal(by.http.buildings.length, 1, 'malformed and impossible points are dropped');
  const status = buildingSourcesStatus(env);
  assert.deepEqual(status.map((s) => s.connected), [false, true, true]);
  assert.ok(!JSON.stringify(status).includes(file), 'the status never shows the file location');
  resetBuildingsFiles();
});
