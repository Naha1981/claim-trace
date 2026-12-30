// Investigator-vs-ClaimTrace comparison — pure derivation from recorded facts only.
//
// ClaimTrace findings come from the qualification checks that actually flagged
// (done_flag), plus document-examination alerts that were actually produced.
// Insurer findings come from human review actions actually recorded on the claim
// (a reviewer citing evidence with a reason), linked to a check by the review's
// rule codes or by cited evidence that the check itself cites.
// Nothing here invents a finding: no recorded investigator action means no
// insurer finding, and the comparison then honestly reports NOT COMPARED.
//
// The single exception is the labelled synthetic worked example (SYN-TL-02),
// where a fictional investigator finding is preloaded so a signed-out visitor
// can explore the comparison. It is marked demo everywhere it appears and must
// never be used for a live claim (gated on the caller passing sample=true).
import type { CheckResult } from './routing/types';

export interface CtFinding {
  key: string;
  code: string;
  label: string;
  detail: string;
  evidenceRefs: string[];
  nextStep: string | null;
}

export interface InsurerFinding {
  key: string;
  code: string;
  label: string;
  detail: string;
  by: string;
  byRole: string;
  at: string;
  action: string;
  evidenceRefs: string[];
  demo?: boolean;
}

export type ComparisonOutcome =
  | 'BOTH FOUND'
  | 'CLAIMTRACE ONLY'
  | 'INSURER ONLY'
  | 'DISAGREEMENT'
  | 'NOT COMPARED';

export interface ComparisonRow {
  key: string;
  code: string;
  label: string;
  ct: CtFinding | null;
  insurer: InsurerFinding | null;
  outcome: ComparisonOutcome;
}

export interface ComparisonSummary {
  rows: ComparisonRow[];
  compared: boolean;
  both: number;
  ctOnly: number;
  insurerOnly: number;
  disagreements: number;
  awaitingVerification: number;
}

/** Review actions that clear a finding rather than assert one (see WorkspaceScreen disposition handling). */
export const CLEARING_ACTIONS: ReadonlySet<string> = new Set([
  'clear_for_normal_processing',
  'innocent_explanation',
  'close_with_reason',
]);

/** Minimal structural shapes (the routing detail's review records), so this stays a pure leaf module. */
export interface ReviewActionLike {
  action: string;
  by: string;
  by_role: string;
  reason: string;
  evidence_refs: string[];
  at: string;
}
export interface ReviewLike {
  review_id?: string;
  rules?: string[];
  reasons?: { rule_id: string; rule_name?: string; detail?: string }[];
  actions?: ReviewActionLike[];
}

/** ClaimTrace findings: every check that flagged, counted or not (a found-but-absorbed soft flag was still found). */
export function ctFindingsFromChecks(checks: CheckResult[]): CtFinding[] {
  return checks
    .filter((c) => c.status === 'done_flag')
    .map((c) => ({
      key: c.rule_id,
      code: c.rule_id,
      label: c.rule_name,
      detail: c.detail,
      evidenceRefs: (c.evidence ?? []).map((e) => e.ref),
      nextStep: c.required_verification ?? null,
    }));
}

/**
 * Insurer-side findings from recorded human review actions, linked to checks by
 * the review's rule codes or by cited evidence that the check itself cites.
 * One finding per (action × linked code); unlinked actions are kept as 'other'
 * rather than silently dropped, so the insurer's record is never understated.
 */
export function insurerFindingsFromReviews(reviews: ReviewLike[], checks: CheckResult[]): InsurerFinding[] {
  const byCode = new Map(checks.map((c) => [c.rule_id, c]));
  const out: InsurerFinding[] = [];
  for (const review of reviews ?? []) {
    const reviewCodes = new Set([...(review.rules ?? []), ...(review.reasons ?? []).map((r) => r.rule_id)]);
    for (const a of review.actions ?? []) {
      const cited = new Set(a.evidence_refs ?? []);
      const linked = checks
        .filter((c) => reviewCodes.has(c.rule_id) || (c.evidence ?? []).some((e) => cited.has(e.ref)))
        .map((c) => c.rule_id);
      const codes = linked.length > 0 ? [...new Set(linked)] : ['other'];
      for (const code of codes) {
        const check = byCode.get(code);
        out.push({
          key: code,
          code,
          label: check?.rule_name ?? 'Recorded investigator finding',
          detail: a.reason,
          by: a.by,
          byRole: a.by_role,
          at: a.at,
          action: a.action,
          evidenceRefs: a.evidence_refs ?? [],
        });
      }
    }
  }
  return out;
}

/**
 * Fictional investigator findings for the synthetic worked example ONLY.
 * Returned only when the caller asserts the claim is sample data; the records
 * are labelled demo at every render site. Never for a live insurer claim.
 */
export function demoInsurerFindingsFor(claimRef: string, sample: boolean): InsurerFinding[] {
  if (!sample) return [];
  if (claimRef !== 'SYN-TL-02') return [];
  return [
    {
      key: 'S-01',
      code: 'S-01',
      label: 'Document discrepancy on pack',
      detail:
        'Fictional demo finding: the date of death on the claim form differs by one day from the death notification (preloaded for this worked example; not a real insurer record).',
      by: 'Fictional insurer investigator (demo)',
      byRole: 'demo',
      at: '2026-11-20T09:30:00.000Z',
      action: 'demo_finding',
      evidenceRefs: [],
      demo: true,
    },
  ];
}

/** Join both sides by check code. No insurer findings at all means nothing was compared. */
export function compareFindings(ct: CtFinding[], insurer: InsurerFinding[]): ComparisonSummary {
  const compared = insurer.length > 0;
  const keys: string[] = [];
  const seen = new Set<string>();
  for (const f of [...ct, ...insurer]) {
    if (!seen.has(f.key)) { seen.add(f.key); keys.push(f.key); }
  }
  const rows: ComparisonRow[] = keys.map((key) => {
    const ctF = ct.find((f) => f.key === key) ?? null;
    const insF = insurer.find((f) => f.key === key) ?? null;
    const outcome: ComparisonOutcome =
      ctF && insF
        ? CLEARING_ACTIONS.has(insF.action)
          ? 'DISAGREEMENT'
          : 'BOTH FOUND'
        : ctF
          ? compared
            ? 'CLAIMTRACE ONLY'
            : 'NOT COMPARED'
          : 'INSURER ONLY';
    return {
      key,
      code: ctF?.code ?? insF?.code ?? key,
      label: ctF?.label ?? insF?.label ?? key,
      ct: ctF,
      insurer: insF,
      outcome,
    };
  });
  return {
    rows,
    compared,
    both: rows.filter((r) => r.outcome === 'BOTH FOUND').length,
    ctOnly: rows.filter((r) => r.outcome === 'CLAIMTRACE ONLY').length,
    insurerOnly: rows.filter((r) => r.outcome === 'INSURER ONLY').length,
    disagreements: rows.filter((r) => r.outcome === 'DISAGREEMENT').length,
    awaitingVerification: ct.filter((f) => f.nextStep).length,
  };
}
