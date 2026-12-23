// Six-month retrospective audit on a fictional paid-claims file, in chunks of 5,000 rows.
import { analyseRows } from './leakageEngine';
import { buildSixMonthReview, type SuspiciousClaim } from './sixMonthReview';
import { syntheticSixMonthRows } from './syntheticSixMonth';

export const CHUNK = 5000;
export interface ChunkStat { n: number; rows: number; flagged: number; ms: number }
export interface Candidate { claim_ref: string; cls: 'A' | 'B' | 'C'; amount_zar: number | null; tier: string; rules: string[]; why: string }
export interface RetroResult {
  rows: number; chunks: ChunkStat[]; candidates: Candidate[];
  exposure: { A: number; B: number; C: number }; counts: { A: number; B: number; C: number };
  planted: number; plantedFound: number; recall: number; tier1: number; tier1PlantedOrFlagged: number;
  duplicateRows: number; overpaymentSurplus: number; ppr: { open: number; late: number } | null;
  protectedZar: 0; savedZar: 0; foundZar: 0; recoveredZar: 0;
}
// Class A: pending claim, payment can still be stopped. Class B: paid, found after payment (repeat or shared evidence). Class C: lead only, no value counted.
export function classify(s: SuspiciousClaim): Candidate {
  const dup = s.rules.some(r => /duplicate|same|repeat/i.test(r));
  const cls: 'A' | 'B' | 'C' = s.status === 'pending' && s.risk_tier !== 'Low' ? 'A' : s.status === 'paid' && dup ? 'B' : 'C';
  const why = cls === 'A' ? 'Not yet paid, a person can hold payment while they verify.' : cls === 'B' ? 'Already paid and repeated evidence found, a person verifies before any recovery.' : 'Lead only. Nothing counted until a person verifies it.';
  return { claim_ref: s.claim_ref, cls, amount_zar: s.amount_zar, tier: s.risk_tier, rules: s.rules, why };
}
export function runRetro(baseClaims = 12000, onChunk?: (c: ChunkStat) => void): RetroResult {
  const gen = syntheticSixMonthRows(20261130, baseClaims); const truth = gen.truth;
  // Deterministic shuffle so planted cases spread across the chunks, as a real file would.
  const rows = [...gen.rows]; let seed = 20261130;
  for (let i = rows.length - 1; i > 0; i--) { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; const j = seed % (i + 1); [rows[i], rows[j]] = [rows[j], rows[i]]; }
  const chunks: ChunkStat[] = [];
  for (let i = 0, n = 1; i < rows.length; i += CHUNK, n++) {
    const t0 = Date.now(); const part = rows.slice(i, i + CHUNK);
    const a = analyseRows(part as any);
    const c = { n, rows: part.length, flagged: new Set(a.findings.map((f: any) => f.claim_ref ?? f.claim_id ?? f.id)).size, ms: Date.now() - t0 };
    chunks.push(c); onChunk?.(c);
  }
  // Final pass over the whole file so repeats that cross chunk edges are still seen.
  const rev = buildSixMonthReview(rows as any, { synthetic: true });
  const candidates = rev.suspicious.map(classify);
  const sum = (k: 'A' | 'B' | 'C') => candidates.filter(c => c.cls === k).reduce((s, c) => s + (c.amount_zar ?? 0), 0);
  const cnt = (k: 'A' | 'B' | 'C') => candidates.filter(c => c.cls === k).length;
  const flaggedRefs = new Set(rev.suspicious.map(s => s.claim_ref));
  const plantedFound = truth.all_planted_refs.filter(r => flaggedRefs.has(r)).length;
  const planted = new Set(truth.all_planted_refs);
  const tier1 = rev.suspicious.filter(s => s.risk_tier === 'High');
  return {
    rows: rows.length, chunks, candidates,
    exposure: { A: sum('A'), B: sum('B'), C: sum('C') }, counts: { A: cnt('A'), B: cnt('B'), C: cnt('C') },
    planted: planted.size, plantedFound, recall: planted.size ? plantedFound / planted.size : 0,
    tier1: tier1.length, tier1PlantedOrFlagged: tier1.filter(s => planted.has(s.claim_ref)).length,
    duplicateRows: rev.overview.duplicate_records.export_rows_removed + rev.overview.duplicate_records.repeated_claim_refs,
    overpaymentSurplus: rev.financial.duplicate_payment_surplus_zar,
    ppr: rev.overview.ppr ? { open: rev.overview.ppr.open_funeral, late: rev.overview.ppr.past_two_business_days } : null,
    protectedZar: 0, savedZar: 0, foundZar: 0, recoveredZar: 0,
  };
}
