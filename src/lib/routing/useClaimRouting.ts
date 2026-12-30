import React from 'react';
import { authHeader, storedAuth } from '../auth/clientAuth';
import { rolesOfSession } from '../auth/roleAccess';
import type { RouteLight, HumanReviewStatus, EvidenceRef, Assessment } from '../engine/routing/types';
import type { LightDisplay } from '../engine/routing/display';

// One shared read of /api/v1/claim-routing/overview for every screen that shows
// a route light, so the queue, Home, Needs your OK and Finding reviews always
// show the same answer. The server computes every light; this only renders it.

export interface RoutingRow {
  claim_ref: string; policy_ref: string; amount_cents: number; source: 'claim_book' | 'scenario_book';
  light: RouteLight; display: LightDisplay; line: string; completeness: 'complete' | 'not_fully_assessed';
  recommended_route: string; also_check_data: boolean; counted_hard: string[]; counted_soft: string[];
  /** Step 5: the insured's display name (fictional on the sample book) and how many checks could not verify. */
  insured_name?: string; unverified_count?: number;
  catalogue_version: number; assessed_at: string; human_review_status: HumanReviewStatus;
  review_id: string | null; review_kind: 'red_pre_payout' | 'amber_post_payment' | null;
  payment_status: 'paid' | 'not_recorded'; paid_at: string | null;
}

export interface ReviewAction { action: string; by: string; by_role: string; reason: string; evidence_refs: string[]; confirmed_irregularity: boolean | null; at: string }

export interface RoutingReview {
  review_id: string; claim_ref: string; policy_ref: string; kind: 'red_pre_payout' | 'amber_post_payment';
  status: HumanReviewStatus; owner: string; created_at: string; deadline_at: string; amount_cents: number;
  reasons: { rule_id: string; rule_name: string; detail: string }[]; rules: string[]; evidence: EvidenceRef[];
  related_policies: string[]; required_verification: string[];
  payment: { status: 'paid'; paid_at: string; amount_paid_cents: number; payment_ref: string } | null;
  actions: ReviewAction[]; outcome: string | null; disposed_at: string | null; elapsed_minutes: number | null;
  assessment_changed: string | null; catalogue_version: number;
}

export interface RoutingMetrics {
  total: number;
  counts: Record<RouteLight, number>;
  /** Rand exposure per light, summed by the server from stored claim amounts. */
  value_cents?: Record<RouteLight, number>;
  percent: Record<RouteLight, number | null>;
  red_awaiting_review: number; red_median_review_minutes: number | null;
  amber_outstanding: number; amber_completed: number; reviewer_outcomes: Record<string, number>;
  red_cleared: number; red_disposed: number; red_cleared_rate: number | null; confirmed_irregularities: number;
  paid_without_intervention: number; suspected_exposure_cents: number; confirmed_savings_cents: null; recovered_cents: null; money_note: string;
}

export interface RoutingOverview {
  synthetic: true; label: string; catalogue: { catalogue_id: string; version: number; effective_date: string };
  metrics: RoutingMetrics; claims: RoutingRow[]; reviews: RoutingReview[];
  permissions: { red_clear: boolean; red_act: boolean; amber_act: boolean; record_payment: boolean; change_rules: boolean };
  /** False for a signed-out sample visitor (sign-in switched off): read only. */
  signed_in: boolean;
  /** Signed out with sign-in on, sample host only: the opted-in fictional preview, read-only. */
  signed_out_summary?: boolean;
  assessment_in_progress?: boolean;
  note: string;
}

export interface RoutingEvidenceIndexEntry { ref: string; label: string; rule_ids: string[]; sha256: string }

