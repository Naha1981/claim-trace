// THE money module. One unit — integer cents (Money) — and the only places where a
// money figure ever changes units or gets a display string.
//
// Why this exists: the Claims Queue once showed exactly 100× the Daily Triage exposure
// because two unit conventions coexisted and a cents value reached a rand formatter.
// The fix is architectural, not two corrected lines: every money value is a branded
// `Money` (cents), every conversion lives here, and nothing outside this file (and
// percent.ts, which is percentages, not money) may divide or multiply by 100 — that is
// lint-enforced in eslint.config.mjs. The PDF and XLSX exports use the same functions,
// because those are the numbers an auditor reads.

/** Integer cents, branded so a plain `number` cannot silently reach a money boundary. */
declare const brand: unique symbol;
export type Money = number & { readonly [brand]: 'Money.cents' };

/**
 * Assert a plain number IS integer cents and brand it. No arithmetic happens here —
 * that is the point: the caller states the unit at the boundary, the compiler enforces
 * the statement, and the lint ban keeps any unit conversion out of the call site.
 */
export function cents(n: number): Money {
  return n as Money;
}

/** Rand input (a form field, a CSV column in rands, an engine scenario amount) → cents. */
export function fromRandInput(rands: number): Money {
  return Math.round(rands * 100) as Money;
}

/** Cents → a rand number, for places that need a number (CSV/XLSX cells, sums, comparisons). */
export function toRandNumber(c: Money): number {
  return c / 100;
}

/** Cents → "R 1 137 000" (whole rand, space grouping, the same on every browser). */
export function toRandDisplay(c: Money): string {
  const rounded = Math.round(toRandNumber(c));
  const abs = String(Math.abs(rounded)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0');
  return rounded < 0 ? `-R ${abs}` : `R ${abs}`;
}

/** Cents → "R 118 462.50". Fee, attribution and invoice figures are never rounded to whole rand. */
export function toRandExactDisplay(c: Money): string {
  const v = Math.round(c);
  const neg = v < 0;
  const abs = Math.abs(v);
  const rands = Math.floor(toRandNumber(cents(abs))).toLocaleString('en-ZA');
  const rem = String(abs % 100).padStart(2, '0');
  return `${neg ? '-' : ''}R ${rands}.${rem}`;
}

/** Cents → "R 1,14m" / "R 750k" / whole rand — the compact head-line figure. */
export function toRandCompactDisplay(c: Money): string {
  const rands = toRandNumber(c);
  if (Math.abs(rands) >= 1_000_000) return `R ${(rands / 1_000_000).toFixed(2)}m`;
  if (Math.abs(rands) >= 1_000) return `R ${(rands / 1_000).toFixed(0)}k`;
  return toRandDisplay(c);
}

/** Round a rand-space figure to cent precision ("R 1 234,567" → "R 1 234,57") without a unit change. */
export function roundRand(rands: number): number {
  return Math.round(rands * 100) / 100;
}
