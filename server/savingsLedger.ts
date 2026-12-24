// P1-7 (Test 11): savings ledger store + rules. Sample data only.
// Money is integer cents. One fee model everywhere (Step 8, Decision D7):
// fee = 15% of creditable value. Classes: A = 100% credit, 15% fee; B = 50% credit,
// fee 15% of the credited value (7.5% of gross); C and D credit and fee 0;
// protected money: credited in full, fee 0. A saving is only real once a
// Finance approver confirms it; reversals keep the record with a status.
// Double-count guard: a duplicate (claim, class, gross, description) is
// rejected, never silently booked twice.

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export type SavingsClass = 'A' | 'B' | 'C' | 'D';
export type SavingsKind = 'saving' | 'protected';

export interface SavingsEntry {
  entry_id: string;
  tenant_id: string;
  claim_id?: string;
  kind: SavingsKind;
  savings_class?: SavingsClass; // required for kind 'saving'
  gross_cents: number;
  credited_cents: number;
  fee_cents: number;
  description: string;
  status: 'proposed' | 'confirmed' | 'reversed';
  dedupe_key: string;
  proposed_by: string;
  confirmed_by?: string; // Finance approver, from the signed-in session
  confirmed_at?: string;
  receipt?: { receipt_id: string; sha256: string };
  reversal?: { reversed_by: string; reason: string; at: string };
  created_at: string;
}

export interface Statement {
  statement_id: string;
  tenant_id: string;
  month: string; // YYYY-MM
  confirmed_entry_ids: string[];
  totals: { gross_cents: number; credited_cents: number; fee_cents: number; protected_cents: number; entries: number };
  executive_summary: { headline: string; savings_cents: number; protected_cents: number; fees_cents: number; entries: number };
  board_pack: { month: string; generated_at: string; totals: Statement['totals']; class_breakdown: Record<string, { entries: number; credited_cents: number; fee_cents: number }>; note: string };
  status: 'open' | 'frozen';
  frozen_hash?: string;
  frozen_by?: string;
  frozen_at?: string;
  created_at: string;
}

const entries = new Map<string, SavingsEntry>();
const statements = new Map<string, Statement>();
let seq = 0;
const nid = (p: string) => `${p}_${(++seq).toString(36).padStart(8, '0')}`;
const now = () => new Date().toISOString();

export const CLASS_B_FEE_NOTE = 'Class B fee is 15% of the 50% credited value (7.5% of gross) — the single fee model: 15% of creditable value (Step 8, Decision D7).';

export function computeAmounts(kind: SavingsKind, savingsClass: SavingsClass | undefined, grossCents: number): { credited_cents: number; fee_cents: number } {
  if (!Number.isInteger(grossCents) || grossCents <= 0) throw Object.assign(new Error('gross_cents must be a positive integer of cents.'), { code: 'VALIDATION_ERROR' });
  if (kind === 'protected') return { credited_cents: grossCents, fee_cents: 0 };
  switch (savingsClass) {
    case 'A': return { credited_cents: grossCents, fee_cents: Math.round(grossCents * 0.15) };
    case 'B': { const credited = Math.round(grossCents * 0.5); return { credited_cents: credited, fee_cents: Math.round(credited * 0.15) }; }
    case 'C': case 'D': return { credited_cents: 0, fee_cents: 0 };
    default: throw Object.assign(new Error('savings_class must be A, B, C or D for a saving.'), { code: 'VALIDATION_ERROR' });
  }
}

// Phase 2 F-07: the same saving on the same claim is one saving, however it is worded. The
// description only separates portfolio-level entries that have no claim to anchor them.
const sameSaving = (a: { tenant_id: string; claim_id?: string; kind: SavingsKind; savings_class?: SavingsClass; gross_cents: number; description: string }, b: typeof a) =>
  a.tenant_id === b.tenant_id && (a.claim_id ?? '') === (b.claim_id ?? '') && a.kind === b.kind && (a.savings_class ?? '') === (b.savings_class ?? '') && a.gross_cents === b.gross_cents
  && (a.claim_id ? true : a.description.trim().toLowerCase() === b.description.trim().toLowerCase());
const dedupeKey = (tenantId: string, claimId: string | undefined, kind: SavingsKind, savingsClass: SavingsClass | undefined, grossCents: number, description: string) =>
  createHash('sha256').update(JSON.stringify([tenantId, claimId ?? '', kind, savingsClass ?? '', grossCents, claimId ? '' : description.trim().toLowerCase()])).digest('hex');

