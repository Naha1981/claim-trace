// Insurer traffic-light routing: assessments, review records and the audit
// trail, per workspace (the same isolation key as the claim book).
//
//   GREEN  no task, no queue, no delay. One audit line, nothing else.
//   AMBER  pay normally. When the insurer's payment is recorded, ONE
//          post-payment review item is created for the review team.
//   RED    ONE pre-payout review record with a deadline from the catalogue.
//          A person disposes it; the disposition is audited.
//   NOT FULLY ASSESSED  shown as such; never green, never automatically red.
//
// ClaimTrace recommends; the insurer decides. Nothing here declines, holds or
// pays a claim, changes the claim status or touches the PPR clock. The future
// integration that would pass a recommendation to an insurer's claims system is
// documented in docs/TRAFFIC_LIGHT_MODEL.md and is NOT active.
//
// Data: sample data (CLAIMTRACE_DATA_MODE=synthetic, the default) or the
// insurer's own claims (insurer). On insurer data the twelve made-up scenario
// claims are never added and the signed-out visitor view is off: only a
// signed-in person sees or acts on routing.

import express from 'express';
import { auditMetadata, auditReference } from './auditPrivacy';
import { createHash } from 'node:crypto';
import { rateLimit } from 'express-rate-limit';
import { authUserOf } from './auth';
import { accessWithExtras, cleanExtraRoles, isSpecRole, DEMO_ROLE_MAP, type Capability, type ExtraRole, type SpecRole } from './rbacMatrix';
import { loginRequired } from './loginPolicy';
import { insurerData, syntheticData } from './dataMode';
import fs from 'node:fs';
import path from 'node:path';
import { readState, writeState, stateExists, quarantineState, stateNameOf } from './stateDb';
import { scoped } from './coreDb';
import type { ReconDb } from './reconciliation';
import { addSaBusinessDays, isSaBusinessDay } from '../src/lib/engine/timers';
import { businessHoursBetween } from './pprClock';
import type { ClaimPreviewRecord } from '../src/lib/engine/types';
import { assessClaim, countedEvidence } from '../src/lib/engine/routing/assess';
import { changeRule, defaultCatalogue, withDefaultAdditions, RuleChangeRefused, type RuleCatalogue } from '../src/lib/engine/routing/catalogue';
import { ROUTE_DISPLAY, oneLine, toOpenUiSpec, type OpenUiActionId } from '../src/lib/engine/routing/display';
import { SCENARIOS, scenarioBook, scenarioInsuredName, factsFromPreview, bookFromFacts, markDoctorClusters, markInvoiceDuplicates } from '../src/lib/engine/routing/scenarios';
import { staffVolumeAudit } from '../src/lib/engine/routing/staffAudit';
import { claimDocuments, documentDiscrepancies } from '../src/lib/engine/routing/claimDocuments';
import type { Assessment, EvidenceRef, HumanReviewStatus, PolicyBook, RouteLight, RoutingFacts } from '../src/lib/engine/routing/types';
import { personKey } from './userRateLimit';
import { buildFindingEvidence, SUPPORTED_EVIDENCE_RULES } from './findingEvidence';

// ---- records -----------------------------------------------------------------

export interface AssessmentRecord extends Assessment {
  assessment_id: string;
  workspace_id: string;
  source: 'claim_book' | 'scenario_book';
  assessed_at: string;
}

export type RedDisposition = 'clear_for_normal_processing' | 'request_verification' | 'refer_for_investigation' | 'escalate_for_authorised_decision';
export type AmberAction = 'mark_reviewed' | 'innocent_explanation' | 'request_investigation' | 'refer_for_recovery_assessment' | 'close_with_reason';

export interface ReviewAction {
  action: RedDisposition | AmberAction;
  by: string;
  by_role: string;
  reason: string;
  evidence_refs: string[];
  confirmed_irregularity: boolean | null;
  at: string;
  /** How many of the inspection steps the person had ticked when they decided (null: not reported).
   *  The inspection sequence guides, it does not block: an incomplete walkthrough is recorded here,
   *  visible in the audit trail, never silently enforced. */
  inspection_steps_done: number | null;
  inspection_total: number | null;
}

export interface ReviewItem {
  review_id: string;
  workspace_id: string;
  claim_ref: string;
  policy_ref: string;
  kind: 'red_pre_payout' | 'amber_post_payment';
  status: HumanReviewStatus;
  owner: string;
  created_at: string;
  deadline_at: string;
  assessment_id: string;
  inputs_sha256: string;
  catalogue_version: number;
  amount_cents: number;
  reasons: { rule_id: string; rule_name: string; detail: string }[];
  rules: string[];
  evidence: EvidenceRef[];
  related_policies: string[];
  required_verification: string[];
  payment: { status: 'paid'; paid_at: string; amount_paid_cents: number; payment_ref: string } | null;
  actions: ReviewAction[];
  outcome: string | null;
  disposed_at: string | null;
  elapsed_minutes: number | null;
  elapsed_business_hours: number | null;
  /** Set when a later assessment of the claim is no longer red/amber; the person still closes the review. */
  assessment_changed: string | null;
}

export interface PaymentRecord {
  workspace_id: string;
  claim_ref: string;
  status: 'paid';
  paid_at: string;
  amount_paid_cents: number;
  payment_ref: string;
  recorded_by: string;
  recorded_at: string;
  source: 'insurer_record' | 'scenario_book';
}

export interface RoutingAudit {
  audit_id: string;
  workspace_id: string;
  claim_ref: string | null;
  actor_id: string;
  actor_role: string;
  action: string;
  details: Record<string, unknown>;
  at: string;
}

interface WorkspaceRouting {
  catalogue: RuleCatalogue;
  assessments: AssessmentRecord[];
  reviews: ReviewItem[];
  payments: PaymentRecord[];
  audit: RoutingAudit[];
  replays: Record<string, { payload_sha256: string; status: number; body: unknown }>;
  /** Manual verifications and logged corrections (UX v2). Optional so every stored workspace loads unchanged. */
  manual_records?: ManualRecord[];
  /**
   * CT-PERF-01: fingerprint of the inputs the last full assessment pass saw. When it matches
   * the current inputs, the pass skips the per-claim loop entirely instead of
   * re-assessing (and re-hashing) the whole book. An OPTIMISATION, not a safety control:
   * the bounded background pass is the control (wedge ruling, 27 Dec) — the stamp only
   * decides whether the pass does zero work or some work.
   */
  assess_watermark?: { stamp: string; at: string };
  /**
   * Wedge fix (27 Dec): checkpoint of a background assessment pass, persisted so a pass
   * killed mid-way resumes from the last committed claim instead of restarting (and never
   * duplicates an audit row: state + cursor are committed as one row). The stamp it works
   * towards is pinned here, so an input change mid-pass restarts the pass honestly.
   */
  assess_pass?: { stamp: string; cursor: number; total: number; started_at: string; with_scenarios: boolean };
}

/** Event-loop hygiene for the background pass: yield to I/O between slices (wedge ruling). */
const yieldTick = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));
const yieldDelay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
/** Pass tuning: how long one slice may run, the heap ceiling it yields at, and how often the
 *  checkpoint commits. Env sets the defaults; tests and deployments can tighten them. */
const assessTuning = {
  sliceMs: Number(process.env.CLAIMTRACE_ASSESS_SLICE_MS || 120),
  heapCeilingMb: Number(process.env.CLAIMTRACE_ASSESS_HEAP_MB || 1536),
  checkpointMs: Number(process.env.CLAIMTRACE_ASSESS_CHECKPOINT_MS || 4000),
};
export function tuneAssessmentPass(t: { sliceMs?: number; heapCeilingMb?: number; checkpointMs?: number }) { Object.assign(assessTuning, t); }

/**
 * Chunked snapshot serialiser. Same data as JSON.stringify({ ...space }) but yields between
 * slices of the big arrays, so committing a 10k-claim workspace (tens of MB of JSON) never
 * blocks the event loop for hundreds of milliseconds — on a request path or in the pass.
 * Output is parse-equal to JSON.stringify (roundtrip-tested), not string-equal.
 */
async function snapshotText(sp: WorkspaceRouting): Promise<string> {
  // Future-field guard: if WorkspaceRouting grows a field this serialiser does not know,
  // fall back to the exact (blocking) JSON.stringify rather than silently dropping data.
  const KNOWN = ['catalogue', 'assessments', 'reviews', 'payments', 'audit', 'replays', 'manual_records', 'assess_watermark', 'assess_pass'];
  const unknownKey = Object.keys(sp).find((k) => !KNOWN.includes(k));
  if (unknownKey) { console.warn(`[claim-routing] snapshot serialiser met unknown field "${unknownKey}"; using the blocking serialiser for this write.`); return JSON.stringify(sp); }
  const parts: string[] = [];
  let bytes = 0;
  const push = (t: string) => { parts.push(t); bytes += t.length; };
  const maybeYield = async () => { if (bytes > 1_500_000) { bytes = 0; await yieldTick(); } };
  push('{"catalogue":');
  push(JSON.stringify(sp.catalogue));
  push(',"assessments":[');
  for (let i = 0; i < sp.assessments.length; i++) {
    push((i ? ',' : '') + JSON.stringify(sp.assessments[i]));
    await maybeYield();
  }
  push('],"reviews":[');
  for (let i = 0; i < sp.reviews.length; i++) {
    push((i ? ',' : '') + JSON.stringify(sp.reviews[i]));
    await maybeYield();
  }
  push('],"payments":[');
  for (let i = 0; i < sp.payments.length; i++) push((i ? ',' : '') + JSON.stringify(sp.payments[i]));
  push('],"audit":[');
  for (let i = 0; i < sp.audit.length; i++) {
    push((i ? ',' : '') + JSON.stringify(sp.audit[i]));
    await maybeYield();
  }
  push('],"replays":');
  const replayKeys = Object.keys(sp.replays);
  if (replayKeys.length > 2000) {
    push('{');
    for (let i = 0; i < replayKeys.length; i++) {
      push((i ? ',' : '') + JSON.stringify(replayKeys[i]) + ':' + JSON.stringify(sp.replays[replayKeys[i]]));
      if (i % 2000 === 1999) await yieldTick();
    }
    push('}');
  } else {
    push(JSON.stringify(sp.replays));
  }
  if (sp.manual_records) { push(',"manual_records":'); push(JSON.stringify(sp.manual_records)); }
  if (sp.assess_watermark) { push(',"assess_watermark":'); push(JSON.stringify(sp.assess_watermark)); }
  if (sp.assess_pass) { push(',"assess_pass":'); push(JSON.stringify(sp.assess_pass)); }
  push('}');
  return parts.join('');
}

/** Cheap rolling fingerprint over every claim's field values (no per-claim SHA-256, O(book) arithmetic only). */
function claimsStamp(claims: ClaimPreviewRecord[], withScenarios: boolean, catalogueVersion: string): string {
  let h = 2166136261;
  const mix = (str: string) => { for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } };
  for (const c of claims) {
    mix(c.claim_id); mix('\u0000');
    for (const k of Object.keys(c) as Array<keyof ClaimPreviewRecord>) {
      const v = c[k];
      if (v !== null && v !== undefined) mix(String(v));
    }
    mix('\u0001');
  }
  mix(withScenarios ? 'scenarios:on' : 'scenarios:off');
  mix(catalogueVersion);
  return String(h >>> 0);
}

/** External sources a person can confirm by hand. Nothing here is ever looked up automatically. */
export const MANUAL_CHECKS = ['dha', 'avs', 'sim_rica', 'hpcsa', 'cipc', 'court', 'aml', 'mortuary', 'saps', 'other'] as const;
export type ManualCheck = (typeof MANUAL_CHECKS)[number];

/**
 * A person's own record that they verified something outside ClaimTrace (reference, verifier, date,
 * proof), or a logged correction of a value read from a document. Neither changes a light, an
 * assessment or the original file: they sit next to the assessment and are shown as the person's record.
 */
export type ManualRecord = {
  record_id: string; workspace_id: string; claim_ref: string; recorded_by: string; recorded_by_role: string; recorded_at: string;
  changes_light: false; changes_original: false;
} & (
  | { kind: 'verification'; check: ManualCheck; outcome: 'confirmed' | 'not_confirmed' | 'inconclusive'; reference: string; verifier_name: string; verified_on: string; proof_name: string; proof_sha256: string; note: string | null; rule_id: string | null }
  | { kind: 'correction'; field: string; read_value: string; corrected_value: string; reason: string; evidence_ref: string | null; rule_id: string | null }
);

// Storage. With a database (production), each insurer workspace's routing is
// ONE row in claim_routing_state (migration 011) behind forced row-level
// security: every read and write runs in a transaction scoped to that one
// workspace, so a bug here still cannot read or write another insurer's
// routing. Writes carry a version check, so two servers never silently
// overwrite each other. Without a database (tests and a local preview), the
// file below is used instead. Every change is saved BEFORE the response is
// sent; if the save fails, nothing from that request is kept in memory.

const spaces = new Map<string, WorkspaceRouting>();
let seq = 0;
let persistFile: string | null = null;
let routingDb: ReconDb | null = null;
/** Row version per cached workspace (database mode). 0 = no row yet. */
const versions = new Map<string, number>();
const dirty = new Set<string>();
const MIGRATION = () => path.resolve(process.cwd(), 'db/migrations/011_claim_routing.sql');

