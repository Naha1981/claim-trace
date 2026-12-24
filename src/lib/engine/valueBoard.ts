// Value metrics, Finance sign-off, bank reconciliation and PPR clock. Fictional sample ledger.
export type Kind = 'protected' | 'saved' | 'found' | 'recovered' | 'flagged' | 'cleared';
export interface Entry { id: string; claim: string; kind: Kind; cls: 'A' | 'B' | 'C' | 'D'; amount: number; evidence: string; sha: string; humanApproved: boolean; financeSigned: boolean; signers: string[]; bankMatched: boolean; basis: 'retro' | 'future' | 'recovery' | 'prevent'; }
import { SYNTHETIC_LEDGER_ENTRIES } from '../../../db/seeds/syntheticData';
import { summarizeLedger } from './ledger';
// One source of truth: the three headline rand figures come from the workspace ledger (the same seed the Value screen uses).
const WS = summarizeLedger(SYNTHETIC_LEDGER_ENTRIES, 0);
export const WORKSPACE_FIGURES = { protected: WS.incremental_protected_live, saved: WS.futile_spend_avoided, recovered: WS.bank_reconciled_cash_received } as const;
export const SAMPLE: Entry[] = [
  { id: 'V1', claim: 'CLM-2026-00887', kind: 'saved', cls: 'A', amount: WORKSPACE_FIGURES.saved, evidence: 'EV-1001 stopped before payout, bank letter mismatch', sha: 'a3f1c2d4e5b60718', humanApproved: true, financeSigned: true, signers: ['sipho@sample-insurer-a.test', 'finance@sample-insurer-a.test'], bankMatched: false, basis: 'prevent' },
  { id: 'V2', claim: 'CLM-2026-00412', kind: 'found', cls: 'B', amount: 30000, evidence: 'EV-1002 duplicate payment found on paid claim', sha: 'b4e2d3c5f6a70819', humanApproved: true, financeSigned: true, signers: ['sipho@sample-insurer-a.test', 'finance@sample-insurer-a.test'], bankMatched: false, basis: 'retro' },
  { id: 'V3', claim: 'CLM-2026-00377', kind: 'recovered', cls: 'B', amount: WORKSPACE_FIGURES.recovered, evidence: 'EV-1003 refund received, matches bank line 2026-10-14', sha: 'c5f3e4d6a7b8192a', humanApproved: true, financeSigned: true, signers: ['sipho@sample-insurer-a.test', 'finance@sample-insurer-a.test'], bankMatched: true, basis: 'recovery' },
  { id: 'V4', claim: 'CLM-2026-00501', kind: 'found', cls: 'B', amount: 15000, evidence: 'EV-1004 overpayment, awaiting Finance', sha: 'd6a4f5e7b8c9203b', humanApproved: true, financeSigned: false, signers: [], bankMatched: false, basis: 'retro' },
  { id: 'V5', claim: 'CLM-2026-00602', kind: 'flagged', cls: 'C', amount: 80000, evidence: 'EV-1005 lead only, no verification', sha: 'e7b5a6f8c9d0314c', humanApproved: false, financeSigned: false, signers: [], bankMatched: false, basis: 'future' },
  { id: 'V6', claim: 'CLM-2026-00703', kind: 'cleared', cls: 'D', amount: 25000, evidence: 'EV-1006 innocent explanation confirmed, paid on time', sha: 'f8c6b7a9d0e1425d', humanApproved: true, financeSigned: false, signers: [], bankMatched: false, basis: 'future' },
  { id: 'V7', claim: 'CLM-2026-00804', kind: 'protected', cls: 'C', amount: WORKSPACE_FIGURES.protected, evidence: 'EV-1007 protected exposure, existing control already flagged it', sha: '09d7c8bae1f2536e', humanApproved: true, financeSigned: true, signers: ['sipho@sample-insurer-a.test', 'finance@sample-insurer-a.test'], bankMatched: false, basis: 'future' },
];
// Step 8 (D7): fee on gross under the one model — 15% of creditable value
// (A credited 100% -> 15% of gross; B credited 50% -> 7.5% of gross).
export const RATES = { A: 0.15, B: 0.075, C: 0, D: 0 } as const;
// A billable entry needs evidence, human approval and Finance sign-off. Recovered cash also needs a bank match.
export function billable(e: Entry): boolean {
  if (!e.evidence || !e.sha || !e.humanApproved || !e.financeSigned) return false;
  if (e.kind === 'recovered' && !e.bankMatched) return false;
  return e.kind === 'saved' || e.kind === 'found' || e.kind === 'recovered';
}
export function fee(e: Entry): number {
  if (!billable(e)) return 0;
  // One fee model everywhere (D7): 15% of creditable value, by class — no per-kind rates.
  return Math.round(e.amount * RATES[e.cls] * 100) / 100;
}
export function totals(es: Entry[]) {
  const sum = (k: Kind, only?: (e: Entry) => boolean) => es.filter(e => e.kind === k && (!only || only(e))).reduce((a, e) => a + e.amount, 0);
  const financeApproved = es.filter(billable).reduce((a, e) => a + e.amount, 0);
  const fees = es.reduce((a, e) => a + fee(e), 0);
  return { protected: sum('protected'), saved: sum('saved'), found: sum('found'), recovered: sum('recovered', e => e.bankMatched), recoveredUnreconciled: sum('recovered', e => !e.bankMatched), flagged: sum('flagged'), cleared: sum('cleared'), financeApproved, fees };
}
export function roi(confirmed: number, cost: number) { return cost > 0 ? confirmed / cost : 0; }
// Dual sign-off: two different signed-in people with the approve role. The bank match also needs a signed-in approver.
export function signOff(es: Entry[], id: string, who: 'finance' | 'bank', email = ''): Entry[] {
  return es.map(e => {
    if (e.id !== id || !email) return e;
    if (who === 'bank') return e.kind === 'recovered' ? { ...e, bankMatched: true } : e;
    if (!e.humanApproved || e.signers.includes(email)) return e;
    const signers = [...e.signers, email];
    return { ...e, signers, financeSigned: signers.length >= 2 };
  });
}
// South African public holidays (fixed dates plus Easter-based 2026, Sunday holidays move to Monday).
export const SA_HOLIDAYS = ['2026-01-01', '2026-03-21', '2026-04-03', '2026-04-06', '2026-04-27', '2026-05-01', '2026-06-16', '2026-08-10', '2026-09-24', '2026-12-16', '2026-12-25', '2026-12-26', '2027-01-01'];
// PPR: decide within 2 business days after the last document is received (weekends and listed holidays skipped).
export function addBusinessDays(from: Date, n: number, holidays: string[] = SA_HOLIDAYS): Date {
  const d = new Date(from); let left = n;
  while (left > 0) { d.setUTCDate(d.getUTCDate() + 1); const wd = d.getUTCDay(); if (wd !== 0 && wd !== 6 && !holidays.includes(d.toISOString().slice(0, 10))) left--; }
  return d;
}
export function pprStatus(lastDoc: string, now: string, holidays: string[] = SA_HOLIDAYS) {
  const due = addBusinessDays(new Date(lastDoc + 'T00:00:00Z'), 2, holidays);
  const hoursLeft = (due.getTime() + 86399000 - new Date(now + 'T00:00:00Z').getTime()) / 3600000;
  const state = hoursLeft < 0 ? 'overdue' : hoursLeft <= 24 ? 'near deadline' : 'on track';
  return { due: due.toISOString().slice(0, 10), state };
}
