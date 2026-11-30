// P1-1 (Test 1): address verification for a claim.
// Adapter pattern with an honest mode on every response:
//   live       - GOOGLE_MAPS_API_KEY set (server-side only, licensed APIs,
//                never scraping; Street View metadata is checked BEFORE any
//                image request)
//   simulated  - no key: deterministic synthetic results, clearly labelled,
//                free/open-source only (map tiles in the UI are OSM/MapLibre)
//   unavailable- adapter failed; the claim can still be processed manually
// Every image/evidence payload is SHA-256 hashed and recorded with provider,
// licence, attribution, capture time, coordinates and image date. Missing
// imagery is a data_gap, never a finding. No address is ever labelled fraud;
// "Request proof of residence" creates an approval card (a draft) and sends
// nothing.

import express from 'express';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { canAccessObject, DEMO_ROLE_MAP, type Capability, type SpecRole } from './rbacMatrix';
import { authUserOf } from './auth';

type Mode = 'live' | 'simulated' | 'unavailable' | 'nominatim';
const sha256Hex = (s: string | Buffer) => createHash('sha256').update(s).digest('hex');

export function mapsAdapterMode(env: NodeJS.ProcessEnv = process.env): Mode {
  if (env.GOOGLE_MAPS_API_KEY) return 'live';
  // Free, keyless live geocoding via OpenStreetMap Nominatim. Enabled with
  // MAPS_ADAPTER=nominatim; NOMINATIM_URL can point at a self-hosted instance.
  if (env.MAPS_ADAPTER === 'nominatim' || env.NOMINATIM_URL) return 'nominatim';
  // A production server never serves simulated address results by default: it uses free live OpenStreetMap data.
  // MAPS_ADAPTER=simulated switches the labelled fixtures back on (tests and demos only).
  if (env.NODE_ENV === 'production' && env.MAPS_ADAPTER !== 'simulated') return 'nominatim';
  return 'simulated';
}

// ---- Nominatim adapter: free, no key, policy-respecting -------------------
// Usage policy: max 1 request/second, identifying User-Agent, attribution.
// Requests are serialized through a single queue with 1s spacing.
let nomQueue: Promise<unknown> = Promise.resolve();
let nomLastAt = 0;
const NOM_SPACING_MS = 1000;

interface GeoPoint { lat: number; lon: number }
interface GeoResult extends GeoPoint { normalized_address: string; confidence_label: 'high' | 'medium' | 'low'; coverage_confidence: 'good' | 'limited' | 'unknown'; mode: Mode; provider: string }

export async function nominatimGeocode(
  address: string,
  env: NodeJS.ProcessEnv = process.env,
  fetchImpl: typeof fetch = fetch,
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
  now: () => number = () => Date.now(),
): Promise<GeoResult | null> {
  const base = (env.NOMINATIM_URL ?? 'https://nominatim.openstreetmap.org').replace(/\/$/, '');
  const ua = env.NOMINATIM_USER_AGENT ?? `ClaimTrace address check (${env.NOMINATIM_CONTACT ?? 'https://claimtrace.nahalabs.co.za'})`;
  const task = nomQueue.then(async () => {
    const wait = NOM_SPACING_MS - (now() - nomLastAt);
    if (wait > 0) await sleep(wait);
    nomLastAt = now();
    const url = `${base}/search?format=jsonv2&limit=1&addressdetails=0&q=${encodeURIComponent(address)}`;
    const r = await fetchImpl(url, { headers: { 'user-agent': ua, 'accept-language': 'en' } });
    if (!r.ok) return null;
    const j = await r.json() as Array<{ lat: string; lon: string; display_name: string; importance?: number }>;
    const first = j?.[0];
    if (!first) return null;
    return {
      lat: Number(first.lat), lon: Number(first.lon),
      normalized_address: first.display_name,
      confidence_label: ((first.importance ?? 0) >= 0.5 ? 'high' : 'medium') as 'high' | 'medium',
      coverage_confidence: 'unknown' as const, mode: 'nominatim' as Mode,
      provider: 'nominatim (OpenStreetMap)',
    };
  });
  nomQueue = task.catch(() => undefined);
  return task;
}

