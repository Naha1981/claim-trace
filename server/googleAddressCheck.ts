// Address check, server-side only. Five checks on one policy address, then a person decides.
//
//   1. Address match   a geocoder (Google, free OpenStreetMap, or any outside geocoder; see
//                      addressProviders.ts) grades the match: rooftop / street / suburb only / not found.
//   2. Seen on         the same address on other claims, in this organisation only.
//   3. Address type    house, business, institution, post box, stand, street or area only.
//   4. Distance        straight-line distance from the funeral parlour on the claim.
//   5. Documents       the address on each document against the policy address.
//   Reviewed by        a named person compares the property with the policy schedule.
// The six lines are built in addressReport.ts, each with a severity (clear / check / high).
//
// Street View is off unless CLAIMTRACE_STREETVIEW_ENABLED=true and a Google key is set. When on:
// metadata (free) says whether imagery exists; the image is fetched per view, streamed with
// Cache-Control: no-store, under a hard monthly ceiling. Google Maps Platform terms forbid storing
// Maps content, so the image is NEVER stored, cached or written into the case file.
//
// Storage: a check keeps only the normalised address, the point, the precision class, the address
// type, the parlour name and point, the normalised document addresses, the flags, the pano_id and
// capture date, who ran it, and the person's decision. Never what the geocoder wrote back.
//
// The result never says "verified".

import express from 'express';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { rateLimit } from 'express-rate-limit';
import { authUserOf } from './auth';
import { canAccessObject, type Capability, type SpecRole } from './rbacMatrix';
import { readState, writeState, stateExists, quarantineState } from './stateDb';
import {
  buildAddressReport, classifyAddressType, compareAddresses, displayAddress, distanceKm, normaliseAddress, otherClaimsWithAddress, reportFlags, thresholds,
  type AddressReport, type AddressType, type DocMatch, type Point, type TypeResult,
} from './addressReport';
import { geocoderFor, outsideAddressType, outsideDocumentAddresses, outsideParlour, sourcesStatus, type Geocoder } from './addressProviders';
import { dataPath } from './dataPaths';
import { decideProperty, propertySettings, type PersonDecision } from './propertyCheck';
import { buildingSourcesStatus, lookForBuildings } from './buildingSources';
import { approvedOrigins, browserPlan, propertyAgentFor, type PropertyAgent } from './propertyAgent';
import { propertyFromSaved, summaryOf, type PropertyRecord } from './propertyRecord';
import { personKey } from './userRateLimit';

export type Precision = 'rooftop' | 'street_range' | 'suburb_only' | 'not_resolved';
export type ImageryStatus = 'exists' | 'none' | 'address_not_resolved' | 'unavailable' | 'off';
export type Conclusion = 'matches_schedule' | 'does_not_match' | 'cannot_tell';

export interface ParlourOnCheck { name: string; point: Point | null; precision: Precision | null; source: 'your_list' | 'typed_address' | 'outside_registry' | 'location_unknown' }
export interface DocumentOnCheck { document: string; address_normalised: string; match: DocMatch }
export interface AddressCheckRecord {
  check_id: string;
  tenant_id: string;
  claim_ref: string;
  address_normalised: string;     // the policy address, normalised (lower case, abbreviations spelled out)
  precision: Precision;           // from the geocoder
  point: { lat: number; lng: number } | null;
  imagery: { status: ImageryStatus; pano_id: string | null; capture_date: string | null };
  address_type: { type: AddressType; basis: string };
  parlour: ParlourOnCheck | null;
  documents: DocumentOnCheck[];
  flags: string[];                // e.g. "address_match:high"; no addresses or names
  run_by: string;
  run_at: string;
  conclusion: null | { decision: Conclusion; note: string; by: string; by_user_id: string; at: string };
  /** The property agent's look: building or open land, its screenshots' SHA-256, and the person's look. */
  property: PropertyRecord | null;
}

// Exactly the fields a stored record may carry. A test holds the persisted file to this list.
export const STORED_FIELDS = ['check_id', 'tenant_id', 'claim_ref', 'address_normalised', 'precision', 'point', 'imagery', 'address_type', 'parlour', 'documents', 'flags', 'run_by', 'run_at', 'property', 'conclusion'] as const;

