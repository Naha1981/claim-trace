// The triage model: the four tiles on Home, the URL that carries a chosen
// light, and the shape of one claim's evidence report.
//
// Everything here is a pure function of the server's own answer. No figure on a
// tile or in a report is typed by hand and none is recalculated from a rate:
// counts and rand values come from /api/v1/claim-routing/overview, and every
// line of the report comes from /api/v1/claim-routing/claims/:ref.
//
// ClaimTrace recommends a route. It never declines, pays or holds a claim, and
// a report says so in words on the page.

import type { CheckStatus, RouteLight } from '../engine/routing/types';
import { ROUTE_DISPLAY, CHECK_STATUS_WORD, ROUTE_WORD } from '../engine/routing/display';
import { explanationFor } from '../engine/routing/explanations';
import type { RoutingOverview, RoutingRow, RoutingDetail, RoutingReview } from './useClaimRouting';
import { compareFindings, ctFindingsFromChecks, demoInsurerFindingsFor, insurerFindingsFromReviews, type ComparisonSummary } from '../engine/investigatorComparison';
import { formatZar } from '../../utils/format';

/** Red first: the claims a person must see before payout. */
export const TILE_ORDER: readonly RouteLight[] = ['red', 'amber', 'green', 'not_assessed'] as const;

/**
 * Claims & cases default order (Step 5): held reds first, then amber, then not fully
 * assessed, then green — highest amount first inside each light. A claim with no server
 * route yet sorts last. Pure: the caller supplies the server light per claim, never a
 * browser-computed one.
 */
export const TABLE_SORT_ORDER: readonly RouteLight[] = ['red', 'amber', 'not_assessed', 'green'] as const;

export function sortByRoutePriority<T extends { claim_amount: number }>(
  rows: readonly T[],
  lightOf: (row: T) => RouteLight | null | undefined,
): T[] {
  const rank = (l: RouteLight | null | undefined) => {
    const i = l ? TABLE_SORT_ORDER.indexOf(l) : -1;
    return i < 0 ? TABLE_SORT_ORDER.length : i;
  };
  return [...rows].sort((a, b) => rank(lightOf(a)) - rank(lightOf(b)) || b.claim_amount - a.claim_amount);
}

/** The short owner label a table may show (Step 5); the server's full owner string stays on the audit record. */
export function ownerShortLabel(kind: 'red_pre_payout' | 'amber_post_payment' | null | undefined): string {
  return kind === 'red_pre_payout' ? 'Pre-payout review' : kind === 'amber_post_payment' ? 'Post-payment review' : 'Unassigned';
}

export interface TriageTile {
  light: RouteLight;
  /** From the server's metrics.counts. */
  count: number;
  /** From the server's metrics.value_cents. Null when the server did not send amounts. */
  valueCents: number | null;
  /** A real link, so the list survives a refresh and can be sent to a colleague. */
  href: string;
  label: string;
  message: string;
}

/** Rand exposure in plain words, or a plain sentence when the server sent no amounts. */
export function exposureText(valueCents: number | null): string {
  return valueCents === null ? 'Amount not shown for your role' : formatZar(Math.round(valueCents / 100));
}

/** The list URL for one light. Kept in one place so the tiles and the page agree. */
export function claimsHref(light: RouteLight | null): string {
  return light ? `/claims?route=${light}` : '/claims';
}

/** The light named in a URL search string, or null. Anything else is ignored. */
export function routeFromSearch(search: string): RouteLight | null {
  const m = /[?&]route=([a-z_]+)/.exec(search || '');
  const v = m?.[1];
  return v === 'red' || v === 'amber' || v === 'green' || v === 'not_assessed' ? v : null;
}

/** Four tiles from the server's overview. Null while there is no answer to show. */
export function tilesFrom(overview: RoutingOverview | null): TriageTile[] | null {
  if (!overview?.metrics) return null;
  const { counts, value_cents: values } = overview.metrics;
  // A role that may see totals but not the per-claim rows gets no rows and, on an
  // older server, no per-light values either. Then there is no rand figure to
  // show: saying R 0 would be a number nobody stored.
  const hasRows = (overview.claims?.length ?? 0) > 0;
  return TILE_ORDER.map((light) => {
    const summed = hasRows ? (overview.claims ?? []).filter((c) => c.light === light).reduce((t, c) => t + c.amount_cents, 0) : null;
    return {
      light,
      count: counts?.[light] ?? 0,
      valueCents: values ? (values[light] ?? 0) : summed,
      href: claimsHref(light),
      label: ROUTE_DISPLAY[light].label,
      message: ROUTE_DISPLAY[light].message,
    };
  });
}

