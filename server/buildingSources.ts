// Building sources for the property check, plugged in through server settings with no rebuild.
//
//   OpenStreetMap (live)      CLAIMTRACE_OVERPASS_URL   default https://overpass-api.de/api/interpreter; "off" turns it off.
//                             Free, ODbL. Also says what land use OpenStreetMap gives the spot (park, farmland...).
//   Buildings file            CLAIMTRACE_BUILDINGS_FILE a path, or an https address that supports byte ranges
//                             (+ CLAIMTRACE_BUILDINGS_FILE_KEY when that address needs one). Made from the free
//                             Google Open Buildings / Microsoft downloads with scripts/import-buildings.ts.
//   Any outside source        CLAIMTRACE_BUILDINGS_URL (+ _KEY, _NAME): GET ?lat=&lng=&radius_m= answering
//                             { coverage: "complete" | "partial", buildings: [{ lat, lng, area_m2?, confidence? }] }
//
// A source that is not set up, does not cover the area, or fails is a data gap, never a finding.
// The contracts are in docs/ops/ADDRESS-DATA-SOURCES.md.

import type { Point } from './addressReport';
import { sourceUrl } from './addressProviders';
import { buildingsFileAt } from './buildingIndex';
import type { Building, SourceAnswer } from './propertyCheck';

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const keyOf = (env: NodeJS.ProcessEnv, name: string) => { const k = String(env[name] ?? '').trim(); return k.length >= 16 ? k : ''; };
const cleanText = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** Centre and area (m2) of a lng/lat ring on a local flat projection (fine at building size). */
export function ringCentre(ring: Array<[number, number]>): { lat: number; lng: number; area: number } | null {
  if (!Array.isArray(ring) || ring.length < 3) return null;
  // Work in metres from the first corner: whole-earth coordinates lose a small house to rounding.
  const [lng0, lat0] = ring[0]; const kx = 111_320 * Math.cos((lat0 * Math.PI) / 180); const ky = 110_540;
  const pts = ring.map(([lng, lat]) => [(lng - lng0) * kx, (lat - lat0) * ky] as const);
  let a = 0; let x = 0; let y = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i]; const [x2, y2] = pts[(i + 1) % pts.length];
    const f = x1 * y2 - x2 * y1;
    a += f; x += (x1 + x2) * f; y += (y1 + y2) * f;
  }
  if (Math.abs(a) < 1e-9) return { lng: lng0, lat: lat0, area: 0 };
  return { lng: lng0 + x / (3 * a) / kx, lat: lat0 + y / (3 * a) / ky, area: Math.abs(a / 2) };
}

export interface LiveAnswer extends SourceAnswer { landuse?: string[]; kinds?: string[] }

// ---------------- OpenStreetMap, live through Overpass ----------------

export function overpassQuery(p: Point, radiusM: number): string {
  const at = `${p.lat.toFixed(7)},${p.lng.toFixed(7)}`;
  return `[out:json][timeout:20];(way["building"](around:${radiusM},${at});relation["building"](around:${radiusM},${at}););out geom tags 100;`
    + `is_in(${at})->.a;(area.a["landuse"];area.a["leisure"];area.a["natural"];area.a["amenity"];);out tags 20;`;
}

