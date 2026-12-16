import React from 'react';
import { authHeader, storedAuth } from '../auth/clientAuth';
import type { RouteLight, HumanReviewStatus, EvidenceRef, Assessment } from '../engine/routing/types';
import type { LightDisplay } from '../engine/routing/display';

// One shared read of /api/v1/claim-routing/overview for every screen that shows
// a route light, so the queue, Home, Needs your OK and Finding reviews always
// show the same answer. The server computes every light; this only renders it.

export interface RoutingRow {
  claim_ref: string; policy_ref: string; amount_cents: number; source: 'claim_book' | 'scenario_book';
  light: RouteLight; display: LightDisplay; line: string; completeness: 'complete' | 'not_fully_assessed';
  recommended_route: string; also_check_data: boolean; counted_hard: string[]; counted_soft: string[];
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
  note: string;
}

export interface RoutingDetail {
  claim: RoutingRow; assessment: Assessment & { assessment_id: string; assessed_at: string };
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
export const ROUTING_VIEW_ROLES: readonly string[] = ['assessor', 'claims_manager', 'investigator', 'senior_investigator', 'head_of_recoveries', 'finance', 'compliance', 'legal', 'executive'];
export const ROUTING_NOT_FOR_ROLE = 'Claim routes are shown to claims, investigation, finance, compliance, legal and executive roles. Administrators set up users and settings; to see routes, add yourself a second login with one of those roles in Settings.';
const roleCannotSeeRouting = () => { const a = storedAuth(); return !!a && !ROUTING_VIEW_ROLES.includes(a.role); };

type State = { data: RoutingOverview | null; error: string; loading: boolean; notForRole: string };
let cache: State = { data: null, error: '', loading: false, notForRole: '' };
let cacheToken = '';
const tokenNow = () => authHeader().authorization ?? '';
const subs = new Set<(s: State) => void>();
let inflight: Promise<void> | null = null;

function set(s: State) { cache = s; for (const f of subs) f(s); }

async function errorText(r: Response): Promise<string> {
  const body = await r.json().catch(() => ({})) as { error?: { message?: string } | string };
  const msg = typeof body.error === 'string' ? body.error : body.error?.message;
  if (msg) return msg;
  return r.status === 401 ? 'Sign in to see claim routing.' : `Claim routing did not load: the server answered with status ${r.status}.`;
}

export function reloadClaimRouting(): Promise<void> {
  if (inflight) return inflight;
  cacheToken = tokenNow();
  // Asked only when this sign-in may see it: an administrator gets a calm note, not a refused request.
  if (roleCannotSeeRouting()) { set({ data: null, error: '', loading: false, notForRole: ROUTING_NOT_FOR_ROLE }); return Promise.resolve(); }
  set({ ...cache, loading: true });
  inflight = (async () => {
    try {
      const r = await fetch('/api/v1/claim-routing/overview', { headers: readHeaders() });
      if (r.status === 403) { set({ data: null, error: '', loading: false, notForRole: ROUTING_NOT_FOR_ROLE }); return; }
      if (!r.ok) { set({ data: null, error: await errorText(r), loading: false, notForRole: '' }); return; }
      set({ data: await r.json() as RoutingOverview, error: '', loading: false, notForRole: '' });
    } catch {
      set({ data: null, error: 'The ClaimTrace server could not be reached, so claim routing did not load.', loading: false, notForRole: '' });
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

export function useClaimRouting() {
  const [s, setS] = React.useState<State>(cache);
  React.useEffect(() => {
    subs.add(setS);
    // A different sign-in never sees the previous user's routing.
    if (cacheToken !== tokenNow()) set({ data: null, error: '', loading: false, notForRole: '' });
    if (!cache.data && !cache.loading && !cache.notForRole) void reloadClaimRouting();
    return () => { subs.delete(setS); };
  }, []);
  const byClaim = React.useMemo(() => new Map((s.data?.claims ?? []).map((c) => [c.claim_ref, c])), [s.data]);
  return { ...s, byClaim, absent: absentNote(s.data), reload: reloadClaimRouting };
}

export async function fetchRoutingDetail(ref: string): Promise<RoutingDetail> {
  const r = await fetch(`/api/v1/claim-routing/claims/${encodeURIComponent(ref)}`, { headers: readHeaders() });
  if (!r.ok) throw new Error(await errorText(r));
  return await r.json() as RoutingDetail;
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
