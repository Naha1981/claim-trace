// Address check against Google Maps Platform, server-side only.
//
// Three calls, never browser automation, never the Google Earth or Maps UI:
//   1. Geocoding API v4: address -> point, granularity (rooftop / street range / suburb).
//   2. Street View metadata (free, unlimited): is there imagery near the point, and from when.
//   3. Street View Static image, only when step 2 said OK, streamed straight to the reviewer.
//
// Storage rule (Google Maps Platform terms forbid storing or rehosting Maps content):
//   the image is NEVER stored, cached or written into the case file. It is fetched per view and
//   sent with Cache-Control: no-store. A check record keeps only what the insurer typed, the
//   pano_id, the capture date, the precision class, the geocoded point and the human conclusion.
//   The pano_id is what lets anyone re-open the same view later.
//
// The result never says "verified". It states how precisely the address matched, whether imagery
// exists, and whether a named person has compared the property with the policy schedule.

import express from 'express';
import { randomUUID } from 'node:crypto';
import { rateLimit } from 'express-rate-limit';
import { authUserOf } from './auth';
import { canAccessObject, type Capability, type SpecRole } from './rbacMatrix';
import { readState, writeState, stateExists, quarantineState } from './stateDb';

export type Precision = 'rooftop' | 'street_range' | 'suburb_only' | 'not_resolved';
export type ImageryStatus = 'exists' | 'none' | 'address_not_resolved' | 'unavailable';
export type Conclusion = 'matches_schedule' | 'does_not_match' | 'cannot_tell';

export interface AddressCheckRecord {
  check_id: string;
  tenant_id: string;
  claim_ref: string;
  address_input: string;          // the insurer's own policy address, as typed
  precision: Precision;           // from Google's granularity value
  point: { lat: number; lng: number } | null;
  imagery: { status: ImageryStatus; pano_id: string | null; capture_date: string | null };
  run_by: string;
  run_at: string;
  conclusion: null | { decision: Conclusion; note: string; by: string; by_user_id: string; at: string };
}

// Exactly the fields a stored record may carry. A test holds the persisted file to this list.
export const STORED_FIELDS = ['check_id', 'tenant_id', 'claim_ref', 'address_input', 'precision', 'point', 'imagery', 'run_by', 'run_at', 'conclusion'] as const;

const GEOCODE_BASE = 'https://geocode.googleapis.com';
const MAPS_BASE = 'https://maps.googleapis.com';

/** Test stand-ins are honoured only on this machine (loopback), so the key can never be sent elsewhere. */
function base(override: string | undefined, fallback: string): string {
  if (!override) return fallback;
  try {
    const u = new URL(override);
    if (u.protocol === 'http:' && (u.hostname === '127.0.0.1' || u.hostname === 'localhost')) return override.replace(/\/$/, '');
  } catch { /* fall through */ }
  return fallback;
}

export function googleKey(env: NodeJS.ProcessEnv = process.env): string {
  const k = String(env.GOOGLE_MAPS_API_KEY ?? '').trim();
  return k.length >= 20 ? k : '';
}

/** Google's granularity value -> the three classes we state. Anything coarser than a street range is "suburb only". */
export function precisionOf(granularity: string | undefined): Precision {
  if (granularity === 'ROOFTOP') return 'rooftop';
  if (granularity === 'RANGE_INTERPOLATED') return 'street_range';
  return 'suburb_only';
}

export interface GeocodeOutcome { precision: Precision; granularity: string | null; point: { lat: number; lng: number } | null; place_id: string | null; formatted_address: string | null; error?: string }
export interface MetadataOutcome { status: ImageryStatus; google_status: string; pano_id: string | null; capture_date: string | null }

