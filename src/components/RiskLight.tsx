import React from 'react';
import { AlertOctagon, AlertTriangle, CheckCircle2 } from 'lucide-react';
import type { Light } from '../lib/engine/trafficLight';
import { CLAIM_LIGHT_WORD, type LightCounts } from '../lib/engine/claimLight';
import { formatZar } from '../utils/format';

// Red / amber / green at a glance. Colour is never the only signal: each light
// also has its own icon and word, so it reads in greyscale and for colour-blind users.

const ICON: Record<Light, React.ComponentType<{ size?: number; 'aria-hidden'?: boolean | 'true' }>> = {
  red: AlertOctagon,
  amber: AlertTriangle,
  green: CheckCircle2,
};

export function RiskLight({ light, size = 'sm', title }: { light: Light; size?: 'sm' | 'lg'; title?: string }) {
  const Icon = ICON[light];
  return (
    <span className={`gl-light gl-${light} gl-${size}`} data-light={light} data-testid="risk-light" title={title}>
      <Icon size={size === 'lg' ? 18 : 13} aria-hidden="true" />
      {CLAIM_LIGHT_WORD[light]}
    </span>
  );
}

/** Three big coloured tiles: how many claims are red, amber and green, and their rands. */
export function LightStrip({ counts, label = 'Open claims at a glance', onPick, active }: { counts: LightCounts; label?: string; onPick?: (l: Light) => void; active?: Light | null }) {
  const lights: Light[] = ['red', 'amber', 'green'];
  return (
    <section className="gl-strip" aria-label={label} data-testid="light-strip">
      {lights.map((l) => {
        const Icon = ICON[l];
        const body = (
          <>
            <span className="gl-strip-k"><Icon size={16} aria-hidden="true" />{CLAIM_LIGHT_WORD[l]}</span>
            <strong className="gl-strip-n" data-testid={`light-count-${l}`}>{counts[l]}</strong>
            <small>{formatZar(counts.value[l])}</small>
          </>
        );
        return onPick ? (
          <button key={l} type="button" className={`gl-strip-tile gl-${l}${active === l ? ' is-on' : ''}`} aria-pressed={active === l} onClick={() => onPick(l)} aria-label={`${CLAIM_LIGHT_WORD[l]}: ${counts[l]} claims, ${formatZar(counts.value[l])}`}>{body}</button>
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
