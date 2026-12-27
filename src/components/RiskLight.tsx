import React from 'react';
import { AlertOctagon, AlertTriangle, CheckCircle2, HelpCircle } from 'lucide-react';
import type { RouteLight } from '../lib/engine/routing/types';
import { ROUTE_DISPLAY } from '../lib/engine/routing/display';
import type { LightCounts } from '../lib/engine/claimLight';
import { cents } from '../lib/money';
import { exposureText } from '../lib/routing/triage';

// The insurer traffic light at a glance. Band money goes through exposureText, the SAME
// cents-aware formatter the Daily Triage tiles use (CT 100x fix: this strip used to pass
// metrics.value_cents straight into formatZar, which takes rands, so the Claims Queue showed
// exactly 100x the Daily Triage exposure for the same light).: GREEN, AMBER, RED, NOT FULLY ASSESSED.
// Colour is never the only signal: each light also has its own icon and words,
// so it reads in greyscale and for colour-blind users. The light comes from the
// server's routing engine; it never decides a claim.

export const LIGHT_ICON: Record<RouteLight, React.ComponentType<{ size?: number; 'aria-hidden'?: boolean | 'true' }>> = {
  red: AlertOctagon,
  amber: AlertTriangle,
  green: CheckCircle2,
  not_assessed: HelpCircle,
};

export function RiskLight({ light, size = 'sm', title, withMessage = true }: { light: RouteLight; size?: 'sm' | 'lg'; title?: string; withMessage?: boolean }) {
  const Icon = LIGHT_ICON[light];
  const d = ROUTE_DISPLAY[light];
  return (
    <span className={`gl-light gl-${light} gl-${size}`} data-light={light} data-testid="risk-light" title={title ?? d.sentence}>
      <Icon size={size === 'lg' ? 18 : 13} aria-hidden="true" />
      {d.label}{withMessage && light !== 'not_assessed' ? <span className="gl-light-msg"> · {d.message}</span> : null}
    </span>
  );
}

/** Light shown while the server's routing answer is still loading or did not load. */
export function PendingLight({ error, notForRole, absent, signInNeeded }: { error?: string; notForRole?: string; absent?: { label: string; title: string } | null; signInNeeded?: string }) {
  // Signed out where routes need sign-in: no chip at all. The page says so once, at the top.
  if (signInNeeded) return null;
  if (notForRole) return <span className="gl-light gl-pending gl-sm" data-testid="risk-light-hidden" title={notForRole}>Not shown for your role</span>;
  // The routing answer arrived but has no row for this claim: say so, never "Loading" forever.
  if (absent) return <span className="gl-light gl-pending gl-sm" data-testid="risk-light-absent" title={absent.title}>{absent.label}</span>;
  return <span className="gl-light gl-pending gl-sm" data-testid="risk-light-pending" title={error || 'Loading the route from the server'}>{error ? 'Route did not load' : 'Loading route'}</span>;
}

const STRIP: RouteLight[] = ['red', 'amber', 'green', 'not_assessed'];

/** Four coloured tiles: how many claims are on each route, and their rands. Real counts only. */
export function LightStrip({ counts, label = 'Open claims at a glance', onPick, active }: { counts: LightCounts; label?: string; onPick?: (l: RouteLight) => void; active?: RouteLight | null }) {
  return (
    <section className="gl-strip rt-strip" aria-label={label} data-testid="light-strip">
      {STRIP.map((l) => {
        const Icon = LIGHT_ICON[l];
        const d = ROUTE_DISPLAY[l];
        const body = (
          <>
            <span className="gl-strip-k"><Icon size={16} aria-hidden="true" />{d.label}</span>
            <strong className="gl-strip-n" data-testid={`light-count-${l}`}>{counts[l]}</strong>
            <small>{d.message} · {exposureText(cents(counts.value[l]))}</small>
          </>
        );
        return onPick ? (
          <button key={l} type="button" className={`gl-strip-tile gl-${l}${active === l ? ' is-on' : ''}`} aria-pressed={active === l} onClick={() => onPick(l)} aria-label={`${d.label}, ${d.message}: ${counts[l]} claims, ${exposureText(cents(counts.value[l]))}`}>{body}</button>
        ) : (
          <div key={l} className={`gl-strip-tile gl-${l}`}>{body}</div>
        );
      })}
    </section>
  );
}

/** A yes/no check shown as a coloured chip: red "found" when it fired, quiet green when clear. */
export function CheckChip({ label, hit }: { label: string; hit: boolean }) {
  return (
    <span className={`gl-check ${hit ? 'is-hit' : 'is-clear'}`} data-hit={hit ? 'yes' : 'no'}>
      {hit ? <AlertTriangle size={13} aria-hidden="true" /> : <CheckCircle2 size={13} aria-hidden="true" />}
      <span>{label}</span>
      <b>{hit ? 'Yes' : 'No'}</b>
    </span>
  );
}
