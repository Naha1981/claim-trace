import express from 'express';
import { authUserOf } from './auth';
import { documentToRows } from './documentClaimsParse';
import { ingestClaimRows, ingestCsvText } from '../src/lib/engine/claimsFileIngest';
import { parseCsv } from '../src/lib/engine/leakageEngine';
import { rowsFromXlsx } from './claimsFileParse';
import type { ClaimPreviewRecord, LedgerEntryInput } from '../src/lib/engine/types';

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
    const rawAmt = String(r.amount_zar || '').trim();
    const amount = rawAmt === '' ? 0 : /\d/.test(rawAmt) ? Number(rawAmt.replace(/[^0-9.\-]/g, '')) : NaN;
    if (!Number.isFinite(amount) || amount < 0) { skipped.push({ claim_ref: ref, reason: 'Amount is not a number' }); continue; }
    existing.add(ref);
    const date = /^\d{4}-\d{2}-\d{2}$/.test(r.claim_date || '') ? r.claim_date : nowIso.slice(0, 10);
    claims.push({
      claim_id: ref, policy_ref: r.policy_ref || '', deceased_alias: 'Uploaded sample record',
      submitted_at: date + 'T00:00:00Z', death_to_reg_days: 0, inception_to_death_days: 999,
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

export function uploadStoreRoutes(getStore: () => StoreLike, loginOn: () => boolean): express.Router {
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
      if (/\.csv$/i.test(fileName)) ingested = ingestCsvText(buffer.toString('utf8').replace(/^\uFEFF/, ''), fileName, parseCsv);
      else if (/\.xls[xm]$/i.test(fileName)) { const sheet = await rowsFromXlsx(buffer); ingested = ingestClaimRows(sheet.headers, sheet.rows, fileName, sheet.source_rows); }
      else { const parsed = await documentToRows(buffer, fileName); ingested = ingestClaimRows(parsed.headers, parsed.rows, fileName); }
      const { rows, report } = ingested;
      if (rows.length > MAX_STORED_ROWS) return res.status(413).json({ error: `Too many rows to store (limit ${MAX_STORED_ROWS}).` });
      const store = getStore();
      const existing = new Set(store.getSnapshot().claims_preview.map((c) => c.claim_id));
      const { claims, ledger, skipped } = rowsToRecords(rows, existing, new Date().toISOString());
      if (claims.length) await store.addUploadedClaims({ claims, ledger, actor_role: user.role, actor_id: user.user_id, file_name: fileName });
      res.json({ ok: true, synthetic: true, label: 'sample', stored: claims.length, skipped, rows_read: report.rows_used });
    } catch (e) {
      res.status(400).json({ error: (e as Error).message });
    }
  });
  return r;
}
