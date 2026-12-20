import React from 'react';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import type { ClaimPreviewRecord } from '../../lib/engine/types';
import type { RouteLight } from '../../lib/engine/routing/types';
import { ROUTE_DISPLAY } from '../../lib/engine/routing/display';
import { formatZar } from '../../utils/format';
import { useClaimRouting } from '../../lib/routing/useClaimRouting';
import { RiskLight } from '../RiskLight';
import { SampleTag, isSampleClaim } from '../claims/SampleBookCard';

// What one light opens: only the claims behind that number, and one way back.
// Nothing else sits above the list - no tiles, no counters, no sample strip -
// because a person who tapped RED wants the red claims, not the dashboard again.

interface Props {
  light: RouteLight;
  /** The claims the server puts on this light, already narrowed by its own answer. */
  rows: ClaimPreviewRecord[];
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
        {rows.length} claim{rows.length === 1 ? '' : 's'} · {formatZar(total)} · {d.message}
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
            const why = rowReason(light, route?.line);
            const href = `/claim-report?claim=${encodeURIComponent(c.claim_id)}`;
            return (
              <li key={c.claim_id}>
                <a className="tri-drill-row" href={href} onClick={(e) => go(e, href)} data-testid={`light-claim-${c.claim_id}`}>
                  <span className="tri-drill-main">
                    <strong>{c.claim_id}</strong>
                    <small>{why}</small>
                    {isSampleClaim(c) && <SampleTag />}
                  </span>
                  <span className="tri-drill-amount">{formatZar(c.claim_amount)}</span>
                  <span className="tri-drill-go">Evidence report <ArrowRight size={14} aria-hidden="true" /></span>
                </a>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