export interface RoutingDetail {
  claim: RoutingRow; assessment: Assessment & { assessment_id: string; assessed_at: string };
  /** True only when ClaimTrace itself created this row as sample data. */
  sample?: boolean;
  /** The claim's attached documents — what the document check reads (Step 2, F3). */
  documents?: { doc_id: string; title: string; kind: string; discrepancy: string | null; evidence_ref: string }[];
  /** Every evidence reference the assessment cites, with a fingerprint of the stored reference. */
  evidence_index?: RoutingEvidenceIndexEntry[];
  subject_summary?: {
    bank_account_masked: string | null;
    phone_masked: string | null;
    beneficiary_masked: string | null;
    certifier_ref: string | null;
    parlour_name: string | null;
    product_code?: string | null;
    reinstatement_date?: string | null;
    waiting_period_exception?: boolean | null;
    documents_supplied?: number | null;
    late_registration_days?: number | null;
    word_of_mouth_report?: boolean | null;
    registration_office_outlier?: boolean | null;
    agent_pattern?: boolean | null;
    living_person_signal?: boolean | null;
    beneficiary_section?: string | null;
    /** Policy taken through an employer: claim-form Sections G/H are required documents only then. */
    employer_policy?: boolean | null;
    /** Only interim DHA-1577 proof on file; the final death certificate has not been matched. */
    interim_death_certificate?: boolean | null;
    declared_links_count?: number;
  } | null;
  history: { assessment_id: string; assessed_at: string; light: RouteLight; completeness: string; catalogue_version: number; inputs_sha256: string }[];
  reviews: RoutingReview[]; payment: RoutingReview['payment'] & { recorded_by?: string } | null;
  audit: { audit_id: string; actor_id: string; actor_role: string; action: string; details: Record<string, unknown>; at: string }[];
}

/** Sign-in token when there is one; otherwise the sample desk role (honoured only when sign-in is off, for reading). */
let deskRole = 'head_of_forensics';
export function readHeaders(): Record<string, string> {
  const auth = authHeader();
  return auth.authorization ? auth : { 'x-nahashield-role': deskRole };
}
/** The sample desk switcher tells routing which desk a signed-out visitor is viewing as. */
export function setRoutingDeskRole(role: string): void {
  if (role === deskRole) return;
  deskRole = role;
  if (!authHeader().authorization && (cache.data || cache.error)) void reloadClaimRouting();
}

/** Signed-in roles the server lets read claim routing (server/claimRouting.ts VIEW). A test keeps this
 *  list equal to the server's permission table, so the two can never drift apart. */
export const ROUTING_VIEW_ROLES: readonly string[] = ['assessor', 'claims_manager', 'investigator', 'senior_investigator', 'head_of_forensics', 'head_of_recoveries', 'finance', 'compliance', 'legal', 'executive'];
export const ROUTING_NOT_FOR_ROLE = 'Claim routes are shown to claims, forensics, investigation, finance, compliance, legal and executive roles. Administrators set up users and settings; to see routes, add yourself a second login with one of those roles in Settings.';
/** Extra grants that let a session read routes (server/rbacMatrix.ts EXTRA_ROLE_ACCESS). Only one exists:
 *  an organisation's creator holds the view-only routing_viewer. A test keeps this equal to the server. */
export const ROUTING_VIEW_EXTRA_ROLES: readonly string[] = ['routing_viewer'];
/** Whether a signed-in session may read routes: its main role, or an extra grant. Viewing only:
 *  what it may DO comes from the server's `permissions`, never from this. */
export function sessionCanSeeRouting(a: Parameters<typeof rolesOfSession>[0]): boolean {
  return rolesOfSession(a).some((r) => ROUTING_VIEW_ROLES.includes(r) || ROUTING_VIEW_EXTRA_ROLES.includes(r));
}
const roleCannotSeeRouting = () => { const a = storedAuth(); return !!a && !sessionCanSeeRouting(a); };
/** Signed out on a server where routing needs sign-in: one calm line instead of an error on every row. */
export const ROUTING_SIGN_IN = 'Sign in to see your organisation’s claim routes.';
/** Longest a routing answer is waited for. Loading is never the permanent answer. */
export const ROUTING_WAIT_MS = 20_000;
export const ROUTING_TIMED_OUT = 'Claim routing did not answer within 20 seconds. Reload the page to try again.';

/** `sampleTotals` remains available for signed-out sample responses. */
type State = { data: RoutingOverview | null; error: string; loading: boolean; notForRole: string; signInNeeded: string; sampleTotals: RoutingOverview | null };
const EMPTY: State = { data: null, error: '', loading: false, notForRole: '', signInNeeded: '', sampleTotals: null };
let cache: State = EMPTY;
let cacheToken = '';
const tokenNow = () => authHeader().authorization ?? '';
const subs = new Set<(s: State) => void>();
let inflight: Promise<void> | null = null;
let passPollTimer: ReturnType<typeof setTimeout> | null = null;

function clearPassPoll() {
  if (passPollTimer !== null) {
    clearTimeout(passPollTimer);
    passPollTimer = null;
  }
}

function set(s: State) { cache = s; for (const f of subs) f(s); }

