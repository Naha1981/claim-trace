import { saIdChecksumValid } from '../src/lib/engine/docForensics';
import { parseZarAmount } from '../src/lib/engine/zarAmount';
import express from 'express';
import { authUserOf } from './auth';
import { documentToRows } from './documentClaimsParse';
import { ingestClaimRows, ingestCsvText } from '../src/lib/engine/claimsFileIngest';
import { parseCsv } from '../src/lib/engine/leakageEngine';
import { rowsFromXlsx } from './claimsFileParse';
import type { ClaimPreviewRecord, LedgerEntryInput } from '../src/lib/engine/types';
import type { FreezeResult, UploadIntake } from './reconciliation';

/** Freezes the intake snapshot for accepted claims (PostgreSQL). Optional so older wiring keeps working. */
export type FreezeIntake = (who: { tenant: string; actor: string; role: string }, u: UploadIntake) => Promise<FreezeResult>;

// Per-account upload storage. Only mounted behind sign-in: the signed-in tenant
// workspace (see workspaceIsolation) holds the stored claims, so a tenant never
// sees another tenant's upload. Stored rows stay labelled sample.
const UPLOAD_ROLES = new Set(['investigator', 'senior_investigator', 'claims_manager', 'head_of_recoveries', 'insurer_admin']);
export const MAX_STORED_ROWS = 500;
const MAX_B64 = 14_000_000;

export interface StoreLike {
  getSnapshot(): { claims_preview: ClaimPreviewRecord[]; ledger_entries: LedgerEntryInput[] };
  addUploadedClaims(p: { claims: ClaimPreviewRecord[]; ledger: LedgerEntryInput[]; actor_role: string; actor_id: string; file_name: string }): Promise<void>;
}

export function rowsToRecords(rows: Array<Record<string, string>>, existing: Set<string>, nowIso: string) {
  const claims: ClaimPreviewRecord[] = [];
  const ledger: LedgerEntryInput[] = [];
  const skipped: Array<{ claim_ref: string; reason: string }> = [];
  for (const r of rows) {
    const ref = (r.claim_ref || '').trim();
    if (!ref) { skipped.push({ claim_ref: '', reason: 'No claim reference' }); continue; }
    if (existing.has(ref)) { skipped.push({ claim_ref: ref, reason: 'Already stored' }); continue; }
    // The reader blanks an amount that could mean two values and keeps the original here.
    const rawAmt = String(r.amount_unclear_raw || r.amount_zar || '').trim();
    const amount = rawAmt === '' ? 0 : parseZarAmount(rawAmt);
    if (amount === null) { skipped.push({ claim_ref: ref, reason: /\d/.test(rawAmt) ? 'Amount is unclear. Use 1500,50 or 1500.50' : 'Amount is not a number' }); continue; }
    if (amount < 0) { skipped.push({ claim_ref: ref, reason: 'Amount is below zero' }); continue; }
    existing.add(ref);
    const date = /^\d{4}-\d{2}-\d{2}$/.test(r.claim_date || '') ? r.claim_date : nowIso.slice(0, 10);
    claims.push({
      claim_id: ref, policy_ref: r.policy_ref || '', deceased_alias: 'Uploaded sample record',
      submitted_at: nowIso, death_to_reg_days: 0, inception_to_death_days: 999,
      bi1663_box24_word_of_mouth: false, living_person_signal: false, dha_office_outlier: false,
      certifier_cluster_id: null, parlour_name: r.funeral_parlour || '', voluntary_parlour_elected: false,
      avs_r_status: 'UNVERIFIED', agent_churn_flag: false, claim_amount: amount,
      has_dispute_notice: false, dispute_opened_at: null, dispute_reason: null, status: 'UPLOADED_SAMPLE',
    });
    ledger.push({
      entry_id: 'UPL-' + ref, case_ref: ref, basis: 'Live', event_type: 'Claim repudiated',
      description: 'Uploaded sample claim. Awaiting human decision, no credit counted.',
      amount_at_stake: amount, legal_costs: 0, flagged_before_payout: true, existing_controls_flagged: false,
      human_confirmed: false, bank_reconciled: false, forensics_signoff: false, finance_signoff: false,
      cleared_fp: false, review_hours: 0, event_date: date,
    });
  }
  return { claims, ledger, skipped };
}

/** Cells shaped like real South African ID numbers (13 digits, a real date of birth, a valid check digit).
 * A warning only: test files may use such numbers; it never blocks an upload. */