const nid = (p: string) => `${p}_${(++seq).toString(36).padStart(8, '0')}`;
const sha = (v: unknown) => createHash('sha256').update(JSON.stringify(v ?? null)).digest('hex');

function space(ws: string): WorkspaceRouting {
  let s = spaces.get(ws);
  if (!s) { s = { catalogue: defaultCatalogue(), assessments: [], reviews: [], payments: [], audit: [], replays: {} }; spaces.set(ws, s); return s; }
  // Step 3: a stored catalogue saved before a rule existed (H-03) gains the
  // missing rules once, at a new catalogue version, so its claims are worked
  // out again. The workspace's own rule settings are kept.
  const merged = withDefaultAdditions(s.catalogue);
  if (merged !== s.catalogue) { s.catalogue = merged; persist(ws); }
  return s;
}

/** Mark a workspace changed; it is saved before the response goes out. */
function persist(ws: string) { dirty.add(ws); }

/** Another server wrote this workspace's routing since we read it. */
export class RoutingConflict extends Error { constructor() { super('ROUTING_VERSION_CONFLICT'); } }

interface RowSnapshot { version: 1; seq: number; space: WorkspaceRouting }

/** Load (or refresh) one workspace from its own row. Cheap when nothing changed. */
async function hydrate(ws: string): Promise<void> {
  if (!routingDb) return;
  const known = spaces.has(ws) ? versions.get(ws) ?? -1 : -1;
  const row = await scoped(routingDb, { workspace: ws }, async (q) => (await q.query<{ version: string; state: string | null }>(
    'SELECT version, CASE WHEN version = $2 THEN NULL ELSE state END AS state FROM claim_routing_state WHERE workspace_id = $1', [ws, known])).rows[0]);
  if (!row) { if (known !== 0) { spaces.delete(ws); versions.set(ws, 0); } return; }
  if (row.state === null) return;
  const snap = JSON.parse(row.state) as RowSnapshot;
  if (snap.version !== 1 || !snap.space || !Array.isArray(snap.space.assessments)) throw Error('ROUTING_ROW_UNREADABLE');
  spaces.set(ws, snap.space);
  seq = Math.max(seq, Number(snap.seq) || 0);
  versions.set(ws, Number(row.version));
}

/** Save one workspace if it changed. Throws RoutingConflict or the database error. */
async function commit(ws: string): Promise<void> {
  if (!dirty.has(ws)) return;
  dirty.delete(ws);
  if (!routingDb) {
    if (persistFile) writeState(persistFile, JSON.stringify({ version: 1, seq, spaces: [...spaces.entries()] }));
    return;
  }
  // Wedge fix: the snapshot is serialised in yielding slices, so committing a 10k-claim
  // workspace never blocks the event loop (health and every route keep answering).
  // The workspace must not be re-created by this write if it was forgotten/reset while we
  // serialised (a pass committing into a workspace that was just dropped).
  const sp = spaces.get(ws);
  if (!sp) return;
  const text = `{"version":1,"seq":${seq},"space":${await snapshotText(sp)}}`;
  if (spaces.get(ws) !== sp) return;
  const at = versions.get(ws) ?? 0;
  const next = await scoped(routingDb, { workspace: ws }, async (q) => {
    const r = at === 0
      ? await q.query<{ version: string }>('INSERT INTO claim_routing_state (workspace_id, state, version) VALUES ($1, $2, 1) ON CONFLICT (workspace_id) DO NOTHING RETURNING version', [ws, text])
      : await q.query<{ version: string }>('UPDATE claim_routing_state SET state = $2, version = version + 1, updated_at = now() WHERE workspace_id = $1 AND version = $3 RETURNING version', [ws, text, at]);
    return r.rows[0] ? Number(r.rows[0].version) : null;
  });
  if (next === null) throw new RoutingConflict();
  versions.set(ws, next);
}

/** Drop the cached copy so the next request reloads it from the database. Any running
 *  pass stops with it: its checkpoint rides in the space it was writing into. */
function forget(ws: string) { runningPasses.delete(ws); spaces.delete(ws); versions.delete(ws); dirty.delete(ws); }

/** One request at a time per workspace inside this server, so the version check sees ordered writes. */
const locks = new Map<string, Promise<void>>();
function locked(ws: string, fn: () => Promise<void>): Promise<void> {
  const run = (locks.get(ws) ?? Promise.resolve()).then(fn);
  const tail = run.catch(() => undefined);
  locks.set(ws, tail);
  void tail.then(() => { if (locks.get(ws) === tail) locks.delete(ws); });
  return run;
}

/** File mode (no database): tests and a local preview. */
export function initClaimRoutingPersistence(file: string) {
  persistFile = file;
  routingDb = null;
  if (!stateExists(file)) return;
  try {
    const snap = JSON.parse(readState(file) ?? '') as { version: number; seq: number; spaces: [string, WorkspaceRouting][] };
    if (snap.version !== 1 || !Array.isArray(snap.spaces)) throw new Error('bad snapshot');
    spaces.clear();
    for (const [k, v] of snap.spaces) spaces.set(k, v);
    seq = Number(snap.seq) || 0;
  } catch (e) {
    quarantineState(file);
    console.error(`[claim-routing] saved state at ${file} was unreadable and was quarantined: ${(e as Error).message}`);
  }
}

/**
 * Database mode: create the per-workspace table (migration 011) and use it for
 * every read and write. Routing saved earlier in one shared blob (the file, or
 * the service-scope app_state row a previous version wrote) is split into one
 * row per workspace, once; the old copy is renamed and never read again.
 */
export async function initClaimRoutingStore(db: ReconDb, legacyFile: string): Promise<{ imported: number }> {
  await db.exec(fs.readFileSync(MIGRATION(), 'utf8'));
  routingDb = db; persistFile = null;
  spaces.clear(); versions.clear(); dirty.clear();
  const name = stateNameOf(legacyFile);
  let text: string | null = null; let from: 'file' | 'app_state' | null = null;
  if (fs.existsSync(legacyFile)) { text = fs.readFileSync(legacyFile, 'utf8'); from = 'file'; }
  else {
    const r = await scoped(db, { service: true }, (q) => q.query<{ state: string }>('SELECT state FROM app_state WHERE name = $1', [name]));
    if (r.rows[0]) { text = r.rows[0].state; from = 'app_state'; }
  }
  if (!text || !from) return { imported: 0 };
  let snap: { version: number; seq: number; spaces: [string, WorkspaceRouting][] };
  try {
    snap = JSON.parse(text);
    if (snap.version !== 1 || !Array.isArray(snap.spaces)) throw new Error('bad snapshot');
  } catch (e) {
    if (from === 'file') quarantineState(legacyFile);
    console.error(`[claim-routing] earlier routing (${from}) was unreadable and was not imported: ${(e as Error).message}`);
    return { imported: 0 };
  }
  let imported = 0;
  for (const [ws, v] of snap.spaces) {
    if (typeof ws !== 'string' || !ws || ws.length > 200) continue;
    const row = JSON.stringify({ version: 1, seq: Number(snap.seq) || 0, space: v } satisfies RowSnapshot);
    const r = await scoped(db, { workspace: ws }, (q) => q.query('INSERT INTO claim_routing_state (workspace_id, state, version) VALUES ($1, $2, 1) ON CONFLICT (workspace_id) DO NOTHING RETURNING version', [ws, row]));
    imported += r.rows.length;
  }
  seq = Math.max(seq, Number(snap.seq) || 0);
  if (from === 'file') fs.renameSync(legacyFile, `${legacyFile}.imported`);
  else await scoped(db, { service: true }, (q) => q.query("UPDATE app_state SET name = left(name, 55) || '-imported' WHERE name = $1", [name]));
  return { imported };
}

export function resetClaimRouting() { spaces.clear(); versions.clear(); dirty.clear(); locks.clear(); runningPasses.clear(); stampProbeLogged.clear(); seq = 0; }
export function disableClaimRoutingPersistence() { persistFile = null; routingDb = null; }
/** Read-only view for tests. */
export const claimRoutingState = (ws: string) => structuredClone(space(ws));
/** For tests: which workspaces have routing held in memory (never a throwaway visitor read). */
export const claimRoutingCachedWorkspaces = () => [...spaces.keys()];

// ---- time ------------------------------------------------------------------

/** Add SA business hours (08:00-17:00 SAST on SA business days) to an instant. */
export function addBusinessHours(startIso: string, hours: number): string {
  let t = Date.parse(startIso);
  let left = hours * 3_600_000;
  for (let guard = 0; left > 0 && guard < 400; guard++) {
    const d = new Date(t);
    const dayStart = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
    const open = dayStart + 6 * 3_600_000; const close = dayStart + 15 * 3_600_000;
    if (!isSaBusinessDay(new Date(dayStart)) || t >= close) { t = dayStart + 86_400_000 + 6 * 3_600_000; continue; }
    if (t < open) t = open;
    const step = Math.min(left, close - t);
    t += step; left -= step;
  }
  return new Date(t).toISOString();
}

const median = (xs: number[]) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : Math.round(((s[m - 1] + s[m]) / 2) * 10) / 10; };

// ---- core (exported for tests) ----------------------------------------------

export interface RoutingDeps {
  /** The workspace id of the current request (same isolation key as the claim book). */
  workspace: () => string;
  /** The current workspace's claim book. */
  claims: () => ClaimPreviewRecord[];
  now?: () => string;
  env?: NodeJS.ProcessEnv;
  /**
   * Whether this request's workspace may hold the made-up scenario book (sample-data servers only).
   * server.ts answers false for a real organisation account, so a new organisation starts empty and
   * scenarios never sit next to its own claims (stranger walkthrough, 18 Dec 2026). Absent = every
   * workspace on a sample-data server, as before.
   */
  scenarios?: (req: express.Request) => boolean;
  /** Wedge-fix pass tuning: tightens slice length, heap ceiling and checkpoint cadence (tests). */
  assessTuning?: { sliceMs?: number; heapCeilingMb?: number; checkpointMs?: number };
}

type Universe = { facts: RoutingFacts; book: PolicyBook; source: AssessmentRecord['source'] }[];

/**
 * Step 2 (F3): the document facts come from the claim's ATTACHED DOCUMENTS — never a canned
 * count or a scenario constant. No attachments → no document fact, and the check says so.
 */
function withDocumentFacts(f: RoutingFacts): RoutingFacts {
  const docs = claimDocuments(f.claim_ref);
  if (docs.length === 0) {
    // No attachments: no inconsistency fact. Keep whatever documents_supplied the import file
    // itself reported (never invented); without it the document check honestly cannot run.
    return f.document_inconsistencies === undefined ? f : { ...f, document_inconsistencies: undefined };
  }
  const evidence_ref = `claim-documents:${f.claim_ref}`;
  const discrepancies = documentDiscrepancies(f.claim_ref);
  return {
    ...f,
    documents_supplied: { value: docs.length, source: 'insurer_record', evidence_ref },
    document_inconsistencies: { value: discrepancies, source: 'insurer_record', evidence_ref },
  };
}

function universe(claims: ClaimPreviewRecord[], withScenarios: boolean): Universe {
  const facts = markInvoiceDuplicates(markDoctorClusters(claims.map(factsFromPreview)).map(withDocumentFacts));
  const book = bookFromFacts(facts);
  const sbook = scenarioBook();
  return [
    ...facts.map((f) => ({ facts: f, book, source: 'claim_book' as const })),
    // The made-up scenario book only on a sample-data server, never next to an insurer's own claims.
    ...(withScenarios ? SCENARIOS.map((s) => ({ facts: withDocumentFacts(s.facts), book: s.book ?? sbook, source: 'scenario_book' as const })) : []),
  ];
}

/** The four dates and the death type a timing finding rests on, each with its source. Nothing else from the facts. */
function timingOf(f: RoutingFacts | null) {
  if (!f) return null;
  return { commencement_date: f.commencement_date, cover_effective_date: f.cover_effective_date, death_date: f.death_date, death_type: f.death_type };
}

/**
 * Drop every trace of the named claims from this workspace: their assessments,
 * their reviews and their payment records. Used when the sample book is removed,
 * so a removed claim cannot keep a tile open. Claims from an insurer's own file
 * are never named here.
 */
export function forgetClaims(ws: string, refs: string[]): number {
  const s = space(ws);
  const set = new Set(refs);
  const before = s.assessments.length;
  s.assessments = s.assessments.filter((a) => !set.has(a.claim_ref));
  s.reviews = s.reviews.filter((r) => !set.has(r.claim_ref));
  s.payments = s.payments.filter((p) => !set.has(p.claim_ref));
  persist(ws);
  return before - s.assessments.length;
}

/**
 * forgetClaims for one claim a person removed by hand: load this workspace's saved routing first,
 * drop the claim, and save before returning, under the same per-workspace lock as every routing
 * request. Without the load and save, a database-backed server could reload the old copy and keep
 * the removed claim on a tile. The routing audit trail is kept.
 */
export async function forgetClaimsSaved(ws: string, refs: string[]): Promise<number> {
  let n = 0;
  await locked(ws, async () => {
    await hydrate(ws);
    n = forgetClaims(ws, refs);
    try { await commit(ws); } catch (e) { forget(ws); throw e; }
  });
  return n;
}

/**
 * Whether a person has already acted on this claim's route: a review that moved past "awaiting
 * review", or a payment someone recorded. A claim with such a record is not removed by hand: the
 * decision stays on file. Made-up scenario payments are not a person's work.
 */