async function errorInfo(r: Response): Promise<{ message: string; code?: string }> {
  const body = await r.json().catch(() => ({})) as { error?: { message?: string; code?: string } | string; code?: string };
  const msg = typeof body.error === 'string' ? body.error : body.error?.message;
  const code = typeof body.error === 'object' && body.error ? body.error.code : body.code;
  if (msg) return { message: msg, ...(code ? { code } : {}) };
  return {
    message: r.status === 401 ? 'Sign in to see claim routing.' : `Claim routing did not load: the server answered with status ${r.status}.`,
    ...(code ? { code } : {}),
  };
}

async function errorText(r: Response): Promise<string> {
  return (await errorInfo(r)).message;
}

export function reloadClaimRouting(): Promise<void> {
  if (inflight) return inflight;
  clearPassPoll();
  cacheToken = tokenNow();
  // Asked only when this sign-in may see it: an administrator gets a calm note, not a refused request.
  if (roleCannotSeeRouting()) { set({ ...EMPTY, notForRole: ROUTING_NOT_FOR_ROLE }); return Promise.resolve(); }
  set({ ...cache, loading: true });
  inflight = (async () => {
    try {
      const r = await fetch('/api/v1/claim-routing/overview', { headers: readHeaders(), signal: AbortSignal.timeout(ROUTING_WAIT_MS) });
      if (r.status === 403) { set({ ...EMPTY, notForRole: ROUTING_NOT_FOR_ROLE }); return; }
      // Signed out and the server wants a sign-in: not an error, and never a server message on the page.
      if (r.status === 401 && !storedAuth()) { set({ ...EMPTY, signInNeeded: ROUTING_SIGN_IN }); return; }
      if (!r.ok) { set({ ...EMPTY, error: await errorText(r) }); return; }
      const body = await r.json() as RoutingOverview;
      const scheduleFollowUp = body.assessment_in_progress === true;
      // The explicitly opted-in synthetic preview can read sample rows, but never act on them.
      if (body.signed_out_summary && !storedAuth()) { set({ ...EMPTY, data: body, sampleTotals: body }); }
      else { set({ ...EMPTY, data: body }); }
      if (scheduleFollowUp && typeof window !== 'undefined' && subs.size > 0) {
        passPollTimer = setTimeout(() => { passPollTimer = null; if (subs.size > 0) void reloadClaimRouting(); }, 400);
      }
    } catch (e) {
      const timedOut = (e as Error)?.name === 'TimeoutError' || (e as Error)?.name === 'AbortError';
      set({ ...EMPTY, error: timedOut ? ROUTING_TIMED_OUT : 'The ClaimTrace server could not be reached, so claim routing did not load.' });
    } finally { inflight = null; }
  })();
  return inflight;
}

export const ROUTING_TOTALS_ONLY = { label: 'Totals only for your role', title: 'Your role sees routing totals (on Home and in the light strip), not the route for each claim.' };
export const ROUTING_NO_ROW = { label: 'No route yet', title: 'The routing answer loaded, but this claim is not in it yet.' };
/** What a row shows when the overview loaded but has no entry for that claim. Null while loading or failed. */
export function absentNote(data: RoutingOverview | null): { label: string; title: string } | null {
  if (!data) return null;
  if ((data.claims?.length ?? 0) === 0 && (data.metrics?.total ?? 0) > 0) return ROUTING_TOTALS_ONLY;
  return ROUTING_NO_ROW;
}

export function useClaimRouting(opts?: { enabled?: boolean }) {
  // Standalone public pages (e.g. the worked example) pass enabled:false so no tenant
  // routing request fires before the visitor has opted into the sample workspace.
  // Firing it there only earns a handled 401 that then stuck as "sign in needed" even
  // after the visitor chose the sample, hiding the route cards and the full claim book.
  const enabled = opts?.enabled !== false;
  const [s, setS] = React.useState<State>(cache);
  React.useEffect(() => {
    subs.add(setS);
    // A different sign-in never sees the previous user's routing.
    if (cacheToken !== tokenNow()) set(EMPTY);
    const standalone = typeof window !== 'undefined' && window.location.pathname === '/finding-reviews';
    if (enabled && !standalone && !cache.data && !cache.loading && !cache.notForRole && !cache.signInNeeded) void reloadClaimRouting();
    // Catch up with anything settled between this screen's first draw and now. Without this, every row
    // after the first stayed on "Loading route" for an administrator: the "not for your role" answer is
    // known at once, so it was announced before the other rows had started listening (18 Dec 2026).
    setS(cache);
    return () => { subs.delete(setS); };
  }, [enabled]);
  const byClaim = React.useMemo(() => new Map((s.data?.claims ?? []).map((c) => [c.claim_ref, c])), [s.data]);
  return { ...s, byClaim, absent: absentNote(s.data), reload: reloadClaimRouting };
}