/** The rows the server returned for a chosen light, in the server's order. */
export function rowsForRoute(overview: RoutingOverview | null, route: RouteLight | null): RoutingRow[] {
  const rows = overview?.claims ?? [];
  return route ? rows.filter((r) => r.light === route) : rows;
}

/** What one claim's report is built from. Every field traces to a stored value. */
export interface ReportEvidence {
  ref: string;
  label: string;
  /** insurer_record, simulated, catalogue, or not recorded on the reference. */
  source: string;
  /** Fingerprint of the stored reference, from the server. Null when it sent none. */
  sha256: string | null;
}

export interface ReportFlag {
  ruleId: string;
  ruleName: string;
  kind: 'hard' | 'soft' | 'combination';
  kindWord: string;
  detail: string;
  evidence: ReportEvidence[];
  innocent: string;
  clears: string;
  nextStep: string | null;
  relatedPolicies: string[];
}

export interface ReportCheck {
  ruleId: string;
  ruleName: string;
  status: CheckStatus;
  statusWord: string;
  detail: string;
  counted: boolean;
  simulated: boolean;
  exemption: string | null;
  notCountedReason: string | null;
}

export interface ReportGap {
  ruleId: string;
  ruleName: string;
  statusWord: string;
  detail: string;
}

export interface ReportDecision {
  decided: boolean;
  who: string | null;
  role: string | null;
  reason: string | null;
  action: string | null;
  at: string | null;
  evidenceRefs: string[];
  statusWord: string;
}

export interface ClaimReport {
  claimRef: string;
  policyRef: string;
  amountCents: number;
  light: RouteLight;
  lightLabel: string;
  lightMessage: string;
  lightSentence: string;
  workflow: string;
  completeness: 'complete' | 'not_fully_assessed';
  recommendedRoute: string;
  catalogueId: string;
  catalogueVersion: number;
  fingerprint: string;
  assessedAt: string;
  flags: ReportFlag[];
  checks: ReportCheck[];
  notChecked: ReportGap[];
  /** Checks this environment could only simulate. Named on the report, never counted as verified. */
  unverified: string[];
  decision: ReportDecision;
  paymentNote: string;
  /** True only when ClaimTrace itself created this claim as sample data. */
  sample: boolean;
  submittedAt: string | null;
  /**
   * Insurer-investigator vs ClaimTrace reconciliation computed from the recorded
   * checks and review actions. `compared: false` means no insurer finding is
   * recorded, so nothing has been compared yet.
   */
  comparison: ComparisonSummary;
  /** Recorded human review actions on this claim, newest first — rendered in the dossier's decision section. */
  decisions: ReportDecisionEntry[];
}

export interface ReportDecisionEntry {
  action: string;
  by: string;
  byRole: string;
  reason: string;
  evidenceRefs: string[];
  at: string;
  reviewId: string | null;
  confirmedIrregularity: boolean | null;
}

const SOURCE_OF = (ref: string): string => {
  if (ref.startsWith('catalogue:')) return 'Product terms in the rule catalogue';
  if (ref.includes('simulated')) return 'Simulated check, not a live verification';
  if (ref.startsWith('policy-book:')) return 'The insurer\'s own policy book';
  if (ref.startsWith('claim:')) return 'The insurer\'s claim record';
  return 'Not recorded on the reference';
};

const KIND_WORD: Record<ReportFlag['kind'], string> = { hard: 'Hard rule', soft: 'Soft indicator', combination: 'Combination rule' };

/** The stored decision for a claim, or a plain "no decision yet". */
export function decisionFrom(reviews: RoutingReview[] | undefined): ReportDecision {
  const acted = (reviews ?? [])
    .flatMap((r) => (r.actions ?? []).map((a) => ({ ...a, review: r })))
    .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
  const last = acted[0];
  if (last) {
    return {
      decided: true,
      who: last.by,
      role: last.by_role,
      reason: last.reason,
      action: last.action,
      at: last.at,
      evidenceRefs: last.evidence_refs ?? [],
      statusWord: last.review.status === 'closed' ? 'Closed' : 'Decided',
    };
  }
  const waiting = (reviews ?? []).find((r) => r.status === 'awaiting_review' || r.status === 'in_progress');
  return {
    decided: false,
    who: null,
    role: null,
    reason: null,
    action: null,
    at: null,
    evidenceRefs: [],
    statusWord: waiting ? 'Waiting for a person' : 'No decision yet',
  };
}

