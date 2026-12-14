// Address data sources, plugged in through server settings with no rebuild.
//
//   Geocoder (address -> point and precision)       CLAIMTRACE_GEOCODER = google | osm | http
//     google  GOOGLE_MAPS_API_KEY (the default when that key is set)
//     osm     free OpenStreetMap Nominatim, 1 request a second (NOMINATIM_URL for a self-hosted copy).
//             The default on a production server with no Google key, as for the older map page.
//     http    any outside geocoder behind a small adapter: CLAIMTRACE_GEOCODER_URL (+ _KEY)
//   Address type source (optional)                   CLAIMTRACE_ADDRESS_TYPE_URL (+ _KEY)
//   Funeral parlour registry (optional)              CLAIMTRACE_PARLOUR_REGISTRY_URL (+ _KEY)
//     The insurer's own parlour list, kept in ClaimTrace, is always checked first.
//   Document addresses (optional)                    CLAIMTRACE_DOCUMENT_ADDRESS_URL (+ _KEY)
//     Addresses read from a claim's documents by an outside document service.
//
// Outside URLs must be https (plain http only on this machine, for tests). Keys travel in the
// Authorization header, never in the URL, and never reach the browser. Every outside answer is
// checked field by field; anything unexpected is dropped, and a source that fails is reported as a
// data gap, never as a finding. The contracts are in docs/ops/ADDRESS-DATA-SOURCES.md.

import type { AddressType, Point, Precision } from './addressReport';

export interface GeoAnswer { precision: Precision; point: Point | null; types: string[]; formatted_address: string | null; error?: string }
export interface Geocoder { id: 'google' | 'osm' | 'http'; label: string; configured: boolean; billable: boolean; missing: string; geocode(address: string): Promise<GeoAnswer> }

const NONE: GeoAnswer = { precision: 'not_resolved', point: null, types: [], formatted_address: null };
const PRECISIONS: Precision[] = ['rooftop', 'street_range', 'suburb_only', 'not_resolved'];
const ADDRESS_TYPES: AddressType[] = ['residential', 'business', 'institution', 'postal', 'stand_or_farm', 'street_only', 'area_only', 'unknown'];

const isLoopback = (u: URL) => u.hostname === '127.0.0.1' || u.hostname === 'localhost';
/** An outside source address: https anywhere, plain http only on this machine. Anything else is ignored. */
export function sourceUrl(raw: string | undefined): URL | null {
  if (!raw) return null;
  try {
    const u = new URL(raw.trim());
    if (u.username || u.password) return null;
    if (u.protocol === 'https:' || (u.protocol === 'http:' && isLoopback(u))) return u;
  } catch { /* not a URL */ }
  return null;
}
const keyOf = (env: NodeJS.ProcessEnv, name: string) => { const k = String(env[name] ?? '').trim(); return k.length >= 16 ? k : ''; };
const authHeaders = (key: string): Record<string, string> => (key ? { authorization: `Bearer ${key}`, accept: 'application/json' } : { accept: 'application/json' });
const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const validPoint = (lat: unknown, lng: unknown): Point | null => (finite(lat) && finite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null);
const cleanText = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');
const cleanTypes = (v: unknown) => (Array.isArray(v) ? v.filter((t): t is string => typeof t === 'string' && /^[a-z0-9_]{2,40}$/.test(t)).slice(0, 20) : []);

// ---------------- Google ----------------

export type GoogleGeocode = (address: string) => Promise<{ precision: Precision; point: Point | null; types?: string[]; formatted_address: string | null; error?: string }>;

function googleGeocoder(env: NodeJS.ProcessEnv, google: GoogleGeocode): Geocoder {
  const configured = String(env.GOOGLE_MAPS_API_KEY ?? '').trim().length >= 20;
  return {
    id: 'google', label: 'Google Maps Platform (Geocoding v4)', configured, billable: true,
    missing: 'The Google address check is not switched on for this server. Add GOOGLE_MAPS_API_KEY in the server settings.',
    async geocode(address) { const g = await google(address); return { precision: g.precision, point: g.point, types: g.types ?? [], formatted_address: g.formatted_address, error: g.error }; },
  };
}

