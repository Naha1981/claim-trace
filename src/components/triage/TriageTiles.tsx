import React from 'react';
import { AlertOctagon, AlertTriangle, CheckCircle2, HelpCircle, ArrowRight } from 'lucide-react';
import type { RouteLight } from '../../lib/engine/routing/types';
import { tilesFrom, TILE_ORDER, claimsHref, exposureText, type TriageTile } from '../../lib/routing/triage';
import { openReviewCount } from '../../lib/routing/openQueue';
import { useClaimRouting, ROUTING_NOT_FOR_ROLE, ROUTING_SIGN_IN } from '../../lib/routing/useClaimRouting';
import { ROUTE_DISPLAY } from '../../lib/engine/routing/display';

// Home's triage screen: one tile per light, each a link to the exact claims
// behind the number. Counts and rand exposure are read from the server's
// overview; nothing here is computed from a rate or typed by hand.
//
// Colour is never the only signal. Every tile carries its own icon and its own
// word, and the not-fully-assessed tile has a different shape as well as a
// different colour, so the four read apart in greyscale.

const ICON: Record<RouteLight, React.ComponentType<{ size?: number; 'aria-hidden'?: boolean | 'true' }>> = {
  red: AlertOctagon,
  amber: AlertTriangle,
  green: CheckCircle2,
  not_assessed: HelpCircle,
};

/** Plain rand, or a plain sentence when the server sent no amounts for this role. */
export function exposureLine(valueCents: number | null): string {
  return valueCents === null ? 'Amount not shown for your role' : exposureText(valueCents);
}

// Traffic-light order (red, amber, green), then the fourth state on its own at the end, so
// "not fully assessed" is never read as part of green or wedged between red and amber.
export const ACTION_ORDER: readonly RouteLight[] = ['red', 'amber', 'green', 'not_assessed'];

/** One word per light in the insurer's own vocabulary, beside the operational title. */
export const TILE_CUE: Record<RouteLight, string> = {
  red: 'Protect',
  amber: 'Investigate',
  green: 'Clean',
  not_assessed: 'Verify',
};

const goLink = (onNavigate: (route: string) => void) => (e: React.MouseEvent<HTMLAnchorElement>, href: string) => {
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
  e.preventDefault();
  onNavigate(href);
};

export interface GridProps {
  tiles: TriageTile[];
  total: number;
  /** Step 5: the ONE waiting count (open reviews) — the same figure the sidebar badge shows. */
  waiting?: number;
  onNavigate: (route: string) => void;
}

/** The four tiles themselves. Pure: every figure is a prop, so a test can render it. */
export function TriageTileGrid({ tiles, total, waiting, onNavigate }: GridProps) {
  const go = goLink(onNavigate);
  const actionCopy: Record<RouteLight, { title: string; detail: string }> = {
    red: { title: 'Urgent pre-payout review', detail: 'A person should review the evidence before payout.' },
    amber: { title: 'Post-pay leads', detail: 'A person reviews these reasons after payment, under the insurer’s process.' },
    green: { title: 'Normal claims process', detail: 'No configured signal is reported. The insurer’s normal checks and decision still apply.' },
    not_assessed: { title: 'Verification needed', detail: 'A required check did not complete. This is not a green result.' },
  };
  return (
    <section className="tri" aria-label="Daily triage" data-testid="triage-tiles">
      <header className="tri-head">
        <div>
          <h2 className="tri-h">Daily Triage</h2>
          <p className="tri-sub">{waiting !== undefined ? `${waiting} waiting for a person · ${total} routed claim${total === 1 ? '' : 's'}` : `${total} open claim${total === 1 ? '' : 's'}`} · Start with the work that needs attention. Routes are recommendations; an authorised person decides.</p>
        </div>
      </header>
      <div className="tri-grid">
        {ACTION_ORDER.map((light) => {
          const t = tiles.find((x) => x.light === light);
          if (!t) return null;
          const Icon = ICON[light];
          const copy = actionCopy[light];
          return (
            <a
              key={light}
              className={`tri-tile tri-${light}`}
              href={t.href}
              onClick={(e) => go(e, t.href)}
              data-testid={`triage-tile-${light}`}
              data-count={t.count}
              aria-label={`${copy.title} · ${ROUTE_DISPLAY[light].label} (${TILE_CUE[light]}): ${t.count} claims, ${exposureLine(t.valueCents)}. Open these claims.`}
            >
              <span className="tri-k"><Icon size={18} aria-hidden="true" /><strong>{copy.title}</strong></span>
              <span className="tri-state">{ROUTE_DISPLAY[light].label} · {TILE_CUE[light]}</span>
              <strong className="tri-n" data-testid={`triage-count-${light}`}>{t.count}</strong>
              <span className="tri-money" data-testid={`triage-value-${light}`}>{exposureLine(t.valueCents)}</span>
              <span className="tri-msg">{copy.detail}</span>
              <span className="tri-go">Open these claims <ArrowRight size={14} aria-hidden="true" /></span>
            </a>
          );
        })}
      </div>
      <p className="tri-foot">
        <a className="tri-link" href={claimsHref(null)} onClick={(e) => go(e, claimsHref(null))}>Open the whole claims queue <ArrowRight size={14} aria-hidden="true" /></a>
      </p>
    </section>
  );
}