export async function routingWorkRecorded(ws: string, ref: string): Promise<boolean> {
  let found = false;
  await locked(ws, async () => {
    await hydrate(ws);
    const s = spaces.get(ws);
    if (!s) return;
    found = s.reviews.some((r) => r.claim_ref === ref && r.status !== 'awaiting_review')
      || s.payments.some((p) => p.claim_ref === ref && (p as { source?: string }).source !== 'scenario_book');
  });
  return found;
}

const latestFor = (s: WorkspaceRouting, ref: string) => {
  for (let i = s.assessments.length - 1; i >= 0; i--) if (s.assessments[i].claim_ref === ref) return s.assessments[i];
  return undefined;
};
const openReview = (s: WorkspaceRouting, ref: string, kind: ReviewItem['kind']) => s.reviews.find((r) => r.claim_ref === ref && r.kind === kind && r.status !== 'disposed' && r.status !== 'closed');
const anyReview = (s: WorkspaceRouting, ref: string, kind: ReviewItem['kind']) => s.reviews.find((r) => r.claim_ref === ref && r.kind === kind);

function audit(s: WorkspaceRouting, ws: string, claim: string | null, actor: string, role: string, action: string, details: Record<string, unknown>, at: string) {
  s.audit.push({ audit_id: nid('raud'), workspace_id: ws, claim_ref: claim, actor_id: auditReference(actor), actor_role: role, action, details: auditMetadata(details) as Record<string, unknown>, at });
}

function reviewFrom(ws: string, a: AssessmentRecord, kind: ReviewItem['kind'], at: string, deadline: string, payment: ReviewItem['payment']): ReviewItem {
  const counted = a.checks.filter((c) => c.counted);
  return {
    review_id: nid(kind === 'red_pre_payout' ? 'rrev' : 'arev'), workspace_id: ws, claim_ref: a.claim_ref, policy_ref: a.policy_ref, kind,
    status: 'awaiting_review', owner: kind === 'red_pre_payout' ? 'Claims review team (pre-payout)' : 'Claims review team (after payment)',
    created_at: at, deadline_at: deadline, assessment_id: a.assessment_id, inputs_sha256: a.inputs_sha256, catalogue_version: a.catalogue_version,
    amount_cents: a.amount_cents,
    reasons: counted.map((c) => ({ rule_id: c.rule_id, rule_name: c.rule_name, detail: c.detail })),
    rules: counted.map((c) => c.rule_id),
    evidence: countedEvidence(a),
    related_policies: [...new Set(counted.flatMap((c) => c.related_policies))],
    required_verification: counted.map((c) => c.required_verification).filter((x): x is string => !!x),
    payment, actions: [], outcome: null, disposed_at: null, elapsed_minutes: null, elapsed_business_hours: null, assessment_changed: null,
  };
}

// Lookups for one pass over the whole book (ensureAssessed). Each answers exactly as the scans above
// (latest = last pushed; review lists keep push order, so the first match is the same), but in one step
// instead of a walk over every assessment for every claim (17 Dec 2026 load test: 2 s per page load).
type Lookups = {
  latest: Map<string, AssessmentRecord>;
  reviews: Map<string, ReviewItem[]>;
  firstPayment: Map<string, WorkspaceRouting['payments'][number]>;
};
function lookupsOf(s: WorkspaceRouting): Lookups {
  const latest = new Map<string, AssessmentRecord>();
  for (const a of s.assessments) latest.set(a.claim_ref, a);
  const reviews = new Map<string, ReviewItem[]>();
  for (const r of s.reviews) addReview(reviews, r);
  const firstPayment = new Map<string, WorkspaceRouting['payments'][number]>();
  for (const p of s.payments) if (!firstPayment.has(p.claim_ref)) firstPayment.set(p.claim_ref, p);
  return { latest, reviews, firstPayment };
}
function addReview(m: Map<string, ReviewItem[]>, r: ReviewItem) {
  const k = r.claim_ref + '\u0000' + r.kind;
  const list = m.get(k); if (list) list.push(r); else m.set(k, [r]);
}
const reviewsOf = (l: Lookups, ref: string, kind: ReviewItem['kind']) => l.reviews.get(ref + '\u0000' + kind) ?? [];
const openIn = (l: Lookups, ref: string, kind: ReviewItem['kind']) => reviewsOf(l, ref, kind).find((r) => r.status !== 'disposed' && r.status !== 'closed');

function maybeAmberItem(s: WorkspaceRouting, ws: string, ref: string, at: string, actor: string, role: string, l?: Lookups) {
  const a = l ? l.latest.get(ref) : latestFor(s, ref);
  const pay = l ? l.firstPayment.get(ref) : s.payments.find((p) => p.claim_ref === ref);
  if (!a || a.light !== 'amber' || !pay || (l ? reviewsOf(l, ref, 'amber_post_payment')[0] : anyReview(s, ref, 'amber_post_payment'))) return;
  const due = addSaBusinessDays(pay.paid_at, s.catalogue.review.amber_review_business_days).toISOString();
  const item = reviewFrom(ws, a, 'amber_post_payment', at, due, { status: 'paid', paid_at: pay.paid_at, amount_paid_cents: pay.amount_paid_cents, payment_ref: pay.payment_ref });
  s.reviews.push(item);
  if (l) addReview(l.reviews, item);
  audit(s, ws, ref, actor, role, 'routing.amber_review_created', { review_id: item.review_id, rules: item.rules, payment_ref: pay.payment_ref, payment_date_unchanged: pay.paid_at }, at);
}

/** Assess every claim in the workspace. Idempotent: unchanged inputs add nothing. */

/**
 * CT-PERF-01, wedged (27 Dec ruling): this used to run a FULL assessment pass synchronously
 * inside whichever handler called it. On a 10k-claim book one stamp miss held every request
 * on the event loop for minutes (RSS 146MB -> 1115MB in the probe). Structural rule now:
 * NO unbounded work on a request path. The handler calls this, gets an answer from the
 * space's current state immediately, and any needed pass runs in the background in
 * time-sliced chunks (kickAssessmentPass below). Claims without an assessment row yet are
 * the grey "not fully assessed" data-gap state: never green, never red.
 *
 * Returns in_progress when the space does not yet cover the current inputs, so the response
 * can say so honestly instead of presenting a half-assessed book as clean.
 */
export function ensureAssessed(
  ws: string, claims: ClaimPreviewRecord[], at: string, withScenarios = true, opts: { allowPass?: boolean } = {},
): { added: number; skipped?: boolean; in_progress?: boolean } {
  const s = space(ws);
  const stamp = claimsStamp(claims, withScenarios, String(s.catalogue.version));
  if (!stampProbeLogged.has(ws) && s.assess_watermark?.stamp !== stamp && opts.allowPass !== false) {
    // Stamp probe (27 Dec), one line per workspace per boot: WHY the cheap skip missed.
    // On a fresh boot it always misses — there is no watermark yet because nothing has been
    // assessed — so the first read kicks the bounded background pass and answers grey. The
    // stamp is an optimisation, never a safety control; the bounded pass is the control.
    stampProbeLogged.add(ws);
    console.log(`[claim-routing] stamp probe on ${ws}: watermark ${s.assess_watermark ? `stamp ${s.assess_watermark.stamp === stamp ? 'MATCH (unexpected here)' : `MISMATCH (stored ${(s.assess_watermark.stamp || '').slice(0, 12)}, current ${stamp.slice(0, 12)})`}` : 'absent — fresh boot, nothing assessed yet'}; claims ${claims.length}, assessments on file ${s.assessments.length}. A bounded background pass is starting; this read answers from the current state.`);
  }
  if (s.assess_watermark?.stamp === stamp) {
    // CT-PERF-01: nothing that feeds an assessment changed since the last full pass — the pass
    // would add zero records after recomputing (and re-hashing) every claim. Skip it;
    // the cheap, idempotent payment-driven amber review settle still runs.
    if (s.payments.length) {
      const l = lookupsOf(s);
      for (const p of s.payments) maybeAmberItem(s, ws, p.claim_ref, at, 'system', 'claimtrace_rules', l);
    }
    return { added: 0, skipped: true };
  }
  // The stamp misses: there is unassessed or re-assessable work, and the grey rows in the
  // response carry exactly that message. The work itself happens OFF the request path.
  // A signed-out throwaway visitor must never kick work that could grow the store, and a
  // visitor must never grow it either: they read the space as it is, grey rows and all
  // (nothing is progressing for them, so in_progress stays false).
  if (opts.allowPass === false) return { added: 0 };
  const running = runningPasses.get(ws);
  if (running) {
    if (running.stamp === stamp) return { added: 0, in_progress: true };
    // Inputs changed under a running pass. Its next slice sees the state stamp move and
    // aborts without writing; the fresh state below restarts from claim 0 honestly.
  }
  // One checkpoint per pass, committed atomically with the space: cursor + stamp ride in
  // the same persisted row, so a killed pass resumes and never duplicates an audit row.
  s.assess_pass = { stamp, cursor: 0, total: claims.length, started_at: at, with_scenarios: withScenarios };
  persist(ws);
  const pass: RunningPass = { ws, stamp, claims, at, withScenarios, facts: null, book: null, lastCheckpointAt: 0, warnedCeiling: false, done: Promise.resolve() };
  runningPasses.set(ws, pass);
  pass.done = kickAssessmentPass(pass).then(() => undefined);
  void pass.done;
  return { added: 0, in_progress: true };
}

/**
 * Creation-time seeding for sample books (synthetic hosts only, called by server.ts when a
 * visitor workspace is created, at boot for the original workspace, and when the sample book
 * is loaded): work the book's lights out onto its records once, synchronously, so every later
 * read - signed-out visitor or signed-in user - finds the same assessed statuses. No read path
 * is special-cased: the routes above stay pure reads (a visitor still never kicks the pass).
 * Same loop as the background pass tail, no slices or checkpoints; the workspace is not marked
 * dirty, so seeding alone writes nothing to the routing store.
 */
function assessSampleBookNow(ws: string, claims: ClaimPreviewRecord[], withScenarios: boolean, at: string): void {
  if (claims.length > 1000) return; // safety bound: synchronous work only for the small demo book
  const s = space(ws);
  const stamp = claimsStamp(claims, withScenarios, String(s.catalogue.version));
  if (s.assess_watermark?.stamp === stamp) return;
  const l = lookupsOf(s);
  const enriched = markInvoiceDuplicates(markDoctorClusters(claims.map((c) => factsFromPreview(c))).map((f) => withDocumentFacts(f)));
  const book = bookFromFacts(enriched);
  for (const f of enriched) assessOne(s, l, ws, f, book, 'claim_book', at);
  for (const u of universe([], withScenarios)) {
    if (u.source !== 'scenario_book') continue;
    assessOne(s, l, ws, u.facts, u.book, 'scenario_book', at);
  }
  for (const sc of withScenarios ? SCENARIOS : []) {
    if (!sc.payment || l.firstPayment.has(sc.facts.claim_ref)) continue;
    s.payments.push({ workspace_id: ws, claim_ref: sc.facts.claim_ref, status: 'paid', ...sc.payment, recorded_by: 'synthetic-scenario-book', recorded_at: at, source: 'scenario_book' });
    l.firstPayment.set(sc.facts.claim_ref, s.payments[s.payments.length - 1]);
    audit(s, ws, sc.facts.claim_ref, 'synthetic-scenario-book', 'insurer_system', 'routing.payment_recorded', { payment_ref: sc.payment.payment_ref, paid_at: sc.payment.paid_at, executed_by_claimtrace: false }, at);
  }
  for (const pay of s.payments) maybeAmberItem(s, ws, pay.claim_ref, at, 'system', 'claimtrace_rules', l);
  s.assess_watermark = { stamp, at };
  delete s.assess_pass;
}

/** Seed one workspace's routing space from its sample records (see assessSampleBookNow). */
export function seedSampleRoutingBook(ws: string, claims: ClaimPreviewRecord[], withScenarios: boolean): void {
  // Version 0 = "known absent": hydrate must not drop the seeded in-memory space for lack of a row.
  if (!versions.has(ws)) versions.set(ws, 0);
  assessSampleBookNow(ws, claims, withScenarios, new Date().toISOString());
}

interface RunningPass {
  ws: string;
  stamp: string;
  claims: ClaimPreviewRecord[];
  at: string;
  withScenarios: boolean;
  /** Whole-book facts (with certifier clusters and the policy book), built once at the start. */
  facts: RoutingFacts[] | null;
  book: PolicyBook | null;
  lastCheckpointAt: number;
  warnedCeiling: boolean;
  /** Resolves when this pass finishes, stops or aborts (test + ops drain hook). */
  done: Promise<void>;
}

/** Passes currently running on THIS server, keyed by workspace. One pass per workspace at a time. */
const runningPasses = new Map<string, RunningPass>();
/** The stamp probe logs once per workspace per boot, not on every read. */
const stampProbeLogged = new Set<string>();

/**
 * Test and ops hook: resolves when every pass currently running on this server has finished,
 * stopped or aborted. Resolves immediately when none is running. Never used on a request path.
 */
export function assessmentPassesIdle(): Promise<void> {
  return Promise.all([...runningPasses.values()].map((p) => p.done)).then(() => undefined);
}