export async function geocodeAddress(address: string, env: NodeJS.ProcessEnv, fetchImpl: typeof fetch = fetch): Promise<GeocodeOutcome> {
  const key = googleKey(env);
  const url = `${base(env.CLAIMTRACE_GOOGLE_GEOCODE_URL, GEOCODE_BASE)}/v4/geocode/address/${encodeURIComponent(address)}`;
  try {
    // The key travels in a header, not the URL, so it never lands in a proxy or access log.
    const r = await fetchImpl(url, { headers: { 'X-Goog-Api-Key': key, accept: 'application/json' }, signal: AbortSignal.timeout(10_000) });
    if (r.status === 404) return { precision: 'not_resolved', granularity: null, point: null, place_id: null, formatted_address: null };
    if (!r.ok) return { precision: 'not_resolved', granularity: null, point: null, place_id: null, formatted_address: null, error: `Google geocoding answered HTTP ${r.status}` };
    const j = await r.json() as { results?: Array<{ placeId?: string; formattedAddress?: string; granularity?: string; location?: { latitude?: number; longitude?: number } }> };
    const first = j.results?.[0];
    const lat = first?.location?.latitude; const lng = first?.location?.longitude;
    if (!first || typeof lat !== 'number' || typeof lng !== 'number') return { precision: 'not_resolved', granularity: null, point: null, place_id: null, formatted_address: null };
    return { precision: precisionOf(first.granularity), granularity: first.granularity ?? null, point: { lat, lng }, place_id: first.placeId ?? null, formatted_address: first.formattedAddress ?? null };
  } catch {
    return { precision: 'not_resolved', granularity: null, point: null, place_id: null, formatted_address: null, error: 'Google geocoding could not be reached' };
  }
}

export async function streetViewMetadata(point: { lat: number; lng: number }, env: NodeJS.ProcessEnv, fetchImpl: typeof fetch = fetch): Promise<MetadataOutcome> {
  const q = new URLSearchParams({ location: `${point.lat},${point.lng}`, radius: '50', source: 'outdoor', key: googleKey(env) });
  try {
    const r = await fetchImpl(`${base(env.CLAIMTRACE_GOOGLE_MAPS_URL, MAPS_BASE)}/maps/api/streetview/metadata?${q}`, { signal: AbortSignal.timeout(10_000) });
    if (!r.ok) return { status: 'unavailable', google_status: `HTTP_${r.status}`, pano_id: null, capture_date: null };
    const j = await r.json() as { status?: string; pano_id?: string; date?: string };
    const s = String(j.status ?? 'UNKNOWN_ERROR');
    if (s === 'OK' && j.pano_id) return { status: 'exists', google_status: s, pano_id: j.pano_id, capture_date: j.date ?? null };
    if (s === 'ZERO_RESULTS') return { status: 'none', google_status: s, pano_id: null, capture_date: null };
    if (s === 'NOT_FOUND') return { status: 'address_not_resolved', google_status: s, pano_id: null, capture_date: null };
    return { status: 'unavailable', google_status: s, pano_id: null, capture_date: null };
  } catch {
    return { status: 'unavailable', google_status: 'UNREACHABLE', pano_id: null, capture_date: null };
  }
}

