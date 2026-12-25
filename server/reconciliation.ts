import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { lazyJsPdf, lazyAutoTable } from './lazyModules';
import { authUserOf } from './auth';
import { verifiedPostgresConfig } from './postgresTransport';
import {
  buildProof, claimProofs, deriveClaims, FIELD_LABELS, fmtR, intakeExtrasReader, intakeFromRow, isPersonalField, maskPersonal,
  personalChecks, personalRef, protectPayload, sealEvent, validateLodge, validateOutcome, validateReview, verifyReconChain, withholdPersonal,
  type ClaimState, type EventDraft, type EventKind, type IntakeField, type IntakePayload, type Label, type OutcomePayload, type PersonalPart,
  type PersonalResolver, type ReconEvent, type ValueState,
} from '../src/lib/engine/intakeReconciliation';
import type { EvidenceTag } from '../src/lib/engine/types';
import type { ClaimRow } from '../src/lib/engine/leakageEngine';
import { survivePoolErrors } from './pgPoolErrors';

// Intake snapshot and outcome reconciliation, stored in PostgreSQL only.
// There is no local-file fallback: without a database these routes answer 503.

type Rows<T> = { rows: T[] };
export interface Q { query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<Rows<T>> }
export interface ReconDb extends Q {
  kind: 'postgres' | 'pglite';
  exec(sql: string): Promise<void>;
  tx<T>(fn: (q: Q) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export function pgDb(pool: Pool): ReconDb {
  return {
    kind: 'postgres',
    query: (text, params) => pool.query(text, params as unknown[]) as never,
    exec: async (sql) => { await pool.query(sql); },
    async tx(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const out = await fn({ query: (t, p) => client.query(t, p as unknown[]) as never });
        await client.query('COMMIT');
        return out;
      } catch (e) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw e;
      } finally { client.release(); }
    },
    close: () => pool.end(),
  };
}

/** In-process PostgreSQL (PGlite). For tests and the local preview only. */
export async function pgliteDb(dataDir?: string): Promise<ReconDb> {
  const { PGlite } = await import('@electric-sql/pglite');
  const db = dataDir ? new PGlite(dataDir) : new PGlite();
  await db.waitReady;
  return {
    kind: 'pglite',
    query: (text, params) => db.query(text, params as unknown[]) as never,
    exec: async (sql) => { await db.exec(sql); },
    tx: (fn) => db.transaction((t) => fn({ query: (text, params) => t.query(text, params as unknown[]) as never })),
    close: () => db.close(),
  };
}

/**
 * Opens the reconciliation database. Production uses DATABASE_URL through the
 * TLS-verified config. A local preview may use CLAIMTRACE_DEV_PGLITE_DIR,
 * refused on an insurer-data host. Returns null when neither is set.
 */
export async function openReconciliationDb(env: NodeJS.ProcessEnv = process.env): Promise<ReconDb | null> {
  if (env.DATABASE_URL) return pgDb(survivePoolErrors(new Pool(verifiedPostgresConfig(env.DATABASE_URL, env.CLAIMTRACE_CORE_DB_CA_PEM)), 'identity and workspaces'));
  const dir = env.CLAIMTRACE_DEV_PGLITE_DIR;
  if (dir) {
    if ((env.CLAIMTRACE_DATA_MODE || 'synthetic') === 'insurer') throw Error('RECON_DEV_DB_REFUSED: an insurer-data host needs DATABASE_URL');
    fs.mkdirSync(dir, { recursive: true });
    return pgliteDb(dir);
  }
  return null;
}

const MIGRATION = path.resolve(process.cwd(), 'db/migrations/003_reconciliation.sql');
const RLS_MIGRATION = path.resolve(process.cwd(), 'db/migrations/012_recon_rls.sql');

/** One transaction scoped to one insurer: row-level security shows only that insurer's rows. */
function inTenant<T>(db: ReconDb, tenant: string, fn: (q: Q) => Promise<T>): Promise<T> {
  return db.tx(async (q) => { await q.query("SELECT set_config('app.tenant_id', $1, true)", [tenant]); return fn(q); });
}

type Row = {
  tenant_id: string; seq: number; event_id: string; claim_ref: string; kind: EventKind; label: Label;
  actor_id: string; actor_role: string; evidence_tag: string; title: string; content: string;
  sha256_content: string; prev_chain_hash: string; chain_hash: string; created_at: string;
};

const toEvent = (r: Row): ReconEvent => ({
  evidence_id: r.event_id, org_id: r.tenant_id, case_ref: r.claim_ref, title: r.title, content_summary: r.content,
  evidence_tag: r.evidence_tag as EvidenceTag, source_adapter: 'intake-reconciliation', sha256_content: r.sha256_content,
  prev_chain_hash: r.prev_chain_hash, chain_hash: r.chain_hash, uploader_id: r.actor_id,
  access_authority: 'Claims administration under the insurer contract', custody_log: [{ actor: r.actor_id, action: r.kind, ts: r.created_at }],
  created_at: r.created_at, seq: Number(r.seq), kind: r.kind, label: r.label, actor_role: r.actor_role,
});

