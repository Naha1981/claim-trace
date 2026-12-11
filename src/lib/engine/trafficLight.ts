import type { RiskTier } from './riskTiering';

// The front page of every report: red, amber, green. Colour sets the order a
// person works in; it never decides a claim and never blocks a payment.
//   Red    the file contradicts itself, money was overpaid, or one value links
//          a ring of claims. A person looks before payment (or recovery).
//   Amber  something to check; it may well have an innocent explanation.
//   Green  no check found anything. Normal process.

export type Light = 'red' | 'amber' | 'green';

export const LIGHT_LABEL: Record<Light, string> = {
  red: 'Red: definite anomaly',
  amber: 'Amber: investigate',
  green: 'Green: nothing found',
};

export const LIGHT_MEANING: Record<Light, string> = {
  red: 'The data cannot all be right, money was overpaid, or one value links several unrelated claims. A person checks before payment.',
  amber: 'Something to check. Many of these have an innocent explanation.',
  green: 'No check found anything. Pay within the normal process.',
};

export function lightForTier(tier: RiskTier | null | undefined): Light {
  if (!tier) return 'green';
  return tier === 'High' ? 'red' : 'amber';
}

export type LightTotals = Record<Light, { claims: number; value_zar: number }>;

export function emptyLightTotals(): LightTotals {
  return { red: { claims: 0, value_zar: 0 }, amber: { claims: 0, value_zar: 0 }, green: { claims: 0, value_zar: 0 } };
}