/** Parses Overpass's answer into buildings and the land-use words for the spot. Unexpected shapes are dropped. */
export function parseOverpass(j: unknown): { buildings: Building[]; landuse: string[]; kinds: string[] } {
  const els = Array.isArray((j as { elements?: unknown })?.elements) ? (j as { elements: Array<Record<string, unknown>> }).elements : [];
  const buildings: Building[] = []; const landuse: string[] = []; const kinds: string[] = [];
  for (const e of els.slice(0, 500)) {
    const tags = (e.tags && typeof e.tags === 'object' ? e.tags : {}) as Record<string, unknown>;
    if (e.type === 'area') {
      for (const k of ['landuse', 'leisure', 'natural', 'amenity']) { const v = cleanText(tags[k], 40); if (/^[a-z_]{2,40}$/.test(v)) landuse.push(v); }
      continue;
    }
    if (typeof tags.building !== 'string') continue;
    const geom = Array.isArray(e.geometry) ? (e.geometry as Array<{ lat?: unknown; lon?: unknown }>) : null;
    let ring: Array<[number, number]> = geom ? geom.filter((g) => finite(g.lat) && finite(g.lon)).map((g) => [g.lon as number, g.lat as number]) : [];
    if (!ring.length && Array.isArray(e.members)) {
      const outer = (e.members as Array<{ role?: unknown; geometry?: Array<{ lat?: unknown; lon?: unknown }> }>).find((mm) => mm.role === 'outer' && Array.isArray(mm.geometry));
      ring = outer ? outer.geometry!.filter((g) => finite(g.lat) && finite(g.lon)).map((g) => [g.lon as number, g.lat as number]) : [];
    }
    const c = ringCentre(ring);
    const bounds = e.bounds as { minlat?: unknown; minlon?: unknown; maxlat?: unknown; maxlon?: unknown } | undefined;
    const centre = c ?? (bounds && finite(bounds.minlat) && finite(bounds.maxlat) && finite(bounds.minlon) && finite(bounds.maxlon)
      ? { lat: (bounds.minlat + bounds.maxlat) / 2, lng: (bounds.minlon + bounds.maxlon) / 2, area: 0 } : null);
    if (!centre) continue;
    buildings.push({ lat: centre.lat, lng: centre.lng, area_m2: centre.area > 0 ? Math.round(centre.area) : null, confidence: null });
    const kind = cleanText(tags.building, 40); if (/^[a-z_]{2,40}$/.test(kind) && kind !== 'yes') kinds.push(kind);
  }
  return { buildings, landuse: [...new Set(landuse)], kinds: [...new Set(kinds)] };
}