export function proposeEntry(input: { tenant_id: string; claim_id?: string; kind: SavingsKind; savings_class?: SavingsClass; gross_cents: number; description: string; proposed_by: string }): SavingsEntry {
  const { credited_cents, fee_cents } = computeAmounts(input.kind, input.savings_class, input.gross_cents);
  const key = dedupeKey(input.tenant_id, input.claim_id, input.kind, input.savings_class, input.gross_cents, input.description ?? '');
  for (const e of entries.values()) {
    if (e.status !== 'reversed' && (e.dedupe_key === key || sameSaving(e, { ...input, description: input.description ?? '' }))) {
      throw Object.assign(new Error(`This saving is already on the ledger as ${e.entry_id} (${e.status}). Reversals are the only way to re-book it.`), { code: 'DUPLICATE_SAVING', existing_entry_id: e.entry_id });
    }
  }
  if (!input.description?.trim()) throw Object.assign(new Error('description is required.'), { code: 'VALIDATION_ERROR' });
  const e: SavingsEntry = {
    entry_id: nid('sle'), tenant_id: input.tenant_id, claim_id: input.claim_id, kind: input.kind, savings_class: input.savings_class,
    gross_cents: input.gross_cents, credited_cents, fee_cents, description: input.description.trim(),
    status: 'proposed', dedupe_key: key, proposed_by: input.proposed_by, created_at: now(),
  };
  entries.set(e.entry_id, e);
  persist();
  return e;
}

export function getEntry(tenantId: string, entryId: string): SavingsEntry | null {
  const e = entries.get(entryId);
  return e && e.tenant_id === tenantId ? e : null;
}

export function listEntries(tenantId: string): SavingsEntry[] {
  return [...entries.values()].filter((e) => e.tenant_id === tenantId).sort((a, b) => a.created_at.localeCompare(b.created_at));
}

export function confirmEntry(tenantId: string, entryId: string, financeApproverId: string): SavingsEntry {
  const e = getEntry(tenantId, entryId);
  if (!e) throw Object.assign(new Error('Savings entry not found.'), { code: 'NOT_FOUND' });
  if (e.status === 'confirmed') return e; // idempotent
  if (e.status === 'reversed') throw Object.assign(new Error('A reversed entry cannot be confirmed; book a new entry.'), { code: 'INVALID_STATE' });
  // Phase 2 F-06: two people. Whoever proposed a saving cannot also confirm it, because a confirmed
  // saving raises the fee invoice.
  if (financeApproverId === e.proposed_by) throw Object.assign(new Error('A second person must confirm this saving. The person who proposed it cannot confirm it.'), { code: 'SECOND_PERSON_REQUIRED' });
  e.status = 'confirmed';
  e.confirmed_by = financeApproverId;
  e.confirmed_at = now();
  const receiptPayload = JSON.stringify({ entry_id: e.entry_id, tenant_id: e.tenant_id, credited_cents: e.credited_cents, fee_cents: e.fee_cents, confirmed_by: financeApproverId, confirmed_at: e.confirmed_at });
  e.receipt = { receipt_id: nid('rcp'), sha256: createHash('sha256').update(receiptPayload).digest('hex') };
  persist();
  return e;
}

export function reverseEntry(tenantId: string, entryId: string, reversedBy: string, reason: string): SavingsEntry {
  const e = getEntry(tenantId, entryId);
  if (!e) throw Object.assign(new Error('Savings entry not found.'), { code: 'NOT_FOUND' });
  if (e.status === 'reversed') return e;
  if (!reason?.trim()) throw Object.assign(new Error('A reversal reason is required.'), { code: 'VALIDATION_ERROR' });
  e.status = 'reversed';
  e.reversal = { reversed_by: reversedBy, reason: reason.trim(), at: now() };
  persist();
  return e;
}

// Monthly statement over confirmed entries. Building it changes nothing.
export function buildStatement(tenantId: string, month: string): Statement {
  if (!/^\d{4}-\d{2}$/.test(month)) throw Object.assign(new Error('month must be YYYY-MM.'), { code: 'VALIDATION_ERROR' });
  const confirmed = listEntries(tenantId).filter((e) => e.status === 'confirmed' && (e.confirmed_at ?? '').startsWith(month));
  const totals = {
    gross_cents: confirmed.reduce((s, e) => s + e.gross_cents, 0),
    credited_cents: confirmed.reduce((s, e) => s + e.credited_cents, 0),
    fee_cents: confirmed.reduce((s, e) => s + e.fee_cents, 0),
    protected_cents: confirmed.filter((e) => e.kind === 'protected').reduce((s, e) => s + e.credited_cents, 0),
    entries: confirmed.length,
  };
  const classBreakdown: Statement['board_pack']['class_breakdown'] = {};
  for (const e of confirmed) {
    const k = e.kind === 'protected' ? 'protected' : `class_${e.savings_class}`;
    const row = (classBreakdown[k] ??= { entries: 0, credited_cents: 0, fee_cents: 0 });
    row.entries += 1; row.credited_cents += e.credited_cents; row.fee_cents += e.fee_cents;
  }
  const existing = [...statements.values()].find((st) => st.tenant_id === tenantId && st.month === month && st.status === 'frozen');
  // A frozen statement is a sealed record: its totals must keep matching frozen_hash. Hand it back unchanged.
  if (existing) return existing;
  const st: Statement = {
    statement_id: nid('stm'), tenant_id: tenantId, month,
    confirmed_entry_ids: confirmed.map((e) => e.entry_id), totals,
    executive_summary: {
      headline: totals.entries === 0 ? 'No confirmed savings this month.' : `R${(totals.credited_cents / 100).toFixed(2)} credited across ${totals.entries} confirmed entr${totals.entries === 1 ? 'y' : 'ies'}.`,
      savings_cents: totals.credited_cents - totals.protected_cents, protected_cents: totals.protected_cents, fees_cents: totals.fee_cents, entries: totals.entries,
    },
    board_pack: {
      month, generated_at: now(), totals, class_breakdown: classBreakdown,
      note: 'Board pack data. The board-ready PDF is rendered from this object by the existing report generator (src/utils/pdfReport.ts); protected money is shown separately and never charged a fee.',
    },
    status: 'open',
    created_at: now(),
  };
  statements.set(st.statement_id, st);
  persist();
  return st;
}

