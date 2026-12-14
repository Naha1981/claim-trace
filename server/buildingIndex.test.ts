import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { buildingsFileAt, encodeBuildings, openBuildingsFile, resetBuildingsFiles, type BuildingRecord } from './buildingIndex';
import { csvFields, featureCentre, main as importBuildings, parseArgs } from '../scripts/import-buildings';

// The buildings file: free footprint downloads packed for lookup by map point. Synthetic buildings only.
const AT = { lat: -26.23705, lng: 27.90912 };
const rec = (dLat: number, dLng: number, extra: Partial<BuildingRecord> = {}): BuildingRecord => ({ lat: AT.lat + dLat, lng: AT.lng + dLng, area_m2: 90, confidence: 0.9, dataset: 'google_open_buildings', ...extra });
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ctb-'));

test('packs and finds buildings near a point; keeps area and confidence; knows the area it covers', async () => {
  const buf = encodeBuildings([rec(0.00001, 0.00001), rec(0.0002, 0), rec(0.05, 0.05), rec(0, 0, { area_m2: null, confidence: null, dataset: 'microsoft_building_footprints' })], { label: 'Synthetic', licence: 'CC BY 4.0', attribution: 'Synthetic test data' });
  const f = await openBuildingsFile(async (o, n) => buf.subarray(o, o + n));
  assert.equal(f.header.count, 4);
  assert.deepEqual(f.header.datasets.sort(), ['google_open_buildings', 'microsoft_building_footprints']);
  const near = await f.near(AT.lat, AT.lng, 25);
  assert.ok(near.length >= 3 && near.length < 4, 'the far building is not returned');
  const exact = near.find((b) => b.area_m2 === null)!;
  assert.equal(exact.confidence, null);
  assert.ok(Math.abs(exact.lat - AT.lat) < 1e-6 && Math.abs(exact.lng - AT.lng) < 1e-6, 'about 1 cm precision');
  assert.ok(near.some((b) => b.confidence === 0.9 && b.area_m2 === 90));
  assert.equal(f.covers(AT.lat, AT.lng), true);
  assert.equal(f.covers(-33.9, 18.4), false, 'Cape Town is outside a Soweto file');
});

test('reads from an https address with byte ranges, and refuses plain http or a file that is not a buildings file', async () => {
  resetBuildingsFiles();
  const buf = encodeBuildings([rec(0, 0)], { label: 'Remote', licence: 'CC BY 4.0', attribution: 'x' });
  const ranges: string[] = [];
  const fakeFetch = (async (_u: string | URL | Request, init?: RequestInit) => {
    const range = String((init?.headers as Record<string, string>).range); ranges.push(range);
    const [a, b] = range.replace('bytes=', '').split('-').map(Number);
    return new Response(new Uint8Array(buf.subarray(a, b + 1)), { status: 206 });
  }) as typeof fetch;
  const f = await buildingsFileAt('https://files.synthetic-insurer.test/soweto.ctb', fakeFetch);
  assert.equal((await f.near(AT.lat, AT.lng, 25)).length, 1);
  assert.ok(ranges.every((r) => /^bytes=\d+-\d+$/.test(r)), 'only byte ranges are asked for, never the whole file');
  await assert.rejects(buildingsFileAt('http://files.synthetic-insurer.test/x.ctb', fakeFetch), /must be https/);
  await assert.rejects(openBuildingsFile(async (o, n) => Buffer.alloc(n, 65).subarray(0, n)), /not a ClaimTrace buildings file/);
  resetBuildingsFiles();
});

test('importer: Google Open Buildings CSV (quoted WKT) and Microsoft GeoJSON lines, box and confidence filters', async () => {
  const dir = tmp();
  const csv = ['latitude,longitude,area_in_meters,confidence,geometry,full_plus_code',
    `${AT.lat},${AT.lng},88.5,0.91,"POLYGON((27.9 -26.2, 27.91 -26.2, 27.91 -26.21, 27.9 -26.2))",5G7Q+XX`,
    `${AT.lat + 0.0003},${AT.lng},70,0.55,"POLYGON((1 1, 2 2, 3 3, 1 1))",5G7Q+YY`,
    '-33.9,18.4,90,0.95,"POLYGON((1 1, 2 2, 3 3, 1 1))",4FRW+ZZ'].join('\n');
  fs.writeFileSync(path.join(dir, 'ob.csv.gz'), zlib.gzipSync(csv));
  // An 8 x 8 m square: a degree of longitude is shorter than a degree of latitude away from the equator.
  const sx = 8 / (111_320 * Math.cos((AT.lat * Math.PI) / 180)); const sy = 8 / 110_540;
  const ring = [[AT.lng, AT.lat], [AT.lng + sx, AT.lat], [AT.lng + sx, AT.lat + sy], [AT.lng, AT.lat + sy], [AT.lng, AT.lat]];
  fs.writeFileSync(path.join(dir, 'ms.geojsonl'), JSON.stringify({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [ring] }, properties: { confidence: -1 } }) + '\n');
  const out = path.join(dir, 'soweto.ctb');
  const log = console.log; console.log = () => undefined;
  try { await importBuildings(['--out', out, '--bbox', '27.8,-26.3,28.0,-26.2', '--min-confidence', '0.6', path.join(dir, 'ob.csv.gz'), path.join(dir, 'ms.geojsonl')]); } finally { console.log = log; }
  resetBuildingsFiles();
  const f = await buildingsFileAt(out);
  assert.equal(f.header.count, 2, 'the low-confidence and the Cape Town rows are dropped');
  assert.equal(f.header.label, 'Google Open Buildings v3');
  const found = await f.near(AT.lat, AT.lng, 25);
  assert.equal(found.length, 2);
  const ms = found.find((b) => b.dataset === 'microsoft_building_footprints')!;
  assert.ok(ms.area_m2 !== null && Math.abs(ms.area_m2 - 64) < 3, 'polygon area about 8 x 8 m');
  assert.equal(ms.confidence, null, 'Microsoft\'s -1 means no score');
  assert.ok(!fs.readFileSync(out).includes(Buffer.from('POLYGON')), 'outlines are not kept');
  resetBuildingsFiles();
});

test('importer helpers: CSV quotes, centres of polygons, arguments', () => {
  assert.deepEqual(csvFields('1,"a, b","c ""q"""'), ['1', 'a, b', 'c "q"']);
  const c = featureCentre({ geometry: { type: 'Polygon', coordinates: [[[0, 0], [0.0001, 0], [0.0001, 0.0001], [0, 0.0001], [0, 0]]] } })!;
  assert.ok(Math.abs(c.lat - 0.00005) < 1e-7 && Math.abs(c.lng - 0.00005) < 1e-7);
  assert.throws(() => parseArgs(['x.csv']), /--out is required/);
  assert.throws(() => parseArgs(['--out', 'a', '--bbox', '1,2,3', 'x']), /minLng,minLat,maxLng,maxLat/);
});