interface Props {
  onNavigate: (route: string) => void;
}

export function TriageTiles({ onNavigate }: Props) {
  const routing = useClaimRouting();
  // Signed out on a sample host the server sends only the four totals (sampleTotals); signed in, the full overview.
  const overview = routing.data ?? routing.sampleTotals;
  const tiles = React.useMemo(() => tilesFrom(overview), [overview]);

  // Signed out on a sample host the server sends the four totals; show them, not the sign-in line.
  const sampleTotals = Boolean(routing.sampleTotals && tiles);
  if (routing.signInNeeded && !sampleTotals) {
    return (
      <section className="tri" aria-label="Claims by light" data-testid="triage-sign-in">
        <p className="tri-note" role="status">{ROUTING_SIGN_IN}{' '}
          <a className="tri-link" href="/login" onClick={(e) => goLink(onNavigate)(e, '/login')}>Sign in <ArrowRight size={14} aria-hidden="true" /></a>
        </p>
      </section>
    );
  }
  if (routing.notForRole) {
    return (
      <section className="tri" aria-label="Claims by light" data-testid="triage-not-for-role">
        <p className="tri-note" role="status">{ROUTING_NOT_FOR_ROLE}</p>
      </section>
    );
  }
  if (routing.error) {
    return (
      <section className="tri" aria-label="Claims by light" data-testid="triage-error">
        <p className="tri-note tri-bad" role="alert">{routing.error}</p>
      </section>
    );
  }
  if (!tiles) {
    return (
      <section className="tri" aria-label="Claims by light" data-testid="triage-loading">
        <p className="tri-note" role="status">Loading the claims behind each light…</p>
      </section>
    );
  }

  const total = overview?.metrics.total ?? 0;
  if (total === 0) {
    return (
      <section className="tri" aria-label="Claims by light" data-testid="triage-empty">
        <h2 className="tri-h">Nothing has been assessed yet</h2>
        <p className="tri-note">Only your own organisation's claims appear here. Import a claims file and each claim gets a light, a reason and a report as soon as it lands.</p>
        <a className="tri-link" href="/intake" onClick={(e) => goLink(onNavigate)(e, '/intake')}>Import a claims file <ArrowRight size={14} aria-hidden="true" /></a>
      </section>
    );
  }
  // Totals-only previews carry no reviews: there the header keeps the routed total alone.
  return <TriageTileGrid tiles={tiles} total={total} waiting={overview?.reviews ? openReviewCount(overview) : undefined} onNavigate={onNavigate} />;
}