export function listStatements(tenantId: string): Statement[] {
  return [...statements.values()].filter((s) => s.tenant_id === tenantId).sort((a, b) => b.month.localeCompare(a.month));
}

export function freezeStatement(tenantId: string, statementId: string, frozenBy: string): Statement {
  const st = statements.get(statementId);
  if (!st || st.tenant_id !== tenantId) throw Object.assign(new Error('Statement not found.'), { code: 'NOT_FOUND' });
  if (st.status === 'frozen') return st;
  const payload = JSON.stringify({ statement_id: st.statement_id, month: st.month, confirmed_entry_ids: st.confirmed_entry_ids, totals: st.totals });
  st.status = 'frozen';
  st.frozen_hash = createHash('sha256').update(payload).digest('hex');
  st.frozen_by = frozenBy;
  st.frozen_at = now();
  persist();
  return st;
}

// ---- persistence (same write-through pattern as the workspace store) ----
let persistFile: string | null = null;
export function initSavingsPersistence(file?: string) {
  persistFile = file ?? path.resolve('.data', 'savings-ledger.json');
  if (fs.existsSync(persistFile)) {
    try {
      const snap = JSON.parse(fs.readFileSync(persistFile, 'utf8')) as { version: 1; seq: number; entries: SavingsEntry[]; statements: Statement[] };
      if (snap.version !== 1 || !Array.isArray(snap.entries)) throw new Error('bad snapshot');
      resetSavingsStore();
      for (const e of snap.entries) entries.set(e.entry_id, e);
      for (const s of snap.statements) statements.set(s.statement_id, s);
      seq = snap.seq;
    } catch (e) {
      fs.renameSync(persistFile, `${persistFile}.corrupt-${Date.now()}`);
      console.error(`[savings-ledger] persisted state at ${persistFile} was unreadable and was quarantined: ${(e as Error).message}`);
    }
  }
}
export function disableSavingsPersistence() { persistFile = null; }
function persist() {
  if (!persistFile) return;
  const snap = { version: 1, seq, entries: [...entries.values()], statements: [...statements.values()] };
  fs.mkdirSync(path.dirname(persistFile), { recursive: true });
  const tmp = `${persistFile}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(snap));
  fs.renameSync(tmp, persistFile);
}
// Carried inside the workspace snapshot so the ledger is saved wherever the
// workspace is (PostgreSQL when a database is set) and survives a restart.
export interface SavingsSnapshot { version: 1; seq: number; entries: SavingsEntry[]; statements: Statement[] }
export function exportSavingsState(): SavingsSnapshot {
  return { version: 1, seq, entries: [...entries.values()], statements: [...statements.values()] };
}
export function validSavingsSnapshot(v: unknown): v is SavingsSnapshot {
  const s = v as SavingsSnapshot;
  return Boolean(s) && s.version === 1 && Number.isInteger(s.seq) && s.seq >= 0
    && Array.isArray(s.entries) && s.entries.every((e) => e && typeof e.entry_id === 'string' && typeof e.tenant_id === 'string')
    && Array.isArray(s.statements) && s.statements.every((t) => t && typeof t.statement_id === 'string' && typeof t.tenant_id === 'string');
}
export function importSavingsState(snap: SavingsSnapshot) {
  resetSavingsStore();
  for (const e of snap.entries) entries.set(e.entry_id, e);
  for (const t of snap.statements) statements.set(t.statement_id, t);
  seq = snap.seq;
}
export function resetSavingsStore() { entries.clear(); statements.clear(); seq = 0; }