/** Days a personal value is kept after capture, or after the claim closes if later. */
export const DEFAULT_PERSONAL_RETENTION_DAYS = 1826;
export function retentionDaysFrom(env: NodeJS.ProcessEnv): number {
  const n = Number(env.CLAIMTRACE_PERSONAL_RETENTION_DAYS);
  return Number.isInteger(n) && n >= 1 && n <= 36500 ? n : DEFAULT_PERSONAL_RETENTION_DAYS;
}

export type PersonalRow = { value_ref: string; field: IntakeField; part: PersonalPart; value: string | null; salt: string | null; erased_at: string | null };

export class ReconStore {
  readonly retentionDays: number;
  constructor(public readonly db: ReconDb, private readonly now: () => Date = () => new Date(), opts: { retentionDays?: number } = {}) {
    this.retentionDays = opts.retentionDays ?? DEFAULT_PERSONAL_RETENTION_DAYS;
  }

  private retainFrom(d: Date): string {
    return new Date(d.getTime() + this.retentionDays * 86400000).toISOString();
  }

  /** Personal values of a tenant (or one claim). Only routes that check the role call this. */
  async personalValues(tenant: string, claimRef?: string): Promise<Map<string, PersonalRow>> {
    const r = await inTenant(this.db, tenant, (q) => claimRef
      ? q.query<PersonalRow>('SELECT value_ref, field, part, value, salt, erased_at FROM recon_personal_values WHERE tenant_id = $1 AND claim_ref = $2', [tenant, claimRef])
      : q.query<PersonalRow>('SELECT value_ref, field, part, value, salt, erased_at FROM recon_personal_values WHERE tenant_id = $1', [tenant]));
    return new Map(r.rows.map((x) => [x.value_ref, x]));
  }

  /** Erases every personal value past its retention date. The chain is not touched. */
  async purgeExpired(): Promise<number> {
    const at = this.now().toISOString();
    // The sweep covers every insurer, so it runs in the service scope (012_recon_rls.sql).
    const r = await this.db.tx(async (q) => {
      await q.query("SELECT set_config('app.identity_scope', 'service', true)");
      return q.query<{ value_ref: string }>(
        `UPDATE recon_personal_values SET value = NULL, salt = NULL, erased_at = $1, erase_reason = 'retention period ended'
         WHERE erased_at IS NULL AND retain_until < $1 RETURNING value_ref`, [at]);
    });
    return r.rows.length;
  }

  async init(): Promise<void> {
    await this.db.exec(fs.readFileSync(MIGRATION, 'utf8'));
    await this.db.exec(fs.readFileSync(RLS_MIGRATION, 'utf8'));
  }

  async events(tenant: string, claimRef?: string): Promise<ReconEvent[]> {
    const r = await inTenant(this.db, tenant, (q) => claimRef
      ? q.query<Row>('SELECT * FROM recon_events WHERE tenant_id = $1 AND claim_ref = $2 ORDER BY seq', [tenant, claimRef])
      : q.query<Row>('SELECT * FROM recon_events WHERE tenant_id = $1 ORDER BY seq', [tenant]));
    return r.rows.map(toEvent);
  }