export function realShapedIdCount(rows: Iterable<Record<string, string>>): number {
  let n = 0;
  for (const raw of rows) for (const v of Object.values(raw)) {
    const d = String(v ?? '').replace(/\s/g, '');
    if (!/^\d{13}$/.test(d)) continue;
    const mm = Number(d.slice(2, 4)), dd = Number(d.slice(4, 6));
    if (mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31 && saIdChecksumValid(d)) n += 1;
  }
  return n;
}

export function uploadStoreRoutes(getStore: () => StoreLike, loginOn: () => boolean, freezeIntake?: FreezeIntake): express.Router {
  const r = express.Router();
  r.post('/store-file', async (req, res) => {
    if (!loginOn()) return res.status(403).json({ error: 'Storing uploads needs sign-in. Sign-in is off here.' });
    const user = authUserOf(req)?.user;
    if (!user) return res.status(401).json({ error: 'Sign in to store an upload.' });
    if (!UPLOAD_ROLES.has(user.role)) return res.status(403).json({ error: 'Your role cannot store uploads.' });
    const fileName = String(req.body?.file_name ?? '').slice(0, 200);
    const b64 = String(req.body?.content_base64 ?? '');
    if (!fileName) return res.status(400).json({ error: 'File name is required.' });
    if (!b64) return res.status(400).json({ error: 'File content is required.' });
    if (b64.length > MAX_B64) return res.status(413).json({ error: 'File too large (10 MB).' });
    try {
      const buffer = Buffer.from(b64, 'base64');
      let ingested;
      // Raw records by source row, for the intake-only columns (location, documents, channel).
      let headers: string[] = [];
      const rawBySourceRow = new Map<string, Record<string, string>>();
      const keepRaw = (h: string[], raws: Array<Record<string, string>>, sourceRows?: number[]) => { headers = h; raws.forEach((raw, i) => rawBySourceRow.set(String(sourceRows?.[i] ?? i + 2), raw)); };
      if (/\.csv$/i.test(fileName)) {
        const text = buffer.toString('utf8').replace(/^\uFEFF/, '');
        ingested = ingestCsvText(text, fileName, parseCsv);
        const table = parseCsv(text);
        const h = (table[0] ?? []).map((x) => x.trim());
        keepRaw(h, table.slice(1).map((cells) => Object.fromEntries(h.map((k, i) => [k, (cells[i] ?? '').trim()]))));
      }
      else if (/\.xls[xm]$/i.test(fileName)) { const sheet = await rowsFromXlsx(buffer); ingested = ingestClaimRows(sheet.headers, sheet.rows, fileName, sheet.source_rows); keepRaw(sheet.headers, sheet.rows, sheet.source_rows); }
      else { const parsed = await documentToRows(buffer, fileName); ingested = ingestClaimRows(parsed.headers, parsed.rows, fileName); keepRaw(parsed.headers, parsed.rows); }
      const { rows, report } = ingested;
      if (rows.length > MAX_STORED_ROWS) return res.status(413).json({ error: `Too many rows to store (limit ${MAX_STORED_ROWS}).` });
      const store = getStore();
      const existing = new Set(store.getSnapshot().claims_preview.map((c) => c.claim_id));
      const { claims, ledger, skipped } = rowsToRecords(rows, existing, new Date().toISOString());
      if (claims.length) await store.addUploadedClaims({ claims, ledger, actor_role: user.role, actor_id: user.user_id, file_name: fileName });
      // Freeze the intake snapshot for every claim this file lodged, including ones stored earlier
      // that have no snapshot yet. The first snapshot of a claim is never replaced.
      let intake: FreezeResult | null = null;
      if (freezeIntake) {
        const refs = new Set([...claims.map((c) => c.claim_id), ...skipped.filter((s) => s.reason === 'Already stored').map((s) => s.claim_ref)]);
        try { intake = await freezeIntake({ tenant: user.tenant_id, actor: user.email, role: user.role }, { file_name: fileName, headers, raw_by_source_row: rawBySourceRow, rows, refs }); }
        catch { intake = null; console.warn('[ClaimTrace] intake snapshot failed during upload; claims saved without a snapshot'); }
      }
      res.json({ ok: true, synthetic: true, label: 'sample', real_shaped_ids: realShapedIdCount(rawBySourceRow.values()), stored: claims.length, skipped, rows_read: report.rows_used, intake_frozen: intake?.frozen ?? 0, intake_already_frozen: intake?.already_frozen ?? 0, intake_database: intake ? intake.database : null, intake_database_not_ready: !!intake?.database_not_ready, intake_failed: !!freezeIntake && !intake });
    } catch (e) {
      res.status(400).json({ error: (e as Error).message });
    }
  });
  return r;
}