/**
 * Health hook (wedge criterion 2): answers in O(running passes) from memory only — it never
 * hydrates a workspace, so /api/health keeps answering <200ms mid-pass and reports degraded
 * with the reason instead of lying that everything is fine while routes answer from a
 * half-assessed book.
 */
export function assessmentPassStatus(): {
  active: boolean;
  passes: Array<{ workspace_id: string; assessed: number; total: number; started_at: string }>;
} {
  const passes: Array<{ workspace_id: string; assessed: number; total: number; started_at: string }> = [];
  for (const p of runningPasses.values()) {
    const s = spaces.get(p.ws); // cached copy only — never I/O on the health path
    const st = s?.assess_pass && s.assess_pass.stamp === p.stamp ? s.assess_pass : null;
    passes.push({ workspace_id: p.ws, assessed: st?.cursor ?? 0, total: st?.total ?? p.claims.length, started_at: st?.started_at ?? p.at });
  }
  return { active: passes.length > 0, passes };
}

/** One claim's assessment, applied to the space exactly as the old synchronous loop did. */
function assessOne(
  s: WorkspaceRouting, l: Lookups, ws: string, facts: RoutingFacts, book: PolicyBook,
  source: 'claim_book' | 'scenario_book', at: string,
): boolean {
  const a = assessClaim(facts, book, s.catalogue);
  const prev = l.latest.get(a.claim_ref);
  if (prev && prev.inputs_sha256 === a.inputs_sha256) return false;
  const rec: AssessmentRecord = { ...a, assessment_id: nid('asmt'), workspace_id: ws, source, assessed_at: at };
  s.assessments.push(rec); l.latest.set(rec.claim_ref, rec);
  audit(s, ws, a.claim_ref, 'system', 'claimtrace_rules', 'routing.assessed', {
    assessment_id: rec.assessment_id, light: a.light, completeness: a.completeness, route: a.recommended_route,
    catalogue_version: a.catalogue_version, inputs_sha256: a.inputs_sha256, previous_light: prev?.light ?? null, engine: a.engine,
  }, at);
  const red = openIn(l, a.claim_ref, 'red_pre_payout');
  if (a.light === 'red') {
    if (red) { red.assessment_id = rec.assessment_id; red.inputs_sha256 = a.inputs_sha256; red.catalogue_version = a.catalogue_version; red.assessment_changed = null; }
    else if (!reviewsOf(l, a.claim_ref, 'red_pre_payout')[0] || prev?.light !== 'red') {
      const item = reviewFrom(ws, rec, 'red_pre_payout', at, addBusinessHours(at, s.catalogue.review.red_review_business_hours), null);
      s.reviews.push(item); addReview(l.reviews, item);
      audit(s, ws, a.claim_ref, 'system', 'claimtrace_rules', 'routing.red_review_created', { review_id: item.review_id, rules: item.rules, deadline_at: item.deadline_at, ppr_clock_paused: false }, at);
    }
  } else if (red) {
    red.assessment_changed = `Reassessed ${at.slice(0, 10)} as ${ROUTE_DISPLAY[a.light].label}. A person still closes this review.`;
  }
  const amber = openIn(l, a.claim_ref, 'amber_post_payment');
  if (amber && a.light !== 'amber') amber.assessment_changed = `Reassessed ${at.slice(0, 10)} as ${ROUTE_DISPLAY[a.light].label}. A person still closes this review.`;
  return true;
}

/**
 * The background assessment pass. Time-sliced (CLAIMTRACE_assessTuning.sliceMs, default 120ms of
 * work per slice, then the event loop breathes), memory-aware (backs off approaching
 * CLAIMTRACE_ASSESS_HEAP_MB, default 1536MB heap), and checkpointed: cursor + stamp live in
 * the space and are committed with the assessments they cover, so a pass killed at 60%
 * resumes from 60% and never writes an audit row twice. Red reviews are created as the
 * chunks that found them commit, so the safety property holds incrementally, not at the end.
 */
async function kickAssessmentPass(p: RunningPass): Promise<void> {
  await yieldTick(); // the request that kicked this pass builds its snapshot first
  const largeBook = p.claims.length > 200;
  const sliceCap = largeBook ? Math.max(80, Math.min(250, Math.floor(p.claims.length / 20))) : Math.max(1, p.claims.length);
  const sliceBudget = () => Math.max(5, Math.min(assessTuning.sliceMs, 25));
  const breath = () => (largeBook ? yieldDelay(30) : yieldTick());
  const commitCheckpoint = () => locked(p.ws, async () => {
    if (runningPasses.get(p.ws) !== p) return;
    persist(p.ws);
    await commit(p.ws);
  }).catch(() => undefined);
  try {
    if (runningPasses.get(p.ws) !== p) return;
    let s: WorkspaceRouting | null = null;
    let l: Lookups | null = null;
    // Main loop, resumed from the committed checkpoint.
    for (;;) {
      if (runningPasses.get(p.ws) !== p) return;
      const cur = spaces.get(p.ws);
      if (!cur) return;
      if (cur !== s || !l) { s = cur; l = lookupsOf(s); }
      const st = s.assess_pass;
      if (!st || st.stamp !== p.stamp || s.assess_watermark?.stamp === p.stamp) return; // replaced or completed elsewhere
      const heap = process.memoryUsage().heapUsed;
      if (heap > assessTuning.heapCeilingMb * 1024 * 1024) {
        // At the ceiling: stop claiming memory, give GC room, checkpoint where we are.
        if (!p.warnedCeiling) { console.warn(`[claim-routing] assessment pass on ${p.ws} at the memory ceiling (${Math.round(heap / 1048576)}MB heap); checkpointing and yielding until it drops.`); p.warnedCeiling = true; }
        await commitCheckpoint();
        await yieldDelay(500);
        continue;
      }
      // Whole-book pre-pass: per-claim facts plus the two cross-claim inputs (certifier
      // clusters need every claim's doctor; the policy book needs every claim's account).
      // Time-sliced at sliceBudget() so small books run in one turn while 10k+ books never block.
      if (!p.facts || !p.book) {
        const raw: RoutingFacts[] = [];
        let sliceEnd = performance.now() + sliceBudget();
        for (const c of p.claims) {
          raw.push(factsFromPreview(c));
          if (performance.now() >= sliceEnd) {
            await yieldTick();
            if (runningPasses.get(p.ws) !== p) return;
            sliceEnd = performance.now() + sliceBudget();
          }
        }
        const clustered = markDoctorClusters(raw);
        if (performance.now() >= sliceEnd) {
          await yieldTick();
          if (runningPasses.get(p.ws) !== p) return;
          sliceEnd = performance.now() + sliceBudget();
        }
        const enriched: RoutingFacts[] = [];
        for (const f of clustered) {
          enriched.push(withDocumentFacts(f));
          if (performance.now() >= sliceEnd) {
            await yieldTick();
            if (runningPasses.get(p.ws) !== p) return;
            sliceEnd = performance.now() + sliceBudget();
          }
        }
        p.facts = enriched;
        p.book = bookFromFacts(enriched);
        if (performance.now() >= sliceEnd) {
          await yieldTick();
          continue;
        }
      }
      const sliceEnd = performance.now() + sliceBudget();
      const sliceStop = Math.min(p.facts.length, st.total, st.cursor + sliceCap);
      let i = st.cursor;
      for (; i < sliceStop && performance.now() < sliceEnd; i++) assessOne(s, l, p.ws, p.facts[i], p.book, 'claim_book', p.at);
      const done = i >= p.facts.length || i >= st.total;
      st.cursor = i;
      if (done) break;
      if (Date.now() - p.lastCheckpointAt >= assessTuning.checkpointMs) {
        await commitCheckpoint(); // conflict: another server owns the row; our state is stale
        p.lastCheckpointAt = Date.now();
        if (runningPasses.get(p.ws) !== p) return;
      }
      await breath(); // the event loop breathes between every slice, committed or not
    }
    // Idempotent tail, shared with the old synchronous path: the fictional scenario book is
    // a fixed handful of claims; its payments and the amber settle run once, after the book.
    if (runningPasses.get(p.ws) !== p || !spaces.has(p.ws)) return;
    s = space(p.ws); l = lookupsOf(s);
    for (const u of universe([], p.withScenarios)) {
      if (u.source !== 'scenario_book') continue;
      assessOne(s, l, p.ws, u.facts, u.book, 'scenario_book', p.at);
    }
    for (const sc of p.withScenarios ? SCENARIOS : []) {
      if (!sc.payment || l.firstPayment.has(sc.facts.claim_ref)) continue;
      s.payments.push({ workspace_id: p.ws, claim_ref: sc.facts.claim_ref, status: 'paid', ...sc.payment, recorded_by: 'synthetic-scenario-book', recorded_at: p.at, source: 'scenario_book' });
      l.firstPayment.set(sc.facts.claim_ref, s.payments[s.payments.length - 1]);
      audit(s, p.ws, sc.facts.claim_ref, 'synthetic-scenario-book', 'insurer_system', 'routing.payment_recorded', { payment_ref: sc.payment.payment_ref, paid_at: sc.payment.paid_at, executed_by_claimtrace: false }, p.at);
    }
    for (const pay of s.payments) maybeAmberItem(s, p.ws, pay.claim_ref, p.at, 'system', 'claimtrace_rules', l);
    // Final honesty check: if the inputs moved while we worked, do NOT stamp — the next
    // read sees the miss and a fresh pass starts from claim 0 with the new inputs.
    const finalStamp = claimsStamp(p.claims, p.withScenarios, String(s.catalogue.version));
    if (finalStamp !== p.stamp || s.assess_pass?.stamp !== p.stamp) { console.warn(`[claim-routing] assessment pass on ${p.ws} finished against changed inputs; not stamping (a fresh pass will start).`); return; }
    s.assess_watermark = { stamp: p.stamp, at: p.at };
    delete s.assess_pass;
    await commitCheckpoint();
    console.log(`[claim-routing] assessment pass on ${p.ws} complete: ${s.assessments.length} assessed claims on file, inputs stamped ${p.stamp.slice(0, 12)}.`);
  } catch (e) {
    console.error(`[claim-routing] assessment pass on ${p.ws} stopped: ${(e as Error).message}. The checkpoint stays; the next read resumes it.`);
  } finally {
    if (runningPasses.get(p.ws) === p) runningPasses.delete(p.ws);
  }
}

export interface Metrics {
  total: number;
  counts: Record<'green' | 'amber' | 'red' | 'not_assessed', number>;
  /** Rand exposure per light: the claim amount on each claim's latest assessment, summed. */
  value_cents: Record<'green' | 'amber' | 'red' | 'not_assessed', number>;
  percent: Record<'green' | 'amber' | 'red' | 'not_assessed', number | null>;
  red_awaiting_review: number;
  red_median_review_minutes: number | null;
  amber_outstanding: number;
  amber_completed: number;
  reviewer_outcomes: Record<string, number>;
  red_cleared: number;
  red_disposed: number;
  red_cleared_rate: number | null;
  confirmed_irregularities: number;
  paid_without_intervention: number;
  suspected_exposure_cents: number;
  confirmed_savings_cents: null;
  recovered_cents: null;
  money_note: string;
}

/**
 * Claims whose latest assessment came from the made-up scenario book. A real organisation's workspace
 * may still hold some from before 18 Dec 2026 (the book was added to every workspace on a sample-data
 * server). They are hidden from its tables, figures and actions; nothing is deleted, and its audit
 * trail keeps every entry.
 */
export function scenarioRefsIn(ws: string): Set<string> {
  const latest = new Map<string, AssessmentRecord>();
  for (const a of space(ws).assessments) latest.set(a.claim_ref, a);
  return new Set([...latest.values()].filter((a) => a.source === 'scenario_book').map((a) => a.claim_ref));
}

