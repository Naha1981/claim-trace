// Buildings file: free building-footprint downloads (Google Open Buildings, Microsoft Global ML
// Building Footprints, Overture, or any GeoJSON) packed into one compact file that the server can
// search by map point without a database. scripts/import-buildings.ts writes it; the server reads
// it from a local path or from any https address that supports byte ranges (object storage, a CDN),
// so a province of several million buildings needs no disk on the server.
//
// Layout (little-endian):
//   8 bytes   "CTBLD1\0\0"
//   4 bytes   header length H, then H bytes of JSON (BuildingsHeader)
//   cells x 16 bytes   int32 cellX, int32 cellY, uint32 first record, uint32 record count, sorted by (cellY, cellX)
//   count x 12 bytes   int32 lat x 1e7, int32 lng x 1e7, uint16 area m2 (capped), uint8 confidence x 200 (255 = unknown), uint8 dataset
// Only building centres, areas and confidence scores are kept: the outline, address and anything
// else in the download are dropped.

import fs from 'node:fs';

export const MAGIC = 'CTBLD1\0\0';
export const RECORD_BYTES = 12;
export const CELL_BYTES = 16;
export const DATASETS = ['other', 'google_open_buildings', 'microsoft_building_footprints', 'overture', 'openstreetmap'] as const;
export type Dataset = typeof DATASETS[number];

export interface BuildingsHeader {
  version: 1;
  label: string;                 // shown to users, e.g. "Google Open Buildings v3 (Gauteng)"
  licence: string;               // e.g. "CC BY 4.0"
  attribution: string;
  cell_deg: number;
  bbox: [number, number, number, number]; // minLng, minLat, maxLng, maxLat
  count: number;
  cells: number;
  built_at: string;
  datasets: Dataset[];
}
export interface BuildingRecord { lat: number; lng: number; area_m2: number | null; confidence: number | null; dataset: Dataset }

export const cellOf = (lat: number, lng: number, cellDeg: number) => ({ x: Math.floor((lng + 180) / cellDeg), y: Math.floor((lat + 90) / cellDeg) });

/** Column store the importer fills as it reads: millions of buildings without millions of objects. */
export class BuildingColumns {
  n = 0;
  lat = new Float64Array(1024); lng = new Float64Array(1024);
  area = new Uint16Array(1024); conf = new Uint8Array(1024); dataset = new Uint8Array(1024);
  datasets = new Set<Dataset>();
  push(r: BuildingRecord) {
    if (!Number.isFinite(r.lat) || !Number.isFinite(r.lng) || Math.abs(r.lat) > 90 || Math.abs(r.lng) > 180) return false;
    if (this.n === this.lat.length) this.grow();
    const i = this.n++;
    this.lat[i] = r.lat; this.lng[i] = r.lng;
    this.area[i] = r.area_m2 === null ? 0 : Math.max(1, Math.min(65535, Math.round(r.area_m2)));
    this.conf[i] = r.confidence === null ? 255 : Math.max(0, Math.min(200, Math.round(r.confidence * 200)));
    this.dataset[i] = Math.max(0, DATASETS.indexOf(r.dataset));
    this.datasets.add(r.dataset);
    return true;
  }
  private grow() {
    const size = this.lat.length * 2;
    const g = <T extends Float64Array | Uint16Array | Uint8Array>(a: T, C: new (n: number) => T): T => { const b = new C(size); b.set(a); return b; };
    this.lat = g(this.lat, Float64Array); this.lng = g(this.lng, Float64Array);
    this.area = g(this.area, Uint16Array); this.conf = g(this.conf, Uint8Array); this.dataset = g(this.dataset, Uint8Array);
  }
}

