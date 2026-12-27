// Percentages — NOT money. This module exists so the money lint ban (no `/ 100`, no
// `* 100` outside src/lib/money.ts) can stay absolute: a ratio expressed as a
// percentage is not a unit conversion, and having its own auditable file keeps that
// distinction explicit. Money figures never come through here; use src/lib/money.ts.

/** A share of a whole, as a percentage number ("78.5" means 78.5%). Zero when the whole is zero. */
export function percentOf(part: number, whole: number): number {
  return whole === 0 ? 0 : (part / whole) * 100;
}

/** percentOf, rounded to a whole number ("79", not "78.5"). */
export function percentOfRounded(part: number, whole: number): number {
  return Math.round(percentOf(part, whole));
}
