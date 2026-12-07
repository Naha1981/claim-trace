/** Exact cents at the existing numeric-ZAR ledger boundary. No coercion,
 * fractional-cent rounding or epsilon. A computed floating artifact is held,
 * not assumed to be the user's intended decimal. Not a source/bank validator. */
const MAX_CENTS = BigInt(Number.MAX_SAFE_INTEGER);
export function ledgerCents(value: unknown): bigint | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return null;
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(String(value));
  if (!match) return null;
  const cents = BigInt(match[1]) * 100n + BigInt((match[2] ?? '').padEnd(2, '0'));
  return cents > 0n && cents <= MAX_CENTS ? cents : null;
}

/** Existing public payloads use numbers in rand. Refuse a figure unless its
 * canonical decimal roundtrips to the exact computed cents. Zero is allowed
 * only on derived totals, not on input events or claim ceilings. */
export function ledgerZar(cents: bigint): number {
  if (cents < 0n || cents > MAX_CENTS) throw new RangeError('Ledger cent total exceeds the supported exact range.');
  if (cents === 0n) return 0;
  const value = Number(cents) / 100;
  if (ledgerCents(value) !== cents) throw new RangeError('Ledger cent total cannot be represented with exact public numeric precision.');
  return value;
}
