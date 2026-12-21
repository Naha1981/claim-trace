import React from 'react';
import { CircleCheck, CircleMinus, TriangleAlert, PlugZap, CircleSlash, Ban } from 'lucide-react';
import { HONEST_LABEL, type HonestState } from './model';
import type { RouteLight } from '../../lib/engine/routing/types';

// One honest-status mark for every v2 screen: a different shape for every state plus the word,
// so colour is never the only signal.

/** The dashed circle with a question mark used for "not assessed" and "missing". */
export function DashedQuestion({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <circle cx="12" cy="12" r="10" strokeDasharray="3.2 2.6" />
      <path d="M9.3 9.2a2.8 2.8 0 0 1 5.4 1c0 1.9-2.7 2.4-2.7 4" />
      <circle cx="12" cy="17.6" r="0.6" fill="currentColor" />
    </svg>
  );
}

export function StateIcon({ state, size = 18 }: { state: HonestState; size?: number }) {
  switch (state) {
    case 'pass': return <CircleCheck size={size} aria-hidden="true" />;
    case 'mismatch': return <CircleMinus size={size} aria-hidden="true" />;
    case 'review': return <TriangleAlert size={size} aria-hidden="true" />;
    case 'missing': return <DashedQuestion size={size} />;
    case 'not_checked': return <DashedQuestion size={size} />;
    case 'unavailable': return <Ban size={size} aria-hidden="true" />;
    case 'not_connected': return <PlugZap size={size} aria-hidden="true" />;
    default: return <CircleSlash size={size} aria-hidden="true" />;
  }
}

/** Icon plus word. `compact` hides the word visually but keeps it for screen readers and the tooltip. */
export function HonestStatus({ state, compact = false, size }: { state: HonestState; compact?: boolean; size?: number }) {
  return (
    <span className={`v2-status is-${state}${compact ? ' is-compact' : ''}`} data-state={state} title={HONEST_LABEL[state]}>
      <StateIcon state={state} size={size} />
      <span className={compact ? 'sr-only' : 'v2-status-word'}>{HONEST_LABEL[state]}</span>
    </span>
  );
}

export function RouteIcon({ light, size = 22 }: { light: RouteLight; size?: number }) {
  if (light === 'red') return <CircleMinus size={size} aria-hidden="true" />;
  if (light === 'amber') return <TriangleAlert size={size} aria-hidden="true" />;
  if (light === 'green') return <CircleCheck size={size} aria-hidden="true" />;
  return <DashedQuestion size={size} />;
}

const BADGE_WORD: Record<RouteLight, string> = { red: 'RED', amber: 'AMBER', green: 'GREEN', not_assessed: 'NOT ASSESSED' };
export function RouteBadge({ light }: { light: RouteLight }) {
  return <span className={`v2-route-badge is-${light}`} data-light={light}><RouteIcon light={light} size={15} />{BADGE_WORD[light]}</span>;
}
