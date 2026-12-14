// Property check: is there a building at the address, or open land? Pure rules, no network.
//
// The property agent (propertyAgent.ts) opens the open map in a real browser, searches the address,
// zooms to the spot and screenshots each step. The building sources (buildingSources.ts) list the
// buildings within a radius of the address point:
//   osm             OpenStreetMap buildings, live (Overpass). Free, ODbL. Coverage in South Africa is
//                   incomplete, so "no building in OpenStreetMap" alone is never called open land.
//   open_buildings  Google Open Buildings / Microsoft footprints, loaded from their free download
//                   files into a buildings file. Detected from 50 cm satellite imagery, so they cover
//                   every building the model saw, including informal ones.
//   http            any outside building source behind a small adapter.
// These rules turn the lists into one answer and one sentence. A person then records what they saw.
// The answer is a lead for a person, never a finding, and it never says "verified".

import type { Point, Precision, Severity } from './addressReport';

/** Straight-line distance in km (haversine). Kept here so the report module can import these rules. */
export function distanceKm(a: Point, b: Point): number {
  const r = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export type PropertyOutcome = 'building_found' | 'no_building' | 'cannot_tell';
export type BuildingSourceId = 'osm' | 'open_buildings' | 'http';
export type PersonDecision = 'building_there' | 'open_land' | 'cannot_tell';

export interface Building { lat: number; lng: number; area_m2: number | null; confidence: number | null }
export interface SourceAnswer {
  id: BuildingSourceId;
  label: string;
  /** complete = the source maps every building it detected in the area (footprint datasets); partial = volunteer maps. */
  coverage: 'complete' | 'partial';
  ran: boolean;
  /** Why the source did not answer (not set up, not covering this area, could not be reached). A data gap, not a finding. */
  gap?: string;
  buildings: Building[];
}
export interface BuildingNearby { source: BuildingSourceId; distance_m: number; area_m2: number | null; confidence: number | null }
export interface PropertyDecision {
  outcome: PropertyOutcome;
  sentence: string;
  radius_m: number;
  /** Buildings within the radius, nearest first, at most 20. */
  nearby: BuildingNearby[];
  nearest_m: number | null;
  sources_ran: BuildingSourceId[];
}

const OPEN_LANDUSE: Record<string, string> = {
  grass: 'grass', meadow: 'a meadow', farmland: 'farmland', farmyard: 'a farmyard', recreation_ground: 'a recreation ground',
  cemetery: 'a cemetery', forest: 'forest', brownfield: 'vacant land (brownfield)', greenfield: 'vacant land (greenfield)',
  park: 'a park', pitch: 'a sports field', playground: 'a playground', nature_reserve: 'a nature reserve', golf_course: 'a golf course',
  grave_yard: 'a graveyard', scrub: 'scrub', grassland: 'grassland', wood: 'woodland', wetland: 'wetland', water: 'water', sand: 'sand',
  quarry: 'a quarry', construction: 'a construction site', landfill: 'a landfill', industrial: 'an industrial area', retail: 'a retail area',
  commercial: 'a commercial area', residential: 'a residential area',
};
/** What OpenStreetMap says the spot is (from its land-use areas), in plain words, or null. */
export function landuseText(tags: string[]): string | null {
  for (const t of tags) if (OPEN_LANDUSE[t]) return OPEN_LANDUSE[t];
  return null;
}
/** Land uses that mean "open space" when no building is found. */
export const OPEN_SPACE = new Set(['grass', 'meadow', 'farmland', 'recreation_ground', 'cemetery', 'forest', 'brownfield', 'greenfield', 'park', 'pitch', 'playground', 'nature_reserve', 'golf_course', 'grave_yard', 'scrub', 'grassland', 'wood', 'wetland', 'water', 'sand', 'quarry', 'landfill']);

export function propertySettings(env: NodeJS.ProcessEnv = process.env) {
  const num = (name: string, dflt: number, min: number, max: number) => { const n = Number(env[name]); return Number.isFinite(n) && n >= min && n <= max ? n : dflt; };
  return {
    radiusM: num('CLAIMTRACE_PROPERTY_RADIUS_METRES', 25, 5, 200),
    // Google publishes per-area thresholds for 80-90% precision; 0.7 sits in that range for most of South Africa.
    minConfidence: num('CLAIMTRACE_BUILDINGS_MIN_CONFIDENCE', 0.7, 0, 1),
  };
}

const names = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
const m = (n: number) => `${Math.round(n)} m`;

/** A building counts when its outline reaches into the circle: centre distance minus half its width. */
export function buildingsWithin(point: Point, sources: SourceAnswer[], radiusM: number, minConfidence: number): BuildingNearby[] {
  const out: BuildingNearby[] = [];
  for (const s of sources) {
    if (!s.ran) continue;
    for (const b of s.buildings) {
      if (b.confidence !== null && b.confidence < minConfidence) continue;
      const centre = distanceKm(point, { lat: b.lat, lng: b.lng }) * 1000;
      const halfWidth = b.area_m2 && b.area_m2 > 0 ? Math.sqrt(b.area_m2 / Math.PI) : 0;
      const edge = Math.max(0, centre - halfWidth);
      if (edge <= radiusM) out.push({ source: s.id, distance_m: Math.round(edge * 10) / 10, area_m2: b.area_m2, confidence: b.confidence });
    }
  }
  return out.sort((a, b) => a.distance_m - b.distance_m);
}

export function decideProperty(input: { precision: Precision; point: Point | null; sources: SourceAnswer[]; landuse: string[]; env?: NodeJS.ProcessEnv }): PropertyDecision {
  const { radiusM, minConfidence } = propertySettings(input.env);
  const ran = input.sources.filter((s) => s.ran);
  const sources_ran = ran.map((s) => s.id);
  const base = { radius_m: radiusM, sources_ran };
  if (!input.point || input.precision === 'not_resolved' || input.precision === 'suburb_only') {
    return { ...base, outcome: 'cannot_tell', nearby: [], nearest_m: null, sentence: input.precision === 'suburb_only'
      ? 'The address was found only as a suburb, so there is no exact spot to look at. Ask for the stand or house number.'
      : 'The address could not be found, so there is no spot to look at.' };
  }
  if (!ran.length) {
    const gaps = input.sources.filter((s) => s.gap).map((s) => `${s.label}: ${s.gap}`);
    return { ...base, outcome: 'cannot_tell', nearby: [], nearest_m: null, sentence: `No building source answered${gaps.length ? ` (${gaps.join('; ')})` : ''}. This is a data gap, not a finding.` };
  }
  const nearby = buildingsWithin(input.point, ran, radiusM, minConfidence);
  const land = landuseText(input.landuse);
  if (nearby.length) {
    // The same house can be in several sources, so each source's count is given, never a sum.
    const perSource = ran.map((s) => ({ label: s.label, n: nearby.filter((b) => b.source === s.id).length })).filter((x) => x.n > 0);
    const counts = names(perSource.map((x) => `${x.n === 1 ? '1 building' : `${x.n} buildings`} in ${x.label}`));
    const nearest = nearby[0].distance_m < 1 ? 'the address point falls on a building' : `nearest ${m(nearby[0].distance_m)} from the address point`;
    const street = input.precision === 'street_range' ? ' The address point is on the street, not on the house, so the building may belong to a neighbour.' : '';
    return { ...base, outcome: 'building_found', nearby: nearby.slice(0, 20), nearest_m: nearby[0].distance_m,
      sentence: `Within ${m(radiusM)}: ${counts}; ${nearest}.${street}` };
  }
  const complete = ran.filter((s) => s.coverage === 'complete');
  const where = land ? ` OpenStreetMap marks this spot as ${land}.` : '';
  if (complete.length) {
    return { ...base, outcome: 'no_building', nearby: [], nearest_m: null,
      sentence: `No building within ${m(radiusM)} of the address point in ${names(ran.map((s) => s.label))}.${where} Looks like open land: a person should look before paying.` };
  }
  const openSpace = input.landuse.some((t) => OPEN_SPACE.has(t));
  return { ...base, outcome: 'cannot_tell', nearby: [], nearest_m: null,
    sentence: `${names(ran.map((s) => s.label))} ${ran.length === 1 ? 'shows' : 'show'} no building within ${m(radiusM)}, but OpenStreetMap does not map every building in South Africa.${where}${openSpace ? ' That points to open land.' : ''} Load Google Open Buildings for a firmer answer, or look at the screenshots.` };
}

export interface PersonLook { decision: PersonDecision; note: string; by: string; by_user_id: string; at: string }
export interface PropertySummary { outcome: PropertyOutcome; sentence: string; person: PersonLook | null }

const PERSON_TEXT: Record<PersonDecision, string> = { building_there: 'there is a building at the address', open_land: 'the address is open land', cannot_tell: 'the screenshots are not enough to tell; a field visit decides it' };
const PERSON_SEVERITY: Record<PersonDecision, Severity> = { building_there: 'clear', open_land: 'high', cannot_tell: 'check' };
const AGENT_SEVERITY: Record<PropertyOutcome, Severity> = { building_found: 'clear', no_building: 'high', cannot_tell: 'check' };
const AGENT_LABEL: Record<PropertyOutcome, string> = { building_found: 'Building found', no_building: 'No building found', cannot_tell: 'Cannot tell' };
export const OUTCOME_LABEL = AGENT_LABEL;

/** The report line. The person's look, once recorded, sets the severity; the agent's answer stays in the sentence. */
export function propertyLine(p: PropertySummary | null | undefined): { key: 'property'; label: string; severity: Severity; sentence: string } {
  const base = { key: 'property' as const, label: 'Building on the spot' };
  if (!p) return { ...base, severity: 'check', sentence: 'Nobody has looked yet. Send the property agent to look at the spot.' };
  const agent = `${AGENT_LABEL[p.outcome]}: ${p.sentence}`;
  if (!p.person) return { ...base, severity: AGENT_SEVERITY[p.outcome], sentence: `${agent} Not yet confirmed by a person.` };
  const when = new Date(p.person.at).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
  return { ...base, severity: PERSON_SEVERITY[p.person.decision], sentence: `${p.person.by} looked on ${when}: ${PERSON_TEXT[p.person.decision]}. (Agent: ${agent})` };
}