export function streetViewImageUrl(panoId: string, env: NodeJS.ProcessEnv): string {
  const q = new URLSearchParams({ pano: panoId, size: '640x640', fov: '40', return_error_code: 'true', key: googleKey(env) });
  return `${base(env.CLAIMTRACE_GOOGLE_MAPS_URL, MAPS_BASE)}/maps/api/streetview?${q}`;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** Street View dates come as "YYYY-MM" (sometimes "YYYY"). */
export function captureDateText(d: string | null): string {
  if (!d) return 'on an undisclosed date';
  const m = /^(\d{4})(?:-(\d{2}))?/.exec(d);
  if (!m) return `on ${d}`;
  return m[2] ? `in ${MONTHS[Number(m[2]) - 1] ?? m[2]} ${m[1]}` : `in ${m[1]}`;
}

const PRECISION_TEXT: Record<Precision, string> = {
  rooftop: 'Address matched to the rooftop of a single property.',
  street_range: 'Address matched to a street range only, not to a single property.',
  suburb_only: 'Address matched to the suburb or area only, not to the street or property.',
  not_resolved: 'The address did not resolve to a location.',
};

/** The three honest verdict lines. Never the word "verified". */
export function verdictLines(r: Pick<AddressCheckRecord, 'precision' | 'imagery' | 'conclusion'>, unavailableReason?: string): string[] {
  const imagery = r.imagery.status === 'exists'
    ? `Street View imagery exists at that point, captured ${captureDateText(r.imagery.capture_date)}.`
    : r.imagery.status === 'none'
      ? 'There is no Street View imagery within 50 m of that point.'
      : r.imagery.status === 'address_not_resolved'
        ? 'No imagery check was possible because the address did not resolve.'
        : `The imagery check could not run${unavailableReason ? ` (${unavailableReason})` : ''}. This is a data gap, not a finding.`;
  const c = r.conclusion;
  const when = c ? new Date(c.at).toISOString().replace('T', ' ').slice(0, 16) + ' UTC' : '';
  const person = !c
    ? 'Not yet confirmed. A person must compare the property with the policy schedule.'
    : c.decision === 'matches_schedule'
      ? `${c.by} confirmed the property matches the policy schedule on ${when}.`
      : c.decision === 'does_not_match'
        ? `${c.by} recorded that the property does not match the policy schedule on ${when}.`
        : `${c.by} recorded that the imagery is not enough to tell, on ${when}. A field visit or documents decide it.`;
  return [PRECISION_TEXT[r.precision], imagery, person];
}

// ---- store (tenant-scoped, persisted through stateDb like the other subsystems) ----
const checks = new Map<string, AddressCheckRecord>();
const usage = { month: '', geocode: 0, image: 0 };
let persistFile: string | null = null;

function snapshot() {
  return JSON.stringify({ version: 1, checks: [...checks.values()].map(pickStored), usage });
}
function pickStored(r: AddressCheckRecord): AddressCheckRecord {
  const out = {} as Record<string, unknown>;
  for (const k of STORED_FIELDS) out[k] = r[k];
  return out as unknown as AddressCheckRecord;
}
function persist() { if (persistFile) writeState(persistFile, snapshot()); }
export function initAddressCheckPersistence(file: string) {
  persistFile = file;
  if (!stateExists(file)) return;
  try {
    const s = JSON.parse(readState(file) ?? '') as { version: number; checks: AddressCheckRecord[]; usage?: typeof usage };
    if (s.version !== 1 || !Array.isArray(s.checks)) throw new Error('bad snapshot');
    checks.clear();
    for (const c of s.checks) checks.set(c.check_id, pickStored(c));
    // Copy only the three known counters; never merge saved objects wholesale.
    if (s.usage && typeof s.usage.month === 'string') {
      usage.month = s.usage.month;
      usage.geocode = Number.isFinite(s.usage.geocode) ? Number(s.usage.geocode) : 0;
      usage.image = Number.isFinite(s.usage.image) ? Number(s.usage.image) : 0;
    }
  } catch (e) {
    quarantineState(file);
    console.error(`[address-check] saved state at ${file} was unreadable and was quarantined: ${(e as Error).message}`);
  }
}
export function resetAddressChecks() { checks.clear(); usage.month = ''; usage.geocode = 0; usage.image = 0; persistFile = null; }

function monthNow() { return new Date().toISOString().slice(0, 7); }
function capOf(env: NodeJS.ProcessEnv, name: string, dflt: number) { const n = Number(env[name]); return Number.isFinite(n) && n >= 0 ? n : dflt; }
/** Counts a billable call against this month's ceiling (below Google's free 10,000). False = ceiling reached. */
function spend(kind: 'geocode' | 'image', env: NodeJS.ProcessEnv): boolean {
  if (usage.month !== monthNow()) { usage.month = monthNow(); usage.geocode = 0; usage.image = 0; }
  const cap = kind === 'geocode' ? capOf(env, 'CLAIMTRACE_GOOGLE_GEOCODE_MONTHLY_CAP', 9000) : capOf(env, 'CLAIMTRACE_GOOGLE_STREETVIEW_MONTHLY_CAP', 9000);
  if (usage[kind] >= cap) return false;
  usage[kind] += 1;
  return true;
}

// ---- routes ----
interface Subject { role: SpecRole; tenant_id: string; user_id: string; name: string }
const KNOWN_ROLES: SpecRole[] = ['policyholder', 'beneficiary', 'agent', 'assessor', 'claims_manager', 'investigator', 'senior_investigator', 'head_of_recoveries', 'finance', 'compliance', 'legal', 'executive', 'insurer_admin', 'nahalabs_support'];
// Running a check and recording the conclusion are claims-staff work; reading is wider.
const RUN: Capability[] = ['raise_indicator'];
const READ: Capability[] = ['view_claim_indicators', 'view_evidence', 'view_audit_log'];

export function addressCheckRoutes(env: NodeJS.ProcessEnv = process.env, fetchImpl: typeof fetch = fetch): express.Router {
  const r = express.Router();
  r.use('/address-checks', rateLimit({ windowMs: 60_000, limit: 60, standardHeaders: 'draft-8', legacyHeaders: false, message: { error: { code: 'RATE_LIMITED', message: 'Too many address checks. Wait a minute and try again.' } } }));

  const err = (res: express.Response, status: number, code: string, message: string) => res.status(status).json({ error: { code, message } });
  // Signed-in accounts only, whatever the host's login setting: a check spends the insurer's own Google
  // allowance, and the person's name goes on the record. Tenant and role come from the token, never headers.
  function authorize(req: express.Request, res: express.Response, caps: Capability[], what: string): Subject | null {
    const auth = authUserOf(req);
    if (!auth) { err(res, 401, 'SIGN_IN_REQUIRED', 'Sign in to use the address check.'); return null; }
    const role = KNOWN_ROLES.includes(auth.user.role as SpecRole) ? auth.user.role as SpecRole : null;
    const s: Subject = { role: role ?? 'policyholder', tenant_id: auth.user.tenant_id, user_id: auth.user.user_id, name: auth.user.email };
    if (role && caps.some((c) => canAccessObject(s.role, c, { tenant_id: s.tenant_id }, { tenant_id: s.tenant_id }))) return s;
    err(res, 403, 'FORBIDDEN', `Your role cannot ${what}.`);
    return null;
  }
  const own = (s: Subject, id: string) => { const c = checks.get(id); return c && c.tenant_id === s.tenant_id ? c : null; };
  const view = (c: AddressCheckRecord, extra: Record<string, unknown> = {}) => ({ ...c, verdict: verdictLines(c, extra.unavailable_reason as string | undefined), ...extra });

  r.get('/address-checks/status', (req, res) => {
    res.json({ configured: Boolean(googleKey(env)), signed_in: Boolean(authUserOf(req)), provider: 'Google Maps Platform (Geocoding v4, Street View metadata, Street View Static)', storage: 'Only the pano_id, capture date, precision class, geocoded point and the person\'s conclusion are stored. Images are never stored.' });
  });

  r.post('/address-checks', async (req, res) => {
    const s = authorize(req, res, RUN, 'run an address check'); if (!s) return;
    if (!googleKey(env)) return err(res, 503, 'GOOGLE_KEY_MISSING', 'The Google address check is not switched on for this server. Add GOOGLE_MAPS_API_KEY in the server settings.');
    const address = typeof req.body?.address === 'string' ? req.body.address.trim() : '';
    const claim_ref = typeof req.body?.claim_ref === 'string' ? req.body.claim_ref.trim().slice(0, 64) : '';
    if (address.length < 5 || address.length > 300) return err(res, 400, 'VALIDATION_ERROR', 'Enter the policy address (5 to 300 characters).');
    if (!spend('geocode', env)) return err(res, 429, 'MONTHLY_CEILING', 'This month\'s address-check ceiling is reached. It resets on the 1st.');
    const g = await geocodeAddress(address, env, fetchImpl);
    // Metadata is free and unlimited; it only runs when the address resolved to a point.
    const m: MetadataOutcome = g.point ? await streetViewMetadata(g.point, env, fetchImpl) : { status: 'address_not_resolved', google_status: 'SKIPPED', pano_id: null, capture_date: null };
    const rec: AddressCheckRecord = {
      check_id: `adc_${randomUUID().replace(/-/g, '').slice(0, 16)}`, tenant_id: s.tenant_id, claim_ref, address_input: address,
      precision: g.precision, point: g.point, imagery: { status: m.status, pano_id: m.pano_id, capture_date: m.capture_date },
      run_by: s.name, run_at: new Date().toISOString(), conclusion: null,
    };
    checks.set(rec.check_id, rec);
    persist();
    const unavailable_reason = g.error ?? (m.status === 'unavailable' ? `Street View answered ${m.google_status}` : undefined);
    // formatted_address and granularity are shown once, never stored.
    res.status(201).json(view(rec, { formatted_address: g.formatted_address, granularity: g.granularity, unavailable_reason }));
  });

  r.get('/address-checks', (req, res) => {
    const s = authorize(req, res, READ, 'read address checks'); if (!s) return;
    const claim = typeof req.query.claim_ref === 'string' ? req.query.claim_ref : '';
    const items = [...checks.values()].filter((c) => c.tenant_id === s.tenant_id && (!claim || c.claim_ref === claim)).sort((a, b) => b.run_at.localeCompare(a.run_at)).slice(0, 50);
    res.json({ items: items.map((c) => view(c)) });
  });

  r.get('/address-checks/:id', (req, res) => {
    const s = authorize(req, res, READ, 'read address checks'); if (!s) return;
    const c = own(s, String(req.params.id));
    if (!c) return err(res, 404, 'NOT_FOUND', 'No such address check in your organisation.');
    res.json(view(c));
  });

  // The image is fetched from Google for this one view and streamed through. Nothing is kept.
  r.get('/address-checks/:id/street-view', async (req, res) => {
    const s = authorize(req, res, READ, 'view Street View'); if (!s) return;
    const c = own(s, String(req.params.id));
    if (!c) return err(res, 404, 'NOT_FOUND', 'No such address check in your organisation.');
    if (c.imagery.status !== 'exists' || !c.imagery.pano_id) return err(res, 404, 'NO_IMAGERY', 'There is no Street View imagery for this check.');
    if (!googleKey(env)) return err(res, 503, 'GOOGLE_KEY_MISSING', 'The Google address check is not switched on for this server.');
    if (!spend('image', env)) return err(res, 429, 'MONTHLY_CEILING', 'This month\'s Street View image ceiling is reached. It resets on the 1st.');
    try {
      const g = await fetchImpl(streetViewImageUrl(c.imagery.pano_id, env), { signal: AbortSignal.timeout(15_000) });
      const type = g.headers.get('content-type') ?? '';
      if (!g.ok || !type.startsWith('image/')) return err(res, 502, 'IMAGE_UNAVAILABLE', `Google did not return the image (HTTP ${g.status}).`);
      const bytes = Buffer.from(await g.arrayBuffer());
      res.setHeader('Content-Type', type);
      res.setHeader('Cache-Control', 'no-store, private, max-age=0');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('X-ClaimTrace-Storage', 'not-stored');
      res.end(bytes);
    } catch {
      return err(res, 502, 'IMAGE_UNAVAILABLE', 'Google could not be reached for the image.');
    }
  });

  r.post('/address-checks/:id/conclusion', (req, res) => {
    const s = authorize(req, res, RUN, 'record an address conclusion'); if (!s) return;
    const c = own(s, String(req.params.id));
    if (!c) return err(res, 404, 'NOT_FOUND', 'No such address check in your organisation.');
    const decision = req.body?.decision;
    if (decision !== 'matches_schedule' && decision !== 'does_not_match' && decision !== 'cannot_tell') return err(res, 400, 'VALIDATION_ERROR', 'Choose: matches the policy schedule, does not match, or cannot tell.');
    const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 500) : '';
    if (decision === 'matches_schedule' && c.precision === 'not_resolved') return err(res, 409, 'NOT_RESOLVED', 'The address did not resolve, so there is nothing to compare with the schedule.');
    c.conclusion = { decision, note, by: s.name, by_user_id: s.user_id, at: new Date().toISOString() };
    persist();
    res.json(view(c));
  });

  return r;
}
