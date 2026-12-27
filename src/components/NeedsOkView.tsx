// Step 4 layout (P-NeedsOK, D4): two modes, never a permanent side split.
// List mode: a full-width grid of CLOSED cards — one per claim waiting for a person.
// Single-claim mode (card click or ?claim= deep link): the grid hides and ONLY that claim
// shows, with a Back link + Previous/Next above its evidence and decision panels.
// Decision buttons stay disabled until what the law and the audit record require is present:
// a written reason, a signed-in person with the right role, and cited evidence before a clear.
// The five-step inspection sequence guides and is recorded; it no longer blocks (ruling).
// (replaces the old 10-second countdown gate per the 28 Nov alignment review).
//
// Step 2 (F4/F5/F10): THE queue is the server's open human reviews — the same list the
// sidebar badge and Daily Triage count — a decision disposes THE review (one state), a
// clearing action needs at least one cited piece of evidence, and every time shown is
// the event time in one time zone (SAST).
import React from 'react';
import type { ClaimPreviewRecord, RoleId } from '../lib/engine/types';
import { evaluateClaimTimers } from '../lib/engine/timers';
import { apiFetch, formatDate, formatEventWhen, formatZar, timeRemainingLabel } from '../utils/format';
import { decisionRight, roleLabel, signedInRole } from '../lib/auth/roleAccess';
import { useCurrentTime } from '../lib/useCurrentTime';
import { safeErrorText } from '../lib/friendlyError';
import { CheckChip } from './RiskLight';
import { useClaimRouting, reloadClaimRouting, type RoutingReview } from '../lib/routing/useClaimRouting';
import { openReviewQueue, type OpenQueueEntry } from '../lib/routing/openQueue';
import { useDataMode } from '../lib/uiSettings';
import { SampleTag, isSampleClaim } from './claims/SampleBookCard';
import { DEMO_PREVIEW_ROLE_LABEL } from '../lib/demoPreviewWords';
import { claimDocuments } from '../lib/engine/routing/claimDocuments';
import { ClaimRouteLight, RouteDetail, rowLightAttr } from './routing/ClaimRouting';

const PAGE = 50;

const DECIDING_ROLES: RoleId[] = ['head_of_forensics', 'legal_recoveries'];

/** Actions that clear or close a finding (Step 2, F4): each needs at least one cited piece of evidence. */
const CLEARING_ACTIONS = new Set(['clear_for_normal_processing', 'innocent_explanation', 'close_with_reason']);

interface ReasonInfo {
  label: string;
  why: string;
  innocent: string;
  recommendation: string;
}

function reasonInfo(claim: ClaimPreviewRecord): ReasonInfo {
  if (claim.avs_r_status === 'MISMATCH')
    return {
      label: 'Bank check mismatch',
      why: 'Bank account verification returned a mismatch for the beneficiary reference.',
      innocent: 'A recently changed bank account or a spelling variant can produce the same mismatch.',
      recommendation: 'Request a bank confirmation letter before any payout step.',
    };
  if (claim.living_person_signal)
    return {
      label: 'Life status needs independent confirmation',
      why: 'A sample signal suggests the insured person may still be alive.',
      innocent: 'Signals can be stale or matched to the wrong identity record.',
      recommendation: 'Corroborate death independently before any decision.',
    };
  if (claim.bi1663_box24_word_of_mouth)
    return {
      label: 'Death was reported by word of mouth',
      why: 'The death report records a verbal report rather than a named person who identified the deceased.',
      innocent: 'A verbal report can be accurate; confirm it against the original death record.',
      recommendation: 'Check the original death notice and confirm the informant.',
    };
  if (claim.dha_office_outlier)
    return {
      label: 'Registration office differs from the usual pattern',
      why: 'The registering Home Affairs office is an outlier for this sample cluster.',
      innocent: 'Rural registration patterns can legitimately cluster by office.',
      recommendation: 'Confirm the registration record with the issuing office.',
    };
  if (claim.agent_churn_flag)
    return {
      label: 'Agent movement pattern needs checking',
      why: 'The writing agent shows an unusual movement pattern across this sample book.',
      innocent: 'Legitimate agents change employers; a single flag is not evidence of wrongdoing.',
      recommendation: 'Verify the agent mandate and policy servicing history.',
    };
  if (claim.certifier_cluster_id)
    return {
      label: 'Death certifier appears on other claims',
      why: 'The same certifier is linked to multiple sample claims.',
      innocent: 'A certifier may serve many claims in a small community.',
      recommendation: 'Check the original certificate and confirm the certifier’s details.',
    };
  if (claim.dispute_reason?.trim())
    return {
      label: 'A claim review reason is recorded',
      why: claim.dispute_reason.trim(),
      innocent: 'A recorded review reason is a prompt to check the source records, not a conclusion.',
      recommendation: 'Check the original records and note what supports or resolves this concern.',
    };
  return {
    label: 'Open claim needs a human review',
    why: 'No more specific trigger is recorded for this claim.',
    innocent: 'A review is not a finding. The source records may explain the route.',
    recommendation: 'Check the source records, then record what you found.',
  };
}