// ---------------- OpenStreetMap Nominatim (free) ----------------

let osmQueue: Promise<unknown> = Promise.resolve();
let osmLast = 0;
/** Nominatim's place class and type, in the same words the address-type rules use for Google. */
export function osmTypes(category: string, type: string, addresstype: string, hasHouseNumber: boolean): string[] {
  const out: string[] = [];
  const t = `${category}:${type}`;
  const map: Record<string, string> = {
    'amenity:funeral_hall': 'funeral_home', 'shop:funeral_directors': 'funeral_home', 'amenity:crematorium': 'cemetery', 'landuse:cemetery': 'cemetery', 'amenity:grave_yard': 'cemetery',
    'amenity:hospital': 'hospital', 'amenity:clinic': 'hospital', 'amenity:doctors': 'doctor', 'healthcare:hospital': 'hospital', 'healthcare:clinic': 'hospital',
    'amenity:police': 'police', 'amenity:townhall': 'city_hall', 'office:government': 'local_government_office', 'amenity:courthouse': 'courthouse',
    'amenity:place_of_worship': 'place_of_worship', 'amenity:school': 'school', 'amenity:college': 'school', 'amenity:university': 'university', 'amenity:post_office': 'post_office',
    'amenity:prison': 'local_government_office',
  };
  if (map[t]) out.push(map[t]);
  else if (['shop', 'office', 'craft', 'tourism'].includes(category) || (category === 'amenity' && ['bank', 'fuel', 'restaurant', 'bar', 'pub', 'fast_food', 'marketplace'].includes(type))) out.push('establishment');
  else if (category === 'building' || category === 'place' && type === 'house') out.push(hasHouseNumber ? 'premise' : 'route');
  else if (category === 'highway') out.push('route');
  else if (['suburb', 'neighbourhood', 'quarter', 'city', 'town', 'village', 'hamlet', 'postcode', 'state', 'municipality', 'county', 'city_district'].includes(addresstype) || category === 'boundary' || category === 'place') out.push('locality');
  return out;
}
/** Precision from Nominatim: a building with a house number is one property; a street is a street; anything else is the suburb. */
export function osmPrecision(placeRank: number, hasHouseNumber: boolean, category: string): Precision {
  if (placeRank >= 30 && hasHouseNumber) return 'rooftop';
  if (placeRank >= 26 || category === 'highway') return 'street_range';
  return 'suburb_only';
}

function osmGeocoder(env: NodeJS.ProcessEnv, fetchImpl: typeof fetch, sleep: (ms: number) => Promise<void>): Geocoder {
  const base = (sourceUrl(env.NOMINATIM_URL)?.toString() ?? 'https://nominatim.openstreetmap.org/').replace(/\/$/, '');
  const ua = cleanText(env.NOMINATIM_USER_AGENT, 200) || `ClaimTrace address check (${cleanText(env.NOMINATIM_CONTACT, 120) || 'https://claimtrace.nahalabs.co.za'})`;
  return {
    id: 'osm', label: 'OpenStreetMap Nominatim (free, open data)', configured: true, billable: false, missing: '',
    async geocode(address) {
      // Nominatim's usage policy: at most one request a second, with an identifying User-Agent.
      const run = osmQueue.then(async () => {
        const wait = 1000 - (Date.now() - osmLast);
        if (wait > 0) await sleep(wait);
        osmLast = Date.now();
        const q = new URLSearchParams({ q: address, format: 'jsonv2', addressdetails: '1', limit: '1', countrycodes: cleanText(env.CLAIMTRACE_GEOCODER_COUNTRY, 2).toLowerCase() || 'za' });
        try {
          const r = await fetchImpl(`${base}/search?${q}`, { headers: { 'user-agent': ua, accept: 'application/json' }, signal: AbortSignal.timeout(10_000) });
          if (!r.ok) return { ...NONE, error: `OpenStreetMap answered HTTP ${r.status}` };
          const j = await r.json() as Array<{ lat?: string; lon?: string; place_rank?: number; category?: string; type?: string; addresstype?: string; display_name?: string; address?: { house_number?: string } }>;
          const f = Array.isArray(j) ? j[0] : undefined;
          const point = f ? validPoint(Number(f.lat), Number(f.lon)) : null;
          if (!f || !point) return NONE;
          const house = Boolean(f.address?.house_number);
          const cat = cleanText(f.category, 40); const typ = cleanText(f.type, 40);
          return { precision: osmPrecision(Number(f.place_rank) || 0, house, cat), point, types: osmTypes(cat, typ, cleanText(f.addresstype, 40), house), formatted_address: cleanText(f.display_name, 300) || null };
        } catch { return { ...NONE, error: 'OpenStreetMap could not be reached' }; }
      });
      osmQueue = run.catch(() => undefined);
      return run;
    },
  };
}