export async function fetchRoutingDetail(ref: string): Promise<RoutingDetail> {
  if (roleCannotSeeRouting()) throw new Error(ROUTING_NOT_FOR_ROLE);
  let r: Response;
  try { r = await fetch(`/api/v1/claim-routing/claims/${encodeURIComponent(ref)}`, { headers: readHeaders(), signal: AbortSignal.timeout(ROUTING_WAIT_MS) }); }
  catch (e) { throw new Error((e as Error)?.name === 'TimeoutError' || (e as Error)?.name === 'AbortError' ? ROUTING_TIMED_OUT : 'The ClaimTrace server could not be reached, so the route did not load.'); }
  if (r.status === 403) throw new Error(ROUTING_NOT_FOR_ROLE);
  if (r.status === 401 && !storedAuth()) throw new Error(ROUTING_SIGN_IN);
  if (!r.ok) {
    const info = await errorInfo(r);
    const err = new Error(info.message) as Error & { code?: string };
    if (info.code) err.code = info.code;
    throw err;
  }
  return await r.json() as RoutingDetail;
}

/**
 * The Supporting Evidence panel for one finding on one claim (server/findingEvidence.ts).
 * A read: it never changes the claim, its light or its review.
 */
export async function fetchFindingEvidence<T = unknown>(ref: string, ruleId: string): Promise<T> {
  if (roleCannotSeeRouting()) throw new Error(ROUTING_NOT_FOR_ROLE);
  let r: Response;
  try { r = await fetch(`/api/v1/claim-routing/claims/${encodeURIComponent(ref)}/findings/${encodeURIComponent(ruleId)}/evidence`, { headers: readHeaders(), signal: AbortSignal.timeout(ROUTING_WAIT_MS) }); }
  catch (e) { throw new Error((e as Error)?.name === 'TimeoutError' || (e as Error)?.name === 'AbortError' ? ROUTING_TIMED_OUT : 'The ClaimTrace server could not be reached, so the supporting evidence did not load.'); }
  if (r.status === 403) throw new Error(ROUTING_NOT_FOR_ROLE);
  if (r.status === 401 && !storedAuth()) throw new Error(ROUTING_SIGN_IN);
  if (!r.ok) throw new Error(await errorText(r));
  return await r.json() as T;
}

/**
 * The claims the server itself puts on one light, for /claims?route=red.
 * A separate read from the shared overview cache so that choosing a light on
 * the queue can never change the figures Home shows.
 */
export function useRouteClaims(route: RouteLight | null) {
  const [state, setState] = React.useState<{ data: RoutingOverview | null; error: string; loading: boolean }>({ data: null, error: '', loading: false });
  const reload = React.useCallback(() => {
    if (roleCannotSeeRouting()) { setState({ data: null, error: '', loading: false }); return; }
    setState({ data: null, error: '', loading: true });
    const q = route ? `?route=${encodeURIComponent(route)}` : '';
    fetch(`/api/v1/claim-routing/overview${q}`, { headers: readHeaders(), signal: AbortSignal.timeout(ROUTING_WAIT_MS) })
      .then(async (r) => {
        if (r.status === 403) { setState({ data: null, error: '', loading: false }); return; }
        if (r.status === 401 && !storedAuth()) { setState({ data: null, error: '', loading: false }); return; }
        if (!r.ok) { setState({ data: null, error: await errorText(r), loading: false }); return; }
        setState({ data: await r.json() as RoutingOverview, error: '', loading: false });
      })
      .catch((e) => {
        const timedOut = (e as Error)?.name === 'TimeoutError' || (e as Error)?.name === 'AbortError';
        setState({ data: null, error: timedOut ? ROUTING_TIMED_OUT : 'The ClaimTrace server could not be reached, so the claim list did not load.', loading: false });
      });
  }, [route]);
  React.useEffect(reload, [reload]);
  return { ...state, reload };
}

const key = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `k-${Date.now()}-${Math.random().toString(36).slice(2)}`);

export async function postRouting(path: string, body: unknown): Promise<unknown> {
  const r = await fetch(`/api/v1/claim-routing${path}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key(), ...authHeader() }, body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error(await errorText(r));
  const out = await r.json();
  await reloadClaimRouting();
  return out;
}