/** Everything the report page draws, from the server's own claim detail. */
export function reportFrom(detail: RoutingDetail): ClaimReport {
  const a = detail.assessment;

  const display = ROUTE_DISPLAY[a.light];
  const index = new Map((detail.evidence_index ?? []).map((e) => [e.ref, e.sha256]));

  const flags: ReportFlag[] = a.checks
    .filter((c) => c.counted && c.status === 'done_flag')
    .map((c) => ({
      ruleId: c.rule_id,
      ruleName: c.rule_name,
      kind: c.kind,
      kindWord: KIND_WORD[c.kind],
      detail: c.detail,
      evidence: c.evidence.map((e) => ({ ref: e.ref, label: e.label, source: SOURCE_OF(e.ref), sha256: index.get(e.ref) ?? null })),
      innocent: explanationFor(c.rule_id).innocent,
      clears: explanationFor(c.rule_id).clears,
      nextStep: c.required_verification,
      relatedPolicies: c.related_policies ?? [],
    }));

  const checks: ReportCheck[] = a.checks.map((c) => ({
    ruleId: c.rule_id,
    ruleName: c.rule_name,
    status: c.status,
    statusWord: CHECK_STATUS_WORD[c.status],
    detail: c.detail,
    counted: c.counted,
    simulated: c.simulated,
    exemption: c.exemption_applied,
    notCountedReason: c.not_counted_reason,
  }));

  // What was not checked, and what that costs: anything that is not a finished
  // check. A required one of these is exactly why a claim is never green.
  const notChecked: ReportGap[] = a.checks
    .filter((c) => c.status === 'info_missing' || c.status === 'source_unavailable' || c.status === 'incomplete' || c.status === 'not_performed')
    .map((c) => ({ ruleId: c.rule_id, ruleName: c.rule_name, statusWord: CHECK_STATUS_WORD[c.status], detail: c.detail }));

  const isSample = detail.sample === true;
  const ctFindings = ctFindingsFromChecks(a.checks);
  const insurerFindings = [
    ...insurerFindingsFromReviews(detail.reviews ?? [], a.checks),
    ...demoInsurerFindingsFor(a.claim_ref, isSample),
  ];
  const comparison = compareFindings(ctFindings, insurerFindings);
  const decisions: ReportDecisionEntry[] = (detail.reviews ?? [])
    .flatMap((r) =>
      (r.actions ?? []).map((act) => ({
        action: act.action,
        by: act.by,
        byRole: act.by_role,
        reason: act.reason,
        evidenceRefs: act.evidence_refs ?? [],
        at: act.at,
        reviewId: r.review_id ?? null,
        confirmedIrregularity: act.confirmed_irregularity ?? null,
      })),
    )
    .sort((x, y) => (x.at < y.at ? 1 : x.at > y.at ? -1 : 0));

  const payment = detail.payment;
  return {
    claimRef: a.claim_ref,
    policyRef: a.policy_ref,
    amountCents: a.amount_cents,
    light: a.light,
    lightLabel: display.label,
    lightMessage: display.message,
    lightSentence: display.sentence,
    workflow: display.workflow,
    completeness: a.completeness,
    recommendedRoute: ROUTE_WORD[a.recommended_route] ?? a.recommended_route,
    catalogueId: a.catalogue_id,
    catalogueVersion: a.catalogue_version,
    fingerprint: a.inputs_sha256,
    assessedAt: a.assessed_at,
    flags,
    checks,
    notChecked,
    unverified: a.checks.filter((c) => c.simulated).map((c) => `${c.rule_id} ${c.rule_name}`),
    decision: decisionFrom(detail.reviews),
    sample: isSample,
    submittedAt: null, // the routing record carries no submission timestamp; never invent one
    comparison,
    decisions,
    paymentNote: payment ? `The insurer recorded its payment on ${payment.paid_at}. ClaimTrace never pays and never changes this date.` : 'The insurer has not recorded a payment for this claim.',
  };
}