// ---------------- any outside geocoder ----------------

function httpGeocoder(env: NodeJS.ProcessEnv, fetchImpl: typeof fetch): Geocoder {
  const url = sourceUrl(env.CLAIMTRACE_GEOCODER_URL);
  const key = keyOf(env, 'CLAIMTRACE_GEOCODER_KEY');
  const name = cleanText(env.CLAIMTRACE_GEOCODER_NAME, 60) || 'Outside geocoder';
  return {
    id: 'http', label: name, configured: Boolean(url), billable: true,
    missing: 'The outside geocoder is selected but CLAIMTRACE_GEOCODER_URL is missing or not https.',
    async geocode(address) {
      if (!url) return { ...NONE, error: 'no outside geocoder address' };
      const u = new URL(url.toString());
      u.searchParams.set('address', address);
      u.searchParams.set('country', cleanText(env.CLAIMTRACE_GEOCODER_COUNTRY, 2).toUpperCase() || 'ZA');
      try {
        const r = await fetchImpl(u.toString(), { headers: authHeaders(key), signal: AbortSignal.timeout(10_000) });
        if (r.status === 404) return NONE;
        if (!r.ok) return { ...NONE, error: `${name} answered HTTP ${r.status}` };
        const j = await r.json() as { precision?: unknown; lat?: unknown; lng?: unknown; types?: unknown; formatted_address?: unknown };
        const point = validPoint(j.lat, j.lng);
        const precision = PRECISIONS.includes(j.precision as Precision) ? j.precision as Precision : 'suburb_only';
        if (!point || precision === 'not_resolved') return NONE;
        return { precision, point, types: cleanTypes(j.types), formatted_address: cleanText(j.formatted_address, 300) || null };
      } catch { return { ...NONE, error: `${name} could not be reached` }; }
    },
  };
}

export function geocoderFor(env: NodeJS.ProcessEnv, fetchImpl: typeof fetch, google: GoogleGeocode, sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms))): Geocoder {
  const pick = String(env.CLAIMTRACE_GEOCODER ?? '').trim().toLowerCase();
  if (pick === 'osm' || pick === 'nominatim') return osmGeocoder(env, fetchImpl, sleep);
  if (pick === 'http') return httpGeocoder(env, fetchImpl);
  if (pick === 'google') return googleGeocoder(env, google);
  const g = googleGeocoder(env, google);
  if (g.configured) return g;
  if (env.MAPS_ADAPTER === 'nominatim' || env.NOMINATIM_URL || env.NODE_ENV === 'production') return osmGeocoder(env, fetchImpl, sleep);
  return g;
}

// ---------------- address type source ----------------

export async function outsideAddressType(env: NodeJS.ProcessEnv, fetchImpl: typeof fetch, q: { address_normalised: string; point: Point | null }): Promise<{ type: AddressType; basis: string } | { error: string } | null> {
  const url = sourceUrl(env.CLAIMTRACE_ADDRESS_TYPE_URL);
  if (!url) return null;
  try {
    const r = await fetchImpl(url.toString(), { method: 'POST', headers: { ...authHeaders(keyOf(env, 'CLAIMTRACE_ADDRESS_TYPE_KEY')), 'content-type': 'application/json' }, body: JSON.stringify({ address: q.address_normalised, lat: q.point?.lat ?? null, lng: q.point?.lng ?? null }), signal: AbortSignal.timeout(10_000) });
    if (!r.ok) return { error: `answered HTTP ${r.status}` };
    const j = await r.json() as { type?: unknown; basis?: unknown };
    if (!ADDRESS_TYPES.includes(j.type as AddressType)) return { error: 'gave an answer ClaimTrace does not recognise' };
    const basis = cleanText(j.basis, 160).replace(/\.$/, '');
    return { type: j.type as AddressType, basis: basis ? `${basis} (outside address-type source)` : 'from the outside address-type source' };
  } catch { return { error: 'could not be reached' }; }
}

