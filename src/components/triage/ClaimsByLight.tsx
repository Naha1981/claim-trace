import React from 'react';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import type { ClaimPreviewRecord } from '../../lib/engine/types';
import type { RouteLight } from '../../lib/engine/routing/types';
import { ROUTE_DISPLAY } from '../../lib/engine/routing/display';
import { formatDate, formatZar } from '../../utils/format';
import { useClaimRouting } from '../../lib/routing/useClaimRouting';
import { ownerShortLabel } from '../../lib/routing/triage';
import { RiskLight } from '../RiskLight';
import { SampleTag, isSampleClaim } from '../claims/SampleBookCard';
import { fromRandInput } from '../../lib/money';

// What one light opens: only the claims behind that number, and one way back.
// Nothing else sits above the list - no tiles, no counters, no sample strip -
// because a person who tapped RED wants the red claims, not the dashboard again.

/** What one row on a light's list needs: the claim book's row, or the server's own reference, policy and amount. */
export type LightRow = Pick<ClaimPreviewRecord, 'claim_id' | 'policy_ref' | 'claim_amount'> & { sample_book?: boolean };

/**
 * Every claim the server put on a light, in the server's order: the claim book's own row where this
 * screen has one, otherwise the server's reference, policy and amount. Never drops a server row.
 */
export function rowsOnLight(claims: readonly ClaimPreviewRecord[], server: readonly { claim_ref: string; policy_ref: string; amount_cents: number }[]): LightRow[] {
  const byId = new Map(claims.map((c) => [c.claim_id, c]));
  return server.map((r) => byId.get(r.claim_ref) ?? { claim_id: r.claim_ref, policy_ref: r.policy_ref, claim_amount: Math.round(r.amount_cents / 100) });
}

interface Props {
  light: RouteLight;
  /** The claims the server puts on this light, already narrowed by its own answer. */
  rows: LightRow[];
  loading: boolean;
  error: string;
  onNavigate: (route: string) => void;
}

/**
 * The one line under a claim's reference. The light's own sentence is already on
 * the pill above, so it is dropped here; what stays is the reason the server gave
 * and, when a check could not be verified, that short clause with it.
 */
export function rowReason(light: RouteLight, line: string | undefined): string {
  const d = ROUTE_DISPLAY[light];
  let text = (line || '').trim();
  const prefix = `${d.message}:`;
  if (text.toLowerCase().startsWith(prefix.toLowerCase())) text = text.slice(prefix.length).trim();
  const sentences = text.split(/(?<=\.)\s+/).filter(Boolean);
  const kept = sentences.filter((x) => x.replace(/\.$/, '').toLowerCase() !== d.message.toLowerCase());
  const first = kept[0] ?? d.message;
  const notVerified = kept.slice(1).find((x) => /^not verified here/i.test(x));
  const out = notVerified ? `${first} ${notVerified}` : first;
  return out.length > 160 ? `${out.slice(0, 159).trimEnd()}…` : out;
}

export function ClaimsByLight({ light, rows, loading, error, onNavigate }: Props) {
  const routing = useClaimRouting();
  const d = ROUTE_DISPLAY[light];
  const total = rows.reduce((t, c) => t + (c.claim_amount || 0), 0);
  const go = (e: React.MouseEvent<HTMLAnchorElement>, route: string) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    onNavigate(route);
  };
  return (
    <div className="tri-drill" data-testid="light-drill" data-light={light}>
      <a className="tri-back" href="/" onClick={(e) => go(e, '/')} data-testid="light-drill-back">
        <ArrowLeft size={15} aria-hidden="true" />All four lights
      </a>
      <h1 className="tri-drill-h">
        <RiskLight light={light} size="lg" />
      </h1>
      <p className="tri-drill-sub" data-testid="light-drill-count">
        {rows.length} claim{rows.length === 1 ? '' : 's'} · {formatZar(fromRandInput(total))} · {d.message}
      </p>

      {loading && <p className="tri-note" role="status">Loading the {d.label} claims…</p>}
      {!loading && error && <p className="tri-note tri-bad" role="alert">{error}</p>}
      {!loading && !error && rows.length === 0 && (
        <p className="tri-note" data-testid="light-drill-empty">No claim sits on this light.</p>
      )}
      {!loading && !error && rows.length > 0 && (
        <ul className="tri-drill-list" data-testid="light-drill-list">
          {rows.map((c) => {
            const route = routing.byClaim.get(c.claim_id);
            const review = route?.review_id ? routing.data?.reviews.find((item) => item.review_id === route.review_id) : undefined;
            const why = rowReason(light, route?.line);
            const signalCount = (route?.counted_hard.length ?? 0) + (route?.counted_soft.length ?? 0);
            const signalText = !route
              ? 'Route details unavailable'
              : signalCount > 0
                ? `${signalCount} configured risk signal${signalCount === 1 ? '' : 's'}`
                : light === 'green' && route.completeness === 'complete'
                  ? 'No configured risk signal reported'
                  : 'Review the route explanation';
            const verificationText = !route
              ? 'Verification status unavailable'
              : route.completeness === 'not_fully_assessed'
                ? 'Verification incomplete'
                : 'Assessment complete';
            const workflowText = route?.review_kind === 'red_pre_payout'
              ? 'Pre-payout review'
              : route?.review_kind === 'amber_post_payment'
                ? 'Post-payment lead'
                : light === 'green'
                  ? 'Normal process'
                  : light === 'not_assessed'
                    ? 'Verification needed'
                    : 'Review route';

            const href = `/claim-report?claim=${encodeURIComponent(c.claim_id)}`;
            return (
              <li key={c.claim_id}>
                <a className="tri-drill-row tri-queue-row" href={href} onClick={(e) => go(e, href)} data-testid={`light-claim-${c.claim_id}`}>
                  <span className="tri-drill-main">
                    <strong>{c.claim_id}</strong>
                    <small className="tri-queue-policy">{c.policy_ref} · {workflowText}</small>
                    <small className="tri-queue-reason">{why}</small>
                    <span className="tri-queue-badges">
                      <span className={`tri-queue-risk${signalCount > 0 ? ' is-risk' : ''}`}>{signalText}</span>
                      <span className={`tri-queue-check${route?.completeness === 'not_fully_assessed' ? ' is-gap' : ''}`}>{verificationText}</span>
                      {isSampleClaim(c) && <SampleTag />}
                    </span>
                  </span>
                  <span className="tri-queue-amount"><small>Claim value</small><strong>{formatZar(fromRandInput(c.claim_amount))}</strong></span>
                  <span className="tri-queue-sla">
                    <small>SLA / deadline</small>
                    <strong>{review ? formatDate(review.deadline_at) : 'No active review deadline'}</strong>
                    <small>{review ? `Owner: ${ownerShortLabel(review.kind)}` : 'No owner assigned'}</small>
                  </span>
                  <span className="tri-drill-go">Open evidence report <ArrowRight size={14} aria-hidden="true" /></span>
                </a>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
