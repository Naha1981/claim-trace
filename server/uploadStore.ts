import { saIdChecksumValid } from '../src/lib/engine/docForensics';
import { parseZarAmount } from '../src/lib/engine/zarAmount';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { authUserOf } from './auth';
import { documentToRows } from './documentClaimsParse';
import { CANONICAL_COLUMNS, ingestClaimRows, ingestCsvText, type CanonicalColumn, type IngestReport } from '../src/lib/engine/claimsFileIngest';
import { parseCsv } from '../src/lib/engine/leakageEngine';
import { rowsFromXlsx } from './claimsFileParse';
import type { ClaimPreviewRecord, ClaimRoutingSource, ConsentFactField, ConsentPolicyInput, LedgerEntryInput } from '../src/lib/engine/types';
import type { FreezeResult, UploadIntake } from './reconciliation';
import { insurerData, syntheticData } from './dataMode';
import { strictBase64, BAD_BASE64 } from './strictBase64';
import { personKey } from './userRateLimit';

/**
 * Reads a connector again for the queue (server/insurerIntake.ts). Returns the connector's own rows,
 * already mapped, and whether they came from a built-in test feed (made-up claims).
 */
export type PullForQueue = (body: { profile_id?: string; base_url?: string; ownOrigin?: string }, tenantId: string) => Promise<{ source: string; sample: boolean; rows: Array<Record<string, string>>; report: IngestReport }>;

/** Freezes the intake snapshot for accepted claims (PostgreSQL). Optional so older wiring keeps working. */
export type FreezeIntake = (who: { tenant: string; actor: string; role: string }, u: UploadIntake) => Promise<FreezeResult>;

// Per-account upload storage. Only mounted behind sign-in: the signed-in tenant
// workspace (see workspaceIsolation) holds the stored claims, so a tenant never
// sees another tenant's upload. On a sample-data server rows are labelled sample;
// in insurer mode they are the insurer's own claims.
export const UPLOAD_ROLES = new Set(['investigator', 'senior_investigator', 'claims_manager', 'head_of_recoveries', 'insurer_admin']);
/** One upload can add up to this many claims. Bigger files are split; the screen says so before upload. */
export const MAX_STORED_ROWS = 2000;
const MAX_B64 = 14_000_000;
const MAX_RAW = 10 * 1024 * 1024;

/** One line per row of the file, for the results table on the Intake screen. */
export type RowResult = { row: number | null; claim_ref: string; status: 'saved' | 'skipped'; reason: string };

export interface ConsentConflictRecord {
  policy_id: string;
  claim_refs: string[];
  fields: string[];
  /** Cross-upload conflicts carry both values so a reviewer can investigate from the audit trail. */
  existing?: Record<string, unknown>;
  incoming?: Record<string, unknown>;
}

export interface ConsentMergeOutcome {
  consent_conflicts: ConsentConflictRecord[];
  consent_filled: Array<{ policy_id: string; fields: string[] }>;
}

/** The canonical consent-fact columns: supplying any of them (even blank) means the file carries consent evidence. */
export const CONSENT_FACT_COLUMNS = ['proposer_ne_assured', 'payer_ne_assured', 'consent_record_exists', 'independent_contact_on_file', 'consent_via_independent_channel'] as const;

export interface StoreLike {
  getSnapshot(): {
    claims_preview: ClaimPreviewRecord[]; ledger_entries: LedgerEntryInput[];
    /** Work a person recorded on a claim. A claim with any of it is never removed by hand. */
    decisions?: Array<{ target_ref: string }>; evidence_items?: Array<{ case_ref: string }>; recovery_cases?: Array<{ claim_ref: string }>;
  };
  addUploadedClaims(p: { claims: ClaimPreviewRecord[]; ledger: LedgerEntryInput[]; consent_policies?: ConsentPolicyInput[]; consent_conflicts?: ConsentConflictRecord[]; actor_role: string; actor_id: string; file_name: string }): Promise<ConsentMergeOutcome | undefined>;
  /** Withdraw imported records (claim and/or its consent policy) with a reason; snapshots go to the audit log. */
  removeImportedRecords?(p: { claim_id?: string; policy_id?: string; remove_policy?: boolean; reason: string; actor_role: string; actor_id: string }): Promise<{ removed_claims: string[]; policy_ref: string | null; policy_removed: boolean; policy_kept_note?: string }>;
  /** Remove claims by reference from this workspace: the sample book, or one claim a person added (`who` is then recorded). */
  removeClaims?(refs: string[], removedBy?: string, removedByRole?: string): Promise<number>;
}

/**
 * Removing one claim a person added: the routing side (server/claimRouting.ts). `workDone` says whether
 * a person already acted on its route; `forget` drops its assessments, reviews and payment records.
 */
export type RemoveHooks = { workDone(ref: string): Promise<boolean>; forget(ref: string): Promise<void> };

/** A claim a person put in the queue (typed in on Intake, or a row of their own file). The stored claim
 *  does not record which of the two, so both count. Never ClaimTrace's own sample rows. */
export const isAddedByPerson = (c: ClaimPreviewRecord) => c.status === FILE_STATUS && c.sample_book !== true;

/** Stored status of a claim added from the insurer's own file, and of one saved from a connector pull. */
export const FILE_STATUS = 'UPLOADED_SAMPLE';
export const CONNECTOR_STATUS = 'ADDED_FROM_CONNECTOR';