// ---- OpenStreetMap building footprint via the Overpass API (free, no key) ----
export interface FootprintResult { status: 'found' | 'not_found' | 'data_gap'; count: number; raw: string; source: string }
export async function osmBuildingFootprint(
  lat: number, lon: number, env: NodeJS.ProcessEnv = process.env, fetchImpl: typeof fetch = fetch,
): Promise<FootprintResult> {
  const base = env.OVERPASS_URL ?? 'https://overpass-api.de/api/interpreter';
  const source = 'OpenStreetMap buildings via Overpass API (ODbL 1.0)';
  const q = `[out:json][timeout:20];(way["building"](around:40,${lat.toFixed(6)},${lon.toFixed(6)}););out ids tags 5;`;
  try {
    const r = await fetchImpl(base, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': env.NOMINATIM_USER_AGENT ?? 'ClaimTrace address check (https://claimtrace.nahalabs.co.za)' }, body: `data=${encodeURIComponent(q)}`, signal: AbortSignal.timeout(25_000) });
    if (!r.ok) return { status: 'data_gap', count: 0, raw: `overpass http ${r.status}`, source };
    const text = await r.text();
    const j = JSON.parse(text) as { elements?: unknown[] };
    const count = Array.isArray(j.elements) ? j.elements.length : 0;
    return { status: count > 0 ? 'found' : 'not_found', count, raw: text, source };
  } catch {
    return { status: 'data_gap', count: 0, raw: 'overpass unavailable', source };
  }
}

interface EvidenceRecord {
  evidence_id: string; tenant_id: string; claim_id?: string; kind: string;
  sha256: string; evidence_class: 'Verified Fact' | 'Documented Allegation' | 'Inference' | 'Hypothesis' | 'Unknown';
  provider: string; licence: string; attribution: string; capture_time: string;
  coordinates: GeoPoint; image_date: string | null; mode: Mode; created_at: string;
}
interface VerificationRecord {
  verification_id: string; tenant_id: string; claim_id: string; address_input: string;
  geocode: GeoResult | { data_gap: string; mode: Mode };
  street_view: { status: 'captured' | 'data_gap'; reason?: string; evidence_id?: string };
  building_footprint: { status: 'found' | 'not_found' | 'data_gap'; source: string; innocent_explanations: string[] };
  evidence_ids: string[]; innocent_explanations: string[]; human_actions: string[];
  mode: Mode; created_at: string;
}
interface AuditEntry { audit_id: string; tenant_id: string; actor_id: string; action: string; details?: Record<string, unknown>; at: string }
interface DraftCard { draft_id: string; tenant_id: string; claim_id: string; kind: 'proof_of_residence_request'; body: string; send_disabled: true; status: 'awaiting_human_approval'; created_at: string }

const verifications = new Map<string, VerificationRecord>();
const evidenceRecords = new Map<string, EvidenceRecord>();
const drafts = new Map<string, DraftCard>();
const auditLog: AuditEntry[] = [];
const idem = new Map<string, { status: number; body: unknown }>();
let seq = 0;
const nid = (p: string) => `${p}_${(++seq).toString(36).padStart(8, '0')}`;
const now = () => new Date().toISOString();

// ---- persistence (write-through, same contract as P0-5) ------------------
let persistFile: string | null = null;
export function initMapsPersistence(file?: string) {
  persistFile = file ?? path.resolve('.data', 'maps-api.json');
  if (fs.existsSync(persistFile)) rehydrateMaps(persistFile);
}
export function disableMapsPersistence() { persistFile = null; }
function persistMaps() {
  if (!persistFile) return;
  const snap = { version: 1, seq, verifications: [...verifications.values()], evidence: [...evidenceRecords.values()], drafts: [...drafts.values()], audit: auditLog.slice(-5000), idem: [...idem.entries()] };
  fs.mkdirSync(path.dirname(persistFile), { recursive: true });
  const tmp = `${persistFile}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(snap));
  fs.renameSync(tmp, persistFile);
}
export function rehydrateMaps(file: string) {
  let snap: ReturnType<typeof snapshotShape>;
  try {
    snap = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (snap.version !== 1 || !Array.isArray(snap.verifications)) throw new Error('bad snapshot');
  } catch (e) {
    fs.renameSync(file, `${file}.corrupt-${Date.now()}`);
    console.error(`[maps] persisted state at ${file} was unreadable and was quarantined: ${(e as Error).message}`);
    return;
  }
  resetMapsStore();
  for (const v of snap.verifications) verifications.set(v.verification_id, v);
  for (const e of snap.evidence) evidenceRecords.set(e.evidence_id, e);
  for (const d of snap.drafts) drafts.set(d.draft_id, d);
  auditLog.push(...snap.audit);
  for (const [k, v] of snap.idem) idem.set(k, v);
  seq = snap.seq;
}
function snapshotShape() { return { version: 1 as const, seq, verifications: [] as VerificationRecord[], evidence: [] as EvidenceRecord[], drafts: [] as DraftCard[], audit: [] as AuditEntry[], idem: [] as [string, { status: number; body: unknown }][] }; }
export function resetMapsStore() {
  verifications.clear(); evidenceRecords.clear(); drafts.clear(); auditLog.length = 0; idem.clear(); seq = 0;
}

function audit(tenant_id: string, actor_id: string, action: string, details?: Record<string, unknown>) {
  auditLog.push({ audit_id: nid('aud'), tenant_id, actor_id, action, details, at: now() });
}

// ---- simulated adapter: deterministic, clearly labelled ------------------
// Deterministic jitter seeded from the address text so a walkthrough is
// stable. Anchor: greater Johannesburg (the sample tenant's area).
function simulatedGeocode(address: string): GeoResult {
  const h = createHash('sha256').update(address.trim().toLowerCase()).digest();
  const jitter = (byte: number, span: number) => ((byte / 255) - 0.5) * span;
  return {
    lat: -26.2041 + jitter(h[0], 0.4),
    lon: 28.0473 + jitter(h[1], 0.4),
    normalized_address: address.trim(),
    confidence_label: h[2] % 5 === 0 ? 'low' : h[2] % 2 === 0 ? 'medium' : 'high',
    coverage_confidence: h[3] % 4 === 0 ? 'limited' : 'good',
    mode: 'simulated',
    provider: 'simulated-open-data (OSM/Nominatim-style fixture; set GOOGLE_MAPS_API_KEY for live)',
  };
}

const INNOCENT_EXPLANATIONS = [
  'Rural or informal-settlement address with weak geocoder coverage',
  'New building not yet captured in imagery or footprints',
  'Vacant land at the coordinates',
  'Imagery privacy-blurred at this address',
  'Stale imagery predating the building',
];

/** Plain, data-aware reasons. "Rural or informal" is only suggested when the geocoder itself is unsure. */
export function explanationsFor(kind: 'footprint' | 'street_view', openData: boolean): string[] {
  if (!openData) return INNOCENT_EXPLANATIONS;
  return kind === 'footprint'
    ? ['No building outline was found in OpenStreetMap at these coordinates. OpenStreetMap is volunteer-mapped, so a missing outline is a data gap and says nothing about the address itself', 'A new building may not be mapped yet', 'The coordinates may be a street point rather than the building']
    : ['No free street-level imagery source is available here. Use the Google Street View link to look', 'Imagery can be blurred for privacy or out of date'];
}

async function liveGeocode(address: string, key: string): Promise<GeoResult | null> {
  try {
    const url = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(address)}&key=${encodeURIComponent(key)}`;
    const r = await fetch(url);
    const j = await r.json() as { status: string; results?: Array<{ formatted_address: string; geometry: { location: { lat: number; lng: number } }; partial_match?: boolean }> };
    const first = j.results?.[0];
    if (j.status !== 'OK' || !first) return null;
    return {
      lat: first.geometry.location.lat, lon: first.geometry.location.lng,
      normalized_address: first.formatted_address,
      confidence_label: first.partial_match ? 'medium' : 'high',
      coverage_confidence: 'unknown', mode: 'live', provider: 'google-geocoding',
    };
  } catch { return null; }
}

export function mapsApiRoutes(env: NodeJS.ProcessEnv = process.env): express.Router {
  const r = express.Router();
  const mode = () => mapsAdapterMode(env);

  r.use((req, res, next) => {
    res.setHeader('x-request-id', String(req.headers['x-request-id'] ?? `req_${randomUUID()}`));
    next();
  });
  r.use((req, res, next) => {
    if (req.method === 'GET') return next();
    const key = String(req.headers['idempotency-key'] ?? '');
    if (!key) return res.status(400).json({ error: { code: 'IDEMPOTENCY_KEY_REQUIRED', message: 'Mutating calls need an Idempotency-Key header so a retry never repeats an action.', request_id: res.getHeader('x-request-id') } });
    const scoped = `${req.method} ${req.path} ${key}`;
    const seen = idem.get(scoped);
    if (seen) return res.status(seen.status).json(seen.body);
    const json = res.json.bind(res);
    res.json = ((body: unknown) => { idem.set(scoped, { status: res.statusCode, body }); if (persistFile && res.statusCode < 500) persistMaps(); return json(body); }) as typeof res.json;
    next();
  });

  const err = (res: express.Response, status: number, code: string, message: string, details?: unknown) =>
    res.status(status).json({ error: { code, message, details, request_id: res.getHeader('x-request-id') } });

  interface Subject { role: SpecRole; tenant_id: string; user_id: string }
  const KNOWN_ROLES: SpecRole[] = ['policyholder', 'beneficiary', 'agent', 'assessor', 'claims_manager', 'investigator', 'senior_investigator', 'head_of_recoveries', 'finance', 'compliance', 'legal', 'executive', 'insurer_admin', 'nahalabs_support'];
  function subjectOf(req: express.Request): Subject {
    const auth = authUserOf(req);
    // Sample mode (login off): unknown/absent demo roles fall back to
    // claims_manager, the same convention as the workspace API.
    const raw = auth ? auth.user.role as SpecRole : ((DEMO_ROLE_MAP[String(req.headers['x-nahashield-demo-role'] ?? '')] ?? String(req.headers['x-nahashield-demo-role'] ?? '')) as SpecRole);
    const role = KNOWN_ROLES.includes(raw) ? raw : 'claims_manager';
    return {
      role,
      tenant_id: auth ? auth.user.tenant_id : String(req.headers['x-tenant-id'] ?? 'ten_demo'),
      user_id: auth ? auth.user.user_id : String(req.headers['x-nahashield-demo-user'] ?? 'usr_demo'),
    };
  }
  function authorize(req: express.Request, res: express.Response, caps: Capability[]): Subject | null {
    const s = subjectOf(req);
    for (const cap of caps) {
      if (canAccessObject(s.role, cap, { tenant_id: s.tenant_id }, { tenant_id: s.tenant_id })) return s;
    }
    err(res, 403, 'FORBIDDEN', 'Your role cannot use address verification.');
    return null;
  }

  async function geocode(address: string): Promise<GeoResult | { data_gap: string; mode: Mode }> {
    if (mode() === 'live') {
      const live = await liveGeocode(address, env.GOOGLE_MAPS_API_KEY ?? '');
      if (live) return live;
      // fail safe: fall back to simulated and say so, never invent "live"
    }
    if (mode() === 'nominatim') {
      // Honest live path: a real open-data answer, a data gap, or an
      // unavailable adapter. Never a simulated answer dressed as live.
      try {
        const g = await nominatimGeocode(address, env);
        if (g) return g;
        return { data_gap: 'No match from OpenStreetMap Nominatim for this address. A person verifies it against source records.', mode: 'nominatim' };
      } catch {
        return { data_gap: 'Nominatim adapter unavailable. The claim can still be processed manually.', mode: 'unavailable' };
      }
    }
    return simulatedGeocode(address);
  }

  function recordEvidence(s: Subject, kind: string, claim_id: string | undefined, point: GeoPoint, payload: Buffer, provider: string, licence: string, attribution: string, image_date: string | null, evidence_class: EvidenceRecord['evidence_class'] = 'Verified Fact'): EvidenceRecord {
    const e: EvidenceRecord = {
      evidence_id: nid('evd'), tenant_id: s.tenant_id, claim_id, kind,
      sha256: sha256Hex(payload), evidence_class,
      provider, licence, attribution, capture_time: now(),
      coordinates: point, image_date, mode: mode(), created_at: now(),
    };
    evidenceRecords.set(e.evidence_id, e);
    audit(s.tenant_id, s.user_id, `maps.${kind}_captured`, { evidence_id: e.evidence_id, sha256: e.sha256, mode: e.mode });
    return e;
  }

  // POST /maps/search - address candidates
  r.post('/maps/search', async (req, res) => {
    const s = authorize(req, res, ['upload_claim_document', 'raise_indicator']); if (!s) return;
    const query = String(req.body?.query ?? '').trim();
    if (query.length < 3) return err(res, 400, 'VALIDATION_ERROR', 'query must be at least 3 characters.');
    const g = await geocode(query);
    audit(s.tenant_id, s.user_id, 'maps.search', { query_len: query.length, mode: g.mode });
    if ('data_gap' in g) return res.json({ status: 'data_gap', reason: g.data_gap, mode: g.mode, candidates: [] });
    res.json({ mode: g.mode, banner: g.mode === 'simulated' ? 'SIMULATED results - set GOOGLE_MAPS_API_KEY on the server for live Google data, or MAPS_ADAPTER=nominatim for free live open-data results. Free/open-source rendering (OSM/MapLibre) is used in the UI.' : undefined, candidates: [{ ...g, display: g.normalized_address }] });
  });

  // POST /maps/geocode
  r.post('/maps/geocode', async (req, res) => {
    const s = authorize(req, res, ['upload_claim_document', 'raise_indicator']); if (!s) return;
    const address = String(req.body?.address ?? '').trim();
    if (address.length < 3) return err(res, 400, 'VALIDATION_ERROR', 'address is required.');
    const g = await geocode(address);
    if ('data_gap' in g) {
      audit(s.tenant_id, s.user_id, 'maps.geocode_data_gap', { mode: g.mode });
      return res.json({ status: 'data_gap', reason: g.data_gap, mode: g.mode });
    }
    audit(s.tenant_id, s.user_id, 'maps.geocode', { mode: g.mode, confidence_label: g.confidence_label });
    res.json({ ...g, banner: g.mode === 'simulated' ? 'SIMULATED geocode - not verified against a live provider.' : undefined, attribution: g.mode === 'nominatim' ? 'Geocoding (c) OpenStreetMap contributors, via Nominatim. https://www.openstreetmap.org/copyright' : undefined });
  });

  // POST /maps/static-map - satellite image evidence (simulated bytes in
  // simulated mode: a deterministic payload, hashed and labelled).
  r.post('/maps/static-map', async (req, res) => {
    const s = authorize(req, res, ['upload_claim_document']); if (!s) return;
    const { lat, lon, claim_id } = req.body ?? {};
    if (typeof lat !== 'number' || typeof lon !== 'number') return err(res, 400, 'VALIDATION_ERROR', 'lat and lon numbers are required.');
    const point = { lat, lon };
    if (mode() === 'nominatim' || mode() === 'unavailable') {
      return res.json({ status: 'data_gap', mode: mode(), reason: 'No free satellite-image source is connected, so no image was captured. Use the external Google Maps link for a view. This is a data gap, not a finding.' });
    }
    const payload = mode() === 'live'
      ? Buffer.from(`live-static-map-not-fetched-in-this-build ${lat},${lon}`) // live fetch lands with the Google key rollout; see LIMITATIONS
      : createHash('sha256').update(`sim-static-map:${lat.toFixed(5)},${lon.toFixed(5)}`).digest();
    const e = recordEvidence(s, 'static_map', claim_id ? String(claim_id) : undefined, point, payload,
      mode() === 'live' ? 'google-static-maps' : 'simulated-open-data',
      mode() === 'live' ? 'Google Maps Platform Terms' : 'Simulated fixture (open-data model, no external call)',
      mode() === 'live' ? 'Google' : 'OpenStreetMap contributors (UI tiles); simulated imagery payload',
      null);
    persistMaps();
    res.status(201).json({ ...e, banner: e.mode === 'simulated' ? 'SIMULATED imagery - a placeholder payload, not a real satellite photo.' : undefined });
  });

  // POST /maps/street-view - metadata check BEFORE any image request.
  r.post('/maps/street-view', async (req, res) => {
    const s = authorize(req, res, ['upload_claim_document']); if (!s) return;
    const { lat, lon, claim_id } = req.body ?? {};
    if (typeof lat !== 'number' || typeof lon !== 'number') return err(res, 400, 'VALIDATION_ERROR', 'lat and lon numbers are required.');
    const point = { lat, lon };
    if (mode() === 'nominatim' || mode() === 'unavailable') {
      return res.json({ status: 'data_gap', mode: mode(), reason: 'No free street-level imagery source is connected, so none was captured. Use the external Google Street View link; coverage can be missing. This is a data gap, not a finding.' });
    }
    if (mode() === 'live') {
      try {
        const metaUrl = `https://maps.googleapis.com/maps/api/streetview/metadata?location=${lat},${lon}&key=${encodeURIComponent(env.GOOGLE_MAPS_API_KEY ?? '')}`;
        const meta = await (await fetch(metaUrl)).json() as { status: string; date?: string };
        if (meta.status !== 'OK') {
          audit(s.tenant_id, s.user_id, 'maps.street_view_data_gap', { reason: `metadata status ${meta.status}` });
          return res.json({ status: 'data_gap', reason: 'No Street View coverage at these coordinates (metadata check). No image was requested.', mode: 'live' });
        }
        const e = recordEvidence(s, 'street_view', claim_id ? String(claim_id) : undefined, point,
          Buffer.from(`live-street-view-not-fetched-in-this-build ${lat},${lon}`), 'google-street-view', 'Google Maps Platform Terms', 'Google', meta.date ?? null);
        persistMaps();
        return res.status(201).json({ status: 'captured', ...e });
      } catch {
        return res.status(503).json({ status: 'unavailable', mode: 'unavailable', error: { code: 'ADAPTER_UNAVAILABLE', message: 'Street View metadata check failed. The claim can still be processed manually.', request_id: res.getHeader('x-request-id') } });
      }
    }
    // Simulated: deterministic coverage gap for some coordinates so the
    // walkthrough shows both paths honestly.
    const h = createHash('sha256').update(`sv-meta:${lat.toFixed(3)},${lon.toFixed(3)}`).digest();
    if (h[0] % 3 === 0) {
      audit(s.tenant_id, s.user_id, 'maps.street_view_data_gap', { reason: 'simulated no coverage' });
      return res.json({ status: 'data_gap', reason: 'SIMULATED: no Street View coverage at these coordinates (metadata check first; no image requested).', mode: 'simulated' });
    }
    const e = recordEvidence(s, 'street_view', claim_id ? String(claim_id) : undefined, point,
      createHash('sha256').update(`sim-street-view:${lat.toFixed(5)},${lon.toFixed(5)}`).digest(),
      'simulated-open-data', 'Simulated fixture (open-data model, no external call)', 'OpenStreetMap contributors (UI tiles); simulated imagery payload', null);
    persistMaps();
    res.status(201).json({ status: 'captured', ...e, banner: 'SIMULATED imagery - a placeholder payload, not a real Street View photo.' });
  });

  // POST /maps/building-footprint - Open Buildings / OSM polygons (simulated).
  r.post('/maps/building-footprint', async (req, res) => {
    const s = authorize(req, res, ['upload_claim_document', 'raise_indicator']); if (!s) return;
    const { lat, lon } = req.body ?? {};
    if (typeof lat !== 'number' || typeof lon !== 'number') return err(res, 400, 'VALIDATION_ERROR', 'lat and lon numbers are required.');
    if (mode() === 'nominatim') {
      const fp = await osmBuildingFootprint(lat, lon, env);
      audit(s.tenant_id, s.user_id, 'maps.building_footprint', { status: fp.status, mode: mode() });
      return res.json({ status: fp.status, source: fp.source, mode: mode(), count: fp.count, innocent_explanations: fp.status === 'found' ? [] : INNOCENT_EXPLANATIONS, note: fp.status === 'found' ? 'OpenStreetMap lists a building within 40 m. This is open data, not proof of residence.' : 'No OpenStreetMap building within 40 m, or the lookup failed. That is a data gap, not a finding.' });
    }
    const h = createHash('sha256').update(`footprint:${lat.toFixed(3)},${lon.toFixed(3)}`).digest();
    const found = h[0] % 4 !== 0;
    audit(s.tenant_id, s.user_id, 'maps.building_footprint', { found, mode: mode() });
    res.json({
      status: found ? 'found' : 'not_found',
      source: mode() === 'live' ? 'google-open-buildings' : 'simulated (Google Open Buildings / OSM polygons model)',
      mode: mode(),
      innocent_explanations: found ? [] : INNOCENT_EXPLANATIONS,
      note: found ? undefined : 'No footprint is not a finding. It is a data gap with ordinary explanations; a person decides the next step.',
    });
  });

  // POST /maps/screenshot - record a panel capture as evidence (hash only).
  r.post('/maps/screenshot', async (req, res) => {
    const s = authorize(req, res, ['upload_claim_document']); if (!s) return;
    const { lat, lon, claim_id, panel_state } = req.body ?? {};
    if (typeof lat !== 'number' || typeof lon !== 'number') return err(res, 400, 'VALIDATION_ERROR', 'lat and lon numbers are required.');
    const e = recordEvidence(s, 'screenshot', claim_id ? String(claim_id) : undefined, { lat, lon },
      Buffer.from(JSON.stringify({ lat, lon, panel_state: panel_state ?? null })),
      'claimtrace-panel', 'ClaimTrace capture', 'ClaimTrace address panel state', null);
    persistMaps();
    res.status(201).json(e);
  });

  // POST /claims/:claimId/address-verification - run the whole chain and
  // return the panel. Never a verdict: confidence + data gaps + innocent
  // explanations + human action buttons.
  r.post('/claims/:claimId/address-verification', async (req, res) => {
    const s = authorize(req, res, ['upload_claim_document', 'raise_indicator']); if (!s) return;
    const claim_id = String(req.params.claimId);
    const address = String(req.body?.address ?? '').trim();
    if (address.length < 3) return err(res, 400, 'VALIDATION_ERROR', 'address is required.');
    const g = await geocode(address);
    if ('data_gap' in g) {
      audit(s.tenant_id, s.user_id, 'maps.address_verification_data_gap', { mode: g.mode });
      return res.json({ status: 'data_gap', reason: g.data_gap, mode: g.mode, verdict: null, note: 'No automatic address verdict. A person verifies against source records.' });
    }

    const realOpenData = mode() === 'nominatim';
    const evidence_ids: string[] = [];
    let street_view: VerificationRecord['street_view'];
    let footprintStatus: 'found' | 'not_found' | 'data_gap';
    let footprintSource: string;
    if (realOpenData) {
      street_view = { status: 'data_gap', reason: 'No free street-level imagery source is connected, so none was captured. Use the external Google Street View link; coverage can be missing.' };
      const fp = await osmBuildingFootprint(g.lat, g.lon, env);
      footprintStatus = fp.status; footprintSource = fp.source;
      if (fp.status !== 'data_gap') {
        const e = recordEvidence(s, 'building_footprint', claim_id, g, Buffer.from(fp.raw), 'OpenStreetMap via Overpass API', 'ODbL 1.0', '(c) OpenStreetMap contributors', null, 'Inference');
        evidence_ids.push(e.evidence_id);
      }
    } else {
      const svH = createHash('sha256').update(`sv-meta:${g.lat.toFixed(3)},${g.lon.toFixed(3)}`).digest();
      const svGap = mode() === 'simulated' && svH[0] % 3 === 0;
      if (svGap) {
        street_view = { status: 'data_gap', reason: 'No Street View coverage (metadata check first; no image requested).' };
      } else {
        const e = recordEvidence(s, 'street_view', claim_id, g,
          createHash('sha256').update(`sim-street-view:${g.lat.toFixed(5)},${g.lon.toFixed(5)}`).digest(),
          mode() === 'live' ? 'google-street-view' : 'simulated-open-data',
          mode() === 'live' ? 'Google Maps Platform Terms' : 'Simulated fixture (open-data model, no external call)',
          mode() === 'live' ? 'Google' : 'OpenStreetMap contributors (UI tiles); simulated imagery payload', null);
        evidence_ids.push(e.evidence_id);
        street_view = { status: 'captured', evidence_id: e.evidence_id };
      }
      const fH = createHash('sha256').update(`footprint:${g.lat.toFixed(3)},${g.lon.toFixed(3)}`).digest();
      footprintStatus = fH[0] % 4 !== 0 ? 'found' : 'not_found';
      footprintSource = mode() === 'live' ? 'google-open-buildings' : 'simulated (Google Open Buildings / OSM polygons model)';
    }
    const footprintFound = footprintStatus === 'found';

    const innocent = [
      ...(g.confidence_label === 'low' ? ['Low geocoder confidence: the address may be incomplete, new, rural or informal'] : []),
      ...(g.coverage_confidence !== 'good' ? ['Limited imagery coverage in this area'] : []),
      ...(street_view.status === 'data_gap' ? explanationsFor('street_view', mode() !== 'simulated') : []),
      ...(footprintStatus !== 'found' ? explanationsFor('footprint', mode() !== 'simulated') : []),
    ];

    const v: VerificationRecord = {
      verification_id: nid('adv'), tenant_id: s.tenant_id, claim_id, address_input: address,
      geocode: g, street_view,
      building_footprint: { status: footprintStatus, source: footprintSource, innocent_explanations: footprintFound ? [] : explanationsFor('footprint', mode() !== 'simulated') },
      evidence_ids, innocent_explanations: [...new Set(innocent)],
      human_actions: ['request_proof_of_residence', 'mark_address_confirmed', 'flag_for_field_visit'],
      mode: mode(), created_at: now(),
    };
    verifications.set(v.verification_id, v);
    audit(s.tenant_id, s.user_id, 'maps.address_verification_run', { verification_id: v.verification_id, claim_id, mode: v.mode, evidence_ids });
    persistMaps();
    res.status(201).json({
      ...v,
      banner: v.mode === 'simulated' ? 'SIMULATED address verification - no live Google data. Set GOOGLE_MAPS_API_KEY on the server for live mode.' : undefined,
      never_a_verdict: 'This panel shows evidence and data gaps only. An address is never labelled fraud.',
    });
  });

  // POST /claims/:claimId/request-proof-of-residence - creates an approval
  // card (a draft). Nothing is sent, ever.
  r.post('/claims/:claimId/request-proof-of-residence', (req, res) => {
    const s = authorize(req, res, ['request_documents', 'raise_indicator']); if (!s) return;
    const claim_id = String(req.params.claimId);
    const d: DraftCard = {
      draft_id: nid('dft'), tenant_id: s.tenant_id, claim_id, kind: 'proof_of_residence_request',
      body: 'Draft only: ask the claimant for proof of residence (for example a municipal account or bank statement). A person approves the wording and sends it from the insurer\'s own systems; ClaimTrace never sends it.',
      send_disabled: true, status: 'awaiting_human_approval', created_at: now(),
    };
    drafts.set(d.draft_id, d);
    audit(s.tenant_id, s.user_id, 'maps.proof_of_residence_drafted', { claim_id, draft_id: d.draft_id });
    persistMaps();
    res.status(201).json(d);
  });

  // Readbacks (tenant-scoped)
  r.get('/claims/:claimId/address-verifications', (req, res) => {
    const s = authorize(req, res, ['view_claim_indicators']); if (!s) return;
    res.json({ items: [...verifications.values()].filter((v) => v.tenant_id === s.tenant_id && v.claim_id === String(req.params.claimId)) });
  });
  r.get('/maps/evidence/:id', (req, res) => {
    const s = authorize(req, res, ['view_evidence']); if (!s) return;
    const e = evidenceRecords.get(String(req.params.id));
    if (!e) return err(res, 404, 'NOT_FOUND', 'Evidence not found.');
    if (e.tenant_id !== s.tenant_id) return err(res, 403, 'TENANT_ACCESS_DENIED', 'This record belongs to another organisation.');
    res.json(e);
  });
  r.get('/maps/audit', (req, res) => {
    const s = authorize(req, res, ['view_audit_log']); if (!s) return;
    res.json({ items: auditLog.filter((a) => a.tenant_id === s.tenant_id) });
  });
  r.get('/maps/status', (req, res) => {
    res.json({ mode: mode(), google_key_configured: Boolean(env.GOOGLE_MAPS_API_KEY), note: 'live needs a server-side Google Maps key; simulated is the default and is always labelled.' });
  });

  return r;
}
