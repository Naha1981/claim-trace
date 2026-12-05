// Pure, caller-scoped replay protection. Not a canonical transaction resolver,
// database uniqueness constraint, authority check or persistent idempotency store.
export type IdentityRejection<T> = { record: T; reason: 'missing_identity' | 'duplicate_identity' | 'conflicting_identity' };

/** Stable property ordering; array order remains material. Only JSON-shaped data is supported. */
export function stableLedgerValue(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(stableLedgerValue).join(',') + ']';
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().filter(k => (value as Record<string, unknown>)[k] !== undefined)
      .map(k => JSON.stringify(k) + ':' + stableLedgerValue((value as Record<string, unknown>)[k])).join(',') + '}';
  }
  // Preserve invalid numeric distinctions so NaN/Infinity cannot look like a valid null snapshot.
  if (typeof value === 'number' && !Number.isFinite(value)) return `invalid-number:${String(value)}`;
  return JSON.stringify(value) ?? 'undefined';
}

export function ledgerIdentity(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 256 && !/[\u0000-\u001f\u007f]/.test(value)
    ? value.trim() : null;
}

/** Explicit source namespace plus source transaction ID; never synthesised from proof prose. */
export function ledgerTransactionIdentity(value: unknown): string | null {
  const identity = ledgerIdentity(value);
  if (identity === null) return null;
  const colon = identity.indexOf(':');
  return colon > 0 && !/\s/.test(identity.slice(0, colon)) && identity.slice(colon + 1).trim().length > 0 ? identity : null;
}

/**
 * Conflicting versions of one identity are ALL held out: never first/last-writer wins.
 * Identical versions count once; the representative is selected deterministically.
 * Inputs are never mutated or erased; callers expose rejected records for review.
 */
export function uniqueLedgerRecords<T>(records: readonly T[], keyOf: (r: T) => string | null, signatureOf: (r: T) => string): { accepted: T[]; rejected: IdentityRejection<T>[] } {
  const groups = new Map<string, T[]>();
  const accepted: T[] = [];
  const rejected: IdentityRejection<T>[] = [];
  for (const record of records) {
    const key = keyOf(record);
    if (key === null) { rejected.push({ record, reason: 'missing_identity' }); continue; }
    const group = groups.get(key) ?? []; group.push(record); groups.set(key, group);
  }
  for (const key of [...groups.keys()].sort()) {
    const group = groups.get(key)!;
    if (new Set(group.map(signatureOf)).size !== 1) {
      for (const record of group) rejected.push({ record, reason: 'conflicting_identity' });
    } else {
      const sorted = [...group].sort((a, b) => stableLedgerValue(a).localeCompare(stableLedgerValue(b)));
      accepted.push(sorted[0]);
      for (const record of sorted.slice(1)) rejected.push({ record, reason: 'duplicate_identity' });
    }
  }
  return { accepted, rejected };
}