export function metricsFor(ws: string, hidden: ReadonlySet<string> = new Set(), book?: ReadonlyArray<ClaimPreviewRecord>): Metrics {
  const all = space(ws);
  const s = hidden.size
    ? { ...all, assessments: all.assessments.filter((a) => !hidden.has(a.claim_ref)), reviews: all.reviews.filter((r) => !hidden.has(r.claim_ref)), payments: all.payments.filter((p) => !hidden.has(p.claim_ref)) }
    : all;
  const latest = new Map<string, AssessmentRecord>();
  for (const a of s.assessments) latest.set(a.claim_ref, a);
  const counts = { green: 0, amber: 0, red: 0, not_assessed: 0 };
  const valueCents = { green: 0, amber: 0, red: 0, not_assessed: 0 };
  for (const a of latest.values()) { counts[a.light]++; valueCents[a.light] += a.amount_cents; }
  // Wedge fix: claims in the book that no assessment has covered yet are the grey
  // not_assessed bucket — counted from the book, never folded into green. (Engine
  // not-fully-assessed rows are already in latest; only book-only rows are added here.)
  let bookOnlyGrey = 0;
  if (book) for (const c of book) if (!hidden.has(c.claim_id) && !latest.has(c.claim_id)) { bookOnlyGrey++; counts.not_assessed++; valueCents.not_assessed += Math.round(Number(c.claim_amount || 0) * 100); }
  const total = latest.size + bookOnlyGrey;
  const pct = (n: number) => (total ? Math.round((n / total) * 1000) / 10 : null);
  const reds = s.reviews.filter((r) => r.kind === 'red_pre_payout');
  const ambers = s.reviews.filter((r) => r.kind === 'amber_post_payment');
  const disposed = reds.filter((r) => r.status === 'disposed');
  const cleared = disposed.filter((r) => r.outcome === 'clear_for_normal_processing');
  const outcomes: Record<string, number> = {};
  for (const r of s.reviews) if (r.outcome) outcomes[r.outcome] = (outcomes[r.outcome] ?? 0) + 1;
  const redClaims = new Set(reds.map((r) => r.claim_ref));
  return {
    total, counts, value_cents: valueCents,
    percent: { green: pct(counts.green), amber: pct(counts.amber), red: pct(counts.red), not_assessed: pct(counts.not_assessed) },
    red_awaiting_review: reds.filter((r) => r.status === 'awaiting_review' || r.status === 'in_progress').length,
    red_median_review_minutes: median(disposed.map((r) => r.elapsed_minutes ?? 0)),
    amber_outstanding: ambers.filter((r) => r.status !== 'closed').length,
    amber_completed: ambers.filter((r) => r.status === 'closed').length,
    reviewer_outcomes: outcomes,
    red_cleared: cleared.length, red_disposed: disposed.length,
    red_cleared_rate: disposed.length ? Math.round((cleared.length / disposed.length) * 1000) / 10 : null,
    confirmed_irregularities: s.reviews.filter((r) => r.actions.some((x) => x.confirmed_irregularity === true)).length,
    paid_without_intervention: s.payments.filter((p) => !redClaims.has(p.claim_ref)).length,
    suspected_exposure_cents: reds.filter((r) => r.status !== 'disposed' || r.outcome === 'refer_for_investigation' || r.outcome === 'escalate_for_authorised_decision').reduce((t, r) => t + r.amount_cents, 0),
    confirmed_savings_cents: null, recovered_cents: null,
    money_note: 'Suspected exposure is the claim value on red reviews not cleared. It is not a saving. Confirmed savings live in the savings ledger and recovered money in recovery cases; neither is counted here.',
  };
}

// ---- HTTP -------------------------------------------------------------------

const RED_ACTIONS: Record<RedDisposition, { cap: Capability; status: HumanReviewStatus; final: boolean }> = {
  clear_for_normal_processing: { cap: 'red_review_clear', status: 'disposed', final: true },
  request_verification: { cap: 'red_review_act', status: 'in_progress', final: false },
  refer_for_investigation: { cap: 'red_review_act', status: 'disposed', final: true },
  escalate_for_authorised_decision: { cap: 'red_review_act', status: 'disposed', final: true },
};
const AMBER_ACTIONS: Record<AmberAction, { status: HumanReviewStatus; final: boolean }> = {
  mark_reviewed: { status: 'in_progress', final: false },
  innocent_explanation: { status: 'closed', final: true },
  request_investigation: { status: 'in_progress', final: false },
  refer_for_recovery_assessment: { status: 'closed', final: true },
  close_with_reason: { status: 'closed', final: true },
};

const boundedText = (v: unknown, min: number, max: number): v is string => typeof v === 'string' && v.trim().length >= min && v.length <= max && !/[\u0000-\u0008\u000b-\u001f\u007f]/.test(v);
const refList = (v: unknown): string[] | null => (v === undefined ? [] : Array.isArray(v) && v.length <= 50 && v.every((x) => boundedText(x, 1, 256)) ? [...new Set(v as string[])] : null);

/**
 * The evidence a clearing decision may cite for a claim: what the assessment cites plus the
 * claim's attached documents. Wired when the router initialises so the decision API outside
 * this file (POST /api/decisions) enforces the same rule (Step 2, F4).
 */
let evidenceUniverseFor: ((claimRef: string) => string[] | null) = () => null;
export function claimEvidenceUniverse(claimRef: string): string[] {
  return evidenceUniverseFor(claimRef) ?? [];
}

/** Every evidence_ref nested in a facts object (declared links, nested records). */
function collectEvidenceRefs(value: unknown, out: Set<string>): void {
  if (!value || typeof value !== 'object') return;
  if (Array.isArray(value)) { for (const v of value) collectEvidenceRefs(v, out); return; }
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (k === 'evidence_ref' && typeof v === 'string' && v) out.add(v);
    else if (v && typeof v === 'object') collectEvidenceRefs(v, out);
  }
}

/** Actions that clear or close a finding (Step 2, F4): each needs at least one cited piece of evidence. */
const CLEARING_DISPOSITIONS = new Set<string>(['clear_for_normal_processing', 'innocent_explanation', 'close_with_reason']);

/** `extra_roles`: grants held on top of `role` (only an organisation's creator has one: view-only routing_viewer). */
interface Who { user_id: string; role: SpecRole; tenant_id: string; extra_roles?: ExtraRole[]; /** Signed-out sample visitor (reader() marks it; a visitor never kicks an assessment pass). */ visitor?: true }