  /**
   * Appends records to the tenant's chain in one transaction. An intake for a
   * claim that already has one is skipped (the first snapshot stays frozen).
   */
  async append(tenant: string, label: Label, drafts: EventDraft[]): Promise<{ added: ReconEvent[]; skipped: string[] }> {
    return inTenant(this.db, tenant, async (q) => {
      await q.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['recon:' + tenant]);
      const head = await q.query<{ seq: number; chain_hash: string }>('SELECT seq, chain_hash FROM recon_events WHERE tenant_id = $1 ORDER BY seq DESC LIMIT 1', [tenant]);
      let seq = head.rows[0] ? Number(head.rows[0].seq) : 0;
      let prev = head.rows[0]?.chain_hash ?? '0'.repeat(64);
      const intakeRefs = drafts.filter((d) => d.kind === 'intake_captured').map((d) => d.claim_ref);
      const existing = new Set<string>();
      if (intakeRefs.length) {
        const r = await q.query<{ claim_ref: string }>("SELECT claim_ref FROM recon_events WHERE tenant_id = $1 AND kind = 'intake_captured' AND claim_ref = ANY($2::text[])", [tenant, intakeRefs]);
        r.rows.forEach((x) => existing.add(x.claim_ref));
      }
      const added: ReconEvent[] = [];
      const skipped: string[] = [];
      for (const draft of drafts) {
        if (draft.kind === 'intake_captured' && existing.has(draft.claim_ref)) { skipped.push(draft.claim_ref); continue; }
        if (draft.kind === 'intake_captured') existing.add(draft.claim_ref);
        seq += 1;
        const at = this.now();
        // Personal values go to their own table; only their salted hash refs are sealed.
        const { payload, personal } = protectPayload(draft.kind, draft.payload, () => randomBytes(16).toString('hex'));
        for (const v of personal) {
          await q.query(
            `INSERT INTO recon_personal_values (tenant_id, value_ref, claim_ref, field, part, value, salt, created_at, created_by, retain_until)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
            [tenant, v.ref, draft.claim_ref, v.field, v.part, v.value, v.salt, at.toISOString(), draft.actor_id, this.retainFrom(at)],
          );
        }
        if (draft.kind === 'outcome_recorded') {
          // The retention clock restarts when the claim closes.
          await q.query('UPDATE recon_personal_values SET retain_until = GREATEST(retain_until, $3::timestamptz) WHERE tenant_id = $1 AND claim_ref = $2 AND erased_at IS NULL', [tenant, draft.claim_ref, this.retainFrom(at)]);
        }
        const e = sealEvent({ tenant_id: tenant, seq, prev_chain_hash: prev, event_id: 'rec_' + randomUUID(), created_at: at.toISOString(), label, draft: { ...draft, payload } });
        await q.query(
          `INSERT INTO recon_events (tenant_id, seq, event_id, claim_ref, kind, label, actor_id, actor_role, evidence_tag, title, content, sha256_content, prev_chain_hash, chain_hash, created_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
          [tenant, seq, e.evidence_id, e.case_ref, e.kind, e.label, e.uploader_id, e.actor_role, e.evidence_tag, e.title, e.content_summary, e.sha256_content, e.prev_chain_hash, e.chain_hash, e.created_at],
        );
        prev = e.chain_hash;
        added.push(e);
      }
      return { added, skipped };
    });
  }
}

// ---------------- Access ----------------

const READ_ROLES = new Set(['assessor', 'claims_manager', 'investigator', 'senior_investigator', 'head_of_recoveries', 'finance', 'compliance', 'legal', 'insurer_admin']);
const PROOF_ROLES = new Set([...READ_ROLES, 'executive']);
const REVIEW_ROLES = new Set(['assessor', 'claims_manager', 'investigator', 'senior_investigator', 'insurer_admin']);
const ASSESS_ROLES = new Set(['assessor', 'claims_manager', 'insurer_admin']);
const OUTCOME_ROLES = new Set(['claims_manager', 'head_of_recoveries', 'insurer_admin']);
export const LODGE_ROLES = new Set(['assessor', 'investigator', 'senior_investigator', 'claims_manager', 'head_of_recoveries', 'insurer_admin']);
/** Roles that handle the claim and may see personal values. Everyone else sees them masked. */
export const PERSONAL_ROLES = new Set(['assessor', 'claims_manager', 'investigator', 'senior_investigator', 'head_of_recoveries', 'insurer_admin']);

/**
 * Resolver for one reader. Each value is checked against its sealed ref, so a
 * value changed in the side table shows as tampered instead of being trusted.
 */
export function personalResolver(rows: Map<string, PersonalRow>, mode: 'shown' | 'masked'): PersonalResolver {
  return (ref, field, part) => {
    const row = rows.get(ref);
    if (!row || row.erased_at || row.value === null || row.salt === null) return { value: '', state: 'erased' as ValueState };
    if (personalRef(row.salt, field, part, row.value) !== ref) return { value: '', state: 'tampered' as ValueState };
    if (mode === 'shown') return { value: row.value, state: 'shown' as ValueState };
    return { value: part === 'reason' ? '' : maskPersonal(field, row.value), state: 'masked' as ValueState };
  };
}

const DEMO_TENANTS = new Set(['ten_sample_roles', 'ten_bootstrap']);
export const labelForTenant = (tenant: string): Label => (DEMO_TENANTS.has(tenant) || tenant.startsWith('ten_sample') ? 'demo' : 'uploaded');

type Who = { tenant: string; user_id: string; email: string; role: string; label: Label };

function err(res: express.Response, status: number, code: string, error: string) {
  res.status(status).json({ error, code });
}

// ---------------- Upload hook ----------------

export type UploadIntake = {
  file_name: string;
  headers: string[];
  raw_by_source_row: Map<string, Record<string, string>>;
  rows: ClaimRow[];
  refs: Set<string>; // claims the upload accepted
};

export type FreezeResult = { frozen: number; already_frozen: number; database: boolean; database_not_ready?: boolean };

/** Freezes the intake snapshot for every claim an upload accepted. */
export async function freezeUploadIntake(store: ReconStore | null, who: { tenant: string; actor: string; role: string }, u: UploadIntake, unavailable: string | null = null): Promise<FreezeResult> {
  if (!store) return { frozen: 0, already_frozen: 0, database: false, ...(unavailable ? { database_not_ready: true } : {}) };
  const extras = intakeExtrasReader(u.headers);
  const seen = new Set<string>();
  const drafts: EventDraft[] = [];
  for (const row of u.rows) {
    const ref = String(row.claim_ref || '').trim();
    if (!ref || !u.refs.has(ref) || seen.has(ref)) continue;
    seen.add(ref);
    const raw = u.raw_by_source_row.get(String(row.source_row ?? '')) ?? {};
    drafts.push({
      claim_ref: ref.slice(0, 120), kind: 'intake_captured', actor_id: who.actor, actor_role: who.role,
      payload: intakeFromRow(row, { source_file: u.file_name, fallback_source: 'portal', extras: extras(raw) }),
    });
  }
  if (!drafts.length) return { frozen: 0, already_frozen: 0, database: true };
  const { added, skipped } = await store.append(who.tenant, labelForTenant(who.tenant), drafts);
  return { frozen: added.length, already_frozen: skipped.length, database: true };
}

// ---------------- Views ----------------

const summary = (c: ClaimState) => ({
  claim_ref: c.claim_ref, label: c.label, status: c.status, captured_at: c.captured_at, lodged_on: c.lodged_on,
  amount_claimed_zar: c.amount_claimed_zar, product: c.product, source_file: c.source_file,
  fields_captured: c.fields.filter((f) => f.present).length,
  low_confidence: c.fields.filter((f) => f.low_confidence).length,
  awaiting_check: c.fields.filter((f) => f.needs_check && !f.reviews.length).length,
  checked_before_assessment: c.checked_before_assessment,
  variance: c.variance ? { variances: c.variance.variances, leakage: c.variance.leakage, unexplained: c.variance.unexplained, corrected: c.variance.corrected, rand_found_zar: c.variance.rand_found_zar, rand_protected_zar: c.variance.rand_protected_zar } : null,
});

function chainView(events: ReconEvent[]) {
  const v = verifyReconChain(events);
  return { valid: v.valid, records: v.checked_count, head_hash: v.head_hash, merkle_root: v.merkle_root, reason: v.reason };
}

// ---------------- Evidence pack ----------------

const CLASS_LABEL: Record<string, string> = { clean: 'Clean', corrected: 'Corrected', leakage: 'Leakage', unexplained: 'Unexplained', not_proven: 'Not in settlement record' };
const ACTION_LABEL: Record<string, string> = { confirmed: 'Confirmed', corrected: 'Corrected', overridden: 'Overrode' };
/** The evidence pack leaves the system, so personal values are always masked in it. */
const STATE_TEXT: Partial<Record<ValueState, string>> = { erased: 'Erased (retention)', tampered: 'Does not match its sealed hash', withheld: 'Withheld' };
const shown = (field: IntakeField, v: string, state: ValueState = 'shown') =>
  (isPersonalField(field) ? (STATE_TEXT[state] ?? maskPersonal(field, v)) : v) || '—';
const shownReason = (field: IntakeField, reason: string) => (isPersonalField(field) ? 'Held with the personal values, not in this pack' : reason);

/** One address report as the address check hands it over (see server/addressReport.ts). Same organisation only. */
export interface PackAddressReport { check_id: string; address: string; run_by: string; run_at: string; report: { overall: 'clear' | 'check' | 'high'; seen_on: string[]; lines: Array<{ label: string; severity: 'clear' | 'check' | 'high'; sentence: string }> } }
export type AddressReportsHook = (tenant: string, claimRef: string) => PackAddressReport[];
const SEVERITY_WORD = { clear: 'Clear', check: 'Check', high: 'High' } as const;

export function evidencePackPdf(claim: ClaimState, tenantEvents: ReconEvent[], generatedAt: string, generatedBy: string, addressReports: PackAddressReport[] = []): Buffer {
  const d = new (lazyJsPdf())();
  const autoTable = lazyAutoTable();
  const green: [number, number, number] = [11, 122, 74];
  let y = 18;
  const line = (t: string, size = 10, gap = 2, bold = false) => {
    d.setFont('helvetica', bold ? 'bold' : 'normal'); d.setFontSize(size);
    const parts = d.splitTextToSize(t, 182);
    if (y + parts.length * (size / 2 + 1) > 285) { d.addPage(); y = 18; }
    d.text(parts, 14, y); y += parts.length * (size / 2 + 1.5) + gap;
  };
  const table = (head: string[], body: string[][], widths?: Record<number, number>) => {
    autoTable(d, {
      startY: y, head: [head], body, theme: 'grid', margin: { left: 14, right: 14 },
      styles: { fontSize: 7.5, cellPadding: 1.6, overflow: 'linebreak' }, headStyles: { fillColor: green, textColor: 255 },
      columnStyles: Object.fromEntries(Object.entries(widths ?? {}).map(([k, w]) => [k, { cellWidth: w }])),
    });
    y = ((d as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y) + 6;
  };
  const chain = verifyReconChain(tenantEvents);
  const proofs = claimProofs(tenantEvents, claim.claim_ref);

  line('ClaimTrace evidence pack', 17, 1, true);
  line(`Claim ${claim.claim_ref}`, 12, 3, true);
  if (claim.label === 'demo') line('SAMPLE DATA: this claim belongs to a demonstration workspace.', 9, 3, true);
  line(`Generated ${generatedAt.replace('T', ' ').slice(0, 16)} UTC by ${generatedBy}. Status: ${claim.status.replace('_', ' ')}.`, 9, 1);
  line(`Intake frozen ${claim.captured_at.replace('T', ' ').slice(0, 16)} UTC from ${claim.source_file}. Amount claimed ${fmtR(claim.amount_claimed_zar)}.`, 9, 4);

  if (claim.outcome) {
    const o = claim.outcome;
    line('Outcome', 12, 2, true);
    line(`${o.outcome[0].toUpperCase() + o.outcome.slice(1)} on ${o.decided_on}. Paid ${fmtR(o.amount_paid_zar)}${o.amount_due_zar !== null ? `, proven entitlement ${fmtR(o.amount_due_zar)}` : ''}. Settlement record ${o.settlement_ref || 'not given'}. Recorded by ${o.recorded_by}.`, 9, 2);
    if (claim.variance) line(`Variances: ${claim.variance.variances} (${claim.variance.corrected} corrected, ${claim.variance.leakage} leakage, ${claim.variance.unexplained} unexplained). Rand found ${fmtR(claim.variance.rand_found_zar)}. Rand protected ${fmtR(claim.variance.rand_protected_zar)}.`, 9, 4, true);
  } else {
    line('Outcome: not yet recorded. Variances appear once the claim is paid, declined or closed.', 9, 4);
  }

  line('Field by field', 12, 2, true);
  const rows = claim.fields.map((f) => {
    const v = claim.variance?.fields.find((x) => x.field === f.field);
    const r = f.reviews[f.reviews.length - 1];
    return [
      FIELD_LABELS[f.field], f.present ? shown(f.field, f.intake.value, f.intake.value_state) : '—',
      `${f.intake.source}${f.intake.source_basis === 'import_default' ? ' (not stated)' : ''}, ${f.intake.confidence}${f.low_confidence ? ' low' : ''}`,
      r ? `${ACTION_LABEL[r.action]} by ${r.actor_id}, ${r.at.slice(0, 10)}` : f.needs_check ? 'Not checked' : '—',
      v ? (v.class === 'not_proven' ? '—' : shown(f.field, v.proven_value, v.proven_value || !isPersonalField(f.field) ? 'shown' : 'erased')) : '—', v ? v.difference : '—', v ? CLASS_LABEL[v.class] : '—',
      v ? (v.rand_found_zar ? `Found ${fmtR(v.rand_found_zar)}` : v.rand_protected_zar ? `Protected ${fmtR(v.rand_protected_zar)}` : 'R 0') : '—',
    ];
  });
  table(['Field', 'Intake said', 'Source, confidence', 'Human check', 'Outcome proved', 'Difference', 'Class', 'Rand effect'], rows, { 0: 22, 1: 26, 2: 22, 3: 28, 4: 26, 5: 20, 6: 16, 7: 22 });

  const reasons = claim.fields.flatMap((f) => f.reviews.filter((r) => r.action !== 'confirmed').map((r) => [FIELD_LABELS[f.field], ACTION_LABEL[r.action], shown(f.field, r.value, r.value_state), shownReason(f.field, r.reason), `${r.actor_id} (${r.actor_role.replace(/_/g, ' ')})`, r.at.slice(0, 16).replace('T', ' ')]));
  if (reasons.length) { line('Changes and reasons', 12, 2, true); table(['Field', 'Action', 'New value', 'Reason', 'Who', 'When (UTC)'], reasons); }
  if (claim.variance) {
    line('How each rand effect was worked out', 12, 2, true);
    for (const v of claim.variance.fields.filter((x) => x.class === 'corrected' || x.class === 'leakage' || x.class === 'unexplained')) line(`${v.label}: ${v.basis}`, 8.5, 1);
    line('A claim is counted once: the claim total is the largest single field effect, never the sum. Leakage means a rand effect is shown; a mismatch with no rand effect is unexplained and is not counted as leakage.', 8.5, 4);
  }

  // The address report: one page-section per claim, from the latest address check. Leads for a person, never a finding.
  line('Address report', 12, 2, true);
  const latest = addressReports[0];
  if (!latest) {
    line('No address check has been run for this claim yet, so there is no address report.', 9, 4);
  } else {
    line(`${latest.address}. Checked ${latest.run_at.replace('T', ' ').slice(0, 16)} UTC by ${latest.run_by}. Overall: ${SEVERITY_WORD[latest.report.overall]}.`, 9, 2);
    table(['Check', 'Severity', 'What it found'], latest.report.lines.map((l) => [l.label, SEVERITY_WORD[l.severity], l.sentence]), { 0: 38, 1: 18, 2: 126 });
    if (addressReports.length > 1) line(`${addressReports.length - 1} earlier address check${addressReports.length > 2 ? 's' : ''} for this claim ${addressReports.length > 2 ? 'are' : 'is'} kept in ClaimTrace; this pack shows the latest.`, 8.5, 1);
    line('Clear means nothing needs attention, Check means a person should look, High means look before paying. Each line is a lead for a person, never a finding. Thresholds are illustrative, not calibrated. Reuse is counted within this organisation only.', 8, 4);
  }

  line('Hash-chain check', 12, 2, true);
  line(`Chain for this workspace: ${chain.checked_count} records, ${chain.valid ? 'intact' : 'BROKEN: ' + chain.reason}. Merkle root ${chain.merkle_root ?? 'none'}.`, 8.5, 1);
  line('Each record hash is sha256 over the previous hash, the content hash and the record identity, the same rule as the Evidence Vault. Changing or removing any record breaks every hash after it.', 8.5, 3);
  table(['#', 'Record', 'When (UTC)', 'Previous hash', 'This record hash'], proofs.records.map((p) => [String(p.seq), p.kind.replace(/_/g, ' '), p.created_at.slice(0, 19).replace('T', ' '), p.prev_chain_hash, p.chain_hash]), { 0: 8, 1: 26, 2: 26, 3: 61, 4: 61 });
  line('Personal values are masked in this pack: ID numbers and bank accounts show the last four digits, names show initials. They are not in the sealed record either: each record holds a salted hash reference, and the value is kept in a separate access-controlled table until its retention date, then erased. ClaimTrace records decisions made by people; it does not decide claims.', 8, 2);
  return Buffer.from(d.output('arraybuffer'));
}

// ---------------- Routes ----------------

export const DB_NOT_CONNECTED = 'Intake snapshots need the workspace database. Ask your administrator to connect it.';
export const DB_NOT_READY = 'Intake snapshots are not available: the workspace database did not finish setting up. Ask your administrator to check the server log.';

export type LodgeHook = (who: { tenant: string; actor: string }, claimRef: string, fields: Partial<Record<IntakeField, string>>) => Promise<unknown>;
export type CloseHook = (who: { tenant: string; actor: string }, claimRef: string) => Promise<unknown>;

export function reconciliationRoutes(deps: { getStore: () => ReconStore | null; loginOn: () => boolean; today?: () => string; unavailable?: () => string | null; onLodged?: LodgeHook; onClosed?: CloseHook; addressReports?: AddressReportsHook }): express.Router {
  const r = express.Router();
  const today = deps.today ?? (() => new Date().toISOString().slice(0, 10));
  r.use((_q, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });

  const who = (req: express.Request, res: express.Response, roles: Set<string>): Who | null => {
    if (!deps.loginOn()) { err(res, 403, 'SIGN_IN_OFF', 'Intake snapshots need sign-in, which is off on this server.'); return null; }
    const au = authUserOf(req);
    if (!au || au.via !== 'token') { err(res, 401, 'SIGN_IN_REQUIRED', 'Sign in to see intake snapshots.'); return null; }
    if (!roles.has(au.user.role)) { err(res, 403, 'FORBIDDEN', 'Your role cannot do this here.'); return null; }
    return { tenant: au.user.tenant_id, user_id: au.user.user_id, email: au.user.email, role: au.user.role, label: labelForTenant(au.user.tenant_id) };
  };
  const store = (res: express.Response): ReconStore | null => {
    const s = deps.getStore();
    if (!s) {
      if (deps.unavailable?.()) err(res, 503, 'DATABASE_NOT_READY', DB_NOT_READY);
      else err(res, 503, 'DATABASE_NOT_CONNECTED', DB_NOT_CONNECTED);
    }
    return s;
  };
  const refOf = (req: express.Request, res: express.Response): string | null => {
    const ref = String(req.params.ref ?? '');
    if (!ref || ref.length > 120 || /[\u0000-\u001f]/.test(ref)) { err(res, 400, 'BAD_CLAIM_REF', 'That claim number is not valid.'); return null; }
    return ref;
  };
  const claimOf = async (s: ReconStore, w: Who, ref: string, resolve: PersonalResolver = withholdPersonal) => {
    const events = await s.events(w.tenant, ref);
    return deriveClaims(events, resolve)[0] ?? null;
  };
  /** Resolver for the person asking: real values for claim handlers, masked for everyone else. */
  const resolverFor = async (s: ReconStore, w: Who, ref: string) => personalResolver(await s.personalValues(w.tenant, ref), PERSONAL_ROLES.has(w.role) ? 'shown' : 'masked');
  const safe = (fn: (req: express.Request, res: express.Response) => Promise<unknown>) => (req: express.Request, res: express.Response) => {
    fn(req, res).catch(() => { if (!res.headersSent) err(res, 500, 'RECON_FAILED', 'That did not save. Nothing was changed. Try again in a moment.'); });
  };

  r.get('/status', (req, res) => {
    const w = who(req, res, PROOF_ROLES); if (!w) return;
    res.json({ database: !!deps.getStore(), label: w.label, can_see_personal: PERSONAL_ROLES.has(w.role), can_review: REVIEW_ROLES.has(w.role), can_assess: ASSESS_ROLES.has(w.role), can_close: OUTCOME_ROLES.has(w.role), can_lodge: LODGE_ROLES.has(w.role) });
  });

  r.get('/claims', safe(async (req, res) => {
    const w = who(req, res, READ_ROLES); if (!w) return;
    const s = store(res); if (!s) return;
    const events = await s.events(w.tenant);
    const claims = deriveClaims(events).sort((a, b) => b.captured_at.localeCompare(a.captured_at) || a.claim_ref.localeCompare(b.claim_ref));
    res.json({ label: w.label, chain: chainView(events), claims: claims.map(summary) });
  }));

  r.get('/claims/:ref', safe(async (req, res) => {
    const w = who(req, res, READ_ROLES); if (!w) return;
    const s = store(res); if (!s) return;
    const ref = refOf(req, res); if (!ref) return;
    const all = await s.events(w.tenant);
    const claim = deriveClaims(all.filter((e) => e.case_ref === ref), await resolverFor(s, w, ref))[0];
    if (!claim) return err(res, 404, 'NOT_FOUND', 'No intake snapshot for that claim in your workspace.');
    res.json({ claim, chain: chainView(all), proof: claimProofs(all, ref) });
  }));

  r.post('/lodge', safe(async (req, res) => {
    const w = who(req, res, LODGE_ROLES); if (!w) return;
    const s = store(res); if (!s) return;
    const v = validateLodge(req.body, today(), w.user_id);
    if (!v.ok) return err(res, 400, 'INVALID', v.error);
    const out = await s.append(w.tenant, w.label, [{ claim_ref: v.claim_ref, kind: 'intake_captured', payload: v.value, actor_id: w.user_id, actor_role: w.role }]);
    if (out.skipped.length) return err(res, 409, 'ALREADY_FROZEN', 'That claim already has an intake snapshot. It stays frozen; record a check instead.');
    // Party cards are extra: a failure here never undoes the sealed intake.
    if (deps.onLodged) {
      const fields = Object.fromEntries(v.value.fields.map((f) => [f.field, f.value])) as Partial<Record<IntakeField, string>>;
      await deps.onLodged({ tenant: w.tenant, actor: w.user_id }, v.claim_ref, fields).catch(() => console.warn('[ClaimTrace] party cards: capture failed for a lodged claim'));
    }
    res.status(201).json({ ok: true, claim_ref: v.claim_ref, chain_hash: out.added[0].chain_hash });
  }));

  r.post('/claims/:ref/review', safe(async (req, res) => {
    const w = who(req, res, REVIEW_ROLES); if (!w) return;
    const s = store(res); if (!s) return;
    const ref = refOf(req, res); if (!ref) return;
    const claim = await claimOf(s, w, ref);
    if (!claim) return err(res, 404, 'NOT_FOUND', 'No intake snapshot for that claim in your workspace.');
    if (claim.outcome) return err(res, 409, 'CLOSED', 'This claim is closed. Intake checks are locked once the outcome is recorded.');
    const v = validateReview(req.body);
    if (!v.ok) return err(res, 400, 'INVALID', v.error);
    const out = await s.append(w.tenant, claim.label, [{ claim_ref: ref, kind: 'field_reviewed', payload: v.value, actor_id: w.user_id, actor_role: w.role }]);
    res.status(201).json({ ok: true, chain_hash: out.added[0].chain_hash });
  }));

  r.post('/claims/:ref/assessment', safe(async (req, res) => {
    const w = who(req, res, ASSESS_ROLES); if (!w) return;
    const s = store(res); if (!s) return;
    const ref = refOf(req, res); if (!ref) return;
    const claim = await claimOf(s, w, ref);
    if (!claim) return err(res, 404, 'NOT_FOUND', 'No intake snapshot for that claim in your workspace.');
    if (claim.assessment_opened_at || claim.outcome) return err(res, 409, 'ALREADY_OPENED', 'This claim has already reached assessment.');
    const note = String(req.body?.note ?? '').trim().slice(0, 300);
    const out = await s.append(w.tenant, claim.label, [{ claim_ref: ref, kind: 'assessment_opened', payload: { note }, actor_id: w.user_id, actor_role: w.role }]);
    res.status(201).json({ ok: true, chain_hash: out.added[0].chain_hash });
  }));

  r.post('/claims/:ref/outcome', safe(async (req, res) => {
    const w = who(req, res, OUTCOME_ROLES); if (!w) return;
    const s = store(res); if (!s) return;
    const ref = refOf(req, res); if (!ref) return;
    // Outcome roles all handle claims, so the comparison runs on the real values.
    const claim = await claimOf(s, w, ref, personalResolver(await s.personalValues(w.tenant, ref), 'shown'));
    if (!claim) return err(res, 404, 'NOT_FOUND', 'No intake snapshot for that claim in your workspace.');
    if (claim.outcome) return err(res, 409, 'ALREADY_CLOSED', 'The outcome for this claim is already recorded and sealed.');
    const v = validateOutcome(req.body, today());
    if (!v.ok) return err(res, 400, 'INVALID', v.error);
    if (claim.lodged_on && v.value.decided_on < claim.lodged_on) return err(res, 400, 'INVALID', 'The decision date is before the claim was lodged.');
    // Personal fields are compared now, on the real values; only the result is sealed.
    const { checks, unavailable } = personalChecks(claim, v.value.proven);
    if (unavailable.length) return err(res, 409, 'PERSONAL_VALUES_ERASED', `${unavailable.map((f) => FIELD_LABELS[f]).join(', ')}: the intake value was erased or does not match its sealed hash, so it cannot be compared. Leave it blank.`);
    const payload: OutcomePayload = { ...v.value, ...(Object.keys(checks).length ? { personal_checks: checks } : {}) };
    try {
      await s.append(w.tenant, claim.label, [{ claim_ref: ref, kind: 'outcome_recorded', payload, actor_id: w.user_id, actor_role: w.role }]);
      if (deps.onClosed) await deps.onClosed({ tenant: w.tenant, actor: w.user_id }, ref).catch(() => console.warn('[ClaimTrace] party cards: retention restart failed'));
    } catch (e) {
      if (/unique|duplicate/i.test(String((e as Error).message))) return err(res, 409, 'ALREADY_CLOSED', 'The outcome for this claim is already recorded and sealed.');
      throw e;
    }
    const after = await claimOf(s, w, ref, await resolverFor(s, w, ref));
    res.status(201).json({ ok: true, variance: after?.variance ?? null });
  }));

  r.get('/controls', safe(async (req, res) => {
    const w = who(req, res, PROOF_ROLES); if (!w) return;
    const s = store(res); if (!s) return;
    const events = await s.events(w.tenant);
    const claims = deriveClaims(events);
    res.json({ label: w.label, demo_files: claims.filter((c) => c.label === 'demo').length, chain: chainView(events), proof: buildProof(claims) });
  }));

  r.get('/claims/:ref/evidence-pack.pdf', safe(async (req, res) => {
    const w = who(req, res, READ_ROLES); if (!w) return;
    const s = store(res); if (!s) return;
    const ref = refOf(req, res); if (!ref) return;
    const all = await s.events(w.tenant);
    const claim = deriveClaims(all.filter((e) => e.case_ref === ref), await resolverFor(s, w, ref))[0];
    if (!claim) return err(res, 404, 'NOT_FOUND', 'No intake snapshot for that claim in your workspace.');
    const pdf = evidencePackPdf(claim, all, new Date().toISOString(), w.email, deps.addressReports?.(w.tenant, ref) ?? []);
    const safeName = ref.replace(/[^A-Za-z0-9._-]/g, '_');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="ClaimTrace_Evidence_Pack_${safeName}.pdf"`);
    res.send(pdf);
  }));

  return r;
}

// ---------------- Startup ----------------

export type ReconStartup = { store: ReconStore | null; unavailable: string | null; stop: () => void };

/**
 * Opens the database and runs the migration. A failure never stops the
 * server: these routes answer 503 instead, as they do with no database.
 * Personal values past their retention date are erased at start and every
 * few hours after.
 */
export async function startReconciliation(env: NodeJS.ProcessEnv = process.env, opts: { log?: (m: string) => void; openDb?: (env: NodeJS.ProcessEnv) => Promise<ReconDb | null>; purgeEveryMs?: number; sharedDb?: ReconDb | null } = {}): Promise<ReconStartup> {
  const log = opts.log ?? ((m: string) => console.warn(m));
  let db: ReconDb | null = null;
  // A shared connection belongs to the caller: it is used, never closed here.
  const shared = opts.sharedDb !== undefined;
  try {
    db = shared ? opts.sharedDb! : await (opts.openDb ?? openReconciliationDb)(env);
    if (!db) return { store: null, unavailable: null, stop: () => undefined };
    const store = new ReconStore(db, undefined, { retentionDays: retentionDaysFrom(env) });
    await store.init();
    const purge = () => store.purgeExpired().then((n) => { if (n) log(`[ClaimTrace] reconciliation: erased ${n} personal value(s) past retention`); }, () => log('[ClaimTrace] reconciliation: retention erase failed; will retry'));
    await purge();
    const every = opts.purgeEveryMs ?? 6 * 3600 * 1000;
    const timer = every > 0 ? setInterval(() => { void purge(); }, every) : null;
    timer?.unref?.();
    return { store, unavailable: null, stop: () => { if (timer) clearInterval(timer); } };
  } catch (e) {
    const code = String((e as Error)?.message ?? e).split(':')[0].slice(0, 80);
    log(`[ClaimTrace] reconciliation unavailable (${code}); intake snapshot routes answer 503 until the database is fixed`);
    if (!shared) await db?.close().catch(() => undefined);
    return { store: null, unavailable: 'database_not_ready', stop: () => undefined };
  }
}

export type { IntakePayload };
