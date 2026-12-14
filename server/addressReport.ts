// The address report: six checks on one policy address, written as seven plain lines.
//
//   Address match          how precisely the address was found (never "verified")
//   Seen on                the same address on other claims, in this organisation only
//   Address type           house, business, institution, post box, stand/farm, street or area only
//   Building on the spot   is there a building at the point, or open land (the property agent, propertyCheck.ts)
//   Distance from parlour  straight-line distance to the funeral parlour on the claim
//   Documents              the address on each document against the policy address
//   Reviewed by            the person who compared the property with the policy schedule
//
// Each line has a severity (clear / check / high) and one sentence. A line is a lead for a person,
// never a finding. Pure functions only: no network, no storage. Thresholds are illustrative, not
// calibrated, and can be set per server (CLAIMTRACE_PARLOUR_CHECK_KM, CLAIMTRACE_PARLOUR_HIGH_KM,
// CLAIMTRACE_ADDRESS_REUSE_METRES).

export type Precision = 'rooftop' | 'street_range' | 'suburb_only' | 'not_resolved';
export type Severity = 'clear' | 'check' | 'high';
export type AddressType = 'residential' | 'business' | 'institution' | 'postal' | 'stand_or_farm' | 'street_only' | 'area_only' | 'unknown';
export type DocMatch = 'same' | 'same_street' | 'same_area' | 'different';
export type ReportKey = 'address_match' | 'seen_on' | 'address_type' | 'property' | 'parlour_distance' | 'documents' | 'reviewed_by';
export interface Point { lat: number; lng: number }
export interface ReportLine { key: ReportKey; label: string; severity: Severity; sentence: string }
export interface AddressReport { overall: Severity; lines: ReportLine[] }


import { propertyLine, type PropertySummary } from './propertyCheck';

// ---------------- normalising ----------------

const ABBREVIATIONS: Record<string, string> = {
  st: 'street', str: 'street', straat: 'street', rd: 'road', weg: 'road', ave: 'avenue', av: 'avenue', avenu: 'avenue',
  dr: 'drive', drv: 'drive', cres: 'crescent', cr: 'crescent', ln: 'lane', cl: 'close', ct: 'court', crt: 'court',
  pl: 'place', blvd: 'boulevard', hwy: 'highway', sq: 'square', tce: 'terrace', ext: 'extension', extn: 'extension',
  mt: 'mount', nth: 'north', sth: 'south', jhb: 'johannesburg', pta: 'pretoria', cpt: 'cape town', dbn: 'durban',
};
const STREET_WORDS = new Set(['street', 'road', 'avenue', 'drive', 'crescent', 'lane', 'close', 'court', 'place', 'boulevard', 'highway', 'square', 'terrace', 'way', 'circle', 'loop', 'walk', 'link', 'row', 'mews', 'view', 'rylaan', 'laan']);
const COUNTRY_TAIL = /(?:\s|^)(?:south africa|republic of south africa|rsa|za)$/;
const GENERIC_AREA = new Set(['extension', 'ext', 'township', 'section', 'zone', 'phase', 'village', 'location', 'unit', 'flat', 'block', 'the', 'of', 'and', 'gauteng', 'kwazulu', 'natal', 'kwazulu-natal', 'limpopo', 'mpumalanga', 'north', 'west', 'east', 'south', 'northern', 'eastern', 'western', 'cape', 'free', 'state', 'province']);

