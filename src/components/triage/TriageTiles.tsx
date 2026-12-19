import React from 'react';
import { AlertOctagon, AlertTriangle, CheckCircle2, HelpCircle, ArrowRight } from 'lucide-react';
import type { RouteLight } from '../../lib/engine/routing/types';
import { tilesFrom, TILE_ORDER, claimsHref, exposureText, type TriageTile } from '../../lib/routing/triage';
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

const goLink = (onNavigate: (route: string) => void) => (e: React.MouseEvent<HTMLAnchorElement>, href: string) => {
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
  e.preventDefault();
  onNavigate(href);
};

export interface GridProps {
  tiles: TriageTile[];
  total: number;
  onNavigate: (route: string) => void;
}

/** The four tiles themselves. Pure: every figure is a prop, so a test can render it. */
export function TriageTileGrid({ tiles, total, onNavigate }: GridProps) {
  const go = goLink(onNavigate);
  const big = TILE_ORDER.filter((l) => l !== 'not_assessed');
  const thin = tiles.find((t) => t.light === 'not_assessed')!;
  return (
    <section className="tri" aria-label="Claims by light" data-testid="triage-tiles">
      <header className="tri-head">
        <h2 className="tri-h">Open claims by light</h2>
        <p className="tri-sub">{total} open claim{total === 1 ? '' : 's'}. Tap a tile to open the exact claims behind it. ClaimTrace recommends a route; a person decides.</p>
      </header>
      <div className="tri-grid">
        {big.map((light) => {
          const t = tiles.find((x) => x.light === light)!;
          const Icon = ICON[light];
          return (
            <a
              key={light}
              className={`tri-tile tri-${light}`}
              href={t.href}
              onClick={(e) => go(e, t.href)}
              data-testid={`triage-tile-${light}`}
              data-count={t.count}
              aria-label={`${ROUTE_DISPLAY[light].label}, ${ROUTE_DISPLAY[light].message}: ${t.count} claims, ${exposureLine(t.valueCents)}. Open these claims.`}
            >
              <span className="tri-k"><Icon size={18} aria-hidden="true" />{ROUTE_DISPLAY[light].label}</span>
              <strong className="tri-n" data-testid={`triage-count-${light}`}>{t.count}</strong>
              <span className="tri-money" data-testid={`triage-value-${light}`}>{exposureLine(t.valueCents)}</span>
              <span className="tri-msg">{ROUTE_DISPLAY[light].message}</span>
              <span className="tri-go">Open these claims <ArrowRight size={14} aria-hidden="true" /></span>
            </a>
          );
        })}
      </div>
      <a
        className="tri-thin"
        href={thin.href}
        onClick={(e) => go(e, thin.href)}
        data-testid="triage-tile-not_assessed"
        data-count={thin.count}
        aria-label={`${ROUTE_DISPLAY.not_assessed.label}, ${ROUTE_DISPLAY.not_assessed.message}: ${thin.count} claims, ${exposureLine(thin.valueCents)}. Open these claims.`}
      >
        <span className="tri-thin-k"><HelpCircle size={16} aria-hidden="true" />{ROUTE_DISPLAY.not_assessed.label}</span>
        <b data-testid="triage-count-not_assessed">{thin.count}</b>
        <span className="tri-thin-money" data-testid="triage-value-not_assessed">{exposureLine(thin.valueCents)}</span>
        <span className="tri-thin-msg">A required check could not run. Not green, and not red.</span>
        <span className="tri-go">Open <ArrowRight size={14} aria-hidden="true" /></span>
      </a>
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
  const tiles = React.useMemo(() => tilesFrom(routing.data), [routing.data]);

  if (routing.signInNeeded) {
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

  const total = routing.data?.metrics.total ?? 0;
  if (total === 0) {
    return (
      <section className="tri" aria-label="Claims by light" data-testid="triage-empty">
        <h2 className="tri-h">Nothing has been assessed yet</h2>
        <p className="tri-note">Only your own organisation's claims appear here. Import a claims file and each claim gets a light, a reason and a report as soon as it lands.</p>
        <a className="tri-link" href="/intake" onClick={(e) => goLink(onNavigate)(e, '/intake')}>Import a claims file <ArrowRight size={14} aria-hidden="true" /></a>
      </section>
    );
  }
  return <TriageTileGrid tiles={tiles} total={total} onNavigate={onNavigate} />;
}