/** Packs the columns into the file layout. */
export function encodeColumns(c: BuildingColumns, meta: { label: string; licence: string; attribution: string; cell_deg?: number; built_at?: string }): Buffer {
  const cellDeg = meta.cell_deg ?? 0.005;
  const cx = new Int32Array(c.n); const cy = new Int32Array(c.n);
  // A loop, not Math.min(...): a province holds millions of records.
  const bbox: [number, number, number, number] = c.n ? [Infinity, Infinity, -Infinity, -Infinity] : [0, 0, 0, 0];
  for (let i = 0; i < c.n; i++) {
    const k = cellOf(c.lat[i], c.lng[i], cellDeg); cx[i] = k.x; cy[i] = k.y;
    if (c.lng[i] < bbox[0]) bbox[0] = c.lng[i];
    if (c.lat[i] < bbox[1]) bbox[1] = c.lat[i];
    if (c.lng[i] > bbox[2]) bbox[2] = c.lng[i];
    if (c.lat[i] > bbox[3]) bbox[3] = c.lat[i];
  }
  const order = new Uint32Array(c.n);
  for (let i = 0; i < c.n; i++) order[i] = i;
  order.sort((a, b) => cy[a] - cy[b] || cx[a] - cx[b]);
  const cells: Array<{ x: number; y: number; first: number; count: number }> = [];
  for (let j = 0; j < c.n; j++) {
    const i = order[j]; const last = cells[cells.length - 1];
    if (last && last.x === cx[i] && last.y === cy[i]) last.count++;
    else cells.push({ x: cx[i], y: cy[i], first: j, count: 1 });
  }
  const header: BuildingsHeader = {
    version: 1, label: meta.label, licence: meta.licence, attribution: meta.attribution, cell_deg: cellDeg, bbox,
    count: c.n, cells: cells.length, built_at: meta.built_at ?? new Date().toISOString(), datasets: [...c.datasets],
  };
  const h = Buffer.from(JSON.stringify(header), 'utf8');
  const out = Buffer.alloc(8 + 4 + h.length + cells.length * CELL_BYTES + c.n * RECORD_BYTES);
  let o = 0;
  out.write(MAGIC, o, 'latin1'); o += 8;
  out.writeUInt32LE(h.length, o); o += 4;
  h.copy(out, o); o += h.length;
  for (const k of cells) { out.writeInt32LE(k.x, o); out.writeInt32LE(k.y, o + 4); out.writeUInt32LE(k.first, o + 8); out.writeUInt32LE(k.count, o + 12); o += CELL_BYTES; }
  for (let j = 0; j < c.n; j++) {
    const i = order[j];
    out.writeInt32LE(Math.round(c.lat[i] * 1e7), o);
    out.writeInt32LE(Math.round(c.lng[i] * 1e7), o + 4);
    out.writeUInt16LE(c.area[i], o + 8);
    out.writeUInt8(c.conf[i], o + 10);
    out.writeUInt8(c.dataset[i], o + 11);
    o += RECORD_BYTES;
  }
  return out;
}

/** Packs a list of records (small files and tests). */
export function encodeBuildings(records: BuildingRecord[], meta: { label: string; licence: string; attribution: string; cell_deg?: number; built_at?: string }): Buffer {
  const c = new BuildingColumns();
  for (const r of records) c.push(r);
  return encodeColumns(c, meta);
}

export function decodeRecord(b: Buffer, o: number): BuildingRecord {
  const area = b.readUInt16LE(o + 8); const conf = b.readUInt8(o + 10);
  return { lat: b.readInt32LE(o) / 1e7, lng: b.readInt32LE(o + 4) / 1e7, area_m2: area === 0 ? null : area, confidence: conf === 255 ? null : conf / 200, dataset: DATASETS[b.readUInt8(o + 11)] ?? 'other' };
}

// ---------------- reading, from a path or an https address ----------------

type ReadAt = (offset: number, length: number) => Promise<Buffer>;
export interface BuildingsFile { header: BuildingsHeader; covers(lat: number, lng: number): boolean; near(lat: number, lng: number, radiusM: number): Promise<BuildingRecord[]> }

const MAX_HEADER = 64 * 1024;
const MAX_CELLS = 20_000_000;

function localReader(path: string): ReadAt {
  return async (offset, length) => {
    const fh = await fs.promises.open(path, 'r');
    try {
      const buf = Buffer.alloc(length);
      const { bytesRead } = await fh.read(buf, 0, length, offset);
      if (bytesRead !== length) throw new Error('the buildings file ended early');
      return buf;
    } finally { await fh.close(); }
  };
}
function rangeReader(url: string, fetchImpl: typeof fetch, key: string): ReadAt {
  return async (offset, length) => {
    const headers: Record<string, string> = { range: `bytes=${offset}-${offset + length - 1}` };
    if (key) headers.authorization = `Bearer ${key}`;
    const r = await fetchImpl(url, { headers, signal: AbortSignal.timeout(15_000) });
    if (r.status !== 206 && r.status !== 200) throw new Error(`the buildings file address answered HTTP ${r.status}`);
    const all = Buffer.from(await r.arrayBuffer());
    // A server that ignores the range sends the whole file: take the slice we asked for.
    const buf = r.status === 200 ? all.subarray(offset, offset + length) : all;
    if (buf.length !== length) throw new Error('the buildings file address returned the wrong number of bytes');
    return buf;
  };
}

