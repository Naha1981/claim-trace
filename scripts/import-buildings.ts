// Packs free building-footprint downloads into a ClaimTrace buildings file (server/buildingIndex.ts).
//
//   npx tsx scripts/import-buildings.ts --out buildings-gauteng.ctb --bbox 27.0,-27.0,29.1,-25.1 FILE [FILE ...]
//
// Reads, plain or .gz:
//   Google Open Buildings v3   polygons or points CSV (columns latitude, longitude, area_in_meters, confidence)
//   Microsoft footprints       GeoJSON lines (.geojsonl / .csv.gz from the Global ML Building Footprints index)
//   Overture / anything else   GeoJSON lines or a GeoJSON FeatureCollection with Polygon, MultiPolygon or Point features
//
// Options:
//   --out PATH                 the file to write (required)
//   --bbox minLng,minLat,maxLng,maxLat   keep only buildings inside this box (e.g. one province)
//   --min-confidence 0.65      drop detections below this score (Google files only; default keeps all)
//   --dataset NAME             google_open_buildings | microsoft_building_footprints | overture | openstreetmap | other
//                              (default: google_open_buildings for CSV, microsoft_building_footprints for GeoJSON)
//   --label TEXT  --licence TEXT  --attribution TEXT   shown in ClaimTrace next to every answer
//
// Only each building's centre, area and confidence are kept. Nothing else from the download is written.

import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import zlib from 'node:zlib';
import { BuildingColumns, DATASETS, encodeColumns, type Dataset } from '../server/buildingIndex';
import { ringCentre } from '../server/buildingSources';

interface Options { out: string; bbox: [number, number, number, number] | null; minConfidence: number | null; dataset: Dataset | null; label: string; licence: string; attribution: string; files: string[] }

export function parseArgs(argv: string[]): Options {
  const o: Options = { out: '', bbox: null, minConfidence: null, dataset: null, label: '', licence: '', attribution: '', files: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]; const next = () => { const v = argv[++i]; if (v === undefined) throw new Error(`${a} needs a value`); return v; };
    if (a === '--out') o.out = next();
    else if (a === '--bbox') {
      const n = next().split(',').map(Number);
      if (n.length !== 4 || n.some((x) => !Number.isFinite(x)) || n[0] >= n[2] || n[1] >= n[3]) throw new Error('--bbox is minLng,minLat,maxLng,maxLat');
      o.bbox = [n[0], n[1], n[2], n[3]];
    } else if (a === '--min-confidence') { o.minConfidence = Number(next()); if (!(o.minConfidence >= 0 && o.minConfidence <= 1)) throw new Error('--min-confidence is between 0 and 1'); }
    else if (a === '--dataset') { const d = next() as Dataset; if (!DATASETS.includes(d)) throw new Error(`--dataset is one of ${DATASETS.join(', ')}`); o.dataset = d; }
    else if (a === '--label') o.label = next();
    else if (a === '--licence') o.licence = next();
    else if (a === '--attribution') o.attribution = next();
    else if (a.startsWith('--')) throw new Error(`unknown option ${a}`);
    else o.files.push(a);
  }
  if (!o.out) throw new Error('--out is required');
  if (!o.files.length) throw new Error('give at least one download file');
  return o;
}