/** Lower case, plain spaces, common South African abbreviations spelled out, country name dropped. */
export function normaliseAddress(raw: string): string {
  let s = String(raw ?? '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
  s = s.replace(/p\.?\s?o\.?\s?box/g, 'po box').replace(/[.,;:#()"'`]/g, ' ').replace(/\s*\/\s*/g, '/').replace(/\s+/g, ' ').trim();
  s = s.replace(COUNTRY_TAIL, '').trim();
  s = s.split(' ').map((w) => ABBREVIATIONS[w] ?? w).join(' ');
  s = s.replace(/\bno (\d)/g, '$1').replace(/\bnumber (\d)/g, '$1');
  return s.slice(0, 300);
}

/** "8115 vilakazi street orlando west soweto 1804" -> "8115 Vilakazi Street Orlando West Soweto 1804". */
export function displayAddress(normalised: string): string {
  return normalised.split(' ').map((w) => (/^[a-z]/.test(w) && !['po', 'erf'].includes(w) ? w[0].toUpperCase() + w.slice(1) : w.toUpperCase() === 'PO' ? 'PO' : w)).join(' ');
}

export interface ParsedAddress { number: string | null; street: string | null; area: string[]; postcode: string | null }

/** Splits a normalised address into house number, street and area words. Best effort, never invents. */
export function parseAddress(normalised: string): ParsedAddress {
  const words = normalised.split(' ').filter(Boolean);
  let postcode: string | null = null;
  if (words.length && /^\d{4}$/.test(words[words.length - 1])) postcode = words.pop()!;
  // Skip unit and flat prefixes: "unit 4 12 main road" -> number 12.
  let i = 0;
  while (i < words.length && /^(unit|flat|apartment|apt|room|door)$/.test(words[i])) i += 2;
  let number: string | null = null;
  if (i < words.length && /^\d+[a-z]?(?:\/\d+)?$/.test(words[i])) { number = words[i]; i += 1; }
  let street: string | null = null;
  const end = words.findIndex((w, k) => k >= i && STREET_WORDS.has(w));
  if (end >= i) { street = words.slice(i, end + 1).join(' '); i = end + 1; }
  const area = words.slice(i).filter((w) => !GENERIC_AREA.has(w) && !/^\d+$/.test(w));
  return { number, street, area, postcode };
}

/** How the address on a document compares with the policy address. */
export function compareAddresses(policyNorm: string, docNorm: string): DocMatch {
  if (!policyNorm || !docNorm) return 'different';
  if (policyNorm === docNorm) return 'same';
  const a = parseAddress(policyNorm); const b = parseAddress(docNorm);
  const areaOverlap = a.area.some((w) => b.area.includes(w)) || (!!a.postcode && a.postcode === b.postcode);
  const noArea = a.area.length === 0 || b.area.length === 0;
  if (a.street && b.street && a.street === b.street) {
    if (a.number && b.number && a.number === b.number && (areaOverlap || noArea)) return 'same';
    if (areaOverlap || noArea) return 'same_street';
  }
  return areaOverlap ? 'same_area' : 'different';
}

// ---------------- address type ----------------

const POSTAL = /\b(po box|box \d+|private bag|postnet suite|post net suite|pobox|postbus)\b/;
const INSTITUTION: Array<[RegExp, string]> = [
  [/\b(funeral|parlour|parlor|undertaker|mortuary)\b/, 'a funeral parlour or mortuary'],
  [/\b(cemetery|crematorium|graveyard)\b/, 'a cemetery'],
  [/\b(hospital|clinic|frail care|hospice)\b/, 'a hospital or clinic'],
  [/\b(police station|saps)\b/, 'a police station'],
  [/\b(home affairs|municipality|municipal offices|civic centre|magistrate)\b/, 'a government office'],
  [/\b(church|mosque|temple|synagogue)\b/, 'a place of worship'],
  [/\b(prison|correctional)\b/, 'a correctional facility'],
  [/\b(school|college|university)\b/, 'a school or college'],
];
const INSTITUTION_TYPES: Record<string, string> = {
  funeral_home: 'a funeral parlour or mortuary', cemetery: 'a cemetery', hospital: 'a hospital or clinic', doctor: 'a hospital or clinic',
  police: 'a police station', local_government_office: 'a government office', city_hall: 'a government office', courthouse: 'a government office',
  church: 'a place of worship', mosque: 'a place of worship', hindu_temple: 'a place of worship', synagogue: 'a place of worship', place_of_worship: 'a place of worship',
  school: 'a school or college', university: 'a school or college', post_office: 'a post office',
};
const BUSINESS_TYPES = new Set(['establishment', 'point_of_interest', 'store', 'shopping_mall', 'lodging', 'storage', 'bank', 'gas_station', 'car_repair', 'restaurant', 'bar', 'supermarket', 'finance', 'accounting', 'lawyer', 'real_estate_agency', 'insurance_agency']);
const AREA_TYPES = new Set(['locality', 'sublocality', 'sublocality_level_1', 'sublocality_level_2', 'neighborhood', 'political', 'postal_code', 'administrative_area_level_1', 'administrative_area_level_2', 'administrative_area_level_3', 'colloquial_area', 'country']);

export interface TypeResult { type: AddressType; basis: string }

/** What kind of place the address is: from the words in it, then from the place types the lookup returned. */
export function classifyAddressType(normalised: string, providerTypes: string[] = []): TypeResult {
  if (POSTAL.test(normalised)) return { type: 'postal', basis: 'it is a post box or private bag, where nobody lives' };
  for (const [re, what] of INSTITUTION) if (re.test(normalised)) return { type: 'institution', basis: `the address names ${what}` };
  for (const t of providerTypes) if (INSTITUTION_TYPES[t]) return { type: 'institution', basis: `the address lookup places it at ${INSTITUTION_TYPES[t]}` };
  if (providerTypes.some((t) => BUSINESS_TYPES.has(t))) return { type: 'business', basis: 'the address lookup places it at a business' };
  if (/\b(shop|shopping centre|mall|plaza|industrial|business park|office park)\b/.test(normalised)) return { type: 'business', basis: 'the address names a shop, centre or business park' };
  const p = parseAddress(normalised);
  if (/\b(erf|stand|farm|plot|portion)\b/.test(normalised) && !p.street) return { type: 'stand_or_farm', basis: 'it is a stand, erf, plot or farm number with no street address' };
  if (providerTypes.includes('premise') || providerTypes.includes('subpremise') || providerTypes.includes('street_address')) return { type: 'residential', basis: 'the address lookup found a single property with a house number, and no business or institution there' };
  if (providerTypes.includes('route')) return { type: 'street_only', basis: 'the lookup found the street but no house number' };
  if (providerTypes.length && providerTypes.every((t) => AREA_TYPES.has(t))) return { type: 'area_only', basis: 'the lookup found only a suburb or town' };
  if (p.number && p.street) return { type: 'residential', basis: 'it has a house number and a street, and nothing in it names a business or institution' };
  if (p.street) return { type: 'street_only', basis: 'it has a street but no house number' };
  if (p.area.length) return { type: 'area_only', basis: 'it names only a suburb or town' };
  return { type: 'unknown', basis: 'the address is too short to tell' };
}

// ---------------- distance ----------------

export function distanceKm(a: Point, b: Point): number {
  const R = 6371.0088; const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat); const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

const num = (env: NodeJS.ProcessEnv, name: string, dflt: number) => { const n = Number(env[name]); return Number.isFinite(n) && n > 0 ? n : dflt; };
export function thresholds(env: NodeJS.ProcessEnv = process.env) {
  const checkKm = num(env, 'CLAIMTRACE_PARLOUR_CHECK_KM', 50);
  return { checkKm, highKm: Math.max(checkKm, num(env, 'CLAIMTRACE_PARLOUR_HIGH_KM', 150)), reuseMetres: num(env, 'CLAIMTRACE_ADDRESS_REUSE_METRES', 30) };
}

// ---------------- reuse within one organisation ----------------

export interface ReuseCandidate { check_id: string; claim_ref: string; address_normalised: string; precision: Precision; point: Point | null }
const PRECISE: Precision[] = ['rooftop', 'street_range'];

/** Other claims with the same address: same normalised text, or both precise points within a few metres.
 * Suburb-only points are never compared by distance (every address in a suburb shares its centre).
 * The caller passes only this organisation's checks. */
export function otherClaimsWithAddress(current: ReuseCandidate, sameOrgChecks: ReuseCandidate[], reuseMetres = 30): string[] {
  const refs = new Set<string>();
  for (const c of sameOrgChecks) {
    if (c.check_id === current.check_id) continue;
    if (current.claim_ref && c.claim_ref === current.claim_ref) continue; // a re-check of the same claim
    const sameText = !!c.address_normalised && c.address_normalised === current.address_normalised;
    const near = !!current.point && !!c.point && PRECISE.includes(current.precision) && PRECISE.includes(c.precision) && distanceKm(current.point, c.point) * 1000 <= reuseMetres;
    if (sameText || near) refs.add(c.claim_ref || `check ${c.check_id}`);
  }
  return [...refs].sort();
}

// ---------------- the report ----------------

export interface ReportInput {
  precision: Precision;
  address_type: TypeResult;
  seen_on: string[];
  parlour: null | { name: string; point: Point | null; precision: Precision | null };
  point: Point | null;
  documents: Array<{ document: string; match: DocMatch }>;
  conclusion: null | { decision: 'matches_schedule' | 'does_not_match' | 'cannot_tell'; by: string; at: string; note?: string };
  /** The property agent's answer and the person's look (propertyCheck.ts). Null until someone looks. */
  property?: PropertySummary | null;
  env?: NodeJS.ProcessEnv;
}

const RANK: Record<Severity, number> = { clear: 0, check: 1, high: 2 };
const list = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
const km = (n: number) => (n < 10 ? n.toFixed(1) : String(Math.round(n)));

export function addressMatchLine(precision: Precision): ReportLine {
  const base = { key: 'address_match' as const, label: 'Address match' };
  if (precision === 'rooftop') return { ...base, severity: 'clear', sentence: 'Found as a single property (rooftop match).' };
  if (precision === 'street_range') return { ...base, severity: 'check', sentence: 'Found on the street, but not as a single property; the house number was estimated along the street.' };
  if (precision === 'suburb_only') return { ...base, severity: 'high', sentence: 'Found only as a suburb or town; no street or house at this address could be found.' };
  return { ...base, severity: 'high', sentence: 'The address could not be found at all.' };
}

export function seenOnLine(refs: string[]): ReportLine {
  const base = { key: 'seen_on' as const, label: 'Seen on' };
  if (refs.length === 0) return { ...base, severity: 'clear', sentence: 'Not seen on any other claim in your organisation.' };
  if (refs.length === 1) return { ...base, severity: 'check', sentence: `Also on 1 other claim in your organisation: ${refs[0]}.` };
  return { ...base, severity: 'high', sentence: `Also on ${refs.length} other claims in your organisation: ${list(refs.slice(0, 8))}${refs.length > 8 ? ' and more' : ''}.` };
}

const TYPE_TEXT: Record<AddressType, [Severity, string]> = {
  residential: ['clear', 'A home address'],
  business: ['check', 'A business address, not a home'],
  institution: ['high', 'An institution, not a home'],
  postal: ['high', 'A postal address, not a place where someone lives'],
  stand_or_farm: ['check', 'A stand, erf or farm, with no street address'],
  street_only: ['check', 'A street with no house number'],
  area_only: ['check', 'A suburb or town, not a property'],
  unknown: ['check', 'The type of address could not be told'],
};
export function addressTypeLine(t: TypeResult): ReportLine {
  const [severity, head] = TYPE_TEXT[t.type];
  return { key: 'address_type', label: 'Address type', severity, sentence: `${head}: ${t.basis}.` };
}

export function parlourDistanceLine(point: Point | null, precision: Precision, parlour: ReportInput['parlour'], env: NodeJS.ProcessEnv = process.env): ReportLine {
  const base = { key: 'parlour_distance' as const, label: 'Distance from parlour' };
  if (!parlour) return { ...base, severity: 'check', sentence: 'No funeral parlour is linked to this check, so the distance was not measured.' };
  if (!parlour.point) return { ...base, severity: 'check', sentence: `The location of ${parlour.name} is not on record, so the distance was not measured.` };
  if (!point) return { ...base, severity: 'check', sentence: `The policy address could not be placed, so the distance to ${parlour.name} was not measured.` };
  const d = distanceKm(point, parlour.point);
  const { checkKm, highKm } = thresholds(env);
  const rough = !PRECISE.includes(precision) || (parlour.precision !== null && !PRECISE.includes(parlour.precision)) ? ' (approximate: one of the two places was found only to the suburb)' : '';
  const sentence = `${km(d)} km in a straight line from ${parlour.name}${rough}.`;
  if (d > highKm) return { ...base, severity: 'high', sentence: `${sentence} That is further than ${highKm} km, far for a local funeral parlour.` };
  if (d > checkKm) return { ...base, severity: 'check', sentence: `${sentence} That is further than ${checkKm} km.` };
  return { ...base, severity: 'clear', sentence };
}

const MATCH_TEXT: Record<DocMatch, string> = { same: 'the same address', same_street: 'the same street but a different or missing house number', same_area: 'the same suburb or town but a different street', different: 'a different address' };
export function documentsLine(docs: ReportInput['documents']): ReportLine {
  const base = { key: 'documents' as const, label: 'Documents' };
  if (!docs.length) return { ...base, severity: 'check', sentence: 'No address from a document has been added yet, so nothing was compared.' };
  const different = docs.filter((d) => d.match === 'different');
  const partial = docs.filter((d) => d.match === 'same_street' || d.match === 'same_area');
  if (different.length) return { ...base, severity: 'high', sentence: `${list(different.map((d) => d.document))} ${different.length === 1 ? 'shows' : 'show'} a different address from the policy${partial.length ? `; ${list(partial.map((d) => d.document))} only partly ${partial.length === 1 ? 'matches' : 'match'}` : ''}.` };
  if (partial.length) return { ...base, severity: 'check', sentence: partial.map((d) => `${d.document} shows ${MATCH_TEXT[d.match]}`).join('; ') + '.' };
  return { ...base, severity: 'clear', sentence: `${list(docs.map((d) => d.document))} ${docs.length === 1 ? 'shows' : 'show'} the same address as the policy.` };
}

export function reviewedByLine(c: ReportInput['conclusion']): ReportLine {
  const base = { key: 'reviewed_by' as const, label: 'Reviewed by' };
  if (!c) return { ...base, severity: 'check', sentence: 'Not reviewed yet. A person must compare the property with the policy schedule.' };
  const when = new Date(c.at).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
  if (c.decision === 'matches_schedule') return { ...base, severity: 'clear', sentence: `${c.by} on ${when}: the property matches the policy schedule.` };
  if (c.decision === 'does_not_match') return { ...base, severity: 'high', sentence: `${c.by} on ${when}: the property does not match the policy schedule.` };
  return { ...base, severity: 'check', sentence: `${c.by} on ${when}: cannot tell from what is available; a field visit or documents decide it.` };
}

export function buildAddressReport(r: ReportInput): AddressReport {
  const lines = [
    addressMatchLine(r.precision),
    seenOnLine(r.seen_on),
    addressTypeLine(r.address_type),
    propertyLine(r.property),
    parlourDistanceLine(r.point, r.precision, r.parlour, r.env),
    documentsLine(r.documents),
    reviewedByLine(r.conclusion),
  ];
  const overall = lines.reduce<Severity>((m, l) => (RANK[l.severity] > RANK[m] ? l.severity : m), 'clear');
  return { overall, lines };
}

/** Short codes kept with the check (no addresses, no names): what each line said when the check ran. */
export function reportFlags(report: AddressReport): string[] {
  return report.lines.filter((l) => l.severity !== 'clear').map((l) => `${l.key}:${l.severity}`);
}

export const SEVERITY_LABEL: Record<Severity, string> = { clear: 'Clear', check: 'Check', high: 'High' };
