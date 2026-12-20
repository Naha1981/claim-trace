import React from 'react';
import { ShieldCheck, PiggyBank, SearchCheck, HandCoins, CircleCheck } from 'lucide-react';

// One meaning, one colour, one icon, one label. Used everywhere money states appear.
export type MoneyStateId = 'protected' | 'saved' | 'found' | 'recovered' | 'cleared';

export const MONEY_STATES: Record<MoneyStateId, { label: string; Icon: React.ComponentType<{ size?: number; 'aria-hidden'?: boolean | 'true' }> }> = {
  protected: { label: 'Protected', Icon: ShieldCheck },
  saved: { label: 'Saved', Icon: PiggyBank },
  found: { label: 'Found', Icon: SearchCheck },
  recovered: { label: 'Recovered', Icon: HandCoins },
  cleared: { label: 'Cleared', Icon: CircleCheck },
};

/**
 * One plain meaning per money word, shared by Daily Triage, the Overview and the
 * savings ledger so the same word never means two things. These describe the
 * ledger figures as the engine counts them (src/lib/engine/ledger.ts); they do
 * not change what is counted.
 */
export const MONEY_MEANING = {
  protected: 'Stopped before payout',
  saved: 'Futile legal spend avoided',
  recovered: 'Paid out, then got back',
  found: 'Found in a look-back of closed, already-paid claims',
  atRisk: 'Open red and amber claims, not yet decided',
} as const;

export function MoneyBadge({ state }: { state: MoneyStateId }) {
  const { label, Icon } = MONEY_STATES[state];
  return <span className={`ct-money-badge is-${state}`}><Icon size={14} aria-hidden="true" />{label}</span>;
}

export function MoneyTile({ state, value, note, testId }: { state: MoneyStateId; value: string; note: string; testId?: string }) {
  const { label, Icon } = MONEY_STATES[state];
  return (
    <article className={`ct-money-tile is-${state}`}>
      <span className="ct-money-label"><Icon size={16} aria-hidden="true" />{label}</span>
      <strong className="ct-money" data-testid={testId}>{value}</strong>
      <small>{note}</small>
    </article>
  );
}