export function rowsToRecords(rows: Array<Record<string, string>>, existing: Set<string>, nowIso: string, status: string = FILE_STATUS, consentColumnsMapped?: boolean) {
  // Consent columns supplied by the file (from the confirmed mapping/header), even when every cell
  // is blank, create Grey policies with unknown facts. No consent columns mapped: no consent
  // policies at all. Routes pass the mapping explicitly (ingested rows always carry every
  // canonical key, so key presence cannot distinguish mapped from unmapped there); direct
  // callers without a mapping fall back to key presence on the row itself.
  const claims: ClaimPreviewRecord[] = [];
  const consentByPolicy = new Map<string, {
    facts: {
      proposer_ne_assured: boolean | null;
      payer_ne_assured: boolean | null;
      consent_record_exists: boolean | null;
      independent_contact_on_file: boolean | null;
      consent_via_independent_channel: boolean | null;
      cover_amount: number | null;
    };
    claimRefs: string[];
    conflictFields: Set<string>;
    /** Every row's asserted facts, kept so a disagreement can be reviewed side by side. */
    observations: Array<{ claim_ref: string; facts: {
      proposer_ne_assured: boolean | null;
      payer_ne_assured: boolean | null;
      consent_record_exists: boolean | null;
      independent_contact_on_file: boolean | null;
      consent_via_independent_channel: boolean | null;
      cover_amount: number | null;
    } }>;
    row: Record<string, string>;
    amount: number;
  }>();
  // Uploads write no ledger rows: an uploaded claim is undecided, so it can never count in a savings
  // or value-protected figure. A ledger row appears only when a person records an outcome.
  const ledger: LedgerEntryInput[] = [];
  const skipped: Array<{ claim_ref: string; reason: string; row: number | null }> = [];
  const results: RowResult[] = [];
  for (const r of rows) {
    const row = /^\d+$/.test(String(r.source_row ?? '')) ? Number(r.source_row) : null;
    const ref = (r.claim_ref || '').trim();
    const skip = (reason: string) => { skipped.push({ claim_ref: ref, reason, row }); results.push({ row, claim_ref: ref, status: 'skipped', reason }); };
    // The file reader names a row with no claim number "row-N" for analysis. Storage never keeps that as a claim.
    if (!ref || /^row-\d+$/.test(ref)) { skipped.push({ claim_ref: '', reason: 'No claim reference. Add a claim number in the claim reference column.', row }); results.push({ row, claim_ref: '', status: 'skipped', reason: 'No claim reference. Add a claim number in the claim reference column.' }); continue; }
    if (ref.length > 64) { skip('Claim reference is longer than 64 characters.'); continue; }
    if (existing.has(ref)) { skip('Already in your queue. Not added twice.'); continue; }
    // The reader blanks an amount that could mean two values and keeps the original here.
    const rawAmt = String(r.amount_unclear_raw || r.amount_zar || '').trim();
    if (rawAmt === '') { skip('Amount is missing. It is unknown, not zero, so this claim was not added. Check the source file or confirmed column mapping.'); continue; }
    const amount = parseZarAmount(rawAmt);
    if (amount === null) { skip(/\d/.test(rawAmt) ? `Amount "${rawAmt.slice(0, 20)}" is unclear. Write it as 1500,50 or 1500.50.` : `Amount "${rawAmt.slice(0, 20)}" is not a number.`); continue; }
    if (amount < 0) { skip('Amount is below zero.'); continue; }
    existing.add(ref);
    results.push({ row, claim_ref: ref, status: 'saved', reason: 'Added to your queue.' });
    // The routing rules read the row itself, not a fixture table keyed to the
    // built-in sample claims. Every column the file carried is kept here; a
    // column the file did not have stays absent, so the rule says what is
    // missing instead of assuming it.
    const cell = (v: unknown) => { const t = String(v ?? '').trim(); return t === '' ? undefined : t; };
    const routing_source: ClaimRoutingSource = {
      product_code: cell(r.product), cause_of_death: cell(r.cause_of_death),
      bank_account: cell(r.bank_account), phone: cell(r.phone), beneficiary_name: cell(r.beneficiary_name),
      claim_date: cell(r.claim_date), date_of_death: cell(r.date_of_death), policy_inception_date: cell(r.policy_inception_date),
      death_registered_date: cell(r.death_registered_date),
      dha_office: cell(r.dha_office), informant: cell(r.informant), doctor: cell(r.doctor),
      funeral_parlour: cell(r.funeral_parlour), document_ref: cell(r.document_hash) ?? cell(r.document_ref),
      beneficiary_section: cell(r.beneficiary_section),
      email: cell(r.email), physical_address: cell(r.address),
      doctor_province: cell(r.doctor_province), death_province: cell(r.death_province),
      employer_policy: (() => { const v = cell(r.employer_policy); return v === undefined ? undefined : /^(1|true|yes|y)$/i.test(v); })(),
      parlour_invoice_ref: cell(r.parlour_invoice_ref), sum_assured_zar: cell(r.sum_assured_zar),
      interim_death_certificate: (() => { const v = cell(r.interim_death_certificate); return v === undefined ? undefined : /^(1|true|yes|y)$/i.test(v); })(),
    };
    const carried = Object.values(routing_source).some((v) => v !== undefined);
    claims.push({
      // The name column from the insurer's own file; when the file has none, say so (never a placeholder name).
      claim_id: ref, policy_ref: r.policy_ref || '', deceased_alias: (r.insured_name || '').trim().slice(0, 120) || 'No name in the file',
      submitted_at: nowIso, death_to_reg_days: 0, inception_to_death_days: 999,
      bi1663_box24_word_of_mouth: false, living_person_signal: false, dha_office_outlier: false,
      certifier_cluster_id: null, parlour_name: r.funeral_parlour || '', voluntary_parlour_elected: false,
      avs_r_status: 'UNVERIFIED', agent_churn_flag: false, claim_amount: amount,
      has_dispute_notice: false, dispute_opened_at: null, dispute_reason: null, status,
      ...(carried ? { routing_source } : {}),
    });
    // Consent facts carried on the same row (only when the file mapped consent
    // columns): a consent policy beside the claim, counted by Consent review.
    // Three-state facts: a clear yes/no is a fact; a blank or unclear cell is
    // UNKNOWN (null), never an assumed yes or no, and the independent-contact
    // fact never stands in for the consent channel fact. Rows for one policy
    // merge by filling unknowns. When two rows explicitly disagree, the policy
    // is still created — with the disputed facts UNKNOWN — carrying both rows'
    // facts for a person's decision in Consent review. Nothing is silently
    // settled by keeping the first row.
    const fact = (v: unknown): boolean | null => {
      const t = String(v ?? '').trim().toLowerCase();
      if (/^(1|true|yes|y|t)$/.test(t)) return true;
      if (/^(0|false|no|n|f)$/.test(t)) return false;
      return null;
    };
    const proposerNe = fact(r.proposer_ne_assured);
    const payerNe = fact(r.payer_ne_assured);
    const recordExists = fact(r.consent_record_exists);
    const indepContact = fact(r.independent_contact_on_file);
    const channel = fact(r.consent_via_independent_channel);
    const rowConsentMapped = consentColumnsMapped ?? CONSENT_FACT_COLUMNS.some((k) => k in r);
    if (rowConsentMapped || proposerNe !== null || payerNe !== null || recordExists !== null || indepContact !== null || channel !== null) {
      const policyId = (r.policy_ref || '').trim().slice(0, 64) || `IMP-${ref}`.slice(0, 64);
      if (policyId) {
        const coverNow = parseZarAmount(String(r.sum_assured_zar ?? '').trim());
        const rowFacts = {
          proposer_ne_assured: proposerNe,
          payer_ne_assured: payerNe,
          consent_record_exists: recordExists,
          independent_contact_on_file: indepContact,
          consent_via_independent_channel: channel,
          cover_amount: coverNow,
        };
        const prior = consentByPolicy.get(policyId);
        if (!prior) {
          consentByPolicy.set(policyId, {
            facts: { ...rowFacts },
            claimRefs: [ref],
            conflictFields: new Set<string>(),
            observations: [{ claim_ref: ref, facts: { ...rowFacts } }],
            row: r,
            amount,
          });
        } else {
          prior.claimRefs.push(ref);
          prior.observations.push({ claim_ref: ref, facts: { ...rowFacts } });
          const mergeFact = (key: 'proposer_ne_assured' | 'payer_ne_assured' | 'consent_record_exists' | 'independent_contact_on_file' | 'consent_via_independent_channel', now: boolean | null) => {
            const before = prior.facts[key];
            if (before !== null && now !== null && before !== now) {
              prior.conflictFields.add(key);
              prior.facts[key] = null; // disputed: neither row's value stands until a person decides
            } else if (before === null && !prior.conflictFields.has(key)) prior.facts[key] = now;
          };
          mergeFact('proposer_ne_assured', proposerNe);
          mergeFact('payer_ne_assured', payerNe);
          mergeFact('consent_record_exists', recordExists);
          mergeFact('independent_contact_on_file', indepContact);
          mergeFact('consent_via_independent_channel', channel);
          if (prior.facts.cover_amount !== null && coverNow !== null && prior.facts.cover_amount !== coverNow) {
            prior.conflictFields.add('cover_amount');
            prior.facts.cover_amount = null;
          } else if (prior.facts.cover_amount === null && !prior.conflictFields.has('cover_amount')) prior.facts.cover_amount = coverNow;
        }
      }
    }
  }
  const consentPolicies: ConsentPolicyInput[] = [];
  const consentConflicts: Array<{ policy_id: string; claim_refs: string[]; fields: string[] }> = [];
  for (const [policyId, entry] of consentByPolicy) {
    if (entry.conflictFields.size > 0) {
      consentConflicts.push({ policy_id: policyId, claim_refs: [...new Set(entry.claimRefs)], fields: [...entry.conflictFields].sort() });
      // The policy is created below with the disputed facts unknown and both
      // rows attached, so a person can review and decide it in Consent review.
    }
    const r0 = entry.row;
    const language = (r0.language || '').trim();
    const preferred_language: ConsentPolicyInput['preferred_language'] =
      (['English', 'isiZulu', 'isiXhosa', 'Sesotho', 'Afrikaans'] as const).find((l) => l.toLowerCase() === language.toLowerCase()) ?? null;
    consentPolicies.push({
      policy_id: policyId,
      product_type: (r0.product || '').trim().slice(0, 120) || 'Imported policy',
      proposer_alias: 'Proposer not named in file',
      assured_alias: (r0.insured_name || '').trim().slice(0, 120) || (r0.claimant_name || '').trim().slice(0, 120) || (r0.insured_id || '').trim().slice(0, 120) || 'No name in the file',
      payer_alias: (r0.policyholder_id || '').trim().slice(0, 120) || 'Payer not named in file',
      proposer_ne_assured: entry.facts.proposer_ne_assured,
      payer_ne_assured: entry.facts.payer_ne_assured,
      cover_amount: entry.facts.cover_amount,
      accidental_multiplier: null,
      cover_increase_12m: null,
      unrelated_lives_same_payer: null,
      beneficiary_relationship: null,
      independent_contact_on_file: entry.facts.independent_contact_on_file,
      contact_source: 'Claims file import',
      consent_record_exists: entry.facts.consent_record_exists,
      consent_via_independent_channel: entry.facts.consent_via_independent_channel,
      preferred_language,
      duress_alert: null,
      import_claim_amount: entry.amount,
      cert_hash: null,
      ...(entry.conflictFields.size > 0
        ? {
            conflict_review: {
              status: 'open' as const,
              detected_at: nowIso,
              source: 'same_file_rows' as const,
              observations: entry.observations.map((o) => ({ source: o.claim_ref, claim_ref: o.claim_ref, facts: { ...o.facts } })),
              disputed_fields: [...entry.conflictFields].sort() as ConsentFactField[],
            },
          }
        : {}),
    });
  }
  return { claims, ledger, skipped, results, consentPolicies, consentConflicts };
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

const ALREADY = 'Already in your queue. Not added twice.';

/** Who may add claims, or a plain refusal. Tenant and role come from the signed-in token only. */
function uploader(req: express.Request, res: express.Response, loginOn: () => boolean) {
  if (!loginOn()) { res.status(403).json({ error: 'Adding claims needs sign-in, and sign-in is off on this server. Ask your administrator to switch it on.', code: 'LOGIN_OFF' }); return null; }
  const user = authUserOf(req)?.user;
  if (!user) { res.status(401).json({ error: 'Sign in to add claims to your queue.', code: 'SIGN_IN_REQUIRED' }); return null; }
  if (!UPLOAD_ROLES.has(user.role)) { res.status(403).json({ error: 'Your role cannot add claims. Ask your administrator or a claims manager.', code: 'ROLE_NOT_ALLOWED' }); return null; }
  return user;
}

const rawBody = express.raw({ type: (req) => !String(req.headers['content-type'] ?? '').toLowerCase().includes('application/json'), limit: MAX_RAW });

export function uploadStoreRoutes(getStore: () => StoreLike, loginOn: () => boolean, freezeIntake?: FreezeIntake, pullForQueue?: PullForQueue, removeHooks?: RemoveHooks): express.Router {
  const r = express.Router();
  // Only these two doors are limited: the rest of /api/intake (connectors, webhooks) has its own rules.
  const limiter = rateLimit({ windowMs: 60_000, limit: 60, standardHeaders: 'draft-8', legacyHeaders: false, keyGenerator: personKey, message: { error: 'Too many uploads in a minute. Wait a minute and try again.', code: 'RATE_LIMITED' } });
  const save = async (user: NonNullable<ReturnType<typeof uploader>>, fileName: string, headers: string[], rawBySourceRow: Map<string, Record<string, string>>, rows: Array<Record<string, string>>, status: string = FILE_STATUS, consentMapped = false) => {
    const store = getStore();
    const existing = new Set(store.getSnapshot().claims_preview.map((c) => c.claim_id));
    const { claims, ledger, skipped, results, consentPolicies, consentConflicts } = rowsToRecords(rows, existing, new Date().toISOString(), status, consentMapped);
    // Provenance: which file each claim arrived in, so a later removal can name its source.
    for (const c of claims) c.routing_source = { ...(c.routing_source ?? {}), source_file: fileName };
    const mergeOutcome = claims.length
      ? await store.addUploadedClaims({ claims, ledger, ...(consentPolicies.length ? { consent_policies: consentPolicies } : {}), ...(consentConflicts.length ? { consent_conflicts: consentConflicts } : {}), actor_role: user.role, actor_id: user.user_id, file_name: fileName })
      : undefined;
    // Freeze the intake snapshot for every claim this file lodged, including ones stored earlier
    // that have no snapshot yet. The first snapshot of a claim is never replaced.
    let intake: FreezeResult | null = null;
    if (freezeIntake) {
      const refs = new Set([...claims.map((c) => c.claim_id), ...skipped.filter((x) => x.reason === ALREADY).map((x) => x.claim_ref)]);
      try { intake = await freezeIntake({ tenant: user.tenant_id, actor: user.user_id, role: user.role }, { file_name: fileName, headers, raw_by_source_row: rawBySourceRow, rows, refs }); }
      catch { intake = null; console.warn('[ClaimTrace] intake snapshot failed during upload; claims saved without a snapshot'); }
    }
    return { claims, skipped, results, intake, consentPolicies, consentConflicts, mergeOutcome };
  };
  // The answer after a save, the same for a file and a connector pull: one line per row with its reason.
  type Saved = Awaited<ReturnType<typeof save>>;
  const savedPayload = (fileName: string, rawBySourceRow: Map<string, Record<string, string>>, report: IngestReport, saved: Saved) => {
    const { claims, skipped, results, intake, consentPolicies, consentConflicts } = saved;
    const allConsentConflicts = [...consentConflicts, ...(saved.mergeOutcome?.consent_conflicts ?? [])];
    const mapping = { columns_mapped: report.columns_mapped, columns_ignored: report.columns_ignored };
    // Rows the reader could not use at all are listed too, so every row of the file has a line.
    // Step 3: a rejected row's own reason (and claim reference, when it has one)
    // reaches the exceptions log as-is — a future date of death must read as that,
    // not as a generic unreadable row.
    const unreadable: RowResult[] = (report.rejected_rows ?? []).map((x) => ({ row: x.source_row, claim_ref: x.claim_ref ?? '', status: 'skipped', reason: x.reason }));
    const allRows = [...results, ...unreadable].sort((a, b) => (a.row ?? 0) - (b.row ?? 0));
    return { ok: true, synthetic: syntheticData(), label: syntheticData() ? 'sample' : 'insurer', file_name: fileName, real_shaped_ids: realShapedIdCount(rawBySourceRow.values()), stored: claims.length, consent_policies_stored: consentPolicies.length, ...(allConsentConflicts.length ? { consent_conflicts: allConsentConflicts } : {}), ...(saved.mergeOutcome?.consent_filled.length ? { consent_policies_updated: saved.mergeOutcome.consent_filled.length, consent_fields_filled: saved.mergeOutcome.consent_filled } : {}), skipped: [...skipped, ...unreadable.map((u) => ({ claim_ref: '', reason: u.reason, row: u.row }))], rows: allRows, rows_read: report.rows_read, max_rows: MAX_STORED_ROWS, ...mapping, ...(report.data_leads?.length ? { data_leads: report.data_leads } : {}), ...(report.assessor_leads?.length ? { assessor_leads: report.assessor_leads } : {}), intake_frozen: intake?.frozen ?? 0, intake_already_frozen: intake?.already_frozen ?? 0, intake_database: intake ? intake.database : null, intake_database_not_ready: !!intake?.database_not_ready, intake_failed: !!freezeIntake && !intake };
  };

  r.post('/store-file', limiter, rawBody, async (req, res) => {
    const user = uploader(req, res, loginOn); if (!user) return;
    const isRaw = Buffer.isBuffer(req.body);
    let fileName = '';
    let buffer: Buffer;
    if (isRaw) {
      try { fileName = decodeURIComponent(String(req.headers['x-file-name'] ?? '')).replace(/[\u0000-\u001f]/g, '_').slice(0, 200); } catch { fileName = ''; }
      fileName = fileName.split(/[\\/]/).pop() ?? ''; // keep the name only: '../../x.csv' is stored and shown as 'x.csv'
      const body: unknown = req.body;
      buffer = body instanceof Buffer ? body : Buffer.alloc(0);
    } else {
      fileName = String(req.body?.file_name ?? '').slice(0, 200);
      fileName = fileName.split(/[\\/]/).pop() ?? '';
      const b64 = String(req.body?.content_base64 ?? '');
      if (b64.length > MAX_B64) return res.status(413).json({ error: 'The file is too large. The limit is 10 MB. Split it into smaller files.', code: 'FILE_TOO_LARGE' });
      const decoded = strictBase64(b64);
      if (!decoded) return res.status(400).json(BAD_BASE64);
      buffer = decoded;
    }
    if (!fileName) return res.status(400).json({ error: 'The file has no name. Pick the file again.', code: 'FILE_NAME_REQUIRED' });
    if (buffer.byteLength > MAX_RAW) return res.status(413).json({ error: 'The file is too large. The limit is 10 MB. Split it into smaller files.', code: 'FILE_TOO_LARGE' });
    if (!buffer.byteLength) return res.status(400).json({ error: `${fileName} is empty. Nothing was added.`, code: 'FILE_EMPTY' });
    if (!/\.(csv|xlsx|xlsm|pdf|png|jpe?g|webp|tiff?)$/i.test(fileName)) return res.status(415).json({ error: `${fileName} is not a file type ClaimTrace reads. Use CSV, Excel (.xlsx), PDF or a scan (PNG, JPG, TIFF).`, code: 'FILE_TYPE' });
    // Column choices a person confirmed on the mapping screen (UX v2 import, step 2). Optional: without
    // it, columns are matched exactly as before. With it, only the confirmed columns are read: nothing is guessed.
    let mappingOverride: Partial<Record<CanonicalColumn, string>> | undefined;
    const rawMapping = req.headers['x-column-mapping'];
    if (typeof rawMapping === 'string' && rawMapping.length) {
      try {
        if (rawMapping.length > 8000) throw new Error('too long');
        const parsed: unknown = JSON.parse(decodeURIComponent(rawMapping));
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not an object');
        const known = new Set<string>(CANONICAL_COLUMNS);
        mappingOverride = {};
        for (const [col, h] of Object.entries(parsed as Record<string, unknown>)) {
          if (!known.has(col) || typeof h !== 'string' || h.length > 200) throw new Error('bad entry');
          mappingOverride[col as CanonicalColumn] = h;
        }
      } catch {
        return res.status(400).json({ error: 'The confirmed column mapping could not be read. Go back to the mapping step and confirm it again. Nothing was added.', code: 'MAPPING_INVALID' });
      }
    }
    try {
      let ingested;
      // Raw records by source row, for the intake-only columns (location, documents, channel).
      let headers: string[] = [];
      const rawBySourceRow = new Map<string, Record<string, string>>();
      const keepRaw = (h: string[], raws: Array<Record<string, string>>, sourceRows?: number[]) => { headers = h; raws.forEach((raw, i) => rawBySourceRow.set(String(sourceRows?.[i] ?? i + 2), raw)); };
      if (/\.csv$/i.test(fileName)) {
        const text = buffer.toString('utf8').replace(/^\uFEFF/, '');
        if (typeof text !== 'string' || text.length > MAX_RAW) return res.status(413).json({ error: 'The file is too large. The limit is 10 MB. Split it into smaller files.', code: 'FILE_TOO_LARGE' });
        ingested = ingestCsvText(text, fileName, parseCsv, mappingOverride);
        const table = parseCsv(text);
        const h = (table[0] ?? []).map((x) => x.trim());
        keepRaw(h, table.slice(1).map((cells) => Object.fromEntries(h.map((k, i) => [k, (cells[i] ?? '').trim()]))));
      }
      else if (/\.xls[xm]$/i.test(fileName)) { const sheet = await rowsFromXlsx(buffer); ingested = ingestClaimRows(sheet.headers, sheet.rows, fileName, sheet.source_rows, mappingOverride); keepRaw(sheet.headers, sheet.rows, sheet.source_rows); }
      else { const parsed = await documentToRows(buffer, fileName); ingested = ingestClaimRows(parsed.headers, parsed.rows, fileName); keepRaw(parsed.headers, parsed.rows); }
      const { rows, report } = ingested;
      const mapping = { columns_mapped: report.columns_mapped, columns_ignored: report.columns_ignored };
      if (rows.length > MAX_STORED_ROWS) return res.status(413).json({ error: `${fileName} has ${rows.length.toLocaleString('en-ZA')} claim rows. One upload can add up to ${MAX_STORED_ROWS.toLocaleString('en-ZA')}. Split the file into smaller files and upload each one. Nothing was added.`, code: 'TOO_MANY_ROWS', rows_found: rows.length, max_rows: MAX_STORED_ROWS, ...mapping });
      if (!report.columns_mapped.some((c) => c.to === 'claim_ref')) return res.status(422).json({ error: `No claim reference column was found in ${fileName}, so no claim can be added. Name a column "claim_ref" or "Claim number". Nothing was added.`, code: 'NO_CLAIM_REF_COLUMN', ...mapping });
      if (!rows.length && !(report.rejected_rows ?? []).length) return res.status(422).json({ error: `${fileName} has a header line but no claim rows under it. Nothing was added.`, code: 'NO_ROWS', ...mapping });
      res.json(savedPayload(fileName, rawBySourceRow, report, await save(user, fileName, headers, rawBySourceRow, rows, FILE_STATUS, report.columns_mapped.some((c) => (CONSENT_FACT_COLUMNS as readonly string[]).includes(c.to)))));
    } catch (e) {
      const msg = String((e as Error).message ?? '');
      if (/needs a header row and at least one claim row/.test(msg)) return res.status(422).json({ error: `${fileName} has a header line but no claim rows under it. Nothing was added.`, code: 'NO_ROWS' });
      if (/^No claim reference column found/.test(msg)) return res.status(422).json({ error: `${msg.slice(0, 380)} Nothing was added.`, code: 'NO_CLAIM_REF_COLUMN' });
      // The PDF's text was read fine — it just is not a claims table. Say so
      // plainly instead of the generic "could not be read" wrapper.
      if (/text was read/.test(msg)) return res.status(422).json({ error: `${msg} Nothing was added.`, code: 'NOT_CLAIMS_TABLE' });
      if (/no readable text layer/.test(msg)) return res.status(422).json({ error: `${msg} Nothing was added.`, code: 'NO_TEXT_LAYER' });
      if (/^This PDF could not be read:/.test(msg)) return res.status(422).json({ error: `${msg} Nothing was added.`, code: 'PDF_UNREADABLE' });
      res.status(400).json({ error: `${fileName} could not be read: ${msg}`.slice(0, 400) + ' Nothing was added.', code: 'FILE_UNREADABLE' });
    }
  });

  // Claims from a connector pull, added to the signed-in organisation's queue. The server reads the
  // connector again (the browser sends only which connector and its address, never claim rows), then
  // saves on the same path, with the same checks, as a file. Made-up claims from a built-in test feed
  // are never added to an organisation working on its own data.
  r.post('/store-pull', limiter, async (req, res) => {
    const user = uploader(req, res, loginOn); if (!user) return;
    if (!pullForQueue) return res.status(503).json({ error: 'Connector pulls cannot be added to the queue on this server. Nothing was added.', code: 'PULL_SAVE_UNAVAILABLE' });
    const b = (req.body ?? {}) as Record<string, unknown>;
    const profileId = typeof b.profile_id === 'string' ? b.profile_id.trim().slice(0, 80) : '';
    const baseUrl = typeof b.base_url === 'string' ? b.base_url.trim().slice(0, 2000) : '';
    if (!profileId) return res.status(400).json({ error: 'Choose the connector to add claims from. Nothing was added.', code: 'PROFILE_REQUIRED' });
    let pulled: Awaited<ReturnType<PullForQueue>>;
    // CT-LOCAL-04: the connector's private-host guard exempts only the app's own mock feed,
    // which it recognises by this same-origin value.
    try { pulled = await pullForQueue({ profile_id: profileId, base_url: baseUrl, ownOrigin: `${req.protocol}://${req.get('host') ?? ''}` }, user.tenant_id); }
    catch (e) {
      const plain = String((e as { plain?: unknown }).plain ?? (e as Error).message ?? '').slice(0, 300);
      return res.status(400).json({ error: `${plain || 'The connector could not be read.'} Nothing was added.`, code: 'PULL_FAILED' });
    }
    if (pulled.sample && insurerData()) return res.status(403).json({ error: 'These are made-up claims from the built-in test feed. They are never added to an organisation working on its own data. Nothing was added.', code: 'TEST_FEED_ON_INSURER_DATA' });
    const { report } = pulled;
    // Number the claims by their place in the pull, so the results table has a row for each line.
    const rows = pulled.rows.map((x, i) => (/^\d+$/.test(String(x.source_row ?? '')) ? x : { ...x, source_row: String(i + 1) }));
    const fileName = pulled.source.replace(/[\u0000-\u001f]/g, '_').slice(0, 200);
    if (rows.length > MAX_STORED_ROWS) return res.status(413).json({ error: `${fileName} returned ${rows.length.toLocaleString('en-ZA')} claims. One pull can add up to ${MAX_STORED_ROWS.toLocaleString('en-ZA')}. Nothing was added.`, code: 'TOO_MANY_ROWS' });
    if (!rows.length) return res.status(422).json({ error: `${fileName} returned no claims. Nothing was added.`, code: 'NO_ROWS' });
    // The connector's mapped rows are the raw record here: a pull has no file columns of its own.
    const headers = [...new Set(rows.flatMap((x) => Object.keys(x)))];
    const rawBySourceRow = new Map(rows.map((x) => [x.source_row, x]));
    res.json(savedPayload(fileName, rawBySourceRow, report, await save(user, fileName, headers, rawBySourceRow, rows, CONNECTOR_STATUS, report.columns_mapped.some((c) => (CONSENT_FACT_COLUMNS as readonly string[]).includes(c.to)))));
  });

  // One claim typed in by hand. Same checks and the same storage path as a file row.
  r.post('/add-claim', limiter, async (req, res) => {
    const user = uploader(req, res, loginOn); if (!user) return;
    const b = (req.body ?? {}) as Record<string, unknown>;
    const field = (k: string, max: number) => (typeof b[k] === 'string' ? (b[k] as string).trim().slice(0, max) : '');
    const raw: Record<string, string> = {
      claim_ref: field('claim_ref', 80), policy_ref: field('policy_ref', 80), amount_zar: field('amount_zar', 30),
      claim_date: field('claim_date', 10), funeral_parlour: field('funeral_parlour', 120),
    };
    if (!raw.claim_ref) return res.status(400).json({ error: 'Type the claim number.', code: 'CLAIM_REF_REQUIRED' });
    if (!/^[A-Za-z0-9][A-Za-z0-9 _./-]{0,63}$/.test(raw.claim_ref)) return res.status(400).json({ error: 'The claim number can use letters, digits, spaces and - _ . / only, up to 64 characters.', code: 'CLAIM_REF_INVALID' });
    if (!raw.amount_zar) return res.status(400).json({ error: 'Type the claim amount in rand, for example 45000.', code: 'AMOUNT_REQUIRED' });
    if (raw.claim_date && !/^\d{4}-\d{2}-\d{2}$/.test(raw.claim_date)) return res.status(400).json({ error: 'Write the claim date as YYYY-MM-DD.', code: 'DATE_INVALID' });
    const headers = Object.keys(raw);
    const ingested = ingestClaimRows(headers, [raw], 'typed-in claim', [1]);
    const { claims, results } = await save(user, 'typed-in claim', headers, new Map([['1', raw]]), ingested.rows, FILE_STATUS, ingested.report.columns_mapped.some((c) => (CONSENT_FACT_COLUMNS as readonly string[]).includes(c.to)));
    const line = results[0] ?? { row: 1, claim_ref: raw.claim_ref, status: 'skipped' as const, reason: 'No readable claim details.' };
    if (!claims.length) return res.status(line.reason === ALREADY ? 409 : 400).json({ error: `${raw.claim_ref}: ${line.reason}`, code: line.reason === ALREADY ? 'ALREADY_IN_QUEUE' : 'CLAIM_REJECTED', rows: [line] });
    res.status(201).json({ ok: true, stored: 1, rows: [line], claim_ref: claims[0].claim_id, amount_zar: claims[0].claim_amount });
  });

  // Remove one claim a person added by hand (owner, 20 Dec 2026: a typed-in test claim could not be taken
  // out again). Guarded like adding one: sign-in on, a signed-in person whose role may add claims, their own
  // organisation's workspace only (the tenant comes from the token, never the request), same-origin, and the
  // same rate limit. Only on a sample-data server: on an insurer's own data, removing a claim record is a
  // records-retention decision for the insurer, so it is refused here. ClaimTrace's own sample claims are
  // never removed this way, and nor is a claim a person has already worked on (a decision, evidence, a
  // recovery case, or an action or payment on its route): that record stays on file. The removal is written
  // to the audit log with who, when and what.
  r.delete('/claims/:ref', limiter, async (req, res, next) => {
    try {
      const user = uploader(req, res, loginOn); if (!user) return;
      if (!syntheticData()) return res.status(403).json({ error: 'Claims are not removed from an organisation\'s own data here. Keeping or deleting a claim record is your records process. Nothing was removed.', code: 'REMOVE_NOT_ON_INSURER_DATA' });
      const ref = String(req.params.ref ?? '').trim();
      const store = getStore();
      const snap = store.getSnapshot();
      const claim = snap.claims_preview.find((c) => c.claim_id === ref);
      if (!claim) return res.status(404).json({ error: `${ref || 'That claim'} is not in your workspace. Nothing was removed.`, code: 'NOT_FOUND' });
      if (!isAddedByPerson(claim)) return res.status(409).json({ error: claim.sample_book === true ? `${ref} is part of the sample book. Use "Remove sample book" to take the sample claims out. Nothing was removed.` : `${ref} was not added by hand, so it is not removed here. Nothing was removed.`, code: 'NOT_ADDED_BY_HAND' });
      const worked = (snap.decisions ?? []).some((d) => d.target_ref === ref) || (snap.evidence_items ?? []).some((e) => e.case_ref === ref)
        || (snap.recovery_cases ?? []).some((rc) => rc.claim_ref === ref) || (removeHooks ? await removeHooks.workDone(ref) : false);
      if (worked) return res.status(409).json({ error: `Someone has already recorded work on ${ref} (a decision, evidence, a recovery case or an action on its route). It stays on file so that record is kept. Nothing was removed.`, code: 'CLAIM_HAS_RECORDED_WORK' });
      if (!store.removeClaims) return res.status(503).json({ error: 'This server cannot remove claims. Nothing was removed.', code: 'REMOVE_UNAVAILABLE' });
      const removed = await store.removeClaims([ref], user.user_id, user.role);
      if (removeHooks) await removeHooks.forget(ref);
      res.json({ ok: true, removed, claim_ref: ref, note: `${ref} was removed from your claims queue. The removal is in the audit log.` });
    } catch (e) { next(e); }
  });

  // Withdraw an imported claim and/or the consent policy it created (owner, 30 Dec 2026: a wrong
  // import must be undoable by the insurer themselves). This is the insurer-data counterpart of the
  // sample-only DELETE above: same guards (sign-in, a role that may add claims, own workspace only,
  // never a sample-book row, never a claim someone has worked on), plus a required reason. The
  // removal is recorded in the audit log under the person's own name and role with the claim and
  // policy references, the source file, the reason, and snapshots of what stood before — the rows
  // stop counting everywhere, the history stays readable.
  r.post('/claims/remove-imported', limiter, async (req, res) => {
    const user = uploader(req, res, loginOn); if (!user) return;
    const store = getStore();
    if (!store.removeImportedRecords) return res.status(503).json({ error: 'This server cannot remove imported records. Nothing was removed.', code: 'REMOVE_UNAVAILABLE' });
    const claimId = String(req.body?.claim_id ?? '').trim().slice(0, 64);
    const policyId = String(req.body?.policy_id ?? '').trim().slice(0, 80);
    const reason = String(req.body?.reason ?? '').trim().slice(0, 500);
    if (reason.length < 4) return res.status(400).json({ error: 'A reason for the removal is required — a few words on why this record is being taken out. Nothing was removed.', code: 'REASON_REQUIRED' });
    if ((!claimId && !policyId) || (claimId && policyId)) return res.status(400).json({ error: 'Remove by claim or by policy, not both at once. Nothing was removed.', code: 'AMBIGUOUS_TARGET' });
    // Route-level work check: actions and payments on a claim's route live outside the
    // store snapshot the command checks, so refuse here first when the hooks know of any.
    if (removeHooks) {
      const snap = store.getSnapshot();
      const targets = claimId ? [claimId] : snap.claims_preview.filter((c) => c.policy_ref === policyId).map((c) => c.claim_id);
      for (const ref of targets) {
        if (await removeHooks.workDone(ref)) return res.status(409).json({ error: `${ref} has a recorded action or payment on its route. It stays on file so that record is kept. Nothing was removed.`, code: 'CLAIM_HAS_RECORDED_WORK' });
      }
    }
    try {
      const result = await store.removeImportedRecords({
        claim_id: claimId || undefined,
        policy_id: policyId || undefined,
        remove_policy: req.body?.remove_policy === true,
        reason,
        actor_role: user.role,
        actor_id: user.user_id,
      });
      if (removeHooks) for (const ref of result.removed_claims) await removeHooks.forget(ref);
      res.json({ ok: true, ...result, note: 'Removed. The removal — with its reason and what stood on the record before — is in the audit log.' });
    } catch (e) {
      res.status(400).json({ error: e instanceof Error ? e.message : 'The record could not be removed. Nothing was removed.' });
    }
  });
  return r;
}
