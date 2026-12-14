// What a property check keeps with an address check, and how a saved one is read back field by field.
// Kept: the answer and its sentence, how many buildings each source saw (distances only, no map points),
// the land-use words, the agent's steps with each screenshot's file name and SHA-256, who ran it, and the
// person's look. Never the typed address, the building coordinates, or anything the map site wrote back
// beyond the result line of each step.

import type { AgentRun, AgentStep } from './propertyAgent';
import type { BuildingNearby, BuildingSourceId, PersonDecision, PersonLook, PropertyOutcome, PropertySummary } from './propertyCheck';

export interface SourceOnRecord { id: BuildingSourceId; label: string; coverage: 'complete' | 'partial'; ran: boolean; gap: string | null; found: number }
export interface PropertyRecord {
  outcome: PropertyOutcome;
  sentence: string;
  radius_m: number;
  nearest_m: number | null;
  nearby: BuildingNearby[];
  sources: SourceOnRecord[];
  landuse: string[];
  kinds: string[];
  agent: AgentRun;
  run_by: string;
  run_at: string;
  person: PersonLook | null;
}

const OUTCOMES: PropertyOutcome[] = ['building_found', 'no_building', 'cannot_tell'];
const SOURCES: BuildingSourceId[] = ['osm', 'open_buildings', 'http'];
const DECISIONS: PersonDecision[] = ['building_there', 'open_land', 'cannot_tell'];
const BROWSER: AgentRun['browser'][] = ['ran', 'off', 'unavailable', 'failed'];
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, ' ').slice(0, max) : '');
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const words = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && /^[a-z_]{2,40}$/.test(x)).slice(0, 20) : []);

export function stepFromSaved(raw: Record<string, unknown>): AgentStep | null {
  const n = num(raw?.n);
  if (n === null || n < 1 || n > 9) return null;
  const sh = raw.shot as Record<string, unknown> | null | undefined;
  const shot = sh && typeof sh.file === 'string' && /^step-[1-9]\.jpg$/.test(sh.file) && typeof sh.sha256 === 'string' && /^[a-f0-9]{64}$/.test(sh.sha256)
    ? { file: sh.file, sha256: sh.sha256, bytes: num(sh.bytes) ?? 0 } : null;
  return { n, action: str(raw.action, 200), result: str(raw.result, 400), site: str(raw.site, 120), ok: raw.ok === true, at: str(raw.at, 40), shot };
}

export function propertyFromSaved(raw: unknown): PropertyRecord | null {
  const p = raw as Record<string, unknown> | null | undefined;
  if (!p || !OUTCOMES.includes(p.outcome as PropertyOutcome)) return null;
  const a = (p.agent ?? {}) as Record<string, unknown>;
  const os = a.osm_search as Record<string, unknown> | null | undefined;
  const person = p.person as Record<string, unknown> | null | undefined;
  return {
    outcome: p.outcome as PropertyOutcome,
    sentence: str(p.sentence, 600),
    radius_m: num(p.radius_m) ?? 25,
    nearest_m: num(p.nearest_m),
    nearby: Array.isArray(p.nearby) ? (p.nearby as Array<Record<string, unknown>>).slice(0, 20).filter((b) => SOURCES.includes(b?.source as BuildingSourceId) && num(b.distance_m) !== null)
      .map((b) => ({ source: b.source as BuildingSourceId, distance_m: num(b.distance_m)!, area_m2: num(b.area_m2), confidence: num(b.confidence) })) : [],
    sources: Array.isArray(p.sources) ? (p.sources as Array<Record<string, unknown>>).slice(0, 5).filter((s) => SOURCES.includes(s?.id as BuildingSourceId))
      .map((s) => ({ id: s.id as BuildingSourceId, label: str(s.label, 80), coverage: s.coverage === 'complete' ? 'complete' as const : 'partial' as const, ran: s.ran === true, gap: str(s.gap, 160) || null, found: num(s.found) ?? 0 })) : [],
    landuse: words(p.landuse),
    kinds: words(p.kinds),
    agent: {
      browser: BROWSER.includes(a.browser as AgentRun['browser']) ? a.browser as AgentRun['browser'] : 'failed',
      browser_note: str(a.browser_note, 300),
      steps: Array.isArray(a.steps) ? (a.steps as Array<Record<string, unknown>>).slice(0, 9).map(stepFromSaved).filter((s): s is AgentStep => Boolean(s)) : [],
      osm_search: os && typeof os.found === 'boolean' ? { found: os.found, results: num(os.results) ?? 0, name: str(os.name, 160) || null, distance_m: num(os.distance_m) } : null,
      blocked_hosts: Array.isArray(a.blocked_hosts) ? (a.blocked_hosts as unknown[]).filter((h): h is string => typeof h === 'string').map((h) => h.slice(0, 120)).slice(0, 30) : [],
    },
    run_by: str(p.run_by, 200),
    run_at: str(p.run_at, 40),
    person: person && DECISIONS.includes(person.decision as PersonDecision)
      ? { decision: person.decision as PersonDecision, note: str(person.note, 500), by: str(person.by, 200), by_user_id: str(person.by_user_id, 100), at: str(person.at, 40) } : null,
  };
}

export const summaryOf = (p: PropertyRecord | null): PropertySummary | null => (p ? { outcome: p.outcome, sentence: p.sentence, person: p.person } : null);