export function claimRoutingRoutes(deps: RoutingDeps): express.Router {
  const r = express.Router();
  const now = () => (deps.now ? deps.now() : new Date().toISOString());
  const env = deps.env ?? process.env;
  if (deps.assessTuning) tuneAssessmentPass(deps.assessTuning);
  /** Sample-data server? On the insurer's own data, no scenario book and no visitor view. */
  const syn = () => syntheticData(env);
  /** The scenario book for this request: sample-data server, and not a real organisation's workspace. */
  const withScenarios = (req: express.Request) => syn() && (deps.scenarios ? deps.scenarios(req) : true);
  /** Scenario claims this request must not see (left over in a real organisation's workspace). */
  const hiddenFor = (req: express.Request, ws: string): Set<string> => (withScenarios(req) ? new Set() : scenarioRefsIn(ws));
  r.use(rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: 'draft-8', legacyHeaders: false, keyGenerator: personKey, message: { error: { code: 'RATE_LIMITED', message: 'Too many routing requests. Wait a minute and try again.' } } }));
  const err = (res: express.Response, status: number, code: string, message: string) => res.status(status).json({ error: { code, message } });

  /**
   * Run one request against its workspace: load the workspace's own row, run the
   * handler, save any change, and only then send the response. A failed save
   * sends 503 (or 409 when another server wrote first) and keeps nothing.
   */
  const serve = (handler: (req: express.Request, res: express.Response) => unknown): express.RequestHandler => (req, res, next) => {
    const ws = deps.workspace();
    locked(ws, async () => {
      try { await hydrate(ws); } catch (e) {
        forget(ws);
        console.error(`[claim-routing] routing could not be loaded: ${(e as { code?: string }).code ?? (e as Error).message}`);
        err(res, 503, 'ROUTING_STORE_UNAVAILABLE', 'Claim routing could not be loaded from the database. Nothing was changed. Try again shortly.');
        return;
      }
      // A signed-out sample visitor on a workspace with no routing yet: work the lights out for this
      // answer only and keep nothing (no database row, no cached copy), so anonymous reads can never
      // grow the store. A workspace that already has routing is read exactly as before.
      const throwaway = visitor(req) !== null && !spaces.has(ws);
      const send = res.json.bind(res);
      let body: unknown; let held = false;
      res.json = ((b: unknown) => { body = b; held = true; return res; }) as typeof res.json;
      try { handler(req, res); } catch (e) { forget(ws); throw e; } finally { res.json = send; }
      if (throwaway) { forget(ws); if (held) send(body); return; }
      try { await commit(ws); } catch (e) {
        forget(ws);
        if (e instanceof RoutingConflict) { err(res, 409, 'ROUTING_CHANGED_ELSEWHERE', 'Another server changed claim routing for this workspace at the same moment. Nothing from this request was saved. Try again.'); return; }
        console.error(`[claim-routing] routing could not be saved: ${(e as { code?: string }).code ?? (e as Error).message}`);
        err(res, 503, 'ROUTING_STORE_UNAVAILABLE', 'Claim routing could not be saved to the database. Nothing from this request was kept. Try again shortly.');
        return;
      }
      if (held) send(body);
    }).catch(next);
  };

  // Synthetic only. No flag, header or variable turns this off.
  r.use((_req, res, next) => {
    if (!syntheticData(env) && !insurerData(env)) return err(res, 503, 'DATA_MODE_INVALID', 'This server has an unknown data mode. Ask your administrator to set CLAIMTRACE_DATA_MODE to synthetic or insurer.');
    res.setHeader('Cache-Control', 'private, no-store');
    next();
  });

  /**
   * Signed-out sample visitor: only when sign-in is switched off (allowed only on synthetic data)
   * and only for reading. With sign-in on, the one exception is publicSampleOverview below: an
   * explicitly requested sample preview on a sample host. Every other routing call needs a signed-in person. The desk switcher's
   * role maps to its account role. Every change still needs a signed-in person, so no disposition,
   * action, payment record or rule change is ever made by a visitor.
   */
  function visitor(req: express.Request): Who | null {
    if (!authUserOf(req) && publicSampleOverview(req)) return { user_id: 'signed-out-sample-visitor', role: 'claims_manager', tenant_id: 'sample' };
    if (authUserOf(req) || loginRequired(env) || (env.CLAIMTRACE_DATA_MODE || 'synthetic') !== 'synthetic') return null;
    const role = DEMO_ROLE_MAP[String(req.header('x-nahashield-role') || 'head_of_forensics')] ?? 'investigator';
    return { user_id: 'signed-out-sample-visitor', role, tenant_id: 'sample' };
  }
  /**
   * Sign-in on, signed out, sample-data host: the fictional Daily Triage rows for the visitor's own
   * sample book, one fictional claim's detail and the supporting evidence behind its findings, and
   * nothing else. Only GET /overview (with or without ?route=), GET /claims/:ref and
   * GET /claims/:ref/findings/:rule/evidence (22 Dec walkthrough: the workspace, the evidence viewer
   * and the dossier must be reachable in the preview). Every other routing read and every change
   * still needs a signed-in person, and a real insurer-data server never gets here. server.ts lets this one path through for
   * signed-out visitors on a synthetic-data host only, and each visitor has their own isolated
   * sample workspace, so no organisation's routing is ever shown. The lights are worked out by the
   * same code as for a signed-in claims manager, read-only, and nothing is kept (see serve()).
   */
  const SAMPLE_PREVIEW_READ = /^\/(?:overview|claims\/[A-Za-z0-9_-]{1,80}(?:\/findings\/[A-Za-z0-9_-]{1,40}\/evidence)?)$/;
  function publicSampleOverview(req: express.Request): boolean {
    // Only a browser that chose "Look around the sample workspace" carries ct_sample=1.
    const sampleVisitor = /(?:^|;\s*)ct_sample=1(?:;|$)/.test(String(req.headers.cookie || ''));
    return loginRequired(env) && syntheticData(env) && (env.CLAIMTRACE_DATA_MODE || 'synthetic') === 'synthetic'
      && req.method === 'GET' && SAMPLE_PREVIEW_READ.test(req.path) && !req.headers.authorization && sampleVisitor;
  }
  function reader(req: express.Request, res: express.Response): (Who & { visitor?: true }) | null {
    const v = visitor(req);
    return v ? { ...v, visitor: true } : who(req, res);
  }
  function who(req: express.Request, res: express.Response): Who | null {
    const auth = authUserOf(req);
    if (!auth || auth.via !== 'token') { err(res, 401, 'SIGN_IN_REQUIRED', 'Sign in to see claim routing.'); return null; }
    if (!isSpecRole(auth.user.role)) { err(res, 403, 'FORBIDDEN', 'Your role cannot use claim routing.'); return null; }
    const extra = cleanExtraRoles(auth.user.extra_roles);
    return { user_id: auth.user.user_id, role: auth.user.role, tenant_id: auth.user.tenant_id, ...(extra.length ? { extra_roles: extra } : {}) };
  }
  // Main role plus extra grants (rbacMatrix.ts). The creator's routing_viewer adds reading routes only;
  // every decision, payment record and rule change still needs the main role. Audit entries keep
  // recording the person and main role.
  const access = (w: Who, c: Capability) => accessWithExtras(w.role, w.extra_roles ?? [], c);
  const can = (w: Who, caps: Capability[]) => caps.some((c) => access(w, c) !== 'no');
  const full = (w: Who, caps: Capability[]) => caps.some((c) => access(w, c) === 'yes');
  /** A refused change is written to the security audit; nothing else changes. */
  function deny(res: express.Response, w: Who, ws: string, claim: string | null, attempted: string, needed: string) {
    const s = space(ws);
    audit(s, ws, claim, w.user_id, w.role, 'security.routing_action_denied', { attempted, needed, changed: false }, now());
    persist(ws);
    return err(res, 403, 'FORBIDDEN', `Your role (${w.role}) cannot ${needed}. Nothing was changed, and the attempt was recorded.`);
  }
  function replay(req: express.Request, res: express.Response, w: Who, ws: string): { done: true } | { done: false; save: (status: number, body: unknown) => void } {
    const key = String(req.headers['idempotency-key'] ?? '');
    if (!key || key.length > 200) { err(res, 400, 'IDEMPOTENCY_KEY_REQUIRED', 'A bounded Idempotency-Key header is required.'); return { done: true }; }
    const scope = sha([ws, w.user_id, req.method, req.path, key]);
    const payload = sha(req.body);
    const seen = space(ws).replays[scope];
    if (seen) {
      if (seen.payload_sha256 !== payload) { err(res, 409, 'IDEMPOTENCY_CONFLICT', 'This key was already used with a different request.'); return { done: true }; }
      res.status(seen.status).json(structuredClone(seen.body)); return { done: true };
    }
    return { done: false, save: (status, body) => { space(ws).replays[scope] = { payload_sha256: payload, status, body: structuredClone(body) }; persist(ws); } };
  }

  const VIEW: Capability[] = ['view_claim_indicators', 'record_payment_status'];

  /**
   * The claim exists in THIS request's visible universe: the insurer's book, or (on a sample
   * server, for a workspace that shows scenarios) the fictional scenario book. Used to give a
   * claim that exists but has no assessment yet its own honest refusal, distinct from
   * NOT_FOUND, which means the claim is not in this workspace at all.
   */
  const claimInUniverse = (req: express.Request, ref: string, book: ReadonlyArray<ClaimPreviewRecord> = deps.claims()) =>
    book.some((c) => c.claim_id === ref) || (withScenarios(req) && SCENARIOS.some((s) => s.facts.claim_ref === ref));

  /** One claim's facts without building or hashing the whole 10k book (timing + evidence citations). */
  const singleClaimFacts = (claimRef: string, book: ReadonlyArray<ClaimPreviewRecord>, allowScenarios: boolean): RoutingFacts | null => {
    const row = book.find((c) => c.claim_id === claimRef);
    if (row) return withDocumentFacts(factsFromPreview(row));
    if (allowScenarios) {
      const sc = SCENARIOS.find((x) => x.facts.claim_ref === claimRef);
      if (sc) return withDocumentFacts(sc.facts);
    }
    return null;
  };

  /** Every evidence reference an assessment cites, with a fingerprint of the stored reference. */
  const evidenceIndexOf = (ws: string, a: AssessmentRecord) => {
    const seen = new Map<string, { ref: string; label: string; rule_ids: string[]; sha256: string }>();
    for (const c of a.checks) for (const e of c.evidence) {
      const cur = seen.get(e.ref) ?? { ref: e.ref, label: e.label, rule_ids: [] as string[], sha256: sha([ws, a.claim_ref, e.ref]) };
      if (!cur.rule_ids.includes(c.rule_id)) cur.rule_ids.push(c.rule_id);
      seen.set(e.ref, cur);
    }
    return [...seen.values()];
  };

  // Step 2 (F4): one universe for every clearing decision on this workspace — assessment
  // citations plus the claim's attached documents. Read-only: it never assesses or writes.
  evidenceUniverseFor = (claimRef: string) => {
    try {
      const ws = deps.workspace();
      const s = space(ws);
      const out = new Set(claimDocuments(claimRef).map((d) => d.evidence_ref));
      const a = latestFor(s, claimRef);
      if (a) for (const e of evidenceIndexOf(ws, a)) out.add(e.ref);
      const f = singleClaimFacts(claimRef, deps.claims(), syn());
      if (f) collectEvidenceRefs(f, out);
      return [...out];
    } catch {
      return null;
    }
  };

  /**
   * Per-request row lookups: built ONCE from a single `deps.claims()` snapshot. Calling
   * `deps.claims()` inside `rowOf` ran `store.getSnapshot()` (`structuredClone` of the entire
   * 10k-claim store) once per row — 10,000 full-store clones per `/overview`, wedging the loop
   * even when the assessment watermark already matched (live-rig probe, 27 Dec).
   */
  type RowIndex = {
    lastReview: Map<string, ReviewItem>;
    firstPay: Map<string, WorkspaceRouting['payments'][number]>;
    aliasByRef: Map<string, string | undefined>;
  };
  const rowIndexOf = (s: WorkspaceRouting, book: ReadonlyArray<ClaimPreviewRecord>): RowIndex => {
    const lastReview = new Map<string, ReviewItem>();
    for (const r of s.reviews) lastReview.set(r.claim_ref, r);
    const firstPay = new Map<string, WorkspaceRouting['payments'][number]>();
    for (const p of s.payments) if (!firstPay.has(p.claim_ref)) firstPay.set(p.claim_ref, p);
    const aliasByRef = new Map<string, string | undefined>();
    for (const c of book) aliasByRef.set(c.claim_id, c.deceased_alias);
    return { lastReview, firstPay, aliasByRef };
  };

  const rowOf = (a: AssessmentRecord, idx: RowIndex) => {
    const review = idx.lastReview.get(a.claim_ref) ?? null;
    const pay = idx.firstPay.get(a.claim_ref) ?? null;
    // Step 5: the insured's display name (book alias, or the scenario's fictional name) and how
    // many checks could not verify — the table states the reason once, plus "+N not verified".
    const insured_name = a.source === 'scenario_book'
      ? scenarioInsuredName(a.claim_ref)
      : idx.aliasByRef.get(a.claim_ref);
    const unverified_count = a.checks.filter((c) => c.simulated || c.status === 'source_unavailable' || c.status === 'info_missing' || c.status === 'incomplete').length;
    return {
      claim_ref: a.claim_ref, policy_ref: a.policy_ref, amount_cents: a.amount_cents, source: a.source, insured_name, unverified_count,
      light: a.light, display: ROUTE_DISPLAY[a.light], line: oneLine(a), completeness: a.completeness,
      recommended_route: a.recommended_route, also_check_data: a.also_check_data,
      counted_hard: a.counted_hard, counted_soft: a.counted_soft, catalogue_version: a.catalogue_version, assessed_at: a.assessed_at,
      human_review_status: review ? review.status : 'none' as HumanReviewStatus,
      review_id: review?.review_id ?? null, review_kind: review?.kind ?? null,
      payment_status: pay ? 'paid' : 'not_recorded', paid_at: pay?.paid_at ?? null,
    };
  };

  /**
   * Wedge fix: the row shape for a claim that is in the book but that no assessment has
   * covered yet — the grey data-gap state. Never a clean pass (it has no checks), never a
   * fraud signal (it raises no flags): it says exactly what is true, the pass has not
   * reached this claim.
   */
  const rowNotAssessedOf = (c: ClaimPreviewRecord, idx: RowIndex) => {
    const review = idx.lastReview.get(c.claim_id) ?? null;
    const pay = idx.firstPay.get(c.claim_id) ?? null;
    return {
      claim_ref: c.claim_id, policy_ref: c.policy_ref,
      amount_cents: Math.round(Number(c.claim_amount || 0) * 100),
      source: 'claim_book' as const, insured_name: c.deceased_alias ?? null, unverified_count: 0,
      light: 'not_assessed' as RouteLight, display: ROUTE_DISPLAY.not_assessed,
      line: 'Not fully assessed yet. The background assessment works through the book; this row shows its colour once assessed. Not a clean pass, not a fraud signal.',
      completeness: null, recommended_route: null, also_check_data: false,
      counted_hard: [] as string[], counted_soft: [] as string[], catalogue_version: null, assessed_at: null,
      human_review_status: review ? review.status : 'none' as HumanReviewStatus,
      review_id: review?.review_id ?? null, review_kind: review?.kind ?? null,
      payment_status: pay ? 'paid' : 'not_recorded', paid_at: pay?.paid_at ?? null,
    };
  };

  r.get('/overview', serve((req, res) => {
    const w = reader(req, res); if (!w) return;
    if (!can(w, VIEW)) return err(res, 403, 'FORBIDDEN', 'Your role cannot see claim routing. Claims managers, assessors and investigators can. An administrator can add one in Settings, including a second login for themselves.');
    const ws = deps.workspace();
    const book = deps.claims();
    // Wedge fix: the overview answers from the space's current state, immediately. A pass
    // that is needed runs off the request path; rows it has not reached yet are grey.
    const assessment = ensureAssessed(ws, book, now(), withScenarios(req), { allowPass: w.visitor !== true });
    const s = space(ws);
    const hidden = hiddenFor(req, ws);
    const latest = new Map<string, AssessmentRecord>();
    for (const a of s.assessments) if (!hidden.has(a.claim_ref)) latest.set(a.claim_ref, a);
    // Signed out with sign-in on (sample host only): the four totals for Daily Triage, never a claim
    // row or a review. Opening any claim still needs a signed-in person.
    const signedOutSummary = !authUserOf(req) && publicSampleOverview(req);
    const summaryOnly = !full(w, VIEW);
    const order = { red: 0, amber: 1, not_assessed: 2, green: 3 };
    // ?route=red narrows the rows on the server, so the list a person opens is
    // exactly the claims behind that tile. The counts stay the whole book's.
    const wanted = String(req.query.route ?? '');
    const route = (wanted === 'red' || wanted === 'amber' || wanted === 'green' || wanted === 'not_assessed') ? wanted : null;
    const allRows = summaryOnly ? [] : (() => {
      const idx = rowIndexOf(s, book);
      const sorted = [...latest.values()].sort((a, b) => order[a.light] - order[b.light] || a.claim_ref.localeCompare(b.claim_ref));
      const rows = (route ? sorted.filter((a) => a.light === route) : sorted).map((a) => rowOf(a, idx));
      // Wedge fix: the overview is the union of the book and what is assessed so far. A claim
      // the pass has not reached yet appears as the grey not_assessed row, never silently
      // missing — a half-assessed book must not look like a clean, empty one.
      const grey = !route || route === 'not_assessed'
        ? book.filter((c) => !hidden.has(c.claim_id) && !latest.has(c.claim_id)).map((c) => rowNotAssessedOf(c, idx))
        : [];
      return [...rows, ...grey].sort((a, b) => order[a.light] - order[b.light] || a.claim_ref.localeCompare(b.claim_ref));
    })();
    res.json({
      synthetic: syn(), label: syn() ? 'SYNTHETIC DATA, no real people' : 'Your organisation\'s claims',
      catalogue: { catalogue_id: s.catalogue.catalogue_id, version: s.catalogue.version, effective_date: s.catalogue.effective_date },
      metrics: metricsFor(ws, hidden, book),
      route,
      assessment_in_progress: assessment.in_progress === true,
      claims: allRows,
      reviews: summaryOnly ? [] : s.reviews.filter((x) => !hidden.has(x.claim_ref)).map((x) => ({ ...x, display: ROUTE_DISPLAY[x.kind === 'red_pre_payout' ? 'red' : 'amber'] })),
      // A signed-out sample visitor can read but never act.
      permissions: w.visitor
        ? { red_clear: false, red_act: false, amber_act: false, record_payment: false, change_rules: false }
        : {
          red_clear: full(w, ['red_review_clear']), red_act: full(w, ['red_review_act']), amber_act: full(w, ['amber_review_act']),
          record_payment: full(w, ['record_payment_status']), change_rules: full(w, ['manage_model_thresholds']),
        },
      signed_in: !w.visitor,
      ...(signedOutSummary ? { signed_out_summary: true } : {}),
      decides: false,
      note: 'ClaimTrace recommends a route. The insurer decides. Nothing here declines, holds or pays a claim, or changes the PPR clock.',
    });
  }));

  r.get('/claims/:ref', serve((req, res) => {
    const w = reader(req, res); if (!w) return;
    if (!full(w, VIEW)) return err(res, 403, 'FORBIDDEN', 'Your role cannot see claim routing detail.');
    const ws = deps.workspace();
    const book = deps.claims();
    const scenariosOn = withScenarios(req);
    ensureAssessed(ws, book, now(), scenariosOn, { allowPass: w.visitor !== true });
    const s = space(ws);
    const ref = String(req.params.ref);
    const a = hiddenFor(req, ws).has(ref) ? undefined : latestFor(s, ref);
    if (!a) {
      if (!hiddenFor(req, ws).has(ref) && claimInUniverse(req, ref, book)) return err(res, 404, 'NOT_YET_ASSESSED', 'That claim is in this workspace, but the background assessment has not reached it yet. Retry shortly; the overview row shows the grey not-fully-assessed state meanwhile.');
      return err(res, 404, 'NOT_FOUND', 'That claim is not in this workspace.');
    }
    const reviews = s.reviews.filter((x) => x.claim_ref === ref);
    const open = reviews.find((x) => x.status !== 'disposed' && x.status !== 'closed');
    const allowed: OpenUiActionId[] = ['open_investigation'];
    if (!w.visitor && open?.kind === 'red_pre_payout' && full(w, ['red_review_act', 'red_review_clear'])) allowed.push('red_disposition');
    if (!w.visitor && open?.kind === 'amber_post_payment' && full(w, ['amber_review_act'])) allowed.push('amber_action');
    const claimRow = book.find((c) => c.claim_id === ref);
    const singleIdx: RowIndex = {
      lastReview: new Map(reviews.length ? [[ref, reviews[reviews.length - 1]]] : []),
      firstPay: new Map(),
      aliasByRef: new Map(claimRow ? [[ref, claimRow.deceased_alias]] : []),
    };
    const pay = s.payments.find((p) => p.claim_ref === ref) ?? null;
    if (pay) singleIdx.firstPay.set(ref, pay);
    const claimFacts = singleClaimFacts(ref, book, scenariosOn);
    const maskValue = (raw: string | null | undefined): string | null => {
      const v = (raw ?? '').trim();
      if (!v) return null;
      if (v.startsWith('SYN-')) return v;
      return v.length <= 4 ? '••••' : `${v.slice(0, 2)}••••${v.slice(-4)}`;
    };
    res.json({
      synthetic: syn(), claim: rowOf(a, singleIdx), assessment: a,
      // Whether ClaimTrace created this row as sample data, read from provenance:
      // the sample-book flag on the row, or the fictional scenario-book source of
      // the assessment. Never inferred from the reference string.
      sample: claimRow?.sample_book === true || a.source === 'scenario_book',
      // The claim's attached documents (Step 2, F3): what the document check reads.
      documents: claimDocuments(ref),
      evidence_index: evidenceIndexOf(ws, a),
      history: s.assessments.filter((x) => x.claim_ref === ref).map((x) => ({ assessment_id: x.assessment_id, assessed_at: x.assessed_at, light: x.light, completeness: x.completeness, catalogue_version: x.catalogue_version, inputs_sha256: x.inputs_sha256 })),
      reviews, payment: pay,
      audit: s.audit.filter((x) => x.claim_ref === ref),
      manual_records: (s.manual_records ?? []).filter((x) => x.claim_ref === ref),
      // The dates behind a timing finding, each with where it came from (UX v2 amber timing boxes).
      timing: timingOf(claimFacts),
      subject_summary: claimFacts ? {
        bank_account_masked: maskValue(claimFacts.bank_account?.value ?? null),
        phone_masked: maskValue(claimFacts.phone?.value ?? null),
        beneficiary_masked: maskValue(claimFacts.beneficiary_id?.value ?? null),
        certifier_ref: claimFacts.certifier_cluster?.value ?? null,
        parlour_name: claimRow?.parlour_name ?? null,
        product_code: claimFacts.product_code ?? null,
        reinstatement_date: claimFacts.reinstatement_date?.value ?? null,
        waiting_period_exception: claimFacts.waiting_period_exception?.value ?? null,
        documents_supplied: claimFacts.documents_supplied?.value ?? null,
        late_registration_days: claimFacts.late_registration_days?.value ?? null,
        word_of_mouth_report: claimFacts.word_of_mouth_report?.value ?? null,
        registration_office_outlier: claimFacts.registration_office_outlier?.value ?? null,
        agent_pattern: claimFacts.agent_pattern?.value ?? null,
        living_person_signal: claimFacts.living_person_signal?.value ?? null,
        beneficiary_section: claimFacts.beneficiary_section?.value ?? null,
        // Employer-group policy (TR4716 Sections G/H): the dashboard document pack requires them only then.
        employer_policy: claimFacts.employer_policy?.value ?? null,
        interim_death_certificate: claimFacts.interim_death_certificate?.value ?? null,
        declared_links_count: claimFacts.declared_links?.length ?? 0,
      } : null,
      openui: toOpenUiSpec(a, allowed, open?.review_id),
      decides: false,
    });
  }));

  // Supporting Evidence panel for one finding (PLAN.md §8, server/findingEvidence.ts). A read model:
  // it never changes an assessment, a light or a review. Same reading rules as the claim detail above;
  // an agent or AI caller is refused like a rule change is. Every signed-in view writes one read-audit
  // line (bank numbers are always masked in this version); a signed-out sample visitor's read writes nothing.
  r.get('/claims/:ref/findings/:ruleId/evidence', serve((req, res) => {
    const w = reader(req, res); if (!w) return;
    const ws = deps.workspace();
    const ref = String(req.params.ref);
    const ruleId = String(req.params.ruleId);
    if (req.headers['x-claimtrace-agent'] !== undefined || req.headers['x-ai-agent'] !== undefined) {
      if (w.visitor) return err(res, 403, 'FORBIDDEN', 'An agent or AI cannot open supporting evidence.');
      return deny(res, w, ws, ref, `finding-evidence:${ruleId}`, 'open supporting evidence as an agent or AI');
    }
    if (!full(w, VIEW)) return err(res, 403, 'FORBIDDEN', 'Your role cannot see claim routing detail.');
    const claims = deps.claims();
    ensureAssessed(ws, claims, now(), withScenarios(req), { allowPass: w.visitor !== true });
    const s = space(ws);
    const hidden = hiddenFor(req, ws);
    const a = hidden.has(ref) ? undefined : latestFor(s, ref);
    if (!a) return err(res, 404, 'NOT_FOUND', 'That claim is not in this workspace.');
    if (!SUPPORTED_EVIDENCE_RULES.includes(ruleId) || !a.checks.some((c) => c.rule_id === ruleId)) {
      return err(res, 404, 'EVIDENCE_VIEW_NOT_AVAILABLE', `Supporting evidence is not built for ${ruleId} yet. It is available for ${SUPPORTED_EVIDENCE_RULES.join(', ')}.`);
    }
    const u = universe(claims, withScenarios(req)).find((x) => x.facts.claim_ref === ref);
    const latest = new Map<string, AssessmentRecord>();
    for (const x of s.assessments) if (!hidden.has(x.claim_ref)) latest.set(x.claim_ref, x);
    const body = buildFindingEvidence({
      assessment: a,
      history: s.assessments.filter((x) => x.claim_ref === ref),
      rule: s.catalogue.rules.find((x) => x.rule_id === ruleId),
      facts: u?.facts ?? null, book: u?.book ?? null,
      claimBook: claims,
      lightOf: (c) => latest.get(c)?.light ?? null,
      reviews: s.reviews.filter((x) => x.claim_ref === ref),
      audit: s.audit.filter((x) => x.claim_ref === ref),
    }, ruleId);
    if (!w.visitor) {
      audit(s, ws, ref, w.user_id, w.role, 'routing.finding_evidence_viewed', { rule_id: ruleId, masked: true, assessment_id: a.assessment_id }, now());
      persist(ws);
    }
    res.json({ synthetic: syn(), claim_ref: ref, ...body });
  }));

  r.post('/assess', serve((req, res) => {
    const w = who(req, res); if (!w) return;
    const ws = deps.workspace();
    if (!full(w, ['view_claim_indicators'])) return deny(res, w, ws, null, 'reassess', 'run an assessment');
    const book = deps.claims();
    const out = ensureAssessed(ws, book, now(), withScenarios(req), { allowPass: w.visitor !== true });
    res.json({ synthetic: syn(), added: out.added, idempotent: out.added === 0, assessment_in_progress: out.in_progress === true, metrics: metricsFor(ws, hiddenFor(req, ws), book) });
  }));

  // The insurer's own payment record (synthetic). ClaimTrace never pays; this only records what the insurer's system did.
  r.post('/claims/:ref/payment-recorded', serve((req, res) => {
    const w = who(req, res); if (!w) return;
    const ws = deps.workspace();
    const ref = String(req.params.ref);
    if (!full(w, ['record_payment_status'])) return deny(res, w, ws, ref, 'payment-recorded', 'record a payment status');
    const rp = replay(req, res, w, ws); if (rp.done) return;
    const book = deps.claims();
    ensureAssessed(ws, book, now(), withScenarios(req), { allowPass: w.visitor !== true });
    const s = space(ws);
    if (hiddenFor(req, ws).has(ref) || (!latestFor(s, ref) && !claimInUniverse(req, ref, book))) return err(res, 404, 'NOT_FOUND', 'That claim is not in this workspace.');
    const b = req.body ?? {};
    if (!boundedText(b.payment_ref, 1, 64) || !Number.isSafeInteger(b.amount_paid_cents) || b.amount_paid_cents <= 0 || typeof b.paid_at !== 'string' || !Number.isFinite(Date.parse(b.paid_at))) {
      return err(res, 400, 'VALIDATION_ERROR', 'payment_ref, a positive whole amount_paid_cents and an ISO paid_at are required.');
    }
    if (s.payments.some((p) => p.claim_ref === ref)) return err(res, 409, 'PAYMENT_ALREADY_RECORDED', 'A payment is already recorded for this claim. It was not overwritten.');
    const at = now();
    s.payments.push({ workspace_id: ws, claim_ref: ref, status: 'paid', paid_at: new Date(Date.parse(b.paid_at)).toISOString(), amount_paid_cents: b.amount_paid_cents, payment_ref: b.payment_ref.trim(), recorded_by: w.user_id, recorded_at: at, source: 'insurer_record' });
    audit(s, ws, ref, w.user_id, w.role, 'routing.payment_recorded', { payment_ref: b.payment_ref.trim(), paid_at: b.paid_at, executed_by_claimtrace: false }, at);
    maybeAmberItem(s, ws, ref, at, w.user_id, w.role);
    persist(ws);
    const body = { synthetic: syn(), recorded: true, executed_by_claimtrace: false, review: s.reviews.find((x) => x.claim_ref === ref && x.kind === 'amber_post_payment') ?? null };
    rp.save(201, body);
    res.status(201).json(body);
  }));

  function actOnReview(req: express.Request, res: express.Response, kind: ReviewItem['kind']) {
    const w = who(req, res); if (!w) return;
    const ws = deps.workspace();
    const s = space(ws);
    const item = s.reviews.find((x) => x.review_id === String(req.params.id));
    // Another workspace's review looks exactly like a missing one: nothing leaks across insurers.
    if (!item || item.workspace_id !== ws || item.kind !== kind || hiddenFor(req, ws).has(item.claim_ref)) return err(res, 404, 'NOT_FOUND', 'Review not found.');
    const action = String(req.body?.action ?? '');
    const spec = kind === 'red_pre_payout' ? RED_ACTIONS[action as RedDisposition] : AMBER_ACTIONS[action as AmberAction];
    if (!spec) return err(res, 400, 'VALIDATION_ERROR', `action must be one of: ${Object.keys(kind === 'red_pre_payout' ? RED_ACTIONS : AMBER_ACTIONS).join(', ')}.`);
    const cap: Capability = kind === 'red_pre_payout' ? (spec as typeof RED_ACTIONS[RedDisposition]).cap : 'amber_review_act';
    if (!full(w, [cap])) return deny(res, w, ws, item.claim_ref, `${kind}:${action}`, cap === 'red_review_clear' ? 'clear a red claim for normal processing' : cap === 'red_review_act' ? 'act on a red review' : 'act on an amber review');
    const rp = replay(req, res, w, ws); if (rp.done) return;
    if (item.status === 'disposed' || item.status === 'closed') return err(res, 409, 'REVIEW_ALREADY_CLOSED', 'This review is already closed. Nothing was changed.');
    const reason = req.body?.reason;
    if (!boundedText(reason, 10, 2000)) return err(res, 400, 'REASON_REQUIRED', 'Write a reason of at least 10 characters. It goes on the audit record.');
    const refs = refList(req.body?.evidence_refs);
    if (!refs) return err(res, 400, 'INVALID_EVIDENCE_REFERENCES', 'evidence_refs must be a short list of record references.');
    // Step 2 (F4): no clearing without at least one cited piece of evidence from THIS claim.
    if (CLEARING_DISPOSITIONS.has(action)) {
      if (refs.length === 0) return err(res, 400, 'EVIDENCE_REQUIRED', 'Clearing this finding needs at least one cited piece of evidence from this claim. Tick the evidence you relied on.');
      const allowed = new Set(evidenceUniverseFor(item.claim_ref) ?? []);
      const foreign = refs.filter((x) => !allowed.has(x));
      if (foreign.length) return err(res, 400, 'EVIDENCE_NOT_ON_CLAIM', `That evidence is not on this claim's record: ${foreign.join(', ')}. Cite evidence from this claim.`);
    }
    const ci = req.body?.confirmed_irregularity;
    if (ci !== undefined && typeof ci !== 'boolean') return err(res, 400, 'VALIDATION_ERROR', 'confirmed_irregularity must be true or false when given.');
    // The inspection checklist is guidance, not a gate: record how far the person got (ruling: the
    // only hard blocks are the law-required ones — a written reason, and cited evidence to clear).
    const stepsDoneRaw = req.body?.inspection_steps_done;
    const stepsTotalRaw = req.body?.inspection_total;
    const badSteps = (v: unknown) => v !== undefined && v !== null && !(typeof v === 'number' && Number.isInteger(v) && v >= 0);
    if (badSteps(stepsDoneRaw) || badSteps(stepsTotalRaw) || (stepsTotalRaw !== undefined && stepsTotalRaw !== null && (!Number.isInteger(stepsTotalRaw) || stepsTotalRaw <= 0))) return err(res, 400, 'VALIDATION_ERROR', 'inspection_steps_done and inspection_total must be whole numbers (total at least 1) when given.');
    const stepsDone = typeof stepsDoneRaw === 'number' ? stepsDoneRaw : null;
    const stepsTotal = typeof stepsTotalRaw === 'number' ? stepsTotalRaw : null;
    const at = now();
    const entry: ReviewAction = { action: action as ReviewAction['action'], by: w.user_id, by_role: w.role, reason: reason.trim(), evidence_refs: refs, confirmed_irregularity: ci ?? null, at, inspection_steps_done: stepsDone, inspection_total: stepsTotal };
    item.actions.push(entry);
    item.status = spec.status;
    if (spec.final) {
      item.outcome = action; item.disposed_at = at;
      item.elapsed_minutes = Math.round((Date.parse(at) - Date.parse(item.created_at)) / 60_000);
      item.elapsed_business_hours = businessHoursBetween(item.created_at, at);
    } else if (action === 'request_investigation' || action === 'request_verification') item.outcome = action;
    audit(s, ws, item.claim_ref, w.user_id, w.role, kind === 'red_pre_payout' ? 'routing.red_disposition' : 'routing.amber_action', {
      review_id: item.review_id, action, reason: entry.reason, evidence_refs: refs, confirmed_irregularity: entry.confirmed_irregularity,
      inspection_steps_done: entry.inspection_steps_done, inspection_total: entry.inspection_total,
      status: item.status, elapsed_minutes: item.elapsed_minutes, payment_executed: false, claim_status_changed: false, ppr_clock_changed: false,
    }, at);
    persist(ws);
    const body = {
      synthetic: syn(), review: item, decides: false,
      next: action === 'escalate_for_authorised_decision'
        ? 'Escalated. Any decline or reduction still goes through the existing two-person decision and appeal route; this is not a decline.'
        : action === 'clear_for_normal_processing' ? 'Cleared for the insurer\'s normal process. ClaimTrace did not pay anything.' : null,
    };
    rp.save(200, body);
    res.json(body);
  }
  // Manual verification (UX v2 screen 08): a person records that they confirmed something outside
  // ClaimTrace. All four of reference, verifier, date and confirmation file are required, so a screen can show
  // "Verified" for an external source only from a live answer or from one of these records. Recording
  // one never changes the light: the route stays the engine's, and the record sits next to it.
  const ACTS: Capability[] = ['red_review_act', 'amber_review_act'];
  const isoDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;
  const sha256Ref = (v: unknown): string | null => {
    if (typeof v !== 'string') return null;
    const m = v.trim().toLowerCase().match(/^(?:sha256:)?([0-9a-f]{64})$/);
    return m ? `sha256:${m[1]}` : null;
  };
  function manualClaim(req: express.Request, res: express.Response, w: Who, ws: string): string | null {
    const book = deps.claims();
    ensureAssessed(ws, book, now(), withScenarios(req), { allowPass: w.visitor !== true });
    const ref = String(req.params.ref);
    if (!latestFor(space(ws), ref) || hiddenFor(req, ws).has(ref)) {
      if (!hiddenFor(req, ws).has(ref) && claimInUniverse(req, ref, book)) { err(res, 404, 'NOT_YET_ASSESSED', 'That claim has not been assessed yet, so there is no assessment to record next to. Retry once the background pass reaches it.'); return null; }
      err(res, 404, 'NOT_FOUND', 'That claim is not in this workspace.'); return null;
    }
    return ref;
  }
  r.post('/claims/:ref/manual-verifications', serve((req, res) => {
    const w = who(req, res); if (!w) return;
    const ws = deps.workspace();
    const ref0 = String(req.params.ref);
    if (!full(w, ACTS)) return deny(res, w, ws, ref0, 'manual-verification', 'log a manual verification');
    const rp = replay(req, res, w, ws); if (rp.done) return;
    const ref = manualClaim(req, res, w, ws); if (!ref) return;
    const b = req.body ?? {};
    const check = String(b.check ?? '') as ManualCheck;
    if (!MANUAL_CHECKS.includes(check)) return err(res, 400, 'VALIDATION_ERROR', `check must be one of: ${MANUAL_CHECKS.join(', ')}.`);
    const outcome = String(b.outcome ?? '');
    if (outcome !== 'confirmed' && outcome !== 'not_confirmed' && outcome !== 'inconclusive') return err(res, 400, 'VALIDATION_ERROR', 'outcome must be confirmed, not_confirmed or inconclusive.');
    if (!boundedText(b.reference, 2, 80)) return err(res, 400, 'REFERENCE_REQUIRED', 'Give the reference number from the source you checked (2 to 80 characters).');
    if (!boundedText(b.verifier_name, 2, 120)) return err(res, 400, 'VERIFIER_REQUIRED', 'Give the name of the person who did the check.');
    if (!isoDay(b.verified_on) || b.verified_on > now().slice(0, 10)) return err(res, 400, 'DATE_REQUIRED', 'Give the date of the check (YYYY-MM-DD, not in the future).');
    if (!boundedText(b.proof_name, 1, 200)) return err(res, 400, 'PROOF_REQUIRED', 'Attach the confirmation file (for example the letter or screenshot from the source).');
    const proof = sha256Ref(b.proof_sha256);
    if (!proof) return err(res, 400, 'PROOF_REQUIRED', 'The confirmation file fingerprint (SHA-256) is missing or not valid. Attach the file again.');
    if (b.note !== undefined && b.note !== null && !boundedText(b.note, 0, 1000)) return err(res, 400, 'VALIDATION_ERROR', 'The note is too long (1,000 characters at most).');
    if (b.rule_id !== undefined && b.rule_id !== null && !boundedText(b.rule_id, 1, 20)) return err(res, 400, 'VALIDATION_ERROR', 'rule_id is not valid.');
    const s = space(ws);
    const at = now();
    const rec: ManualRecord = {
      record_id: nid('mver'), workspace_id: ws, claim_ref: ref, recorded_by: w.user_id, recorded_by_role: w.role, recorded_at: at,
      changes_light: false, changes_original: false,
      kind: 'verification', check, outcome: outcome as 'confirmed' | 'not_confirmed' | 'inconclusive', reference: b.reference.trim(), verifier_name: b.verifier_name.trim(), verified_on: b.verified_on,
      proof_name: b.proof_name.trim(), proof_sha256: proof, note: typeof b.note === 'string' && b.note.trim() ? b.note.trim() : null, rule_id: typeof b.rule_id === 'string' ? b.rule_id : null,
    };
    (s.manual_records ??= []).push(rec);
    audit(s, ws, ref, w.user_id, w.role, 'routing.manual_verification_logged', { record_id: rec.record_id, check, outcome, reference: rec.reference, verified_on: rec.verified_on, proof_sha256: proof, changes_light: false }, at);
    persist(ws);
    const body = { synthetic: syn(), record: rec, changes_light: false, decides: false };
    rp.save(201, body);
    res.status(201).json(body);
  }));

  // A correction of a value read from a document (screen 08 "Correct"). Logged next to the reading;
  // the original file and the assessment are never changed.
  r.post('/claims/:ref/corrections', serve((req, res) => {
    const w = who(req, res); if (!w) return;
    const ws = deps.workspace();
    const ref0 = String(req.params.ref);
    if (!full(w, ACTS)) return deny(res, w, ws, ref0, 'correction', 'log a correction');
    const rp = replay(req, res, w, ws); if (rp.done) return;
    const ref = manualClaim(req, res, w, ws); if (!ref) return;
    const b = req.body ?? {};
    if (!boundedText(b.field, 1, 80)) return err(res, 400, 'VALIDATION_ERROR', 'Say which field you are correcting.');
    if (b.read_value !== undefined && !boundedText(b.read_value, 0, 200)) return err(res, 400, 'VALIDATION_ERROR', 'read_value is too long.');
    if (!boundedText(b.corrected_value, 1, 200)) return err(res, 400, 'VALIDATION_ERROR', 'Give the corrected value.');
    if (!boundedText(b.reason, 10, 500)) return err(res, 400, 'REASON_REQUIRED', 'Write a reason of at least 10 characters. It goes on the audit record.');
    if (b.evidence_ref !== undefined && b.evidence_ref !== null && !boundedText(b.evidence_ref, 1, 256)) return err(res, 400, 'VALIDATION_ERROR', 'evidence_ref is not valid.');
    const s = space(ws);
    const at = now();
    const rec: ManualRecord = {
      record_id: nid('mcor'), workspace_id: ws, claim_ref: ref, recorded_by: w.user_id, recorded_by_role: w.role, recorded_at: at,
      changes_light: false, changes_original: false,
      kind: 'correction', field: b.field.trim(), read_value: typeof b.read_value === 'string' ? b.read_value.trim() : '', corrected_value: b.corrected_value.trim(), reason: b.reason.trim(),
      evidence_ref: typeof b.evidence_ref === 'string' ? b.evidence_ref : null, rule_id: typeof b.rule_id === 'string' && boundedText(b.rule_id, 1, 20) ? b.rule_id : null,
    };
    (s.manual_records ??= []).push(rec);
    audit(s, ws, ref, w.user_id, w.role, 'routing.correction_logged', { record_id: rec.record_id, field: rec.field, changes_original: false, changes_light: false }, at);
    persist(ws);
    const body = { synthetic: syn(), record: rec, changes_light: false, changes_original: false, decides: false };
    rp.save(201, body);
    res.status(201).json(body);
  }));

  // Every export, print, PDF download and copied draft is written to the routing audit (UX v2).
  const UI_AUDIT_ACTIONS = ['export_csv', 'download_pdf', 'print', 'copy_draft'] as const;
  r.post('/ui-audit', serve((req, res) => {
    const w = who(req, res); if (!w) return;
    const ws = deps.workspace();
    if (!full(w, VIEW)) return err(res, 403, 'FORBIDDEN', 'Your role cannot see claim routing.');
    const b = req.body ?? {};
    const action = String(b.action ?? '') as (typeof UI_AUDIT_ACTIONS)[number];
    if (!UI_AUDIT_ACTIONS.includes(action)) return err(res, 400, 'VALIDATION_ERROR', `action must be one of: ${UI_AUDIT_ACTIONS.join(', ')}.`);
    const claim = b.claim_ref === undefined || b.claim_ref === null ? null : boundedText(b.claim_ref, 1, 80) ? b.claim_ref : undefined;
    if (claim === undefined) return err(res, 400, 'VALIDATION_ERROR', 'claim_ref is not valid.');
    if (claim) { ensureAssessed(ws, deps.claims(), now(), withScenarios(req), { allowPass: w.visitor !== true }); if (!latestFor(space(ws), claim) || hiddenFor(req, ws).has(claim)) return err(res, 404, 'NOT_FOUND', 'That claim is not in this workspace.'); }
    const route = typeof b.route === 'string' && ['red', 'amber', 'green', 'not_assessed', 'all'].includes(b.route) ? b.route : null;
    const rows = Number.isSafeInteger(b.rows) && b.rows >= 0 && b.rows <= 100_000 ? b.rows : null;
    const s = space(ws);
    const at = now();
    audit(s, ws, claim, w.user_id, w.role, `ui.${action}`, { route, rows, sent_anywhere: false }, at);
    persist(ws);
    res.status(201).json({ synthetic: syn(), audited: true, action, at });
  }));

  r.post('/reviews/:id/disposition', serve((req, res) => actOnReview(req, res, 'red_pre_payout')));
  r.post('/reviews/:id/action', serve((req, res) => actOnReview(req, res, 'amber_post_payment')));

  r.get('/catalogue', serve((req, res) => {
    const w = reader(req, res); if (!w) return;
    if (!can(w, [...VIEW, 'manage_model_thresholds'])) return err(res, 403, 'FORBIDDEN', 'Your role cannot see the rule catalogue.');
    res.json({ synthetic: syn(), catalogue: space(deps.workspace()).catalogue, can_change: !w.visitor && full(w, ['manage_model_thresholds']) });
  }));

  // Rule changes: a signed-in person with the rules permission only. Approval also needs approve_model_change.
  r.post('/catalogue/rules/:ruleId', serve((req, res) => {
    const w = who(req, res); if (!w) return;
    const ws = deps.workspace();
    const s = space(ws);
    const b = req.body ?? {};
    const wantsApproval = b.approval === 'approve' || b.approval === 'revoke';
    if (!full(w, ['manage_model_thresholds']) || (wantsApproval && !full(w, ['approve_model_change']))) return deny(res, w, ws, null, `rule-change:${req.params.ruleId}`, 'change the rule catalogue');
    // An agent or AI caller is never a person, whatever its token says.
    if (req.headers['x-claimtrace-agent'] !== undefined || req.headers['x-ai-agent'] !== undefined) return deny(res, w, ws, null, `rule-change:${req.params.ruleId}`, 'change rules as an agent or AI');
    const rp = replay(req, res, w, ws); if (rp.done) return;
    if (b.enabled !== undefined && typeof b.enabled !== 'boolean') return err(res, 400, 'VALIDATION_ERROR', 'enabled must be true or false.');
    if (b.approval !== undefined && !wantsApproval) return err(res, 400, 'VALIDATION_ERROR', 'approval must be approve or revoke.');
    if (!boundedText(b.reason, 10, 1000)) return err(res, 400, 'REASON_REQUIRED', 'Write a reason of at least 10 characters.');
    const at = now();
    try {
      const before = s.catalogue.version;
      s.catalogue = changeRule(s.catalogue, String(req.params.ruleId), { enabled: b.enabled, approval: b.approval }, { user_id: w.user_id, role: w.role, kind: 'person' }, b.reason, at);
      audit(s, ws, null, w.user_id, w.role, 'routing.rule_changed', { rule_id: req.params.ruleId, from_version: before, to_version: s.catalogue.version, change: s.catalogue.history.at(-1)?.change, reason: b.reason.trim() }, at);
    } catch (e) {
      if (e instanceof RuleChangeRefused) return err(res, 422, 'RULE_CHANGE_REFUSED', e.message);
      throw e;
    }
    persist(ws);
    const body = { synthetic: syn(), catalogue: s.catalogue, reassess_note: 'Claims are reassessed against the new version the next time routing is opened. Earlier assessments keep their version.' };
    rp.save(200, body);
    res.json(body);
  }));

  r.get('/audit', serve((req, res) => {
    const w = who(req, res); if (!w) return;
    if (!can(w, ['view_audit_log'])) return err(res, 403, 'FORBIDDEN', 'Your role cannot read the routing audit.');
    const s = space(deps.workspace());
    const latestByRef = new Map<string, { completeness?: string }>();
    for (const a of s.assessments) latestByRef.set(a.claim_ref, a);
    res.json({ synthetic: syn(), audit: s.audit.slice(-500), staff_volume: staffVolumeAudit(s.reviews, latestByRef) });
  }));

  return r;
}