// ---------------- parlour registry ----------------

export async function outsideParlour(env: NodeJS.ProcessEnv, fetchImpl: typeof fetch, name: string): Promise<{ name: string; point: Point } | null> {
  const url = sourceUrl(env.CLAIMTRACE_PARLOUR_REGISTRY_URL);
  if (!url || !name) return null;
  const u = new URL(url.toString()); u.searchParams.set('name', name);
  try {
    const r = await fetchImpl(u.toString(), { headers: authHeaders(keyOf(env, 'CLAIMTRACE_PARLOUR_REGISTRY_KEY')), signal: AbortSignal.timeout(10_000) });
    if (!r.ok) return null;
    const j = await r.json() as { name?: unknown; lat?: unknown; lng?: unknown };
    const point = validPoint(j.lat, j.lng);
    return point ? { name: cleanText(j.name, 120) || name, point } : null;
  } catch { return null; }
}

// ---------------- document addresses ----------------

export async function outsideDocumentAddresses(env: NodeJS.ProcessEnv, fetchImpl: typeof fetch, claimRef: string): Promise<Array<{ document: string; address: string }>> {
  const url = sourceUrl(env.CLAIMTRACE_DOCUMENT_ADDRESS_URL);
  if (!url || !claimRef) return [];
  const u = new URL(url.toString()); u.searchParams.set('claim_ref', claimRef);
  try {
    const r = await fetchImpl(u.toString(), { headers: authHeaders(keyOf(env, 'CLAIMTRACE_DOCUMENT_ADDRESS_KEY')), signal: AbortSignal.timeout(10_000) });
    if (!r.ok) return [];
    const j = await r.json() as { documents?: unknown };
    if (!Array.isArray(j.documents)) return [];
    return j.documents.slice(0, 10).map((d) => ({ document: cleanText((d as { document?: unknown }).document, 60), address: cleanText((d as { address?: unknown }).address, 300) })).filter((d) => d.document && d.address.length >= 5);
  } catch { return []; }
}

/** What is plugged in, for the status page. Names and on/off only: never a URL or a key. */
export function sourcesStatus(env: NodeJS.ProcessEnv, geocoder: Geocoder) {
  return {
    geocoder: { id: geocoder.id, label: geocoder.label, connected: geocoder.configured },
    address_type: { label: sourceUrl(env.CLAIMTRACE_ADDRESS_TYPE_URL) ? 'Outside address-type source, with built-in rules as fallback' : 'Built-in rules (address words and the geocoder\'s place types)', connected: Boolean(sourceUrl(env.CLAIMTRACE_ADDRESS_TYPE_URL)) },
    parlour_registry: { label: sourceUrl(env.CLAIMTRACE_PARLOUR_REGISTRY_URL) ? 'Your parlour list, then the outside parlour registry' : 'Your parlour list in ClaimTrace', connected: Boolean(sourceUrl(env.CLAIMTRACE_PARLOUR_REGISTRY_URL)) },
    document_addresses: { label: sourceUrl(env.CLAIMTRACE_DOCUMENT_ADDRESS_URL) ? 'Typed in by staff, plus the outside document service' : 'Typed in by staff', connected: Boolean(sourceUrl(env.CLAIMTRACE_DOCUMENT_ADDRESS_URL)) },
    street_view: { enabled: env.CLAIMTRACE_STREETVIEW_ENABLED === 'true' },
  };
}

export function resetProviderQueues() { osmQueue = Promise.resolve(); osmLast = 0; }
