// Investigator board figures when no backend answers (static preview).
// Figures come from the imported six-month claims file when the visitor
// analysed one in this browser, else from the built-in fictional sample set.
// Everything here is SYNTHETIC / FICTIONAL TEST DATA.

import { analyseRows, demoCsv, parseAmount, rowsFromCsv, type ClaimRow as LeakRow } from '../engine/leakageEngine';

export const IMPORTED_CLAIMS_KEY = 'nahashield-imported-claims';

export type BoardClaim = {
  claim_id: string;
  policy_id: string;
  status: string;
  amount_claimed_cents: number;
  amount_approved_cents: number;
  fraud_risk_score: number | null;
  duplicate_risk_score: number | null;
  evidence_strength_score: number | null;
  clock_status: string;
  clock_due_at: string;
  owner_id: string | null;
  agent_id: string | null;
  indicators: { indicator_id: string; rule_id: string; severity: string; status: string; summary: string }[];
  next_action: string | null;
  submitted_at: string;
};

// Map a canonical leakage row onto the investigator board shape. Flagged
// claims surface as open, high-risk cases; the rest are ordinary open work.
export function boardClaimsFromRows(rows: LeakRow[]): BoardClaim[] {
  const { findings } = analyseRows(rows);
  const flagged = new Map<string, string>();
  for (const f of findings) for (const r of f.claim_refs) flagged.set(r, f.rule);
  return rows.map((r, i) => {
    const ref = r.claim_ref || `row-${i + 1}`;
    const rule = flagged.get(ref) || '';
    const declined = (r.status || '').trim().toLowerCase() === 'declined';
    const submitted = r.claim_date || '';
    const due = submitted ? new Date(Date.parse(submitted) + 30 * 86400000).toISOString() : '';
    return {
      claim_id: ref,
      policy_id: r.policy_ref || '',
      status: declined ? 'declined' : 'under_review',
      amount_claimed_cents: Math.round(parseAmount(r.amount_zar || '0') * 100),
      amount_approved_cents: 0,
      fraud_risk_score: rule ? 90 : 20,
      duplicate_risk_score: rule ? 88 : 15,
      evidence_strength_score: null,
      clock_status: due && due < new Date().toISOString() ? 'overdue' : 'running',
      clock_due_at: due,
      owner_id: null,
      agent_id: r.agent || null,
      indicators: rule
        ? [{ indicator_id: `${ref}-flag`, rule_id: 'leakage_file', severity: 'high', status: 'open', summary: rule }]
        : [],
      next_action: rule ? 'review_duplicate_signal' : null,
      submitted_at: submitted,
    };
  });
}

// The board's data source on a host with no API: imported file first,
// built-in fictional sample second. `sample` tells the screen to say so.
export function fallbackBoardClaims(): { items: BoardClaim[]; sample: boolean } {
  try {
    const raw = localStorage.getItem(IMPORTED_CLAIMS_KEY);
    if (raw) {
      const rows = JSON.parse(raw) as LeakRow[];
      if (Array.isArray(rows) && rows.length > 0) return { items: boardClaimsFromRows(rows), sample: false };
    }
  } catch { /* storage unavailable or unreadable: fall through to sample */ }
  return { items: boardClaimsFromRows(rowsFromCsv(demoCsv())), sample: true };
}