export interface ParlourRecord { parlour_id: string; tenant_id: string; name: string; address_normalised: string; point: Point | null; precision: Precision; added_by: string; added_at: string }
export const PARLOUR_FIELDS = ['parlour_id', 'tenant_id', 'name', 'address_normalised', 'point', 'precision', 'added_by', 'added_at'] as const;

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

export interface GeocodeOutcome { precision: Precision; granularity: string | null; point: { lat: number; lng: number } | null; place_id: string | null; formatted_address: string | null; types?: string[]; error?: string }
export interface MetadataOutcome { status: ImageryStatus; google_status: string; pano_id: string | null; capture_date: string | null }

export async function geocodeAddress(address: string, env: NodeJS.ProcessEnv, fetchImpl: typeof fetch = fetch): Promise<GeocodeOutcome> {
  const key = googleKey(env);
  const url = `${base(env.CLAIMTRACE_GOOGLE_GEOCODE_URL, GEOCODE_BASE)}/v4/geocode/address/${encodeURIComponent(address)}`;
  try {
    // The key travels in a header, not the URL, so it never lands in a proxy or access log.
    const r = await fetchImpl(url, { headers: { 'X-Goog-Api-Key': key, accept: 'application/json' }, signal: AbortSignal.timeout(10_000) });
    if (r.status === 404) return { precision: 'not_resolved', granularity: null, point: null, place_id: null, formatted_address: null };
    if (!r.ok) return { precision: 'not_resolved', granularity: null, point: null, place_id: null, formatted_address: null, error: `Google geocoding answered HTTP ${r.status}` };
    const j = await r.json() as { results?: Array<{ placeId?: string; formattedAddress?: string; granularity?: string; types?: unknown; location?: { latitude?: number; longitude?: number } }> };
    const first = j.results?.[0];
    const lat = first?.location?.latitude; const lng = first?.location?.longitude;
    if (!first || typeof lat !== 'number' || typeof lng !== 'number') return { precision: 'not_resolved', granularity: null, point: null, place_id: null, formatted_address: null };
    const types = Array.isArray(first.types) ? first.types.filter((t): t is string => typeof t === 'string' && /^[a-z0-9_]{2,40}$/.test(t)).slice(0, 20) : [];
    return { precision: precisionOf(first.granularity), granularity: first.granularity ?? null, point: { lat, lng }, place_id: first.placeId ?? null, formatted_address: first.formattedAddress ?? null, types };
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
        : r.imagery.status === 'off'
          ? 'Street View is switched off on this server, so no imagery check was made.'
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
const parlours = new Map<string, ParlourRecord>();
const usage = { month: '', geocode: 0, image: 0 };
let persistFile: string | null = null;

function snapshot() {
  return JSON.stringify({ version: 1, checks: [...checks.values()].map(pickStored), parlours: [...parlours.values()].map(pickParlour), usage });
}
function pick<T>(r: T, fields: readonly string[]): T {
  const out = {} as Record<string, unknown>;
  for (const k of fields) out[k] = (r as Record<string, unknown>)[k];
  return out as T;
}
function pickStored(r: AddressCheckRecord): AddressCheckRecord { return pick(r, STORED_FIELDS); }
function pickParlour(r: ParlourRecord): ParlourRecord { return pick(r, PARLOUR_FIELDS); }
const PRECISION_SET: Precision[] = ['rooftop', 'street_range', 'suburb_only', 'not_resolved'];
const ADDRESS_TYPES: AddressType[] = ['residential', 'business', 'institution', 'postal', 'stand_or_farm', 'street_only', 'area_only', 'unknown'];
const DOC_MATCHES: DocMatch[] = ['same', 'same_street', 'same_area', 'different'];
const PARLOUR_SOURCES: ParlourOnCheck['source'][] = ['your_list', 'typed_address', 'outside_registry', 'location_unknown'];
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
const pointOf = (v: unknown): Point | null => {
  const p = v as { lat?: unknown; lng?: unknown } | null;
  return p && typeof p.lat === 'number' && typeof p.lng === 'number' && Number.isFinite(p.lat) && Number.isFinite(p.lng) ? { lat: p.lat, lng: p.lng } : null;
};
/** Rebuilds a saved check field by field. Checks saved before this version kept the typed address;
 * it is normalised on load, and the typed form is not written back. */
function fromSaved(raw: Record<string, unknown>): AddressCheckRecord | null {
  if (typeof raw.check_id !== 'string' || typeof raw.tenant_id !== 'string') return null;
  const address_normalised = normaliseAddress(str(raw.address_normalised, 300) || str(raw.address_input, 300));
  const precision = PRECISION_SET.includes(raw.precision as Precision) ? raw.precision as Precision : 'not_resolved';
  const point = pointOf(raw.point);
  const im = (raw.imagery ?? {}) as Record<string, unknown>;
  const imagery = { status: (['exists', 'none', 'address_not_resolved', 'unavailable', 'off'].includes(im.status as string) ? im.status : 'unavailable') as ImageryStatus, pano_id: str(im.pano_id, 200) || null, capture_date: str(im.capture_date, 20) || null };
  const at = (raw.address_type ?? {}) as Record<string, unknown>;
  const address_type = ADDRESS_TYPES.includes(at.type as AddressType) ? { type: at.type as AddressType, basis: str(at.basis, 240) } : classifyAddressType(address_normalised);
  const pr = raw.parlour as Record<string, unknown> | null | undefined;
  const parlour: ParlourOnCheck | null = pr && typeof pr.name === 'string' ? { name: str(pr.name, 120), point: pointOf(pr.point), precision: PRECISION_SET.includes(pr.precision as Precision) ? pr.precision as Precision : null, source: PARLOUR_SOURCES.includes(pr.source as ParlourOnCheck['source']) ? pr.source as ParlourOnCheck['source'] : 'location_unknown' } : null;
  const documents = Array.isArray(raw.documents) ? (raw.documents as Array<Record<string, unknown>>).slice(0, 10).map((d) => ({ document: str(d.document, 60), address_normalised: str(d.address_normalised, 300), match: (DOC_MATCHES.includes(d.match as DocMatch) ? d.match : 'different') as DocMatch })).filter((d) => d.document) : [];
  const flags = Array.isArray(raw.flags) ? (raw.flags as unknown[]).filter((f): f is string => typeof f === 'string' && /^[a-z_]+:(check|high)$/.test(f)).slice(0, 10) : [];
  const c = raw.conclusion as Record<string, unknown> | null | undefined;
  const conclusion = c && ['matches_schedule', 'does_not_match', 'cannot_tell'].includes(c.decision as string) ? { decision: c.decision as Conclusion, note: str(c.note, 500), by: str(c.by, 200), by_user_id: str(c.by_user_id, 100), at: str(c.at, 40) } : null;
  return { check_id: raw.check_id, tenant_id: raw.tenant_id, claim_ref: str(raw.claim_ref, 64), address_normalised, precision, point, imagery, address_type, parlour, documents, flags, run_by: str(raw.run_by, 200), run_at: str(raw.run_at, 40), conclusion, property: propertyFromSaved(raw.property) };
}
function persist() { if (persistFile) writeState(persistFile, snapshot()); }
export function initAddressCheckPersistence(file: string) {
  persistFile = file;
  if (!stateExists(file)) return;
  try {
    const s = JSON.parse(readState(file) ?? '') as { version: number; checks: Array<Record<string, unknown>>; parlours?: Array<Record<string, unknown>>; usage?: typeof usage };
    if (s.version !== 1 || !Array.isArray(s.checks)) throw new Error('bad snapshot');
    checks.clear(); parlours.clear();
    for (const raw of s.checks) { const c = fromSaved(raw); if (c) checks.set(c.check_id, c); }
    for (const p of Array.isArray(s.parlours) ? s.parlours : []) {
      if (typeof p.parlour_id !== 'string' || typeof p.tenant_id !== 'string' || typeof p.name !== 'string') continue;
      parlours.set(p.parlour_id, { parlour_id: p.parlour_id, tenant_id: p.tenant_id, name: str(p.name, 120), address_normalised: str(p.address_normalised, 300), point: pointOf(p.point), precision: PRECISION_SET.includes(p.precision as Precision) ? p.precision as Precision : 'not_resolved', added_by: str(p.added_by, 200), added_at: str(p.added_at, 40) });
    }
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
export function resetAddressChecks() { checks.clear(); parlours.clear(); usage.month = ''; usage.geocode = 0; usage.image = 0; persistFile = null; }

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
export const streetViewEnabled = (env: NodeJS.ProcessEnv) => env.CLAIMTRACE_STREETVIEW_ENABLED === 'true' && Boolean(googleKey(env));

// ---- the report ----
/** Other claims in the SAME organisation with this address. Never looks across organisations. */
function seenOn(c: AddressCheckRecord, env: NodeJS.ProcessEnv): string[] {
  const sameOrg = [...checks.values()].filter((x) => x.tenant_id === c.tenant_id);
  return otherClaimsWithAddress(c, sameOrg, thresholds(env).reuseMetres);
}
export function reportFor(c: AddressCheckRecord, env: NodeJS.ProcessEnv = process.env): AddressReport & { seen_on: string[] } {
  const seen_on = seenOn(c, env);
  const report = buildAddressReport({
    precision: c.precision, address_type: c.address_type, seen_on, point: c.point,
    parlour: c.parlour ? { name: c.parlour.name, point: c.parlour.point, precision: c.parlour.precision } : null,
    documents: c.documents.map((d) => ({ document: d.document, match: d.match })),
    conclusion: c.conclusion, property: summaryOf(c.property), env,
  });
  return { ...report, seen_on };
}
function refreshFlags(c: AddressCheckRecord, env: NodeJS.ProcessEnv) { c.flags = reportFlags(reportFor(c, env)); }

/** Every address report for one claim in one organisation, newest first. Used by the evidence pack. */
export function addressReportsForClaim(tenantId: string, claimRef: string, env: NodeJS.ProcessEnv = process.env) {
  return [...checks.values()]
    .filter((c) => c.tenant_id === tenantId && c.claim_ref === claimRef)
    .sort((a, b) => b.run_at.localeCompare(a.run_at))
    .map((c) => ({ check_id: c.check_id, address: displayAddress(c.address_normalised), run_by: c.run_by, run_at: c.run_at, report: reportFor(c, env) }));
}

// ---- routes ----
interface Subject { role: SpecRole; tenant_id: string; user_id: string; name: string }
const KNOWN_ROLES: SpecRole[] = ['policyholder', 'beneficiary', 'agent', 'assessor', 'claims_manager', 'investigator', 'senior_investigator', 'head_of_recoveries', 'finance', 'compliance', 'legal', 'executive', 'insurer_admin', 'nahalabs_support'];
// Running a check and recording the conclusion are claims-staff work; reading is wider.
const RUN: Capability[] = ['raise_indicator'];
const READ: Capability[] = ['view_claim_indicators', 'view_evidence', 'view_audit_log'];
// The parlour list is setup: claims staff or whoever manages the organisation's integrations.
const PARLOUR_EDIT: Capability[] = ['raise_indicator', 'manage_integrations'];

export function addressCheckRoutes(env: NodeJS.ProcessEnv = process.env, fetchImpl: typeof fetch = fetch, opts: { sleep?: (ms: number) => Promise<void>; agent?: PropertyAgent; screensRoot?: string } = {}): express.Router {
  const r = express.Router();
  r.use('/address-checks', rateLimit({ windowMs: 60_000, limit: 60, standardHeaders: 'draft-8', legacyHeaders: false, keyGenerator: personKey, message: { error: { code: 'RATE_LIMITED', message: 'Too many address checks. Wait a minute and try again.' } } }));
  const geocoder: Geocoder = geocoderFor(env, fetchImpl, (a) => geocodeAddress(a, env, fetchImpl), opts.sleep);
  const agent: PropertyAgent = opts.agent ?? propertyAgentFor(env);
  // A property look drives a real browser: a few a minute per server is plenty.
  r.use('/address-checks/:id/look', rateLimit({ windowMs: 60_000, limit: 6, standardHeaders: 'draft-8', legacyHeaders: false, keyGenerator: personKey, message: { error: { code: 'RATE_LIMITED', message: 'Too many property looks. Wait a minute and try again.' } } }));
  /** Each organisation's screenshots sit in their own folder; ids are checked before they reach a path. */
  const screensDir = (tenant: string, checkId: string) => path.join(opts.screensRoot ?? dataPath('property-checks'), tenant.replace(/[^A-Za-z0-9_-]/g, '_'), checkId.replace(/[^A-Za-z0-9_-]/g, '_'));

  const err = (res: express.Response, status: number, code: string, message: string) => res.status(status).json({ error: { code, message } });
  // Signed-in accounts only, whatever the host's login setting: a check spends the insurer's own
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
  const withScreens = (c: AddressCheckRecord) => (c.property ? { ...c.property, agent: { ...c.property.agent, steps: c.property.agent.steps.map((st) => ({ ...st, screen_url: st.shot ? `/api/v1/address-checks/${c.check_id}/screens/${st.n}` : null })) } } : null);
  const view = (c: AddressCheckRecord, extra: Record<string, unknown> = {}) => ({ ...c, property: withScreens(c), address: displayAddress(c.address_normalised), verdict: verdictLines(c, extra.unavailable_reason as string | undefined), report: reportFor(c, env), ...extra });

  /** The property look: building sources plus the browser agent, then the rules decide. The person confirms later. */
  async function runLook(s: Subject, c: AddressCheckRecord, address: string): Promise<void> {
    const { radiusM } = propertySettings(env);
    const found = c.point ? await lookForBuildings(c.point, radiusM, env, fetchImpl) : { sources: [], landuse: [], kinds: [] };
    const decision = decideProperty({ precision: c.precision, point: c.point, sources: found.sources, landuse: found.landuse, env });
    // The ring shows every building the sources returned near the spot, not only those inside it.
    const point = c.point;
    const marks = point ? found.sources.filter((x) => x.ran).flatMap((x) => x.buildings.filter((b) => distanceKm(point, b) * 1000 <= radiusM + 80).map((b) => ({ lat: b.lat, lng: b.lng, source: x.id }))) : [];
    const dir = screensDir(c.tenant_id, c.check_id);
    fs.rmSync(dir, { recursive: true, force: true });
    const run = c.point
      ? await agent({ address, point: c.point, radiusM, marks, dir })
      : { browser: 'off' as const, browser_note: 'The address has no exact spot, so the agent did not open the map.', steps: [], osm_search: null, blocked_hosts: [] };
    c.property = {
      outcome: decision.outcome, sentence: decision.sentence, radius_m: decision.radius_m, nearest_m: decision.nearest_m, nearby: decision.nearby,
      sources: found.sources.map((x) => ({ id: x.id, label: x.label, coverage: x.coverage, ran: x.ran, gap: x.gap ?? null, found: x.ran && c.point ? decision.nearby.filter((b) => b.source === x.id).length : 0 })),
      landuse: found.landuse.slice(0, 20), kinds: found.kinds.slice(0, 20), agent: run, run_by: s.name, run_at: new Date().toISOString(), person: null,
    };
    refreshFlags(c, env);
    persist();
  }
  /** One billable geocode, counted against the monthly ceiling. Null when the ceiling is reached. */
  async function geocode(address: string) {
    if (geocoder.billable && !spend('geocode', env)) return null;
    return geocoder.geocode(address);
  }
  function documentsFrom(input: unknown, policyNorm: string): DocumentOnCheck[] | string {
    if (input === undefined || input === null) return [];
    if (!Array.isArray(input) || input.length > 10) return 'Add up to 10 document addresses.';
    const out: DocumentOnCheck[] = [];
    for (const d of input as Array<Record<string, unknown>>) {
      const document = typeof d?.document === 'string' ? d.document.replace(/[\u0000-\u001f<>]/g, ' ').trim().slice(0, 60) : '';
      const address = typeof d?.address === 'string' ? d.address.trim() : '';
      if (!document && !address) continue;
      if (!document || address.length < 5 || address.length > 300) return 'Each document needs its name and the address it shows (5 to 300 characters).';
      const address_normalised = normaliseAddress(address);
      out.push({ document, address_normalised, match: compareAddresses(policyNorm, address_normalised) });
    }
    return out;
  }
  const tenantParlours = (tenant: string) => [...parlours.values()].filter((p) => p.tenant_id === tenant).sort((a, b) => a.name.localeCompare(b.name));
  async function parlourFor(s: Subject, input: unknown): Promise<ParlourOnCheck | null | { error: string; status: number; code: string }> {
    if (input === undefined || input === null || input === '') return null;
    const p = input as { parlour_id?: unknown; name?: unknown; address?: unknown };
    if (typeof p.parlour_id === 'string' && p.parlour_id) {
      const hit = parlours.get(p.parlour_id);
      if (!hit || hit.tenant_id !== s.tenant_id) return { status: 404, code: 'NOT_FOUND', error: 'That parlour is not on your organisation\'s list.' };
      return { name: hit.name, point: hit.point, precision: hit.precision, source: 'your_list' };
    }
    const name = typeof p.name === 'string' ? p.name.replace(/[\u0000-\u001f<>]/g, ' ').trim().slice(0, 120) : '';
    if (!name) return null;
    const listed = tenantParlours(s.tenant_id).find((x) => normaliseAddress(x.name) === normaliseAddress(name));
    if (listed) return { name: listed.name, point: listed.point, precision: listed.precision, source: 'your_list' };
    const address = typeof p.address === 'string' ? p.address.trim() : '';
    if (address.length >= 5 && address.length <= 300) {
      const g = await geocode(address);
      if (!g) return { status: 429, code: 'MONTHLY_CEILING', error: 'This month\'s address-check ceiling is reached. It resets on the 1st.' };
      if (g.point) return { name, point: g.point, precision: g.precision, source: 'typed_address' };
    }
    const outside = await outsideParlour(env, fetchImpl, name);
    if (outside) return { name: outside.name, point: outside.point, precision: 'rooftop', source: 'outside_registry' };
    return { name, point: null, precision: null, source: 'location_unknown' };
  }

  r.get('/address-checks/status', (req, res) => {
    res.json({
      configured: geocoder.configured, signed_in: Boolean(authUserOf(req)),
      provider: geocoder.id === 'google' ? 'Google Maps Platform (Geocoding v4, Street View metadata, Street View Static)' : geocoder.label,
      sources: sourcesStatus(env, geocoder),
      thresholds: thresholds(env),
      property: (() => {
        const plan = browserPlan(env);
        return {
          browser: plan.kind === 'path' || plan.kind === 'ws' ? 'ready' : plan.kind === 'off' ? 'off' : 'not_installed',
          browser_note: plan.kind === 'none' ? plan.reason : plan.kind === 'off' ? 'Switched off (CLAIMTRACE_PROPERTY_AGENT=off).' : plan.kind === 'ws' ? 'A remote browser (CLAIMTRACE_BROWSER_WS).' : 'A browser on this server.',
          approved_sites: approvedOrigins(env).map((o) => new URL(o).host),
          sources: buildingSourcesStatus(env),
          radius_m: propertySettings(env).radiusM,
        };
      })(),
      storage: 'Only the normalised address, the point, the precision class, the address type, the parlour name and point, the normalised document addresses, the flags, the Street View pano_id and capture date, and the person\'s conclusion are stored. Images are never stored.',
    });
  });

  // ---- the organisation's parlour list ----
  r.get('/address-checks/parlours', (req, res) => {
    const s = authorize(req, res, [...READ, ...PARLOUR_EDIT], 'read the parlour list'); if (!s) return;
    res.json({ items: tenantParlours(s.tenant_id).map((p) => ({ ...p, address: displayAddress(p.address_normalised) })) });
  });
  r.post('/address-checks/parlours', async (req, res) => {
    const s = authorize(req, res, PARLOUR_EDIT, 'change the parlour list'); if (!s) return;
    const name = typeof req.body?.name === 'string' ? req.body.name.replace(/[\u0000-\u001f<>]/g, ' ').trim().slice(0, 120) : '';
    const address = typeof req.body?.address === 'string' ? req.body.address.trim() : '';
    if (name.length < 2) return err(res, 400, 'VALIDATION_ERROR', 'Enter the parlour\'s name.');
    if (tenantParlours(s.tenant_id).length >= 500) return err(res, 409, 'LIST_FULL', 'Your parlour list holds 500 entries. Remove one first.');
    if (tenantParlours(s.tenant_id).some((p) => normaliseAddress(p.name) === normaliseAddress(name))) return err(res, 409, 'ALREADY_LISTED', 'A parlour with that name is already on your list.');
    let point: Point | null = null; let precision: Precision = 'not_resolved';
    const lat = Number(req.body?.lat); const lng = Number(req.body?.lng);
    if (req.body?.lat !== undefined && req.body?.lng !== undefined && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) { point = { lat, lng }; precision = 'rooftop'; }
    else {
      if (address.length < 5 || address.length > 300) return err(res, 400, 'VALIDATION_ERROR', 'Enter the parlour\'s street address (5 to 300 characters), or its map point.');
      if (!geocoder.configured) return err(res, 503, geocoder.id === 'google' ? 'GOOGLE_KEY_MISSING' : 'GEOCODER_MISSING', geocoder.missing);
      const g = await geocode(address);
      if (!g) return err(res, 429, 'MONTHLY_CEILING', 'This month\'s address-check ceiling is reached. It resets on the 1st.');
      point = g.point; precision = g.precision;
      if (!point) return err(res, 422, 'NOT_RESOLVED', 'That parlour address could not be found. Check the spelling, or enter its map point.');
    }
    const rec: ParlourRecord = { parlour_id: `plr_${randomUUID().replace(/-/g, '').slice(0, 16)}`, tenant_id: s.tenant_id, name, address_normalised: normaliseAddress(address), point, precision, added_by: s.name, added_at: new Date().toISOString() };
    parlours.set(rec.parlour_id, rec);
    persist();
    res.status(201).json({ ...rec, address: displayAddress(rec.address_normalised) });
  });
  r.delete('/address-checks/parlours/:id', (req, res) => {
    const s = authorize(req, res, PARLOUR_EDIT, 'change the parlour list'); if (!s) return;
    const p = parlours.get(String(req.params.id));
    if (!p || p.tenant_id !== s.tenant_id) return err(res, 404, 'NOT_FOUND', 'No such parlour on your organisation\'s list.');
    parlours.delete(p.parlour_id);
    persist();
    res.json({ ok: true });
  });

  r.post('/address-checks', async (req, res) => {
    const s = authorize(req, res, RUN, 'run an address check'); if (!s) return;
    if (!geocoder.configured) return err(res, 503, geocoder.id === 'google' ? 'GOOGLE_KEY_MISSING' : 'GEOCODER_MISSING', geocoder.missing);
    const address = typeof req.body?.address === 'string' ? req.body.address.trim() : '';
    const claim_ref = typeof req.body?.claim_ref === 'string' ? req.body.claim_ref.replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 64) : '';
    if (address.length < 5 || address.length > 300) return err(res, 400, 'VALIDATION_ERROR', 'Enter the policy address (5 to 300 characters).');
    const address_normalised = normaliseAddress(address);
    let documents = documentsFrom(req.body?.documents, address_normalised);
    if (typeof documents === 'string') return err(res, 400, 'VALIDATION_ERROR', documents);
    const g = await geocode(address);
    if (!g) return err(res, 429, 'MONTHLY_CEILING', 'This month\'s address-check ceiling is reached. It resets on the 1st.');
    const parlour = await parlourFor(s, req.body?.parlour);
    if (parlour && 'error' in parlour) return err(res, parlour.status, parlour.code, parlour.error);
    if (!documents.length && claim_ref) documents = documentsFrom(await outsideDocumentAddresses(env, fetchImpl, claim_ref), address_normalised) as DocumentOnCheck[];
    // Street View only when switched on. Metadata is free; it only runs when the address resolved to a point.
    const m: MetadataOutcome = !streetViewEnabled(env)
      ? { status: 'off', google_status: 'OFF', pano_id: null, capture_date: null }
      : g.point ? await streetViewMetadata(g.point, env, fetchImpl) : { status: 'address_not_resolved', google_status: 'SKIPPED', pano_id: null, capture_date: null };
    // Address type: the outside source when one is plugged in, the built-in rules otherwise or when it fails.
    const outside = await outsideAddressType(env, fetchImpl, { address_normalised, point: g.point });
    const builtIn = classifyAddressType(address_normalised, g.types);
    const address_type: TypeResult = outside && 'type' in outside ? outside : outside ? { ...builtIn, basis: `${builtIn.basis} (the outside address-type source ${outside.error}, so the built-in rules were used)` } : builtIn;
    const rec: AddressCheckRecord = {
      check_id: `adc_${randomUUID().replace(/-/g, '').slice(0, 16)}`, tenant_id: s.tenant_id, claim_ref, address_normalised,
      precision: g.precision, point: g.point, imagery: { status: m.status, pano_id: m.pano_id, capture_date: m.capture_date },
      address_type, parlour, documents, flags: [],
      run_by: s.name, run_at: new Date().toISOString(), conclusion: null, property: null,
    };
    checks.set(rec.check_id, rec);
    refreshFlags(rec, env);
    persist();
    // From the AI room: the person approved "go and look" before this request was sent.
    if (req.body?.look === true) await runLook(s, rec, address);
    const unavailable_reason = g.error ?? (m.status === 'unavailable' ? `Street View answered ${m.google_status}` : undefined);
    // What was typed and what the geocoder wrote back are shown once, never stored.
    res.status(201).json(view(rec, { address_input: address, formatted_address: g.formatted_address, unavailable_reason, distance_km: rec.parlour?.point && rec.point ? Math.round(distanceKm(rec.point, rec.parlour.point) * 10) / 10 : null }));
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

  // Documents can be added after the check, as they arrive. The list replaces the earlier one.
  r.post('/address-checks/:id/documents', (req, res) => {
    const s = authorize(req, res, RUN, 'add document addresses'); if (!s) return;
    const c = own(s, String(req.params.id));
    if (!c) return err(res, 404, 'NOT_FOUND', 'No such address check in your organisation.');
    const documents = documentsFrom(req.body?.documents, c.address_normalised);
    if (typeof documents === 'string') return err(res, 400, 'VALIDATION_ERROR', documents);
    c.documents = documents;
    refreshFlags(c, env);
    persist();
    res.json(view(c));
  });

  // The image is fetched from Google for this one view and streamed through. Nothing is kept.
  r.get('/address-checks/:id/street-view', async (req, res) => {
    const s = authorize(req, res, READ, 'view Street View'); if (!s) return;
    const c = own(s, String(req.params.id));
    if (!c) return err(res, 404, 'NOT_FOUND', 'No such address check in your organisation.');
    if (c.imagery.status !== 'exists' || !c.imagery.pano_id) return err(res, 404, 'NO_IMAGERY', 'There is no Street View imagery for this check.');
    if (!streetViewEnabled(env)) return err(res, 503, 'STREETVIEW_OFF', 'Street View is switched off on this server.');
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

  // Send the property agent to look: is there a building at the address, or open land?
  r.post('/address-checks/:id/look', async (req, res) => {
    const s = authorize(req, res, RUN, 'send the property agent'); if (!s) return;
    const c = own(s, String(req.params.id));
    if (!c) return err(res, 404, 'NOT_FOUND', 'No such address check in your organisation.');
    // The agent searches the address as typed now; it is used for this run and not stored.
    const typed = typeof req.body?.address === 'string' ? req.body.address.trim() : '';
    const address = typed.length >= 5 && typed.length <= 300 ? typed : displayAddress(c.address_normalised);
    await runLook(s, c, address);
    res.json(view(c));
  });

  // A screenshot the agent took, for people in the same organisation only.
  r.get('/address-checks/:id/screens/:n', (req, res) => {
    const s = authorize(req, res, READ, 'view the agent\'s screenshots'); if (!s) return;
    const c = own(s, String(req.params.id));
    if (!c) return err(res, 404, 'NOT_FOUND', 'No such address check in your organisation.');
    const n = Number(req.params.n);
    const st = Number.isInteger(n) ? c.property?.agent.steps.find((x) => x.n === n) : undefined;
    if (!st?.shot) return err(res, 404, 'NO_SCREENSHOT', 'There is no screenshot for that step.');
    const file = path.join(screensDir(c.tenant_id, c.check_id), st.shot.file);
    let bytes: Buffer;
    try { bytes = fs.readFileSync(file); } catch { return err(res, 404, 'NO_SCREENSHOT', 'That screenshot is no longer on this server.'); }
    // Served only when the bytes still match the SHA-256 recorded when the agent took it.
    if (createHash('sha256').update(bytes).digest('hex') !== st.shot.sha256) return err(res, 409, 'SCREENSHOT_CHANGED', 'That screenshot no longer matches the fingerprint recorded when it was taken.');
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-ClaimTrace-SHA256', st.shot.sha256);
    res.end(bytes);
  });

  // The person's look at the screenshots: building there, open land, or cannot tell.
  r.post('/address-checks/:id/look/person', (req, res) => {
    const s = authorize(req, res, RUN, 'record what you saw'); if (!s) return;
    const c = own(s, String(req.params.id));
    if (!c) return err(res, 404, 'NOT_FOUND', 'No such address check in your organisation.');
    if (!c.property) return err(res, 409, 'NOT_LOOKED', 'Send the property agent first, then record what you saw.');
    const decision = req.body?.decision as PersonDecision;
    if (decision !== 'building_there' && decision !== 'open_land' && decision !== 'cannot_tell') return err(res, 400, 'VALIDATION_ERROR', 'Choose: building there, open land, or cannot tell.');
    const note = typeof req.body?.note === 'string' ? req.body.note.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 500) : '';
    c.property.person = { decision, note, by: s.name, by_user_id: s.user_id, at: new Date().toISOString() };
    refreshFlags(c, env);
    persist();
    res.json(view(c));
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
    refreshFlags(c, env);
    persist();
    res.json(view(c));
  });

  return r;
}