/** Splits one CSV line, honouring quotes (the WKT geometry column holds commas). */
export function csvFields(line: string): string[] {
  const out: string[] = []; let cur = ''; let q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) { if (ch === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
    else if (ch === '"') q = true;
    else if (ch === ',') { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out;
}

/** One GeoJSON feature -> centre, area, confidence. */
export function featureCentre(f: { geometry?: { type?: string; coordinates?: unknown }; properties?: Record<string, unknown> }): { lat: number; lng: number; area: number | null; confidence: number | null } | null {
  const g = f?.geometry; if (!g) return null;
  const confRaw = f.properties?.confidence;
  const confidence = typeof confRaw === 'number' && confRaw >= 0 && confRaw <= 1 ? confRaw : null;
  if (g.type === 'Point' && Array.isArray(g.coordinates)) { const [lng, lat] = g.coordinates as number[]; return { lat, lng, area: null, confidence }; }
  const rings = g.type === 'Polygon' ? [(g.coordinates as Array<Array<[number, number]>>)?.[0]] : g.type === 'MultiPolygon' ? (g.coordinates as Array<Array<Array<[number, number]>>>).map((p) => p?.[0]) : [];
  let best: { lat: number; lng: number; area: number } | null = null; let total = 0;
  for (const r of rings) { const c = ringCentre(r); if (!c) continue; total += c.area; if (!best || c.area > best.area) best = c; }
  return best ? { lat: best.lat, lng: best.lng, area: total, confidence } : null;
}

async function readFile(file: string, o: Options, cols: BuildingColumns): Promise<{ read: number; kept: number }> {
  let stream: NodeJS.ReadableStream = fs.createReadStream(file);
  if (file.endsWith('.gz')) stream = stream.pipe(zlib.createGunzip());
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
  let header: string[] | null = null; let kind: 'csv' | 'geojsonl' | 'collection' | null = null;
  const collection: string[] = [];
  let read = 0; let kept = 0;
  const inBox = (lat: number, lng: number) => !o.bbox || (lng >= o.bbox[0] && lng <= o.bbox[2] && lat >= o.bbox[1] && lat <= o.bbox[3]);
  const add = (lat: number, lng: number, area: number | null, confidence: number | null, dflt: Dataset) => {
    read++;
    if (!inBox(lat, lng)) return;
    if (o.minConfidence !== null && confidence !== null && confidence < o.minConfidence) return;
    if (cols.push({ lat, lng, area_m2: area, confidence, dataset: o.dataset ?? dflt })) kept++;
  };
  for await (const raw of rl) {
    const line = raw.trim(); if (!line) continue;
    if (!kind) kind = line.startsWith('{"type":"FeatureCollection"') || line === '{' || line.startsWith('{ "type": "FeatureCollection"') ? 'collection' : line.startsWith('{') ? 'geojsonl' : 'csv';
    if (kind === 'collection') { collection.push(line); continue; }
    if (kind === 'geojsonl') {
      let f: unknown; try { f = JSON.parse(line.replace(/,$/, '')); } catch { continue; }
      const c = featureCentre(f as Parameters<typeof featureCentre>[0]);
      if (c) add(c.lat, c.lng, c.area, c.confidence, 'microsoft_building_footprints');
      continue;
    }
    if (!header) { header = csvFields(line).map((h) => h.trim().toLowerCase()); if (!header.includes('latitude') || !header.includes('longitude')) throw new Error(`${path.basename(file)}: a CSV needs latitude and longitude columns (Google Open Buildings format)`); continue; }
    const v = csvFields(line);
    const get = (name: string) => { const i = header!.indexOf(name); return i >= 0 ? Number(v[i]) : NaN; };
    const area = get('area_in_meters'); const conf = get('confidence');
    add(get('latitude'), get('longitude'), Number.isFinite(area) ? area : null, Number.isFinite(conf) ? conf : null, 'google_open_buildings');
  }
  if (kind === 'collection') {
    const fc = JSON.parse(collection.join('\n')) as { features?: unknown[] };
    for (const f of fc.features ?? []) { const c = featureCentre(f as Parameters<typeof featureCentre>[0]); if (c) add(c.lat, c.lng, c.area, c.confidence, 'other'); }
  }
  return { read, kept };
}

const LICENCE: Record<Dataset, [string, string, string]> = {
  google_open_buildings: ['Google Open Buildings v3', 'CC BY 4.0', 'Contains Google Open Buildings data (CC BY 4.0)'],
  microsoft_building_footprints: ['Microsoft Global ML Building Footprints', 'ODbL 1.0', 'Building footprints by Microsoft (ODbL)'],
  overture: ['Overture Maps buildings', 'ODbL 1.0', 'Contains Overture Maps Foundation data (ODbL)'],
  openstreetmap: ['OpenStreetMap buildings', 'ODbL 1.0', '© OpenStreetMap contributors (ODbL)'],
  other: ['Building footprints', 'see the source', 'Building footprints'],
};

export async function main(argv: string[]) {
  const o = parseArgs(argv);
  const cols = new BuildingColumns();
  for (const f of o.files) {
    const { read, kept } = await readFile(f, o, cols);
    console.log(`${path.basename(f)}: read ${read} buildings, kept ${kept}`);
  }
  const first = [...cols.datasets][0] ?? 'other';
  const [label, licence, attribution] = LICENCE[first];
  const buf = encodeColumns(cols, { label: o.label || label, licence: o.licence || licence, attribution: o.attribution || attribution });
  fs.mkdirSync(path.dirname(path.resolve(o.out)), { recursive: true });
  fs.writeFileSync(o.out, buf);
  console.log(`Wrote ${o.out}: ${cols.n} buildings, ${(buf.length / 1048576).toFixed(1)} MB. Set CLAIMTRACE_BUILDINGS_FILE to this path or to its https address.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  main(process.argv.slice(2)).catch((e) => { console.error(`import-buildings: ${(e as Error).message}`); process.exit(1); });
}
