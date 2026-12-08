// Synthetic policy book and simulated verification provider for the
// verification-cost sample. Everything here is FICTIONAL and seeded, so the
// same seed always gives the same book, the same IDs and the same results.
// The book is generated on demand; plain ID numbers are never stored.

import { saIdChecksumValid } from './docForensics';
import type { FieldId, WorkflowId } from './verificationCosts';

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A checksum-valid, fictional South African ID number. */
export function syntheticSaId(rand: () => number): string {
  const yy = String(40 + Math.floor(rand() * 60)).padStart(2, '0');
  const mm = String(1 + Math.floor(rand() * 12)).padStart(2, '0');
  const dd = String(1 + Math.floor(rand() * 28)).padStart(2, '0');
  const seq = String(Math.floor(rand() * 10000)).padStart(4, '0');
  const body = `${yy}${mm}${dd}${seq}08`;
  for (let d = 0; d <= 9; d++) if (saIdChecksumValid(body + d)) return body + d;
  return body + '0';
}

export type Product = 'funeral' | 'life' | 'credit_life';
export interface BookPolicy {
  policy_ref: string;
  product: Product;
  in_force: boolean;
  premium_collecting: boolean;
  has_open_claim: boolean;
  id_number: string;
}

export const BOOK_SEED = 20261208;
export const BOOK_SIZE = 12000;

/** Policy i of the fictional book. Roughly 60% funeral, 30% life, 10% credit life; 92% in force. */
export function bookPolicy(i: number, seed = BOOK_SEED): BookPolicy {
  const rand = mulberry32(seed + i * 7919);
  const p = rand();
  const product: Product = p < 0.6 ? 'funeral' : p < 0.9 ? 'life' : 'credit_life';
  const in_force = rand() < 0.92;
  const id = syntheticSaId(rand);
  // About 1 in 400 rows carries a mistyped ID, which the checksum stops before anyone pays for it.
  const id_number = rand() < 0.0025 ? id.slice(0, 12) + String((Number(id[12]) + 1) % 10) : id;
  return { policy_ref: `SYN-POL-${String(i + 1).padStart(6, '0')}`, product, in_force, premium_collecting: in_force && rand() < 0.97, has_open_claim: rand() < 0.01, id_number };
}

/** Eligible policies for a sweep, funeral portfolios first, then life, then credit life. */
export function sweepCandidates(opts: { portfolio: 'funeral' | 'all'; limit: number; seed?: number; size?: number }): BookPolicy[] {
  const size = Math.min(opts.size ?? BOOK_SIZE, BOOK_SIZE);
  const order: Record<Product, number> = { funeral: 0, life: 1, credit_life: 2 };
  const out: BookPolicy[] = [];
  for (let i = 0; i < size; i++) {
    const pol = bookPolicy(i, opts.seed);
    if (!pol.in_force) continue;
    if (opts.portfolio === 'funeral' && pol.product !== 'funeral') continue;
    out.push(pol);
  }
  out.sort((a, b) => order[a.product] - order[b.product] || a.policy_ref.localeCompare(b.policy_ref));
  return out.slice(0, Math.max(0, opts.limit));
}

export interface ProviderResult { death_status: 'alive' | 'deceased'; date_of_death?: string }

/** Deterministic stand-in for a provider answer, keyed on the hashed ID (never the ID). */
export function simulatedResult(hashedId: string, workflow: WorkflowId, fields: FieldId[]): ProviderResult {
  const n = parseInt(hashedId.slice(0, 8), 16) / 0xffffffff;
  // Death claims are mostly confirmed; about 1 in 10 comes back "alive" (a lead to review, never proof).
  const deceased = workflow === 'claim_check' ? n > 0.1 : workflow === 'onboarding' ? n < 0.005 : n < 0.015;
  const out: ProviderResult = { death_status: deceased ? 'deceased' : 'alive' };
  if (deceased && fields.includes('date_of_death')) {
    const day = 1 + Math.floor(n * 1000) % 28; const month = 1 + Math.floor(n * 100000) % 11;
    out.date_of_death = `2026-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }
  return out;
}

/** Where a sweep hit goes. These are leads for a person to confirm, never decisions. */
export function routeSweepHit(pol: BookPolicy): { queue: 'premium_after_death' | 'claims_review' | 'beneficiary_tracing'; note: string } {
  if (pol.has_open_claim) return { queue: 'claims_review', note: 'An open claim exists; check it against the recorded death.' };
  if (pol.premium_collecting) return { queue: 'premium_after_death', note: 'Premiums are still being collected after a recorded death. Unverified leakage hypothesis; test in the pilot.' };
  return { queue: 'beneficiary_tracing', note: 'No claim lodged. Trace the beneficiary for an unclaimed benefit.' };
}