export async function openBuildingsFile(read: ReadAt): Promise<BuildingsFile> {
  const head = await read(0, 12);
  if (head.toString('latin1', 0, 8) !== MAGIC) throw new Error('this is not a ClaimTrace buildings file (make it with scripts/import-buildings.ts)');
  const hLen = head.readUInt32LE(8);
  if (hLen < 2 || hLen > MAX_HEADER) throw new Error('the buildings file header is damaged');
  const header = JSON.parse((await read(12, hLen)).toString('utf8')) as BuildingsHeader;
  if (header.version !== 1 || !Number.isInteger(header.cells) || header.cells < 0 || header.cells > MAX_CELLS || !(header.cell_deg > 0) || !Array.isArray(header.bbox) || header.bbox.length !== 4) {
    throw new Error('the buildings file header is damaged');
  }
  const cellsAt = 12 + hLen;
  const table = header.cells ? await read(cellsAt, header.cells * CELL_BYTES) : Buffer.alloc(0);
  const recordsAt = cellsAt + header.cells * CELL_BYTES;
  const findCell = (x: number, y: number): { first: number; count: number } | null => {
    let lo = 0; let hi = header.cells - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1; const o = mid * CELL_BYTES;
      const cy = table.readInt32LE(o + 4); const cx = table.readInt32LE(o);
      if (cy === y && cx === x) return { first: table.readUInt32LE(o + 8), count: table.readUInt32LE(o + 12) };
      if (cy < y || (cy === y && cx < x)) lo = mid + 1; else hi = mid - 1;
    }
    return null;
  };
  const [minLng, minLat, maxLng, maxLat] = header.bbox;
  const margin = header.cell_deg;
  return {
    header,
    covers: (lat, lng) => header.count > 0 && lat >= minLat - margin && lat <= maxLat + margin && lng >= minLng - margin && lng <= maxLng + margin,
    async near(lat, lng, radiusM) {
      // Search the square around the circle, plus 100 m so a large building whose centre lies outside still counts.
      const dLat = (radiusM + 100) / 111_320;
      const dLng = (radiusM + 100) / (111_320 * Math.max(0.05, Math.cos((lat * Math.PI) / 180)));
      const a = cellOf(lat - dLat, lng - dLng, header.cell_deg); const b = cellOf(lat + dLat, lng + dLng, header.cell_deg);
      if ((b.x - a.x + 1) * (b.y - a.y + 1) > 400) throw new Error('the search radius is too large for this buildings file');
      const out: BuildingRecord[] = [];
      for (let y = a.y; y <= b.y; y++) for (let x = a.x; x <= b.x; x++) {
        const c = findCell(x, y);
        if (!c || !c.count) continue;
        if (c.first + c.count > header.count || c.count > 200_000) throw new Error('the buildings file index is damaged');
        const buf = await read(recordsAt + c.first * RECORD_BYTES, c.count * RECORD_BYTES);
        for (let i = 0; i < c.count; i++) out.push(decodeRecord(buf, i * RECORD_BYTES));
      }
      return out;
    },
  };
}

const opened = new Map<string, Promise<BuildingsFile>>();
/** Opens (once) the buildings file at a local path or an https address. Plain http only on this machine. */
export function buildingsFileAt(locator: string, fetchImpl: typeof fetch = fetch, key = ''): Promise<BuildingsFile> {
  const cached = opened.get(locator);
  if (cached) return cached;
  let read: ReadAt;
  if (/^https?:\/\//i.test(locator)) {
    const u = new URL(locator);
    const loopback = u.hostname === '127.0.0.1' || u.hostname === 'localhost';
    if (u.username || u.password || (u.protocol !== 'https:' && !(u.protocol === 'http:' && loopback))) return Promise.reject(new Error('the buildings file address must be https'));
    read = rangeReader(u.toString(), fetchImpl, key);
  } else {
    read = localReader(locator);
  }
  const p = openBuildingsFile(read);
  opened.set(locator, p);
  // A failed open is not remembered, so fixing the setting or the file works without a restart.
  p.catch(() => opened.delete(locator));
  return p;
}
export function resetBuildingsFiles() { opened.clear(); }