/** The claim may have no preview record (scenario claims): fall back to the review's own reasons. */
function reviewReasonInfo(entry: OpenQueueEntry, preview?: ClaimPreviewRecord): ReasonInfo {
  if (preview) return reasonInfo(preview);
  const reasons = entry.review.reasons;
  return {
    label: entry.row?.line ?? reasons[0]?.rule_name ?? 'Human review required',
    why: reasons.length ? reasons.map((r) => `${r.rule_id} ${r.rule_name}: ${r.detail}`).join(' ') : 'The rules counted against this claim are listed in the evidence panel.',
    innocent: 'A lead is not a finding. A rule counted here can have an ordinary explanation — record it in your reasoned decision.',
    recommendation: entry.review.required_verification[0] ?? 'Review the cited evidence and record the outcome before the deadline.',
  };
}

const INSPECTION_STEPS = [
  'Open the original evidence for this claim',
  'Inspect the relevant findings',
  'Read the alternative innocent explanation',
  'Understand the proposed action and its consequences',
  'Confirm the decision and its reason are ready to record',
];

/** Step 4: the badge shows the ACTUAL time remaining (the SAST deadline itself is in the detail timeline). "Overdue" only once the moment has passed. */
function deadlineBadge(deadlineMs: number, nowIso: string): { label: string; tone: string } {
  const label = timeRemainingLabel(deadlineMs, nowIso);
  const now = Date.parse(nowIso);
  const passed = Number.isFinite(deadlineMs) && deadlineMs < now;
  const soon = Number.isFinite(deadlineMs) && !passed && deadlineMs - now <= 172_800_000;
  return {
    label,
    tone: passed ? 'bg-red-950 text-red-300 border-red-700' : soon ? 'bg-amber-950 text-amber-300 border-amber-700' : 'bg-slate-800 text-slate-300 border-slate-600',
  };
}

/** Kind-aware dispositions: the three buttons dispose THE review, so the queue and the workspace always agree. */
function buttonsFor(kind: RoutingReview['kind']): { action: string; label: string; clears: boolean }[] {
  return kind === 'red_pre_payout'
    ? [
        { action: 'clear_for_normal_processing', label: 'Record: cleared as innocent', clears: true },
        { action: 'request_verification', label: 'Record: keep investigating', clears: false },
        { action: 'escalate_for_authorised_decision', label: 'Escalate for second approval', clears: false },
      ]
    : [
        { action: 'innocent_explanation', label: 'Record: innocent explanation', clears: true },
        { action: 'request_investigation', label: 'Record: keep investigating', clears: false },
        { action: 'mark_reviewed', label: 'Record: reviewed after payment', clears: false },
      ];
}