async function osmSource(p: Point, radiusM: number, env: NodeJS.ProcessEnv, fetchImpl: typeof fetch): Promise<LiveAnswer> {
  const base = { id: 'osm' as const, label: 'OpenStreetMap', coverage: 'partial' as const, buildings: [] };
  if (String(env.CLAIMTRACE_OVERPASS_URL ?? '').trim().toLowerCase() === 'off') return { ...base, ran: false, gap: 'switched off on this server' };
  const url = env.CLAIMTRACE_OVERPASS_URL ? sourceUrl(env.CLAIMTRACE_OVERPASS_URL) : new URL('https://overpass-api.de/api/interpreter');
  if (!url) return { ...base, ran: false, gap: 'CLAIMTRACE_OVERPASS_URL is not an https address' };
  const ua = cleanText(env.NOMINATIM_USER_AGENT, 200) || `ClaimTrace property check (${cleanText(env.NOMINATIM_CONTACT, 120) || 'https://claimtrace.nahalabs.co.za'})`;
  try {
    const r = await fetchImpl(url.toString(), { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': ua, accept: 'application/json' }, body: new URLSearchParams({ data: overpassQuery(p, radiusM) }).toString(), signal: AbortSignal.timeout(25_000) });
    if (!r.ok) return { ...base, ran: false, gap: `answered HTTP ${r.status}` };
    const parsed = parseOverpass(await r.json());
    return { ...base, ran: true, buildings: parsed.buildings, landuse: parsed.landuse, kinds: parsed.kinds };
  } catch {
    return { ...base, ran: false, gap: 'could not be reached' };
  }
}

// ---------------- the buildings file (Google Open Buildings / Microsoft) ----------------

async function fileSource(p: Point, radiusM: number, env: NodeJS.ProcessEnv, fetchImpl: typeof fetch): Promise<LiveAnswer | null> {
  const locator = String(env.CLAIMTRACE_BUILDINGS_FILE ?? '').trim();
  if (!locator) return null;
  const base = { id: 'open_buildings' as const, label: 'Building footprints file', coverage: 'complete' as const, buildings: [] };
  try {
    const f = await buildingsFileAt(locator, fetchImpl, keyOf(env, 'CLAIMTRACE_BUILDINGS_FILE_KEY'));
    const label = cleanText(f.header.label, 80) || base.label;
    if (!f.covers(p.lat, p.lng)) return { ...base, label, ran: false, gap: 'does not cover this area' };
    const found = await f.near(p.lat, p.lng, radiusM);
    return { ...base, label, ran: true, buildings: found.map((b) => ({ lat: b.lat, lng: b.lng, area_m2: b.area_m2, confidence: b.confidence })) };
  } catch (e) {
    return { ...base, ran: false, gap: cleanText((e as Error).message, 160) || 'could not be read' };
  }
}

// ---------------- any outside building source ----------------

async function httpSource(p: Point, radiusM: number, env: NodeJS.ProcessEnv, fetchImpl: typeof fetch): Promise<LiveAnswer | null> {
  if (!env.CLAIMTRACE_BUILDINGS_URL) return null;
  const name = cleanText(env.CLAIMTRACE_BUILDINGS_NAME, 60) || 'Outside building source';
  const base = { id: 'http' as const, label: name, coverage: 'partial' as const, buildings: [] };
  const url = sourceUrl(env.CLAIMTRACE_BUILDINGS_URL);
  if (!url) return { ...base, ran: false, gap: 'CLAIMTRACE_BUILDINGS_URL is not an https address' };
  url.searchParams.set('lat', p.lat.toFixed(7)); url.searchParams.set('lng', p.lng.toFixed(7)); url.searchParams.set('radius_m', String(radiusM));
  const key = keyOf(env, 'CLAIMTRACE_BUILDINGS_KEY');
  try {
    const r = await fetchImpl(url.toString(), { headers: key ? { authorization: `Bearer ${key}`, accept: 'application/json' } : { accept: 'application/json' }, signal: AbortSignal.timeout(15_000) });
    if (!r.ok) return { ...base, ran: false, gap: `answered HTTP ${r.status}` };
    const j = await r.json() as { coverage?: unknown; buildings?: unknown };
    if (!Array.isArray(j.buildings)) return { ...base, ran: false, gap: 'answered without a buildings list' };
    const buildings: Building[] = [];
    for (const b of j.buildings.slice(0, 500) as Array<Record<string, unknown>>) {
      if (!finite(b?.lat) || !finite(b?.lng) || Math.abs(b.lat) > 90 || Math.abs(b.lng) > 180) continue;
      buildings.push({ lat: b.lat, lng: b.lng, area_m2: finite(b.area_m2) && b.area_m2 > 0 ? b.area_m2 : null, confidence: finite(b.confidence) && b.confidence >= 0 && b.confidence <= 1 ? b.confidence : null });
    }
    return { ...base, coverage: j.coverage === 'complete' ? 'complete' : 'partial', ran: true, buildings };
  } catch {
    return { ...base, ran: false, gap: 'could not be reached' };
  }
}

/** Asks every source that is set up, at the same time. OpenStreetMap is always asked unless switched off. */
export async function lookForBuildings(p: Point, radiusM: number, env: NodeJS.ProcessEnv, fetchImpl: typeof fetch): Promise<{ sources: LiveAnswer[]; landuse: string[]; kinds: string[] }> {
  const all = await Promise.all([osmSource(p, radiusM, env, fetchImpl), fileSource(p, radiusM, env, fetchImpl), httpSource(p, radiusM, env, fetchImpl)]);
  const sources = all.filter((s): s is LiveAnswer => Boolean(s));
  return { sources, landuse: sources.flatMap((s) => s.landuse ?? []), kinds: sources.flatMap((s) => s.kinds ?? []) };
}

/** What the status endpoint shows: which building sources are set up. No keys, no addresses. */
export function buildingSourcesStatus(env: NodeJS.ProcessEnv) {
  const osmOff = String(env.CLAIMTRACE_OVERPASS_URL ?? '').trim().toLowerCase() === 'off';
  return [
    { id: 'osm', name: 'OpenStreetMap buildings (live, free, ODbL)', connected: !osmOff, note: osmOff ? 'Switched off (CLAIMTRACE_OVERPASS_URL=off).' : 'On. Coverage in South Africa is incomplete, so on its own it never calls a spot open land.' },
    { id: 'open_buildings', name: 'Building footprints file (Google Open Buildings / Microsoft, free)', connected: Boolean(String(env.CLAIMTRACE_BUILDINGS_FILE ?? '').trim()), note: String(env.CLAIMTRACE_BUILDINGS_FILE ?? '').trim() ? 'Set up.' : 'Not set up: make one with scripts/import-buildings.ts and set CLAIMTRACE_BUILDINGS_FILE.' },
    { id: 'http', name: cleanText(env.CLAIMTRACE_BUILDINGS_NAME, 60) || 'Outside building source', connected: Boolean(env.CLAIMTRACE_BUILDINGS_URL && sourceUrl(env.CLAIMTRACE_BUILDINGS_URL)), note: env.CLAIMTRACE_BUILDINGS_URL ? 'Set up.' : 'Optional: CLAIMTRACE_BUILDINGS_URL.' },
  ];
}
