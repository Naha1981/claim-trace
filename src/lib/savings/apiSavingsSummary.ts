// Phase 2 F-20: the Savings ledger screen read only the workspace ledger, so a saving that
// Finance confirmed through the claims API (/api/v1/savings-ledger) showed as R0 there.
// This sums the API ledger so the screen can show it, labelled as its own source.
export interface ApiSavingsItem { status: 'proposed' | 'confirmed' | 'reversed'; kind: 'saving' | 'protected'; gross_cents: number; credited_cents: number; fee_cents: number }
export interface ApiSavingsSummary { confirmed_cents: number; confirmed_count: number; awaiting_cents: number; awaiting_count: number; reversed_count: number; fee_cents: number }

const cents = (v: unknown) => (Number.isInteger(v) ? (v as number) : 0);

export function summariseApiSavings(items: readonly ApiSavingsItem[]): ApiSavingsSummary {
  const out: ApiSavingsSummary = { confirmed_cents: 0, confirmed_count: 0, awaiting_cents: 0, awaiting_count: 0, reversed_count: 0, fee_cents: 0 };
  for (const e of items) {
    if (e.status === 'confirmed') { out.confirmed_cents += cents(e.credited_cents); out.confirmed_count++; out.fee_cents += cents(e.fee_cents); }
    else if (e.status === 'proposed') { out.awaiting_cents += cents(e.credited_cents); out.awaiting_count++; }
    else if (e.status === 'reversed') out.reversed_count++;
  }
  return out;
}

/** Exact rands from integer cents, e.g. 123456 -> "R 1 234.56" (en-ZA grouping). */
export function randsFromCents(c: number): string {
  const neg = c < 0; const abs = Math.abs(c);
  return `${neg ? '-' : ''}R ${Math.floor(abs / 100).toLocaleString('en-ZA')}.${String(abs % 100).padStart(2, '0')}`;
}