export const NeedsOkView: React.FC<{ claims: ClaimPreviewRecord[]; activeRole: RoleId; onChanged?: () => void; onNavigate?: (route: string) => void }> = ({ claims, activeRole, onChanged, onNavigate }) => {
  // SLA clocks run on the real time (refreshed every 30 s), never a fixed sample date.
  const nowIso = useCurrentTime();
  const insurerData = useDataMode() === 'insurer';
  const routing = useClaimRouting();
  // Step 2 (F5): THE queue — open human reviews, held (red) first, then nearest deadline,
  // then highest amount. The same list the sidebar badge and Daily Triage count.
  const queue = React.useMemo(() => openReviewQueue(routing.data), [routing.data]);
  const [shown, setShown] = React.useState(PAGE);
  const [requestedClaimRef] = React.useState<string | null>(() => new URLSearchParams(window.location.search).get('claim'));
  const [selectedId, setSelectedId] = React.useState<string | null>(() => requestedClaimRef);
  const [checked, setChecked] = React.useState<boolean[]>(INSPECTION_STEPS.map(() => false));
  const [reason, setReason] = React.useState('');
  const [cited, setCited] = React.useState<string[]>([]);
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState('');
  const [receipt, setReceipt] = React.useState('');
  /** Set when the server refused with 409 because an open review holds the claim. */
  const [reviewHold, setReviewHold] = React.useState<string | null>(null);

  // Step 4: a claim is "open" only when one was picked (card click or ?claim= deep link);
  // with no pick the page is the card grid, never a claim pre-opened in a side split.
  const entry: OpenQueueEntry | undefined = selectedId ? queue.find((e) => e.review.claim_ref === selectedId) : undefined;
  /** Open one claim (or go back to the grid), keeping ?claim= in the URL like the case workspace. */
  const selectClaim = (ref: string | null) => {
    setSelectedId(ref);
    try {
      const url = new URL(window.location.href);
      if (ref) url.searchParams.set('claim', ref); else url.searchParams.delete('claim');
      window.history.replaceState({}, '', url.pathname + url.search);
    } catch { /* history unavailable */ }
  };
  const preview = entry ? claims.find((c) => c.claim_id === entry.review.claim_ref) : undefined;

  // Step 2 (F4): the evidence this person may cite for THIS claim — what its assessment cites
  // plus its attached documents. Clearing needs at least one of these ticked. (Hooks run before
  // any early return; with no entry there is nothing to cite.)
  const citeOptions = React.useMemo(() => {
    const seen = new Map<string, string>();
    if (!entry) return [...seen].map(([ref, label]) => ({ ref, label }));
    for (const e of entry.review.evidence) if (!seen.has(e.ref)) seen.set(e.ref, e.label);
    for (const doc of claimDocuments(entry.review.claim_ref)) if (!seen.has(doc.evidence_ref)) seen.set(doc.evidence_ref, doc.title);
    return [...seen].map(([ref, label]) => ({ ref, label }));
  }, [entry]);

  React.useEffect(() => {
    setChecked(INSPECTION_STEPS.map(() => false));
    setReason('');
    setCited([]);
    setReceipt('');
    setMessage('');
  }, [entry?.review.review_id]);

  if (!entry && queue.length === 0) {
    const why = routing.signInNeeded
      ? routing.signInNeeded
      : routing.notForRole
        ? routing.notForRole
        : routing.error
          ? routing.error
          : routing.loading || (!routing.data && !routing.error)
            ? 'Loading the queue from the server…'
            : 'No claim is waiting for a human decision in this workspace.';
    return (
      <section className="rounded-xl border border-slate-700 bg-slate-900 p-6">
        <p className="text-[13px] font-semibold tracking-widest uppercase text-slate-400">Needs Your OK</p>
        <h1 className="text-2xl font-semibold text-slate-100 mt-2">{requestedClaimRef ? 'Claim not available for review' : routing.loading || (!routing.data && !routing.error) ? 'Loading…' : 'Nothing waiting'}</h1>
        <p className="text-sm text-slate-300 mt-2">{requestedClaimRef ? `Claim ${requestedClaimRef} is not available in this review queue or you do not have access to it. No other claim has been selected.` : why}</p>
      </section>
    );
  }

  // Step 4 list mode: nothing picked — a full-width grid of closed cards and nothing else.
  if (!entry) {
    return (
      <section aria-label="Needs Your OK" className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-semibold text-slate-100">Needs Your OK</h1>
          {!insurerData && <span className="inline-block rounded-full border border-slate-600 bg-slate-800 px-2 py-0.5 text-[11px] font-semibold text-slate-300">SYNTHETIC SAMPLE</span>}
          <span className="text-sm text-slate-400">{queue.length} waiting · held first, then nearest deadline</span>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" data-testid="needs-ok-grid" aria-label="Claims waiting for a person">
          {queue.slice(0, shown).map((e) => {
            const badge = deadlineBadge(e.deadline, nowIso);
            return (
              <button
                key={e.review.review_id}
                type="button"
                data-row-light={e.row ? rowLightAttr(e.row) : e.light}
                aria-label={`Open ${e.review.claim_ref}`}
                onClick={() => selectClaim(e.review.claim_ref)}
                className="w-full text-left rounded-xl border border-slate-700 bg-slate-900 p-4 transition-colors hover:bg-slate-800/60"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-100">{e.review.claim_ref}</span>
                  <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap ${badge.tone}`}>{badge.label}</span>
                </div>
                <div className="flex items-center justify-between gap-2 mt-2">
                  <ClaimRouteLight claimRef={e.review.claim_ref} />
                  <span className="text-sm font-semibold text-slate-100 whitespace-nowrap">{formatZar(Math.round(amountCentsOf(e) / 100))}</span>
                </div>
                <p className="text-[13px] text-slate-400 mt-1">{e.row?.line ?? e.review.reasons[0]?.rule_name ?? 'Human review required'}</p>
                {isSyntheticOf(e) && <SampleTag />}
              </button>
            );
          })}
        </div>
        {queue.length > shown && (
          <button type="button" onClick={() => setShown((n) => n + PAGE)}
            className="w-full rounded-lg border border-slate-600 bg-slate-900 p-2 text-sm font-semibold text-slate-200 hover:bg-slate-800">
            Show {Math.min(PAGE, queue.length - shown)} more ({shown} of {queue.length} shown)
          </button>
        )}
      </section>
    );
  }

  const review = entry.review;
  const info = reviewReasonInfo(entry, preview);
  // Signed in: the account role decides. Visitor sample view: the sample desk decides.
  const accountRole = signedInRole();
  const right = accountRole ? decisionRight(accountRole) : (DECIDING_ROLES.includes(activeRole) || activeRole === 'underwriter' ? 'all' : 'none');
  const viewOnly = right === 'none';
  // Ruling: the five inspection steps are guidance, not a gate. They are recorded with the
  // decision (the server puts them on the audit record) instead of blocking the button. The
  // blocks that remain are the ones the law or the audit record requires: a written reason,
  // a signed-in person, the right role, and cited evidence before a claim is cleared.
  const ready = reason.trim().length >= 10 && !busy;
  // Signed out means no writes: the Demo Preview only ever reads.
  const signedOut = !accountRole;
  const canDecide = ready && right === 'all' && !signedOut;
  const canKeepOrEscalate = ready && (right === 'all' || right === 'limited') && !signedOut;
  // 22 Dec walkthrough: one preview role label everywhere, and no write possible while signed out.
  const whoLabel = accountRole ? roleLabel(accountRole) : DEMO_PREVIEW_ROLE_LABEL;

  const entryIndex = queue.findIndex((e) => e.review.review_id === review.review_id);
  const amountCents = entry.row?.amount_cents ?? review.amount_cents;
  const policyRef = preview?.policy_ref ?? entry.row?.policy_ref ?? '';
  const isSynthetic = preview ? isSampleClaim(preview) : review.claim_ref.startsWith('SYN-');
  const buttons = buttonsFor(review.kind);

  const decide = async (action: string) => {
    if (CLEARING_ACTIONS.has(action) && cited.length === 0) return;
    setBusy(true);
    setMessage('');
    try {
      const path = `/api/v1/claim-routing/reviews/${encodeURIComponent(review.review_id)}/${review.kind === 'red_pre_payout' ? 'disposition' : 'action'}`;
      const j = await apiFetch<{ next?: string | null }>(path, activeRole, {
        method: 'POST',
        headers: { 'idempotency-key': typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `nok-${Date.now()}-${Math.random().toString(36).slice(2)}` },
        body: JSON.stringify({
          action,
          reason: reason.trim(),
          inspection_steps_done: checked.filter(Boolean).length,
          inspection_total: INSPECTION_STEPS.length,
          ...(cited.length ? { evidence_refs: cited } : {}),
        }),
      });
      const left = checked.filter((v) => !v).length;
      setReceipt(`Saved and on the audit record. ${j.next ?? 'Nothing was paid or declined by ClaimTrace.'}${left ? ` Note: ${left} of ${INSPECTION_STEPS.length} inspection steps were unticked — that is on the audit record too.` : ''}`);
      selectClaim(null);
      await reloadClaimRouting();
      onChanged?.();
    } catch (e) {
      const status = (e as { status?: number }).status;
      const text = String(safeErrorText(e));
      if (status === 409 && !/already closed/i.test(text)) {
        // The endpoint refused because an open review holds this claim. A silent refusal reads as a
        // broken button; this refusal says what to do next and links straight to the review.
        setMessage('');
        setReviewHold(entry.review.claim_ref);
      } else {
        setReviewHold(null);
        setMessage(text);
      }
    } finally {
      setBusy(false);
    }
  };

  const timer = preview ? evaluateClaimTimers(preview, nowIso) : null;

  return (
    <section aria-label="Needs Your OK" className="space-y-4">
      {/* Step 4 single-claim navigation: back to the grid, neighbours in the one held-first queue. */}
      <div className="flex flex-wrap items-center gap-2" data-testid="needs-ok-single-nav">
        <button type="button" data-testid="needs-ok-back" onClick={() => selectClaim(null)} className="rounded-md border border-slate-600 bg-slate-900 px-3 py-2 text-sm font-semibold text-slate-200 hover:bg-slate-800">
          ← Back to Needs Your OK
        </button>
        <span className="text-sm text-slate-400">{entryIndex + 1} of {queue.length} waiting</span>
        <span className="flex-1" />
        <button type="button" data-testid="needs-ok-prev" disabled={entryIndex <= 0} onClick={() => { const prev = queue[entryIndex - 1]; if (prev) selectClaim(prev.review.claim_ref); }} className="rounded-md border border-slate-600 bg-slate-900 px-3 py-2 text-sm font-semibold text-slate-200 hover:bg-slate-800 disabled:opacity-40">
          Previous
        </button>
        <button type="button" data-testid="needs-ok-next" disabled={entryIndex >= queue.length - 1} onClick={() => { const next = queue[entryIndex + 1]; if (next) selectClaim(next.review.claim_ref); }} className="rounded-md border border-slate-600 bg-slate-900 px-3 py-2 text-sm font-semibold text-slate-200 hover:bg-slate-800 disabled:opacity-40">
          Next
        </button>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {/* Evidence: this claim only (Step 4) */}
        <div className="rounded-xl border border-slate-700 bg-slate-900 p-4 space-y-4" aria-label="Evidence">
          <p className="text-[13px] font-semibold tracking-widest uppercase text-slate-400">Evidence</p>
          {/* Step 4: ONE verdict banner (RouteDetail's) and no second decision box inside the evidence. */}
          {routing.byClaim.has(entry.review.claim_ref) && <RouteDetail key={entry.review.claim_ref} claimRef={entry.review.claim_ref} hideReview />}
          <div>
            <p className="text-sm font-semibold text-slate-100">Why flagged</p>
            <p className="text-sm text-slate-300 mt-1">{preview ? `${preview.parlour_name}: ${info.why}` : info.why}</p>
            {preview ? (
              <ul className="gl-checks mt-2" aria-label="Checks on this claim">
                <li><CheckChip label="Person may be alive" hit={preview.living_person_signal} /></li>
                {/* Step 3 (D2): the bank check is simulated here, so it is never a flagged reason and never reads as a pass. */}
                <li className="gl-check">Bank check: not verified</li>
                <li><CheckChip label="Death reported by word of mouth" hit={preview.bi1663_box24_word_of_mouth} /></li>
                <li><CheckChip label="Unusual registration office" hit={preview.dha_office_outlier} /></li>
                <li><CheckChip label="Agent pattern" hit={preview.agent_churn_flag} /></li>
                <li><CheckChip label="Shared certifier" hit={!!preview.certifier_cluster_id} /></li>
              </ul>
            ) : (
              <ul className="gl-checks mt-2" aria-label="Rules counted on this claim">
                {review.reasons.map((r) => <li key={r.rule_id}><CheckChip label={`${r.rule_id} ${r.rule_name}`} hit /></li>)}
              </ul>
            )}
          </div>
          <div>
            <p className="text-sm font-semibold text-slate-100">Financial exposure</p>
            <p className="text-xl font-semibold text-slate-100 mt-1 whitespace-nowrap">{formatZar(Math.round(amountCents / 100))}</p>
          </div>
          <div>
            <p className="text-sm font-semibold text-slate-100">Timeline</p>
            <p className="text-[13px] text-slate-400 mt-1">
              {preview ? (
                <>
                  Submitted {formatDate(preview.submitted_at)} · death to registration {preview.death_to_reg_days}d · inception to death {preview.inception_to_death_days}d
                  {timer?.dispute_business_days_remaining != null && ` · ${timer.dispute_business_days_remaining} business days left on dispute clock`}
                </>
              ) : (
                <>Review opened {formatDate(review.created_at)}</>
              )}
              {' · '}Review deadline {formatEventWhen(review.deadline_at)} · {timeRemainingLabel(review.deadline_at, nowIso)}
            </p>
          </div>
          <div>
            <p className="text-sm font-semibold text-slate-100">Source support</p>
            <p className="text-[13px] text-slate-400 mt-1">{isSynthetic ? 'Synthetic sample claim' : 'Claim record'} {entry.review.claim_ref} · policy ref {policyRef}. Review source documents before recording a decision; a lead is not a finding.</p>
            <div className="flex flex-wrap gap-2 mt-3">
              <button type="button" className="rounded-md border border-emerald-700 px-3 py-2 text-sm font-semibold text-emerald-300 hover:bg-slate-800" onClick={() => onNavigate ? onNavigate(`/claim-report?claim=${encodeURIComponent(entry.review.claim_ref)}`) : window.location.assign(`/claim-report?claim=${encodeURIComponent(entry.review.claim_ref)}`)}>
                Open evidence report
              </button>
              <button type="button" className="rounded-md border border-slate-600 px-3 py-2 text-sm font-semibold text-slate-200 hover:bg-slate-800" onClick={() => onNavigate ? onNavigate(`/vault?claim=${encodeURIComponent(entry.review.claim_ref)}`) : window.location.assign(`/vault?claim=${encodeURIComponent(entry.review.claim_ref)}`)}>
                Open this claim’s sealed evidence
              </button>
              <button type="button" className="rounded-md border border-slate-500 bg-slate-800 px-3 py-2 text-sm font-semibold text-slate-100 hover:bg-slate-700" onClick={() => window.print()}>
                Print / PDF Dossier
              </button>
            </div>
            <p className="text-xs text-slate-500 mt-2">Open and inspect the original source material before attesting to the inspection sequence.</p>
          </div>
        </div>

        {/* Right: decision panel */}
        <div className="rounded-xl border border-slate-700 bg-slate-900 p-4 space-y-4" aria-label="Decision panel">
          <p className="text-[13px] font-semibold tracking-widest uppercase text-slate-400">Decision</p>
          <div>
            <p className="text-sm font-semibold text-slate-100">Recommended next action</p>
            <p className="text-sm text-slate-300 mt-1">{info.recommendation}</p>
          </div>
          <div className="rounded-lg bg-slate-800 p-3">
            <p className="text-sm font-semibold text-slate-100">What could explain it innocently</p>
            <p className="text-sm text-slate-300 mt-1">{info.innocent}</p>
          </div>
          <div>
            <p className="text-sm font-semibold text-slate-100">Inspection sequence <span className="text-slate-400 font-normal">(replaces a timed wait)</span></p>
            <div className="mt-2 space-y-2">
              {INSPECTION_STEPS.map((step, i) => (
                <label key={step} className="flex items-start gap-2 text-sm text-slate-300">
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={checked[i]}
                    onChange={(e) => setChecked((prev) => prev.map((v, j) => (j === i ? e.target.checked : v)))}
                  />
                  {i + 1}. {step}
                </label>
              ))}
            </div>
          </div>
          {/* Step 2 (F4): cite the evidence for this claim; a clearing action needs at least one. */}
          <div>
            <p className="text-sm font-semibold text-slate-100">Cite evidence <span className="text-slate-400 font-normal">(required to clear)</span></p>
            <div className="mt-2 space-y-1">
              {citeOptions.length === 0 && <p className="text-[13px] text-slate-400">No evidence is on this claim’s record yet.</p>}
              {citeOptions.map((o) => (
                <label key={o.ref} className="flex items-start gap-2 text-sm text-slate-300">
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={cited.includes(o.ref)}
                    onChange={(e) => setCited((cur) => e.target.checked ? [...cur, o.ref] : cur.filter((x) => x !== o.ref))}
                  />
                  <span>{o.label}</span>
                </label>
              ))}
            </div>
            {cited.length === 0 && <p className="text-[13px] text-amber-300 mt-1">Clearing this claim needs at least one cited piece of evidence.</p>}
          </div>
          <label className="block">
            <span className="text-sm font-semibold text-slate-100">Reasoned decision (required)</span>
            <textarea
              aria-label="Reasoned decision"
              className="mt-2 w-full rounded-md border border-slate-700 bg-slate-800 p-2 text-sm text-slate-100"
              rows={3}
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Why this decision, in your own words (min 10 characters)"
            />
          </label>
          <details className="text-[13px] text-slate-400">
            <summary className="cursor-pointer font-semibold">Who can decide? ({whoLabel})</summary>
              <p className="mt-1">Claims managers, investigators, legal and head of recoveries can decide. An assessor can keep a claim open or escalate it. {accountRole ? `You are signed in as ${whoLabel}.` : 'You are in the Demo Preview, which is read-only until someone signs in.'} Consequential actions need two-person approval; the AI never repudiates, pays, freezes or litigates on its own.</p>
          </details>
          {viewOnly && (
            <p role="note" data-testid="needs-ok-view-only" className="rounded-md border border-slate-600 px-3 py-2 text-sm text-slate-200">
              View only. As {whoLabel} you can read this claim and its evidence, but a claims manager, investigator or legal reviewer records the decision.
            </p>
          )}
          {right === 'limited' && (
            <p role="note" data-testid="needs-ok-limited" className="rounded-md border border-slate-600 px-3 py-2 text-sm text-slate-200">
              {accountRole ? `As ${whoLabel} you can keep this claim open or escalate it. Clearing it needs a claims manager, investigator or legal reviewer.` : 'In the Demo Preview you can read this claim and its evidence; recording a decision needs a signed-in person.'}
            </p>
          )}
          {!viewOnly && <div className="grid grid-cols-1 gap-2">
            {buttons.map((b) => {
              const allowed = b.clears ? canDecide : canKeepOrEscalate;
              const gated = b.clears && cited.length === 0;
              return (
                <button
                  key={b.action}
                  type="button"
                  disabled={!allowed || gated}
                  onClick={() => void decide(b.action)}
                  className="rounded-md border border-slate-500 bg-slate-800 px-4 py-3 font-semibold text-slate-100 hover:bg-slate-700 disabled:opacity-40"
                >
                  {b.label}
                </button>
              );
            })}
          </div>}
          {!viewOnly && !busy && (() => {
            // A greyed button must say why, in one sentence, next to the button (ruling).
            const left = checked.filter((v) => !v).length;
            const clearsGated = buttons.some((b) => b.clears) && cited.length === 0;
            const need = [signedOut ? 'sign in to record a decision (the Demo Preview never writes)' : '', reason.trim().length < 10 ? 'write at least 10 characters of reasoning (the audit record needs it)' : '', clearsGated && !signedOut && reason.trim().length >= 10 ? 'clearing this claim needs at least one cited piece of evidence from the claim (tick what you relied on above)' : ''].filter(Boolean);
            return need.length ? <p role="note" data-testid="needs-ok-why-disabled" className="text-sm text-slate-400">To record a decision, {need.join(' and ')}.</p>
              : left ? <p role="status" data-testid="needs-ok-steps-left" className="text-sm text-slate-400">{left} of {INSPECTION_STEPS.length} inspection steps unticked — they are recorded with your decision, not a block.</p> : null;
          })()}
          {message && <p role="alert" className="text-sm text-amber-200">{message}</p>}
          {reviewHold && (
            <p role="alert" data-testid="needs-ok-review-hold" className="text-sm text-amber-200">
              This claim has an open review. Close the review or ask the approver to release it.{' '}
              <a href={`/case-workspace?claim=${encodeURIComponent(reviewHold)}`} className="underline">Open the review on the case.</a>
            </p>
          )}
          {receipt && <p role="status" className="text-sm text-emerald-300">{receipt}</p>}
        </div>
      </div>
      {/* Step 4: no decision-history table at the foot of this screen — Audit controls owns history. */}
    </section>
  );
};

function amountCentsOf(e: OpenQueueEntry): number {
  return e.row?.amount_cents ?? e.review.amount_cents;
}

function isSyntheticOf(e: OpenQueueEntry): boolean {
  return e.review.claim_ref.startsWith('SYN-');
}

// DecisionHistory removed in Step 4: Audit controls owns decision history; this screen is the queue and the one open claim.
