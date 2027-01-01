import { auditMetadata } from './auditPrivacy';
import type { ConsentConflictRecord, ConsentMergeOutcome } from './uploadStore';
import { insurerData } from './dataMode';
import { trueAuditRole } from './auditActor';
import fs from 'node:fs';
import { dataPath } from './dataPaths';
import path from 'node:path';
import type { WorkspaceRepo, WorkspaceKind } from './workspaceDb';
import { createHash, randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { verifiedPostgresConfig } from './postgresTransport';
import { survivePoolErrors } from './pgPoolErrors';
import { writeLocalSnapshot } from './localSnapshotFile';
import { cloneCommandData } from './storeCommandData';
import { classifyEvidenceBinding, type EvidenceBindingDeclaration } from './evidenceClaimBinding';
import {
  buildSeedEvidenceVault,
  COMPLIANCE_GUARDRAILS,
  DEFAULT_ORG_ID,
  SYNTHETIC_CLAIMS_PREVIEW,
  SYNTHETIC_CONSENT_POLICIES,
  SYNTHETIC_LEDGER_ENTRIES,
  SYNTHETIC_RECOVERY_CASES,
  SYNTHETIC_USERS,
} from '../db/seeds/syntheticData';
import type {
  AuditLogRecord,
  ClaimAgentBrief,
  ClaimAgentId,
  ClaimAgentProposalRecord,
  ClaimAgentRunRecord,
  ClaimPreviewRecord,
  ConsentFactField,
  ConsentFactObservation,
  ConsentFactValue,
  ConsentPolicyInput,
  EvidenceItemRecord,
  EvidenceTag,
  HumanDecisionRecord,
  KpiAuditNoteRecord,
  LedgerEntryInput,
  RecoveryCaseInput,
  RoleId,
} from '../src/lib/engine/types';
import { normalizeKpiAuditNoteContent } from '../src/lib/engine/popia';
import {
  computeChainHash,
  computeContentHash,
  GENESIS_CHAIN_HASH,
  orderByChainLinks,
  VALID_EVIDENCE_TAGS,
  verifyEvidenceChain,
} from '../src/lib/engine/vault';
import {
  evaluateAnomalyThresholdAlerts,
  type AnomalyAlertRecord,
} from '../src/lib/engine/anomaly';
import { evaluateConsentPolicy } from '../src/lib/engine/consent';
import {
  buildSeedApprovalWorkflows,
  buildSignatureCanonicalPayload,
  DEFAULT_ATTESTATION_BY_ROLE,
  deriveWorkflowStatus,
  ROLE_TO_LABEL,
  validateDualFactorApprovalInput,
  type ApprovalSignerRole,
  type LedgerApprovalWorkflowRecord,
  type StakeholderDigitalSignature,
} from '../src/lib/engine/approvalWorkflow';
import {
  canRoleApproveAgentProposal,
  getClaimAgentById,
  type ProposedHumanActionDraft,
} from '../src/lib/engine/claimsAgents';
import { evaluateClaimTimers } from '../src/lib/engine/timers';
import { lintOutboundMessage } from '../src/lib/engine/lint';
import { buildSeedAgentTelemetry } from '../src/lib/engine/agentAnalytics';
import { ADAPTER_INVENTORY } from '../src/lib/adapters';
import { EvidenceOriginals, type OriginalFileVerifyOutcome } from './evidenceOriginals';

function sha256Hex(input: string): string {
  return createHash('sha256').update(input).digest('hex');
}

const sha256Bytes = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

export interface AppStateSnapshot {
  org_id: string;
  org_name: string;
  residency_region: string;
  psi_phase3_unlocked: false;
  recovery_cases: RecoveryCaseInput[];
  ledger_entries: LedgerEntryInput[];
  consent_policies: ConsentPolicyInput[];
  claims_preview: ClaimPreviewRecord[];
  evidence_items: EvidenceItemRecord[];
  decisions: HumanDecisionRecord[];
  audit_log: AuditLogRecord[];
  tamper_backup_items: EvidenceItemRecord[] | null;
  anomaly_threshold_pct: number;
  anomaly_alerts: AnomalyAlertRecord[];
  kpi_audit_notes: KpiAuditNoteRecord[];
  approval_workflows: Record<string, LedgerApprovalWorkflowRecord>;
  agent_runs: ClaimAgentRunRecord[];
  agent_proposals: ClaimAgentProposalRecord[];
}

// Structural validation only, not financial/evidence/approval authenticity.
// Incomplete historical snapshots require explicit reviewed recovery, not seeds.
export const EVIDENCE_ORIGINAL_READ = 'EVIDENCE_ORIGINAL_READ';
export type EvidenceReadRow = { audit_id: string; at: string; reader_id: string; reader_role: string; reader_name: string | null; evidence_id: string; evidence_title: string | null; filename: string | null; binary_sha256: string | null };
/** The audit list keeps the latest 150 rows. Original-file downloads are kept apart (latest 500), so a busy
 * day of page views cannot push "who downloaded this original" out of the claim's audit trail. */
export function keepAuditRows(rows: AuditLogRecord[]): AuditLogRecord[] {
  const reads = new Set(rows.filter((a) => a.action === EVIDENCE_ORIGINAL_READ).slice(0, 500));
  const others = new Set(rows.filter((a) => a.action !== EVIDENCE_ORIGINAL_READ).slice(0, 150));
  return rows.filter((a) => reads.has(a) || others.has(a));
}

function assertLocalCoreShape(value: unknown, orgId: string): asserts value is AppStateSnapshot {
  const object = (v: unknown): v is Record<string, unknown> => Boolean(v && typeof v === 'object' && !Array.isArray(v));
  const records = (v: unknown) => Array.isArray(v) && v.every(object);
  if (!object(value) || value.org_id !== orgId || value.psi_phase3_unlocked !== false) throw Error();
  for (const field of ['org_name', 'residency_region']) if (typeof value[field] !== 'string' || !value[field]) throw Error();
  for (const field of ['recovery_cases', 'ledger_entries', 'consent_policies', 'claims_preview', 'evidence_items', 'decisions', 'audit_log', 'anomaly_alerts', 'kpi_audit_notes', 'agent_runs', 'agent_proposals']) if (!records(value[field])) throw Error();
  if (value.tamper_backup_items !== null && !records(value.tamper_backup_items)) throw Error();
  if (typeof value.anomaly_threshold_pct !== 'number' || !Number.isFinite(value.anomaly_threshold_pct) || value.anomaly_threshold_pct < 5 || value.anomaly_threshold_pct > 100) throw Error();
  if (!object(value.approval_workflows) || !Object.values(value.approval_workflows).every(object)) throw Error();
}

const DATA_DIR = dataPath();
const STATE_FILE = path.join(DATA_DIR, 'nahashield-state.json');

// With DATABASE_URL set, every non-original workspace store reads and writes
// its row in workspace_state (server/workspaceDb.ts) instead of a JSON file.
let sharedWorkspaceDb: WorkspaceRepo | null = null;
export function attachWorkspaceDb(repo: WorkspaceRepo | null): void { sharedWorkspaceDb = repo; }

/** A ledger row an older upload build created for an undecided claim. Never counts anywhere. */
export function isUploadPlaceholder(e: { entry_id: string; human_confirmed: boolean; forensics_signoff: boolean; finance_signoff: boolean }): boolean {
  return e.entry_id.startsWith('UPL-') && !e.human_confirmed && !e.forensics_signoff && !e.finance_signoff;
}

/**
 * The core store's PostgreSQL migrations, in the order they run on every start (DATABASE_URL).
 * claims_preview is this store's table: 001 creates it, so the columns the store itself writes
 * (016 routing_source, 017 sample_book) are added here too, straight after, on the same database.
 * They used to run only from migrateCoreDb (server/coreDb.ts), which also opens databases where
 * the store never created claims_preview, so it failed there with "relation claims_preview does
 * not exist" (CI red since #106).
 */
export const CORE_STORE_MIGRATIONS: readonly string[] = [
  '001_initial_schema.sql',
  '002_evidence_originals.sql',
  '006_core_tables_rls.sql',
  // F-15: audit_log append-only (after 006, which would otherwise re-create a FOR ALL policy).
  '013_audit_append_only.sql',
  '016_claims_routing_source.sql',
  '017_claims_sample_book.sql',
  '020_consent_facts_nullable.sql',
  '021_consent_conflict_review.sql',
  '022_evidence_binding_kind.sql',
  '023_evidence_originals_store.sql',
];


/** Fact fields merged field-by-field across uploads: unknown fills, explicit disagreement conflicts. */
const CONSENT_FACT_FIELDS = [
  'proposer_ne_assured', 'payer_ne_assured', 'cover_amount', 'accidental_multiplier',
  'cover_increase_12m', 'unrelated_lives_same_payer', 'beneficiary_relationship',
  'independent_contact_on_file', 'consent_record_exists', 'consent_via_independent_channel',
  'preferred_language', 'duress_alert',
] as const;
/** Provenance fields: filled when unknown, never a conflict (a later claim on the same policy legitimately carries its own amount). */
const CONSENT_FILL_ONLY_FIELDS = ['import_claim_amount', 'cert_hash'] as const;
const CONSENT_PLACEHOLDERS: Record<string, string> = {
  product_type: 'Imported policy',
  proposer_alias: 'Proposer not named in file',
  payer_alias: 'Payer not named in file',
  assured_alias: 'No name in the file',
};

/**
 * Merge a later upload's consent facts into the stored record for the same policy.
 * Unknown (null) stored facts are filled from the new file; explicit facts that
 * DISAGREE are reported as conflicts and the stored value is kept — a confirmed
 * fact is never overwritten silently. Descriptive placeholders ("Payer not named
 * in file" and the like) may be replaced by real values from a later file.
 */
export function mergeConsentPolicy(
  existing: ConsentPolicyInput,
  incoming: ConsentPolicyInput,
  opts: { incomingClaimRefs?: string[]; nowIso?: string } = {},
): { merged: ConsentPolicyInput; filled: string[]; conflicts: Array<{ field: string; existing: unknown; incoming: unknown }> } {
  const merged: ConsentPolicyInput = { ...existing };
  const e = existing as unknown as Record<string, unknown>;
  const i = incoming as unknown as Record<string, unknown>;
  const m = merged as unknown as Record<string, unknown>;
  const filled: string[] = [];
  const conflicts: Array<{ field: string; existing: unknown; incoming: unknown }> = [];
  const nowIso = opts.nowIso ?? new Date().toISOString();
  // The conflict is computed from what each side ASSERTED, not from the stored
  // values alone: while a conflict is open the stored disputed facts are null
  // (unknown), so the observations carry the evidence. A later file can fill
  // still-unknown facts and can add its assertion to an open conflict, but it
  // can never settle one — only a recorded human decision can.
  const snapshot = (policy: ConsentPolicyInput): ConsentFactObservation['facts'] =>
    Object.fromEntries(CONSENT_FACT_FIELDS.map((f) => [f, (policy as unknown as Record<string, unknown>)[f] ?? null])) as ConsentFactObservation['facts'];
  const eBlock = existing.conflict_review;
  const iBlock = incoming.conflict_review;
  const existingObs: ConsentFactObservation[] = eBlock?.status === 'open'
    ? eBlock.observations
    : [{ source: 'On record', facts: snapshot(existing) }];
  const incomingObs: ConsentFactObservation[] = iBlock?.status === 'open'
    ? iBlock.observations
    : [{
        source: opts.incomingClaimRefs?.length ? opts.incomingClaimRefs.join(', ') : 'Later file',
        ...(opts.incomingClaimRefs?.length ? { claim_ref: opts.incomingClaimRefs[0] } : {}),
        facts: snapshot(incoming),
      }];
  const seenObs = new Set<string>();
  const observations: ConsentFactObservation[] = [];
  for (const obs of [...existingObs, ...incomingObs]) {
    const key = JSON.stringify(obs.facts);
    if (!seenObs.has(key)) { seenObs.add(key); observations.push(obs); }
  }
  const disputed = CONSENT_FACT_FIELDS.filter((f) => new Set(observations.map((o) => o.facts[f]).filter((v) => v !== null && v !== undefined)).size > 1);
  const disputedSet = new Set<string>(disputed);
  for (const field of CONSENT_FACT_FIELDS) {
    const ev = e[field];
    const iv = i[field];
    if (disputedSet.has(field)) {
      const existingVal = existingObs.map((o) => o.facts[field]).find((v) => v !== null && v !== undefined);
      const incomingVal = incomingObs.map((o) => o.facts[field]).find((v) => v !== null && v !== undefined);
      if (existingVal !== undefined && incomingVal !== undefined && existingVal !== incomingVal) {
        conflicts.push({ field, existing: existingVal, incoming: incomingVal });
      }
      m[field] = null; // in dispute: reads unknown until a person decides
    } else if ((ev === null || ev === undefined) && iv !== null && iv !== undefined) {
      m[field] = iv;
      filled.push(field);
    }
  }
  if (disputed.length > 0) {
    const history = [...(eBlock?.history ?? [])];
    if (eBlock?.status === 'resolved' && eBlock.resolution) history.push(eBlock.resolution);
    merged.conflict_review = {
      status: 'open',
      detected_at: eBlock?.status === 'open' ? eBlock.detected_at : nowIso,
      source: eBlock?.source ?? iBlock?.source ?? 'reimport',
      observations,
      disputed_fields: disputed,
      ...(history.length ? { history } : {}),
    };
  } else if (eBlock) {
    merged.conflict_review = eBlock;
  } else {
    delete merged.conflict_review;
  }
  for (const field of CONSENT_FILL_ONLY_FIELDS) {
    const ev = e[field];
    const iv = i[field];
    if ((ev === null || ev === undefined) && iv !== null && iv !== undefined) {
      m[field] = iv;
      filled.push(field);
    }
  }
  for (const field of ['product_type', 'proposer_alias', 'assured_alias', 'payer_alias', 'contact_source'] as const) {
    const ev = e[field];
    const iv = i[field];
    const placeholder = CONSENT_PLACEHOLDERS[field];
    const evText = typeof ev === 'string' ? ev : '';
    const ivText = typeof iv === 'string' ? iv : '';
    if (ivText && (evText === '' || (placeholder !== undefined && evText === placeholder)) && ivText !== placeholder) {
      m[field] = ivText;
      filled.push(field);
    }
  }
  return { merged, filled, conflicts };
}

export class NahaShieldStore {
  private state: AppStateSnapshot;
  private pool: Pool | null = null;
  private failureLatched = false;
  private proposalReviewsInFlight = new Set<string>();
  public dbMode: 'postgres' | 'local-persistent' = 'local-persistent';
  /** Clock for SLA timers. Real time in the app; tests may set a fixed clock. */
  public now: () => Date = () => new Date();

  private stateFile:string;
  private workspaceId:string;
  private originals = new EvidenceOriginals();
  // Tenant and visitor workspaces live in PostgreSQL when a database is attached
  // (see server/workspaceDb.ts); the JSON file is then never read or written.
  private wsRepo: WorkspaceRepo | null = null;
  private wsKind: WorkspaceKind = 'visitor';
  private wsVersion = 0;
  private wsWrites: Promise<void> = Promise.resolve();
  constructor(workspaceId='original', opts?: { empty?: boolean; orgName?: string; kind?: WorkspaceKind }) {
    if(!/^(original|ws_[a-f0-9]{32})$/.test(workspaceId))throw Error('Invalid workspace');
    this.workspaceId=workspaceId;
    if (workspaceId !== 'original') { this.wsRepo = sharedWorkspaceDb; this.wsKind = opts?.kind ?? (opts?.empty ? 'tenant' : 'visitor'); }
    this.stateFile=workspaceId==='original'?STATE_FILE:path.join(DATA_DIR,'workspaces',workspaceId+'.json');
    this.state = this.createInitialSeedState();
    if(workspaceId!=='original'){
      this.state=JSON.parse(JSON.stringify(this.state).split(DEFAULT_ORG_ID).join(workspaceId));
      this.state.org_name='Private sample workspace';
      if(opts?.empty){
        // A self-service organisation starts with nothing: no sample claims, cases, ledger or evidence.
        const st=this.state;
        st.org_name=(opts.orgName||'New organisation').slice(0,120);
        st.recovery_cases=[];st.ledger_entries=[];st.consent_policies=[];st.claims_preview=[];st.evidence_items=[];
        st.decisions=[];st.audit_log=[];st.tamper_backup_items=null;st.anomaly_alerts=[];st.kpi_audit_notes=[];
        st.approval_workflows={};st.agent_runs=[];st.agent_proposals=[];
      }
      let prev=GENESIS_CHAIN_HASH;
      for(const item of this.state.evidence_items){item.sha256_content=computeContentHash(item.content_summary);item.prev_chain_hash=prev;item.chain_hash=computeChainHash(item);prev=item.chain_hash;}

    }
  }

  private assertUsable(): void {
    if (this.failureLatched) throw Error('STORE_UNAVAILABLE: failure requires verified reload in a new instance; same-instance retry refused');
  }

  assertAvailable(): void {
    this.assertUsable();
  }

  private createInitialSeedState(): AppStateSnapshot {
    const now = new Date().toISOString();
    const consentPolicies = structuredClone(SYNTHETIC_CONSENT_POLICIES);
    const defaultThreshold = 75;
    const initialAlerts = evaluateAnomalyThresholdAlerts({
      policies: consentPolicies,
      thresholdPct: defaultThreshold,
      existingAlerts: [],
      nowIso: now,
    }).alerts;

    const ledgerEntries = structuredClone(SYNTHETIC_LEDGER_ENTRIES);
    const claimsPreview = structuredClone(SYNTHETIC_CLAIMS_PREVIEW);
    const evidenceItems = buildSeedEvidenceVault();
    const seededAgentTelemetry = buildSeedAgentTelemetry({
      claims: claimsPreview,
      evidenceItems,
      adapters: ADAPTER_INVENTORY,
    });

    return {
      org_id: DEFAULT_ORG_ID,
      org_name: 'UbuntuShield Life & Funeral (Sample Partner)',
      residency_region: process.env.NAHASHIELD_REGION || (insurerData() ? 'not-stated' : 'demo-render-sample-only'),
      psi_phase3_unlocked: false,
      recovery_cases: structuredClone(SYNTHETIC_RECOVERY_CASES),
      ledger_entries: ledgerEntries,
      consent_policies: consentPolicies,
      claims_preview: claimsPreview,
      evidence_items: evidenceItems,
      decisions: [
        {
          decision_id: 'DEC-0001',
          org_id: DEFAULT_ORG_ID,
          target_type: 'recovery_route',
          target_ref: 'SYN-RC-004',
          selected_action: 'Civil Delict (Masindi check) + CPA s300 (asset-verified) + AFU Pack',
          reviewer_id: 'usr_legal_01',
          reviewer_role: 'legal_recoveries',
          objective_reasons: [
            'WinDeed title verified freehold value R1.85m vs R320k bond',
            'CIPC confirms defendant beneficial ownership',
            'Counsel confirmed 60-day s300(5)(b) civil bar timeline',
          ],
          counsel_note: 'Proceed with summons & preserve AFU POCA s38 referral pack.',
          decided_at: '2026-10-14T10:30:00.000Z',
        },
      ],
      audit_log: [
        {
          audit_id: 'AUD-0001',
          org_id: DEFAULT_ORG_ID,
          actor_role: 'compliance_dpo',
          actor_id: 'usr_compliance_01',
          action: 'SEED_INITIALIZED',
          object_type: 'org_config',
          object_id: DEFAULT_ORG_ID,
          details: { mode: 'synthetic_only', pii_present: false },
          created_at: now,
        },
      ],
      tamper_backup_items: null,
      anomaly_threshold_pct: defaultThreshold,
      anomaly_alerts: initialAlerts,
      kpi_audit_notes: [],
      approval_workflows: buildSeedApprovalWorkflows(ledgerEntries, sha256Hex),
      agent_runs: seededAgentTelemetry.runs,
      agent_proposals: seededAgentTelemetry.proposals,
    };
  }

  async init(): Promise<void> {
    this.assertUsable();
    try { await this.initialize(); }
    catch (error) { this.failureLatched = true; throw error; }
  }

  private async initialize(): Promise<void> {
    if (process.env.DATABASE_URL && this.workspaceId==='original') {
      try {
        // Row-level security (006): every connection of this store is bound to its one
        // organisation when it opens (a startup setting, before any query can run), so the
        // database itself refuses other organisations' rows. The id is a fixed constant.
        if (!/^[a-z0-9_]+$/.test(DEFAULT_ORG_ID)) throw Error('Invalid organisation id');
        this.pool = survivePoolErrors(new Pool({ ...verifiedPostgresConfig(process.env.DATABASE_URL, process.env.CLAIMTRACE_CORE_DB_CA_PEM), options: `-c app.org_id=${DEFAULT_ORG_ID}` }), 'core store');
        // The store's own tables, in order (CORE_STORE_MIGRATIONS). Each file is safe to run on every start.
        for (const file of CORE_STORE_MIGRATIONS) {
          await this.pool.query(fs.readFileSync(path.resolve(process.cwd(), 'db/migrations', file), 'utf8'));
        }
        await this.seedPostgresIfEmpty();
        await this.loadFromPostgres();
        this.ensureAnomalyStateInitialized();
        this.dbMode = 'postgres';
        return;
      } catch {
        if (this.pool) await this.pool.end().catch(() => undefined);
        this.pool = null;
        // A configured DB must never silently downgrade to local seed/files.
        // Fixed text avoids logging URLs, passwords or server error payloads.
        throw Error('POSTGRES_STARTUP_FAILED: configured core database could not initialize; local fallback refused');
      }
    }

    if (this.wsRepo) { await this.initializeFromWorkspaceDb(this.wsRepo); return; }

    // Only a genuinely absent file permits first-run synthetic seeding.
    // Open directly: existsSync treats dangling symlinks as missing.
    let fd: number;
    try { fd = fs.openSync(this.stateFile, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        try { this.persistLocal(true); return; }
        catch { throw Error('LOCAL_STATE_UNAVAILABLE: first-run state creation failed; existing bytes were not replaced'); }
      }
      throw Error('LOCAL_STATE_UNAVAILABLE: state could not be opened; original bytes preserved');
    }
    try {
      if (!fs.fstatSync(fd).isFile()) throw Error();
      const raw = new TextDecoder('utf-8', { fatal: true }).decode(fs.readFileSync(fd));
      const parsed: unknown = JSON.parse(raw);
      assertLocalCoreShape(parsed, this.state.org_id);
      this.state = parsed;
      // Retain existing synthetic compatibility logic; not original-byte or
      // historical approval authentication and never a corrupt-JSON fallback.
      if(this.workspaceId!=='original'&&!verifyEvidenceChain(this.state.evidence_items).valid){
        const old=structuredClone(this.state.evidence_items);for(const item of old)item.org_id=DEFAULT_ORG_ID;
        if(verifyEvidenceChain(old).valid){let prev=GENESIS_CHAIN_HASH;for(const item of this.state.evidence_items){item.prev_chain_hash=prev;item.chain_hash=computeChainHash(item);prev=item.chain_hash;}await this.persistLocal();}
      }
      if (this.ensureAnomalyStateInitialized()) await this.persistLocal();
    } catch {
      throw Error('LOCAL_STATE_UNAVAILABLE: existing state could not be loaded; automatic reseeding refused');
    } finally { fs.closeSync(fd); }
  }

  private async initializeFromWorkspaceDb(repo: WorkspaceRepo): Promise<void> {
    let row;
    try { row = await repo.load(this.workspaceId); }
    catch { throw Error('WORKSPACE_DB_UNAVAILABLE: workspace could not be read; no file fallback'); }
    if (!row) {
      // Only a genuinely absent row permits first-run seeding.
      try { await repo.create(this.workspaceId, this.wsKind, JSON.stringify(this.state)); this.wsVersion = 1; this.dbMode = 'postgres'; return; }
      catch { throw Error('WORKSPACE_DB_UNAVAILABLE: first-run workspace could not be stored'); }
    }
    try {
      assertLocalCoreShape(row.state, this.state.org_id);
    } catch {
      throw Error('WORKSPACE_DB_UNAVAILABLE: stored workspace failed its shape check; automatic reseeding refused');
    }
    this.state = row.state;
    this.wsVersion = row.version;
    this.dbMode = 'postgres';
    // Same compatibility repair as the file loader, for workspaces imported from older files.
    if(!verifyEvidenceChain(this.state.evidence_items).valid){
      const old=structuredClone(this.state.evidence_items);for(const item of old)item.org_id=DEFAULT_ORG_ID;
      if(verifyEvidenceChain(old).valid){let prev=GENESIS_CHAIN_HASH;for(const item of this.state.evidence_items){item.prev_chain_hash=prev;item.chain_hash=computeChainHash(item);prev=item.chain_hash;}await this.persistLocal();}
    }
    if (this.ensureAnomalyStateInitialized()) await this.persistLocal();
  }

  private ensureAnomalyStateInitialized(): boolean {
    this.assertUsable();
    let changed = false;
    if (
      typeof this.state.anomaly_threshold_pct !== 'number' ||
      !Number.isFinite(this.state.anomaly_threshold_pct)
    ) {
      this.state.anomaly_threshold_pct = 75;
      changed = true;
    }
    if (!Array.isArray(this.state.anomaly_alerts)) {
      this.state.anomaly_alerts = evaluateAnomalyThresholdAlerts({
        policies: this.state.consent_policies,
        thresholdPct: this.state.anomaly_threshold_pct,
        existingAlerts: [],
      }).alerts;
      changed = true;
    }
    if (!Array.isArray(this.state.kpi_audit_notes)) {
      this.state.kpi_audit_notes = [];
      changed = true;
    }
    if (
      !this.state.approval_workflows ||
      typeof this.state.approval_workflows !== 'object'
    ) {
      this.state.approval_workflows = buildSeedApprovalWorkflows(
        this.state.ledger_entries,
        sha256Hex,
      );
      changed = true;
    } else {
      const seeded = buildSeedApprovalWorkflows(
        this.state.ledger_entries,
        sha256Hex,
      );
      for (const entry of this.state.ledger_entries) {
        if (!this.state.approval_workflows[entry.entry_id]) {
          this.state.approval_workflows[entry.entry_id] = seeded[entry.entry_id];
          changed = true;
        }
      }
    }
    if (
      !Array.isArray(this.state.agent_runs) ||
      !Array.isArray(this.state.agent_proposals) ||
      (this.state.agent_runs.length === 0 &&
        this.state.agent_proposals.length === 0)
    ) {
      const seededTelemetry = buildSeedAgentTelemetry({
        claims: this.state.claims_preview,
        evidenceItems: this.state.evidence_items,
        adapters: ADAPTER_INVENTORY,
      });
      this.state.agent_runs = seededTelemetry.runs;
      this.state.agent_proposals = seededTelemetry.proposals;
      changed = true;
    }
    return changed;
  }

  private async seedPostgresIfEmpty(): Promise<void> {
    if (!this.pool) return;
    await this.pool.query(
      `INSERT INTO org_config (org_id, org_name, residency_region)
       VALUES ($1, $2, $3)
       ON CONFLICT (org_id) DO NOTHING`,
      [
        DEFAULT_ORG_ID,
        'UbuntuShield Life & Funeral (Sample Partner)',
        process.env.NAHASHIELD_REGION || (insurerData() ? 'not-stated' : 'demo-render-sample-only'),
      ],
    );

    for (const u of SYNTHETIC_USERS) {
      await this.pool.query(
        `INSERT INTO users (user_id, org_id, display_name, role)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (user_id) DO NOTHING`,
        [u.user_id, DEFAULT_ORG_ID, u.display_name, u.role],
      );
    }

    const { rows } = await this.pool.query(
      'SELECT COUNT(*)::int AS cnt FROM loss_register WHERE org_id = $1',
      [DEFAULT_ORG_ID],
    );
    if (rows[0].cnt === 0) {
      for (const c of SYNTHETIC_RECOVERY_CASES) {
        await this.pool.query(
          `INSERT INTO loss_register (
            case_id, org_id, policy_ref, claim_ref, defendant_alias, payout_date,
            original_payout, fraud_basis, title_type, primary_residence,
            est_sale_proceeds, senior_bonds, municipal_arrears, legal_costs,
            employment, ring_flag, registered_owner, legal_owner, beneficial_owner,
            assigned_owner, s300_deadline, status
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22)
          ON CONFLICT (case_id) DO NOTHING`,
          [
            c.case_id,
            DEFAULT_ORG_ID,
            c.policy_ref,
            c.claim_ref,
            c.defendant_alias,
            c.payout_date,
            c.original_payout,
            c.fraud_basis,
            c.title_type,
            c.primary_residence,
            c.est_sale_proceeds,
            c.senior_bonds,
            c.municipal_arrears,
            c.legal_costs,
            c.employment,
            c.ring_flag,
            c.registered_owner ?? c.defendant_alias,
            c.legal_owner ?? c.defendant_alias,
            c.beneficial_owner ?? c.defendant_alias,
            c.assigned_owner ?? 'Adv. N. van der Merwe',
            c.s300_deadline ?? null,
            c.status ?? 'Triaged',
          ],
        );
      }

      for (const l of SYNTHETIC_LEDGER_ENTRIES) {
        await this.pool.query(
          `INSERT INTO ledger_entries (
            entry_id, org_id, case_ref, basis, event_type, description,
            amount_at_stake, legal_costs, flagged_before_payout, existing_controls_flagged,
            human_confirmed, bank_reconciled, forensics_signoff, forensics_signoff_by,
            finance_signoff, finance_signoff_by, cleared_fp, review_hours, event_date
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)
          ON CONFLICT (entry_id) DO NOTHING`,
          [
            l.entry_id,
            DEFAULT_ORG_ID,
            l.case_ref,
            l.basis,
            l.event_type,
            l.description,
            l.amount_at_stake,
            l.legal_costs,
            l.flagged_before_payout,
            l.existing_controls_flagged,
            l.human_confirmed,
            l.bank_reconciled,
            l.forensics_signoff,
            l.forensics_signoff_by ?? null,
            l.finance_signoff,
            l.finance_signoff_by ?? null,
            l.cleared_fp,
            l.review_hours,
            l.event_date,
          ],
        );
      }

      for (const p of SYNTHETIC_CONSENT_POLICIES) {
        await this.pool.query(
          `INSERT INTO consent_policies (
            policy_id, org_id, product_type, proposer_alias, assured_alias, payer_alias,
            proposer_ne_assured, payer_ne_assured, cover_amount, accidental_multiplier,
            cover_increase_12m, unrelated_lives_same_payer, beneficiary_relationship,
            independent_contact_on_file, contact_source, consent_record_exists,
            consent_via_independent_channel, preferred_language, duress_alert, cert_hash, import_claim_amount
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)
          ON CONFLICT (policy_id) DO NOTHING`,
          [
            p.policy_id,
            DEFAULT_ORG_ID,
            p.product_type,
            p.proposer_alias,
            p.assured_alias,
            p.payer_alias,
            p.proposer_ne_assured,
            p.payer_ne_assured,
            p.cover_amount,
            p.accidental_multiplier,
            p.cover_increase_12m,
            p.unrelated_lives_same_payer,
            p.beneficiary_relationship,
            p.independent_contact_on_file,
            p.contact_source,
            p.consent_record_exists,
            p.consent_via_independent_channel,
            p.preferred_language,
            p.duress_alert,
            p.cert_hash ?? null,
            p.import_claim_amount ?? null,
          ],
        );
      }

      for (const clm of SYNTHETIC_CLAIMS_PREVIEW) {
        await this.pool.query(
          `INSERT INTO claims_preview (
            claim_id, org_id, policy_ref, deceased_alias, submitted_at,
            death_to_reg_days, inception_to_death_days, bi1663_box24_word_of_mouth,
            living_person_signal, dha_office_outlier, certifier_cluster_id,
            parlour_name, voluntary_parlour_elected, avs_r_status, agent_churn_flag,
            claim_amount, has_dispute_notice, dispute_opened_at, dispute_reason, status
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)
          ON CONFLICT (claim_id) DO NOTHING`,
          [
            clm.claim_id,
            DEFAULT_ORG_ID,
            clm.policy_ref,
            clm.deceased_alias,
            clm.submitted_at,
            clm.death_to_reg_days,
            clm.inception_to_death_days,
            clm.bi1663_box24_word_of_mouth,
            clm.living_person_signal,
            clm.dha_office_outlier,
            clm.certifier_cluster_id,
            clm.parlour_name,
            clm.voluntary_parlour_elected,
            clm.avs_r_status,
            clm.agent_churn_flag,
            clm.claim_amount,
            clm.has_dispute_notice,
            clm.dispute_opened_at,
            clm.dispute_reason,
            clm.status,
          ],
        );
      }

      const seedVault = buildSeedEvidenceVault();
      for (const ev of seedVault) {
        await this.pool.query(
          `INSERT INTO evidence_items (
            evidence_id, org_id, case_ref, title, content_summary, evidence_tag,
            source_adapter, sha256_content, prev_chain_hash, chain_hash,
            uploader_id, access_authority, custody_log, created_at
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,$14)
          ON CONFLICT (evidence_id) DO NOTHING`,
          [
            ev.evidence_id,
            ev.org_id,
            ev.case_ref,
            ev.title,
            ev.content_summary,
            ev.evidence_tag,
            ev.source_adapter,
            ev.sha256_content,
            ev.prev_chain_hash,
            ev.chain_hash,
            ev.uploader_id,
            ev.access_authority,
            JSON.stringify(ev.custody_log),
            ev.created_at,
          ],
        );
      }
    }
  }

  private async loadFromPostgres(): Promise<void> {
    if (!this.pool) return;
    const [casesRes, ledgerRes, consentRes, claimsRes, evRes, decRes, audRes] =
      await Promise.all([
        this.pool.query(
          'SELECT * FROM loss_register WHERE org_id = $1 ORDER BY case_id',
          [DEFAULT_ORG_ID],
        ),
        this.pool.query(
          'SELECT * FROM ledger_entries WHERE org_id = $1 ORDER BY entry_id',
          [DEFAULT_ORG_ID],
        ),
        this.pool.query(
          'SELECT * FROM consent_policies WHERE org_id = $1 ORDER BY policy_id',
          [DEFAULT_ORG_ID],
        ),
        this.pool.query(
          'SELECT * FROM claims_preview WHERE org_id = $1 ORDER BY claim_id',
          [DEFAULT_ORG_ID],
        ),
        this.pool.query(
          'SELECT * FROM evidence_items WHERE org_id = $1 ORDER BY created_at ASC, evidence_id ASC',
          [DEFAULT_ORG_ID],
        ),
        this.pool.query(
          'SELECT * FROM decisions WHERE org_id = $1 ORDER BY decided_at DESC',
          [DEFAULT_ORG_ID],
        ),
        this.pool.query(
          'SELECT * FROM audit_log WHERE org_id = $1 ORDER BY created_at DESC LIMIT 120',
          [DEFAULT_ORG_ID],
        ),
      ]);

    this.state.recovery_cases = casesRes.rows.map((r) => ({
      case_id: r.case_id,
      policy_ref: r.policy_ref,
      claim_ref: r.claim_ref,
      defendant_alias: r.defendant_alias,
      payout_date: String(r.payout_date).slice(0, 10),
      original_payout: Number(r.original_payout),
      fraud_basis: r.fraud_basis,
      title_type: r.title_type,
      primary_residence: Boolean(r.primary_residence),
      est_sale_proceeds: Number(r.est_sale_proceeds),
      senior_bonds: Number(r.senior_bonds),
      municipal_arrears: Number(r.municipal_arrears),
      legal_costs: Number(r.legal_costs),
      employment: r.employment,
      ring_flag: Boolean(r.ring_flag),
      registered_owner: r.registered_owner,
      legal_owner: r.legal_owner,
      beneficial_owner: r.beneficial_owner,
      assigned_owner: r.assigned_owner,
      s300_deadline: r.s300_deadline ? String(r.s300_deadline).slice(0, 10) : undefined,
      status: r.status,
    }));

    this.state.ledger_entries = ledgerRes.rows.map((r) => ({
      entry_id: r.entry_id,
      case_ref: r.case_ref,
      basis: r.basis,
      event_type: r.event_type,
      description: r.description,
      amount_at_stake: Number(r.amount_at_stake),
      legal_costs: Number(r.legal_costs),
      flagged_before_payout: Boolean(r.flagged_before_payout),
      existing_controls_flagged: Boolean(r.existing_controls_flagged),
      human_confirmed: Boolean(r.human_confirmed),
      bank_reconciled: Boolean(r.bank_reconciled),
      forensics_signoff: Boolean(r.forensics_signoff),
      forensics_signoff_by: r.forensics_signoff_by,
      finance_signoff: Boolean(r.finance_signoff),
      finance_signoff_by: r.finance_signoff_by,
      cleared_fp: Boolean(r.cleared_fp),
      review_hours: Number(r.review_hours),
      event_date: String(r.event_date).slice(0, 10),
    }));

    this.state.consent_policies = consentRes.rows.map((r) => ({
      policy_id: r.policy_id,
      product_type: r.product_type,
      proposer_alias: r.proposer_alias,
      assured_alias: r.assured_alias,
      payer_alias: r.payer_alias,
      proposer_ne_assured: r.proposer_ne_assured === null || r.proposer_ne_assured === undefined ? null : Boolean(r.proposer_ne_assured),
      payer_ne_assured: r.payer_ne_assured === null || r.payer_ne_assured === undefined ? null : Boolean(r.payer_ne_assured),
      cover_amount: r.cover_amount === null || r.cover_amount === undefined ? null : Number(r.cover_amount),
      accidental_multiplier: r.accidental_multiplier === null || r.accidental_multiplier === undefined ? null : Number(r.accidental_multiplier),
      cover_increase_12m: r.cover_increase_12m === null || r.cover_increase_12m === undefined ? null : Boolean(r.cover_increase_12m),
      unrelated_lives_same_payer: r.unrelated_lives_same_payer === null || r.unrelated_lives_same_payer === undefined ? null : Number(r.unrelated_lives_same_payer),
      beneficiary_relationship: r.beneficiary_relationship ?? null,
      independent_contact_on_file: r.independent_contact_on_file === null || r.independent_contact_on_file === undefined ? null : Boolean(r.independent_contact_on_file),
      contact_source: r.contact_source,
      consent_record_exists: r.consent_record_exists === null || r.consent_record_exists === undefined ? null : Boolean(r.consent_record_exists),
      consent_via_independent_channel: r.consent_via_independent_channel === null || r.consent_via_independent_channel === undefined ? null : Boolean(r.consent_via_independent_channel),
      preferred_language: r.preferred_language ?? null,
      duress_alert: r.duress_alert === null || r.duress_alert === undefined ? null : Boolean(r.duress_alert),
      import_claim_amount: r.import_claim_amount === null || r.import_claim_amount === undefined ? null : Number(r.import_claim_amount),
      cert_hash: r.cert_hash,
      conflict_review: r.conflict_review ? (typeof r.conflict_review === 'string' ? JSON.parse(r.conflict_review) : r.conflict_review) : undefined,
      assured_residential_address: r.assured_residential_address ?? null,
      assured_address_latitude: r.assured_address_latitude === null || r.assured_address_latitude === undefined ? null : Number(r.assured_address_latitude),
      assured_address_longitude: r.assured_address_longitude === null || r.assured_address_longitude === undefined ? null : Number(r.assured_address_longitude),
      assured_address_accuracy_m: r.assured_address_accuracy_m === null || r.assured_address_accuracy_m === undefined ? null : Number(r.assured_address_accuracy_m),
      assured_address_source: r.assured_address_source ?? null,
      assured_address_verified_at: r.assured_address_verified_at ? new Date(r.assured_address_verified_at).toISOString() : null,
      consent_location_last_latitude: r.consent_location_last_latitude === null || r.consent_location_last_latitude === undefined ? null : Number(r.consent_location_last_latitude),
      consent_location_last_longitude: r.consent_location_last_longitude === null || r.consent_location_last_longitude === undefined ? null : Number(r.consent_location_last_longitude),
      consent_location_last_accuracy_m: r.consent_location_last_accuracy_m === null || r.consent_location_last_accuracy_m === undefined ? null : Number(r.consent_location_last_accuracy_m),
      consent_location_last_status: r.consent_location_last_status ?? null,
      consent_location_last_distance_m: r.consent_location_last_distance_m === null || r.consent_location_last_distance_m === undefined ? null : Number(r.consent_location_last_distance_m),
      consent_location_last_captured_at: r.consent_location_last_captured_at ? new Date(r.consent_location_last_captured_at).toISOString() : null,
      consent_location_last_photo_sha256: r.consent_location_last_photo_sha256 ?? null,
      consent_location_last_evidence_id: r.consent_location_last_evidence_id ?? null,
    }));

    this.state.claims_preview = claimsRes.rows.map((r) => ({
      claim_id: r.claim_id,
      policy_ref: r.policy_ref,
      deceased_alias: r.deceased_alias,
      submitted_at: new Date(r.submitted_at).toISOString(),
      death_to_reg_days: Number(r.death_to_reg_days),
      inception_to_death_days: Number(r.inception_to_death_days),
      bi1663_box24_word_of_mouth: Boolean(r.bi1663_box24_word_of_mouth),
      living_person_signal: Boolean(r.living_person_signal),
      dha_office_outlier: Boolean(r.dha_office_outlier),
      certifier_cluster_id: r.certifier_cluster_id,
      parlour_name: r.parlour_name,
      voluntary_parlour_elected: Boolean(r.voluntary_parlour_elected),
      avs_r_status: r.avs_r_status,
      agent_churn_flag: Boolean(r.agent_churn_flag),
      claim_amount: Number(r.claim_amount),
      has_dispute_notice: Boolean(r.has_dispute_notice),
      dispute_opened_at: r.dispute_opened_at
        ? new Date(r.dispute_opened_at).toISOString()
        : null,
      dispute_reason: r.dispute_reason,
      status: r.status,
      // The columns the insurer's own file carried, kept for the routing rules.
      ...(r.routing_source ? { routing_source: r.routing_source } : {}),
      // ClaimTrace's own sample data, which the sample book is cleared by.
      ...(r.sample_book ? { sample_book: true } : {}),
    }));

    // Dates can disagree with append order, so restore the order the chain links describe.
    this.state.evidence_items = orderByChainLinks(evRes.rows.map((r) => ({
      evidence_id: r.evidence_id,
      org_id: r.org_id,
      case_ref: r.case_ref,
      title: r.title,
      content_summary: r.content_summary,
      evidence_tag: r.evidence_tag,
      source_adapter: r.source_adapter,
      sha256_content: r.sha256_content,
      prev_chain_hash: r.prev_chain_hash,
      chain_hash: r.chain_hash,
      uploader_id: r.uploader_id,
      access_authority: r.access_authority,
      custody_log: r.custody_log,
      created_at: new Date(r.created_at).toISOString(),
      ...(r.attachment_meta ? { attachment_meta: r.attachment_meta } : {}),
      ...(r.original_stored ? { original_stored: true } : {}),
      // Phase 2.1: restore the sealed classification. Legacy rows (NULL)
      // stay without the field and keep verifying under the v1 chain form.
      ...(r.binding_kind === 'claim' || r.binding_kind === 'policy' || r.binding_kind === 'synthetic'
        ? { binding_kind: r.binding_kind }
        : {}),
    })));

    this.state.decisions = decRes.rows.map((r) => ({
      decision_id: r.decision_id,
      org_id: r.org_id,
      target_type: r.target_type,
      target_ref: r.target_ref,
      selected_action: r.selected_action,
      reviewer_id: r.reviewer_id,
      reviewer_role: r.reviewer_role,
      objective_reasons: r.objective_reasons,
      counsel_note: r.counsel_note,
      decided_at: new Date(r.decided_at).toISOString(),
    }));

    this.state.audit_log = audRes.rows.map((r) => ({
      audit_id: r.audit_id,
      org_id: r.org_id,
      actor_role: r.actor_role,
      actor_id: r.actor_id,
      action: r.action,
      object_type: r.object_type,
      object_id: r.object_id,
      details: r.details,
      created_at: new Date(r.created_at).toISOString(),
    }));
  }

  private persistLocal(firstRun = false): Promise<void> {
    this.assertUsable();
    if (this.pool) return Promise.resolve();
    if (this.wsRepo) {
      // Writes go out in order; each sends the state as it was when the change was made.
      let snapshot: string;
      try { snapshot = JSON.stringify(this.state); }
      catch { this.failureLatched = true; throw Error('LOCAL_STATE_WRITE_FAILED: serialization failed; nothing was stored'); }
      const repo = this.wsRepo;
      this.wsWrites = this.wsWrites.then(async () => { this.wsVersion = await repo.save(this.workspaceId, snapshot, this.wsVersion); })
        .catch((e) => { this.failureLatched = true; throw Error('LOCAL_STATE_WRITE_FAILED: workspace could not be stored', { cause: e }); });
      return this.wsWrites;
    }
    try {
      let snapshot: string;
      try { snapshot = JSON.stringify(this.state, null, 2); }
      catch { throw Error('LOCAL_STATE_WRITE_FAILED: serialization failed; destination was not replaced'); }
      writeLocalSnapshot(this.stateFile, snapshot, firstRun);
      return Promise.resolve();
    } catch (error) {
      // Do not roll back an ambiguous commit or let a later write publish dirty
      // memory. This instance remains unavailable even if the disk recovers.
      this.failureLatched = true;
      throw error;
    }
  }

  /** Read back who downloaded the original files of one claim's evidence: reader, time and SHA-256 of the
   * bytes served. Matches rows by the claim reference recorded on the row, or (older rows) by evidence id. */
  evidenceReadsFor(claimId: string): EvidenceReadRow[] {
    this.assertUsable();
    const evidence = this.state.evidence_items.filter((e) => e.case_ref === claimId);
    const byId = new Map(evidence.map((e) => [e.evidence_id, e]));
    return this.state.audit_log
      .filter((a) => a.action === EVIDENCE_ORIGINAL_READ && (a.details?.case_ref === claimId || (a.object_type === 'evidence_item' && byId.has(a.object_id))))
      .map((a) => {
        const ev = byId.get(a.object_id);
        const d = a.details ?? {};
        const str = (v: unknown) => (typeof v === 'string' && v ? v : null);
        return {
          audit_id: a.audit_id, at: a.created_at, reader_id: a.actor_id, reader_role: a.actor_role,
          reader_name: str(d.reader), evidence_id: a.object_id, evidence_title: ev?.title ?? null,
          filename: str(d.filename) ?? ev?.attachment_meta?.filename ?? null,
          binary_sha256: str(d.binary_sha256),
        };
      })
      .sort((x, y) => (x.at < y.at ? 1 : -1));
  }

  /** Record the latest location assessment while keeping raw coordinates server-private. */
  async recordConsentLocationCapture(params: {
    policy_id: string;
    latitude: number;
    longitude: number;
    accuracy_m: number;
    status: 'consistent' | 'discrepancy' | 'inconclusive';
    distance_m: number | null;
    photo_sha256: string;
    evidence_id: string;
    captured_at: string;
    actor_role: RoleId;
    actor_id: string;
  }) {
    this.assertUsable();
    params = cloneCommandData(params);
    const policy = this.state.consent_policies.find((p) => p.policy_id === params.policy_id);
    if (!policy) throw new Error(`Policy ${params.policy_id} not found`);
    if (!/^[a-f0-9]{64}$/.test(params.photo_sha256) || !/^EVD-\d{4,}$/.test(params.evidence_id)) {
      throw new Error('Location evidence reference is invalid.');
    }
    policy.consent_location_last_latitude = params.latitude;
    policy.consent_location_last_longitude = params.longitude;
    policy.consent_location_last_accuracy_m = params.accuracy_m;
    policy.consent_location_last_status = params.status;
    policy.consent_location_last_distance_m = params.distance_m;
    policy.consent_location_last_captured_at = params.captured_at;
    policy.consent_location_last_photo_sha256 = params.photo_sha256;
    policy.consent_location_last_evidence_id = params.evidence_id;
    if (this.pool) {
      await this.pool.query(
        `UPDATE consent_policies
         SET consent_location_last_latitude=$1, consent_location_last_longitude=$2,
             consent_location_last_accuracy_m=$3, consent_location_last_status=$4,
             consent_location_last_distance_m=$5, consent_location_last_captured_at=$6,
             consent_location_last_photo_sha256=$7, consent_location_last_evidence_id=$8,
             updated_at=NOW()
         WHERE policy_id=$9 AND org_id=$10`,
        [params.latitude, params.longitude, params.accuracy_m, params.status, params.distance_m,
         params.captured_at, params.photo_sha256, params.evidence_id, policy.policy_id, DEFAULT_ORG_ID],
      );
    }
    await this.persistLocal();
    await this.logAudit({
      actor_role: params.actor_role,
      actor_id: params.actor_id,
      action: 'CONSENT_LOCATION_CAPTURE_RECORDED',
      object_type: 'consent_policy',
      object_id: policy.policy_id,
      details: {
        location_status: params.status,
        distance_m: params.distance_m,
        accuracy_m: Math.round(params.accuracy_m),
        photo_sha256: params.photo_sha256,
        evidence_id: params.evidence_id,
        captured_at: params.captured_at,
        exact_coordinates_withheld: true,
      },
    });
    return cloneCommandData({
      policy_id: policy.policy_id,
      status: params.status,
      distance_m: params.distance_m,
      accuracy_m: params.accuracy_m,
      captured_at: params.captured_at,
      evidence_id: params.evidence_id,
      photo_sha256: params.photo_sha256,
    });
  }

  /** Return a policy's private address point only to trusted server-side handlers. */
  getConsentAddressReference(policyId: string): {
    latitude: number; longitude: number; accuracy_m: number | null; source: string | null;
  } | null {
    this.assertUsable();
    const policy = this.state.consent_policies.find((p) => p.policy_id === policyId);
    if (!policy || !Number.isFinite(policy.assured_address_latitude) || !Number.isFinite(policy.assured_address_longitude)) return null;
    return {
      latitude: Number(policy.assured_address_latitude),
      longitude: Number(policy.assured_address_longitude),
      accuracy_m: Number.isFinite(policy.assured_address_accuracy_m) ? Number(policy.assured_address_accuracy_m) : null,
      source: policy.assured_address_source ?? null,
    };
  }

  /** Save an insurer-verified address point. Exact coordinates are never written to audit details. */
  async setConsentAddressReference(params: {
    policy_id: string;
    address: string;
    latitude: number;
    longitude: number;
    accuracy_m: number;
    source: string;
    actor_role: RoleId;
    actor_id: string;
  }) {
    this.assertUsable();
    params = cloneCommandData(params);
    const policy = this.state.consent_policies.find((p) => p.policy_id === params.policy_id);
    if (!policy) throw new Error(`Policy ${params.policy_id} not found`);
    if (!Number.isFinite(params.latitude) || params.latitude < -90 || params.latitude > 90 ||
        !Number.isFinite(params.longitude) || params.longitude < -180 || params.longitude > 180 ||
        !Number.isFinite(params.accuracy_m) || params.accuracy_m < 0 || params.accuracy_m > 50) {
      throw new Error('Enter valid coordinates and a GPS accuracy of 50 metres or better.');
    }
    const address = params.address.trim().slice(0, 500);
    if (address.length < 8) throw new Error('Enter the residential address supplied for this insured person.');
    const source = params.source.trim().slice(0, 120);
    if (source.length < 4) throw new Error('Describe how the address location was established.');
    const verifiedAt = this.now().toISOString();
    policy.assured_residential_address = address;
    policy.assured_address_latitude = params.latitude;
    policy.assured_address_longitude = params.longitude;
    policy.assured_address_accuracy_m = params.accuracy_m;
    policy.assured_address_source = source;
    policy.assured_address_verified_at = verifiedAt;
    if (this.pool) {
      await this.pool.query(
        `UPDATE consent_policies
         SET assured_residential_address=$1, assured_address_latitude=$2, assured_address_longitude=$3,
             assured_address_accuracy_m=$4, assured_address_source=$5,
             assured_address_verified_at=$6, updated_at=NOW()
         WHERE policy_id=$7 AND org_id=$8`,
        [address, params.latitude, params.longitude, params.accuracy_m, source, verifiedAt, policy.policy_id, DEFAULT_ORG_ID],
      );
    }
    await this.persistLocal();
    await this.logAudit({
      actor_role: params.actor_role,
      actor_id: params.actor_id,
      action: 'CONSENT_ADDRESS_REFERENCE_SET',
      object_type: 'consent_policy',
      object_id: policy.policy_id,
      details: { address_reference_updated: true, source, accuracy_m: Math.round(params.accuracy_m), verified_at: verifiedAt, address_and_exact_coordinates_withheld: true },
    });
    return cloneCommandData({ policy_id: policy.policy_id, reference_set: true, accuracy_m: params.accuracy_m, source, verified_at: verifiedAt });
  }

  getSnapshot(): AppStateSnapshot & {
    users: typeof SYNTHETIC_USERS;
    guardrails: typeof COMPLIANCE_GUARDRAILS;
    db_mode: string;
    vault_verification: ReturnType<typeof verifyEvidenceChain>;
    tamper_simulated: boolean;
  } {
    this.assertUsable();
    // Read models must not export aliases into mutable state or shared metadata.
    const publicState = structuredClone({
      ...this.state,
      // Older builds wrote a placeholder ledger row for every uploaded claim. Nobody decided those
      // claims, so the rows are hidden from every ledger and savings figure (stored bytes untouched).
      ledger_entries: this.state.ledger_entries.filter((e) => !isUploadPlaceholder(e)),
      users: SYNTHETIC_USERS,
      guardrails: COMPLIANCE_GUARDRAILS,
      db_mode: this.dbMode,
      vault_verification: verifyEvidenceChain(this.state.evidence_items),
      tamper_simulated: this.state.tamper_backup_items !== null,
    });
    publicState.consent_policies = publicState.consent_policies.map((policy) => {
      const hasReference = Number.isFinite(policy.assured_address_latitude) && Number.isFinite(policy.assured_address_longitude);
      const {
        assured_address_latitude: _lat,
        assured_address_longitude: _lon,
        assured_residential_address: _address,
        assured_address_accuracy_m: _accuracy,
        assured_address_source: _addressSource,
        assured_address_verified_at: _addressVerifiedAt,
        consent_location_last_latitude: _captureLat,
        consent_location_last_longitude: _captureLon,
        ...safePolicy
      } = policy;
      return { ...safePolicy, assured_address_reference_set: hasReference };
    });
    return publicState;
  }

  // Command boundaries own caller data before any await and detach results.
  // This prevents reference-based edits, not concurrent commands or partial commits.
  async auditForExport(): Promise<AuditLogRecord[]> {
    this.assertUsable();
    const rows = this.pool ? (await this.pool.query('SELECT * FROM audit_log WHERE org_id=$1 ORDER BY created_at, audit_id', [this.state.org_id])).rows : this.state.audit_log;
    return cloneCommandData(rows);
  }

  async logAudit(entry: {
    actor_role: RoleId;
    actor_id: string;
    action: string;
    object_type: string;
    object_id: string;
    details?: Record<string, unknown>;
  }): Promise<AuditLogRecord> {
    this.assertUsable();
    entry = cloneCommandData(entry);
    // The signed-in account's real role, not the workspace desk it works on (server/auditActor.ts).
    const actor = trueAuditRole(entry);
    const record: AuditLogRecord = {
      audit_id: `AUD-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      org_id: this.state.org_id,
      actor_role: actor.actor_role,
      actor_id: actor.actor_id,
      action: entry.action,
      object_type: entry.object_type,
      object_id: String(auditMetadata(entry.object_id)),
      details: actor.details ?? {},
      created_at: new Date().toISOString(),
    };

    if (this.pool) {
      await this.pool.query(
        `INSERT INTO audit_log (audit_id, org_id, actor_role, actor_id, action, object_type, object_id, details, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9)`,
        [
          record.audit_id,
          record.org_id,
          record.actor_role,
          record.actor_id,
          record.action,
          record.object_type,
          record.object_id,
          JSON.stringify(record.details),
          record.created_at,
        ],
      );
    }

    this.state.audit_log = keepAuditRows([record, ...this.state.audit_log]);
    await this.persistLocal();
    return cloneCommandData(record);
  }

  private syncWorkflowSlotFromLedgerToggle(params: {
    entry: LedgerEntryInput;
    signoff_type: 'forensics' | 'finance';
    signed: boolean;
    actor_id: string;
    actor_name: string;
  }): void {
    this.assertUsable();
    this.ensureAnomalyStateInitialized();
    const current =
      this.state.approval_workflows[params.entry.entry_id] ??
      buildSeedApprovalWorkflows([params.entry], sha256Hex)[
        params.entry.entry_id
      ];

    const now = new Date().toISOString();
    let forensicsSig = current.forensics_signature;
    let cfoSig = current.cfo_signature;

    if (params.signoff_type === 'forensics') {
      if (params.signed) {
        const challenge = 'NAHA-1001';
        const attestation = DEFAULT_ATTESTATION_BY_ROLE.head_of_forensics;
        const payload = buildSignatureCanonicalPayload({
          entry_id: params.entry.entry_id,
          role: 'head_of_forensics',
          signer_id: params.actor_id,
          challenge_code: challenge,
          attestation,
          signed_at: now,
        });
        forensicsSig = {
          role: 'head_of_forensics',
          role_label: 'Head of Forensics',
          signer_id: params.actor_id,
          signer_name: params.actor_name,
          signer_email: null,
          auth_method: 'workspace_rbac_2fa',
          challenge_code: challenge,
          attestation,
          signature_digest: sha256Hex(payload),
          signed_at: now,
        };
      } else {
        forensicsSig = null;
      }
    } else if (params.signed) {
      const challenge = 'NAHA-2002';
      const attestation = DEFAULT_ATTESTATION_BY_ROLE.finance_cfo;
      const payload = buildSignatureCanonicalPayload({
        entry_id: params.entry.entry_id,
        role: 'finance_cfo',
        signer_id: params.actor_id,
        challenge_code: challenge,
        attestation,
        signed_at: now,
      });
      cfoSig = {
        role: 'finance_cfo',
        role_label: 'Chief Financial Officer',
        signer_id: params.actor_id,
        signer_name: params.actor_name,
        signer_email: null,
        auth_method: 'workspace_rbac_2fa',
        challenge_code: challenge,
        attestation,
        signature_digest: sha256Hex(payload),
        signed_at: now,
      };
    } else {
      cfoSig = null;
    }

    const status = deriveWorkflowStatus(forensicsSig, cfoSig);
    const certHash =
      status === 'Verified' && forensicsSig && cfoSig
        ? sha256Hex(
            `${params.entry.entry_id}|${forensicsSig.signature_digest}|${cfoSig.signature_digest}`,
          )
        : null;

    this.state.approval_workflows[params.entry.entry_id] = {
      entry_id: params.entry.entry_id,
      forensics_signature: forensicsSig,
      cfo_signature: cfoSig,
      workflow_status: status,
      verification_certificate_hash: certHash,
      verified_at: status === 'Verified' ? now : null,
    };
  }

  async toggleLedgerSignoff(params: {
    entry_id: string;
    signoff_type: 'forensics' | 'finance';
    signed: boolean;
    actor_role: RoleId;
    actor_id: string;
    actor_name: string;
  }): Promise<LedgerEntryInput> {
    this.assertUsable();
    params = cloneCommandData(params);
    const entry = this.state.ledger_entries.find(
      (e) => e.entry_id === params.entry_id,
    );
    if (!entry) {
      throw new Error(`Ledger entry ${params.entry_id} not found`);
    }

    if (params.signoff_type === 'forensics') {
      entry.forensics_signoff = params.signed;
      entry.forensics_signoff_by = params.signed ? params.actor_name : null;
    } else {
      entry.finance_signoff = params.signed;
      entry.finance_signoff_by = params.signed ? params.actor_name : null;
    }

    this.syncWorkflowSlotFromLedgerToggle({
      entry,
      signoff_type: params.signoff_type,
      signed: params.signed,
      actor_id: params.actor_id,
      actor_name: params.actor_name,
    });

    if (this.pool) {
      await this.pool.query(
        `UPDATE ledger_entries
         SET forensics_signoff = $1, forensics_signoff_by = $2,
             finance_signoff = $3, finance_signoff_by = $4
         WHERE entry_id = $5 AND org_id = $6`,
        [
          entry.forensics_signoff,
          entry.forensics_signoff_by ?? null,
          entry.finance_signoff,
          entry.finance_signoff_by ?? null,
          entry.entry_id,
          DEFAULT_ORG_ID,
        ],
      );
    }

    await this.persistLocal();
    await this.logAudit({
      actor_role: params.actor_role,
      actor_id: params.actor_id,
      action: params.signed
        ? `LEDGER_${params.signoff_type.toUpperCase()}_SIGNED`
        : `LEDGER_${params.signoff_type.toUpperCase()}_REVOKED`,
      object_type: 'ledger_entry',
      object_id: entry.entry_id,
      details: { amount_at_stake: entry.amount_at_stake, basis: entry.basis },
    });

    return cloneCommandData(entry);
  }

  async applyStakeholderDigitalSignature(params: {
    entry_id: string;
    target_role: ApprovalSignerRole;
    actor_role: RoleId;
    actor_id: string;
    actor_name: string;
    expected_challenge_code: string;
    entered_challenge_code: string;
    attestation_accepted: boolean;
    attestation_text: string;
    firebase_uid?: string | null;
    firebase_email?: string | null;
    firebase_display_name?: string | null;
  }): Promise<{
    entry: LedgerEntryInput;
    workflow: LedgerApprovalWorkflowRecord;
    signature: StakeholderDigitalSignature;
    transitioned_to_verified: boolean;
  }> {
    this.assertUsable();
    params = cloneCommandData(params);
    const entry = this.state.ledger_entries.find(
      (e) => e.entry_id === params.entry_id,
    );
    if (!entry) {
      throw new Error(`Ledger entry ${params.entry_id} not found`);
    }

    const validation = validateDualFactorApprovalInput({
      actorRole: params.actor_role,
      targetRole: params.target_role,
      expectedChallengeCode: params.expected_challenge_code,
      enteredChallengeCode: params.entered_challenge_code,
      attestationAccepted: params.attestation_accepted,
      attestationText: params.attestation_text,
    });
    if (!validation.ok) {
      throw new Error(validation.error || 'Dual-factor signature validation failed');
    }

    this.ensureAnomalyStateInitialized();
    const existingWorkflow =
      this.state.approval_workflows[entry.entry_id] ??
      buildSeedApprovalWorkflows([entry], sha256Hex)[entry.entry_id];
    const wasVerified = existingWorkflow.workflow_status === 'Verified';

    const signedAt = new Date().toISOString();
    const signerId = params.firebase_uid?.trim() || params.actor_id;
    const signerName = params.firebase_display_name?.trim()
      ? `${params.actor_name} (${params.firebase_display_name.trim()})`
      : params.actor_name;
    const challengeUpper = params.entered_challenge_code.trim().toUpperCase();
    const cleanAttestation = params.attestation_text.trim();
    const canonicalPayload = buildSignatureCanonicalPayload({
      entry_id: entry.entry_id,
      role: params.target_role,
      signer_id: signerId,
      challenge_code: challengeUpper,
      attestation: cleanAttestation,
      signed_at: signedAt,
    });
    const signatureDigest = sha256Hex(canonicalPayload);

    const signature: StakeholderDigitalSignature = {
      role: params.target_role,
      role_label: ROLE_TO_LABEL[params.target_role],
      signer_id: signerId,
      signer_name: signerName,
      signer_email: params.firebase_email?.trim() || null,
      auth_method: params.firebase_uid?.trim()
        ? 'firebase_google_oauth'
        : 'workspace_rbac_2fa',
      challenge_code: challengeUpper,
      attestation: cleanAttestation,
      signature_digest: signatureDigest,
      signed_at: signedAt,
    };

    let forensicsSig = existingWorkflow.forensics_signature;
    let cfoSig = existingWorkflow.cfo_signature;

    if (params.target_role === 'head_of_forensics') {
      forensicsSig = signature;
      entry.forensics_signoff = true;
      entry.forensics_signoff_by = signerName;
    } else {
      cfoSig = signature;
      entry.finance_signoff = true;
      entry.finance_signoff_by = signerName;
    }

    const workflowStatus = deriveWorkflowStatus(forensicsSig, cfoSig);
    const certHash =
      workflowStatus === 'Verified' && forensicsSig && cfoSig
        ? sha256Hex(
            `${entry.entry_id}|${forensicsSig.signature_digest}|${cfoSig.signature_digest}`,
          )
        : null;

    const updatedWorkflow: LedgerApprovalWorkflowRecord = {
      entry_id: entry.entry_id,
      forensics_signature: forensicsSig,
      cfo_signature: cfoSig,
      workflow_status: workflowStatus,
      verification_certificate_hash: certHash,
      verified_at: workflowStatus === 'Verified' ? signedAt : null,
    };

    this.state.approval_workflows[entry.entry_id] = updatedWorkflow;

    if (this.pool) {
      await this.pool.query(
        `UPDATE ledger_entries
         SET forensics_signoff = $1, forensics_signoff_by = $2,
             finance_signoff = $3, finance_signoff_by = $4
         WHERE entry_id = $5 AND org_id = $6`,
        [
          entry.forensics_signoff,
          entry.forensics_signoff_by ?? null,
          entry.finance_signoff,
          entry.finance_signoff_by ?? null,
          entry.entry_id,
          DEFAULT_ORG_ID,
        ],
      );
    }

    await this.persistLocal();
    await this.logAudit({
      actor_role: params.actor_role,
      actor_id: signerId,
      action: 'STAKEHOLDER_DIGITAL_SIGNATURE_APPLIED',
      object_type: 'ledger_entry',
      object_id: entry.entry_id,
      details: {
        target_role: params.target_role,
        auth_method: signature.auth_method,
        signature_digest: signature.signature_digest,
        workflow_status: updatedWorkflow.workflow_status,
      },
    });

    const transitionedToVerified =
      !wasVerified && updatedWorkflow.workflow_status === 'Verified';
    if (transitionedToVerified) {
      await this.logAudit({
        actor_role: params.actor_role,
        actor_id: signerId,
        action: 'LEDGER_ENTRY_VERIFIED_DUAL_FACTOR',
        object_type: 'ledger_entry',
        object_id: entry.entry_id,
        details: {
          verification_certificate_hash: updatedWorkflow.verification_certificate_hash,
          forensics_signer: forensicsSig?.signer_name,
          cfo_signer: cfoSig?.signer_name,
        },
      });
    }

    return cloneCommandData({
      entry,
      workflow: updatedWorkflow,
      signature,
      transitioned_to_verified: transitionedToVerified,
    });
  }

  async revokeStakeholderDigitalSignature(params: {
    entry_id: string;
    target_role: ApprovalSignerRole;
    actor_role: RoleId;
    actor_id: string;
  }): Promise<{
    entry: LedgerEntryInput;
    workflow: LedgerApprovalWorkflowRecord;
  }> {
    this.assertUsable();
    params = cloneCommandData(params);
    const entry = this.state.ledger_entries.find(
      (e) => e.entry_id === params.entry_id,
    );
    if (!entry) {
      throw new Error(`Ledger entry ${params.entry_id} not found`);
    }
    if (params.actor_role !== params.target_role) {
      throw new Error(
        `Separation of Duties Enforced: Switch active role to "${ROLE_TO_LABEL[params.target_role]}" to revoke this signature.`,
      );
    }

    this.ensureAnomalyStateInitialized();
    const existingWorkflow =
      this.state.approval_workflows[entry.entry_id] ??
      buildSeedApprovalWorkflows([entry], sha256Hex)[entry.entry_id];

    let forensicsSig = existingWorkflow.forensics_signature;
    let cfoSig = existingWorkflow.cfo_signature;

    if (params.target_role === 'head_of_forensics') {
      forensicsSig = null;
      entry.forensics_signoff = false;
      entry.forensics_signoff_by = null;
    } else {
      cfoSig = null;
      entry.finance_signoff = false;
      entry.finance_signoff_by = null;
    }

    const workflowStatus = deriveWorkflowStatus(forensicsSig, cfoSig);
    const updatedWorkflow: LedgerApprovalWorkflowRecord = {
      entry_id: entry.entry_id,
      forensics_signature: forensicsSig,
      cfo_signature: cfoSig,
      workflow_status: workflowStatus,
      verification_certificate_hash: null,
      verified_at: null,
    };

    this.state.approval_workflows[entry.entry_id] = updatedWorkflow;

    if (this.pool) {
      await this.pool.query(
        `UPDATE ledger_entries
         SET forensics_signoff = $1, forensics_signoff_by = $2,
             finance_signoff = $3, finance_signoff_by = $4
         WHERE entry_id = $5 AND org_id = $6`,
        [
          entry.forensics_signoff,
          entry.forensics_signoff_by ?? null,
          entry.finance_signoff,
          entry.finance_signoff_by ?? null,
          entry.entry_id,
          DEFAULT_ORG_ID,
        ],
      );
    }

    await this.persistLocal();
    await this.logAudit({
      actor_role: params.actor_role,
      actor_id: params.actor_id,
      action: 'STAKEHOLDER_DIGITAL_SIGNATURE_REVOKED',
      object_type: 'ledger_entry',
      object_id: entry.entry_id,
      details: {
        target_role: params.target_role,
        workflow_status: updatedWorkflow.workflow_status,
      },
    });

    return cloneCommandData({ entry, workflow: updatedWorkflow });
  }

  async addRecoveryCase(
    newCase: RecoveryCaseInput,
    actor_role: RoleId,
    actor_id: string,
  ): Promise<RecoveryCaseInput> {
    this.assertUsable();
    newCase = cloneCommandData(newCase);
    if (this.state.recovery_cases.some((c) => c.case_id === newCase.case_id)) {
      throw new Error(`Case ID ${newCase.case_id} already exists`);
    }

    if (this.pool) {
      await this.pool.query(
        `INSERT INTO loss_register (
          case_id, org_id, policy_ref, claim_ref, defendant_alias, payout_date,
          original_payout, fraud_basis, title_type, primary_residence,
          est_sale_proceeds, senior_bonds, municipal_arrears, legal_costs,
          employment, ring_flag, registered_owner, legal_owner, beneficial_owner,
          assigned_owner, s300_deadline, status
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22)`,
        [
          newCase.case_id,
          DEFAULT_ORG_ID,
          newCase.policy_ref,
          newCase.claim_ref,
          newCase.defendant_alias,
          newCase.payout_date,
          newCase.original_payout,
          newCase.fraud_basis,
          newCase.title_type,
          newCase.primary_residence,
          newCase.est_sale_proceeds,
          newCase.senior_bonds,
          newCase.municipal_arrears,
          newCase.legal_costs,
          newCase.employment,
          newCase.ring_flag,
          newCase.registered_owner ?? newCase.defendant_alias,
          newCase.legal_owner ?? newCase.defendant_alias,
          newCase.beneficial_owner ?? newCase.defendant_alias,
          newCase.assigned_owner ?? 'Adv. N. van der Merwe',
          newCase.s300_deadline ?? null,
          newCase.status ?? 'Triaged',
        ],
      );
    }

    this.state.recovery_cases = [newCase, ...this.state.recovery_cases];
    await this.persistLocal();
    await this.logAudit({
      actor_role,
      actor_id,
      action: 'RECOVERY_CASE_IMPORTED',
      object_type: 'loss_register',
      object_id: newCase.case_id,
      details: {
        original_payout: newCase.original_payout,
        title_type: newCase.title_type,
      },
    });
    return cloneCommandData(newCase);
  }

  async recordDecision(params: {
    target_type: HumanDecisionRecord['target_type'];
    target_ref: string;
    selected_action: string;
    reviewer_id: string;
    reviewer_role: RoleId;
    objective_reasons: string[];
    counsel_note?: string;
    /** Evidence cited for this decision (Step 2, F4). Kept with the record in the JSON store. */
    evidence_refs?: string[];
  }): Promise<HumanDecisionRecord> {
    this.assertUsable();
    params = cloneCommandData(params);
    if (!params.reviewer_id?.trim()) {
      throw new Error('POPIA s71 violation: reviewer_id is required');
    }
    const cleanReasons = (params.objective_reasons ?? [])
      .map((r) => r.trim())
      .filter(Boolean);
    if (cleanReasons.length === 0) {
      throw new Error(
        'POPIA s71 violation: at least one objective reason is required',
      );
    }

    const record: HumanDecisionRecord = {
      decision_id: `DEC-${randomUUID()}`,
      org_id: this.state.org_id,
      target_type: params.target_type,
      target_ref: params.target_ref,
      selected_action: params.selected_action,
      reviewer_id: params.reviewer_id.trim(),
      reviewer_role: params.reviewer_role,
      objective_reasons: cleanReasons,
      counsel_note: params.counsel_note?.trim(),
      ...(params.evidence_refs && params.evidence_refs.length ? { evidence_refs: [...new Set(params.evidence_refs)] } : {}),
      decided_at: new Date().toISOString(),
    };

    if (this.pool) {
      await this.pool.query(
        `INSERT INTO decisions (
          decision_id, org_id, target_type, target_ref, selected_action,
          reviewer_id, reviewer_role, objective_reasons, counsel_note, decided_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [
          record.decision_id,
          record.org_id,
          record.target_type,
          record.target_ref,
          record.selected_action,
          record.reviewer_id,
          record.reviewer_role,
          record.objective_reasons,
          record.counsel_note ?? null,
          record.decided_at,
        ],
      );
    }

    this.state.decisions = [record, ...this.state.decisions];
    if (params.target_type === 'recovery_route') {
      const targetCase = this.state.recovery_cases.find(
        (c) => c.case_id === params.target_ref,
      );
      if (targetCase) {
        targetCase.status = 'Human Counsel Approved';
      }
    }

    await this.persistLocal();
    await this.logAudit({
      actor_role: params.reviewer_role,
      actor_id: params.reviewer_id,
      action: 'HUMAN_DECISION_RECORDED',
      object_type: params.target_type,
      object_id: params.target_ref,
      details: {
        decision_id: record.decision_id,
        selected_action: record.selected_action,
        reasons_count: cleanReasons.length,
      },
    });
    return cloneCommandData(record);
  }

  /**
   * Remove claims by reference from this workspace, and nothing else. Used to
   * clear the sample book, and to remove one claim a person added by hand
   * (`removedBy` / `removedByRole` then name that person for the audit log;
   * plain strings, so there is no caller-owned object to clone).
   * A reference that is not here is ignored.
   */
  async removeClaims(refs: string[], removedBy?: string, removedByRole?: string): Promise<number> {
    this.assertUsable();
    const set = new Set(refs);
    const present = this.state.claims_preview.filter((c) => set.has(c.claim_id)).map((c) => c.claim_id);
    if (!present.length) return cloneCommandData(0);
    if (this.pool) {
      // P2-1 invariant: the pooled PostgreSQL path exists only for the 'original'
      // workspace, whose rows are written under DEFAULT_ORG_ID. Every other
      // workspace keeps pool === null and must never issue this DELETE; refuse
      // loudly if that invariant is ever broken instead of touching org rows.
      if (this.workspaceId !== 'original') throw Error('REMOVE_CLAIMS_PG_SCOPE_VIOLATION');
      const client = await this.pool.connect();
      try {
        await client.query('BEGIN');
        await client.query('DELETE FROM claims_preview WHERE org_id = $1 AND claim_id = ANY($2::text[])', [DEFAULT_ORG_ID, present]);
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw error;
      } finally { client.release(); }
    }
    const removedRows = this.state.claims_preview.filter((c) => set.has(c.claim_id)).map((c) => ({ claim_ref: c.claim_id, policy_ref: c.policy_ref, claim_amount: c.claim_amount }));
    this.state.claims_preview = this.state.claims_preview.filter((c) => !set.has(c.claim_id));
    await this.persistLocal();
    if (removedBy && removedByRole) await this.logAudit({ actor_role: removedByRole as RoleId, actor_id: removedBy, action: 'CLAIM_REMOVED_BY_HAND', object_type: 'claim', object_id: present.join(','), details: { claims: present.length, refs: present, removed: removedRows } });
    else await this.logAudit({ actor_role: 'insurer_admin' as RoleId, actor_id: 'sample-book', action: 'SAMPLE_BOOK_REMOVED', object_type: 'claim', object_id: 'sample-book', details: { claims: present.length, refs: present } });
    return cloneCommandData(present.length);
  }

  async removeImportedRecords(params: {
    claim_id?: string;
    policy_id?: string;
    remove_policy?: boolean;
    reason: string;
    actor_role: string;
    actor_id: string;
  }) {
    this.assertUsable();
    params = cloneCommandData(params);
    const reason = String(params.reason ?? '').trim().slice(0, 500);
    if (reason.length < 4) {
      throw new Error('A reason for the removal is required — a few words on why this record is being taken out.');
    }
    const claimId = String(params.claim_id ?? '').trim();
    const policyId = String(params.policy_id ?? '').trim();
    if (claimId && policyId) throw new Error('Remove by claim or by policy, not both at once.');
    if (!claimId && !policyId) throw new Error('Nothing to remove: no claim or policy was named.');
    const workedOn = (ref: string) =>
      this.state.decisions.some((d) => d.target_ref === ref) ||
      this.state.evidence_items.some((e) => e.case_ref === ref) ||
      this.state.recovery_cases.some((r) => r.claim_ref === ref) ||
      this.state.agent_runs.some((r) => r.claim_id === ref);
    const claimSnapshot = (c: ClaimPreviewRecord) => ({
      claim_id: c.claim_id,
      policy_ref: c.policy_ref,
      deceased_alias: c.deceased_alias,
      claim_amount: c.claim_amount,
      status: c.status,
      submitted_at: c.submitted_at,
      source_file: c.routing_source?.source_file ?? null,
    });
    const policySnapshot = (pol: ConsentPolicyInput) => {
      const {
        assured_residential_address: _address,
        assured_address_latitude: _lat,
        assured_address_longitude: _lon,
        assured_address_accuracy_m: _accuracy,
        assured_address_source: _addressSource,
        assured_address_verified_at: _addressVerifiedAt,
        consent_location_last_latitude: _captureLat,
        consent_location_last_longitude: _captureLon,
        ...safe
      } = pol;
      return safe;
    };
    const policyFigures = (pol: ConsentPolicyInput) => {
      const out = evaluateConsentPolicy(pol);
      return {
        assessment_status: out.assessment_status,
        consent_gap_status: out.consent_gap_status,
        consent_tier: out.consent_tier,
        exposure_at_gap: out.exposure_at_gap,
      };
    };
    const isImportedPolicy = (pol: ConsentPolicyInput) =>
      pol.contact_source === 'Claims file import' ||
      pol.conflict_review !== undefined ||
      (pol.import_claim_amount !== null && pol.import_claim_amount !== undefined);

    let removedClaims: ClaimPreviewRecord[] = [];
    let removedPolicy: ConsentPolicyInput | null = null;
    let policyKeptNote = '';
    if (claimId) {
      const claim = this.state.claims_preview.find((c) => c.claim_id === claimId);
      if (!claim) throw new Error(`Claim ${claimId} not found in this workspace`);
      if (claim.sample_book === true) throw new Error(`${claimId} is part of the sample book, not an imported claim. Nothing was removed.`);
      if (claim.status !== 'UPLOADED_SAMPLE') throw new Error(`${claimId} was not added from a file or typed in, so it is not removed this way. Nothing was removed.`);
      if (workedOn(claimId)) throw new Error(`${claimId} has recorded work on it (a decision, evidence, a recovery case or an agent run). It stays on file. Nothing was removed.`);
      removedClaims = [claim];
      const policy = this.state.consent_policies.find((pol) => pol.policy_id === claim.policy_ref);
      if (policy && params.remove_policy === true) {
        const siblings = this.state.claims_preview.filter((c) => c.policy_ref === policy.policy_id && c.claim_id !== claimId);
        if (siblings.length === 0) removedPolicy = policy;
        else policyKeptNote = `Policy ${policy.policy_id} stays on file: ${siblings.length} other claim(s) still link to it (${siblings.map((c) => c.claim_id).join(', ')}).`;
      }
    } else {
      const policy = this.state.consent_policies.find((pol) => pol.policy_id === policyId);
      if (!policy) throw new Error(`Policy ${policyId} not found in this workspace`);
      const linked = this.state.claims_preview.filter((c) => c.policy_ref === policyId);
      if (linked.some((c) => c.sample_book === true)) throw new Error(`${policyId} is part of the sample book, not an imported policy. Nothing was removed.`);
      if (!linked.length && !isImportedPolicy(policy)) throw new Error(`${policyId} has no imported claims linked to it. Nothing was removed.`);
      for (const c of linked) {
        if (c.status !== 'UPLOADED_SAMPLE') throw new Error(`${c.claim_id} was not added from a file or typed in, so it is not removed this way. Nothing was removed.`);
        if (workedOn(c.claim_id)) throw new Error(`${c.claim_id} has recorded work on it (a decision, evidence, a recovery case or an agent run). It stays on file. Nothing was removed.`);
      }
      removedClaims = linked;
      removedPolicy = policy;
    }

    const claimSnapshots = removedClaims.map(claimSnapshot);
    const sourceFiles = [...new Set(claimSnapshots.map((s) => s.source_file).filter((f): f is string => Boolean(f)))];
    const policyRef = removedPolicy?.policy_id ?? removedClaims[0]?.policy_ref ?? '';
    const removedPolicyId = removedPolicy?.policy_id ?? null;
    const removedIds = removedClaims.map((c) => c.claim_id);

    if (this.pool) {
      // Same scope invariant as removeClaims: the pooled PostgreSQL path exists only
      // for the 'original' workspace; every other workspace keeps pool === null.
      if (this.workspaceId !== 'original') throw Error('REMOVE_IMPORTED_PG_SCOPE_VIOLATION');
      const client = await this.pool.connect();
      try {
        await client.query('BEGIN');
        if (removedIds.length) await client.query('DELETE FROM claims_preview WHERE org_id = $1 AND claim_id = ANY($2::text[])', [DEFAULT_ORG_ID, removedIds]);
        if (removedPolicyId) await client.query('DELETE FROM consent_policies WHERE org_id = $1 AND policy_id = $2', [DEFAULT_ORG_ID, removedPolicyId]);
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw error;
      } finally { client.release(); }
    }
    if (removedIds.length) this.state.claims_preview = this.state.claims_preview.filter((c) => !removedIds.includes(c.claim_id));
    if (removedPolicyId) this.state.consent_policies = this.state.consent_policies.filter((pol) => pol.policy_id !== removedPolicyId);
    await this.persistLocal();
    await this.logAudit({
      actor_role: params.actor_role as RoleId,
      actor_id: params.actor_id,
      action: 'IMPORTED_RECORD_REMOVED',
      object_type: removedPolicy ? 'consent_policy' : 'claim',
      object_id: removedPolicyId ?? removedIds.join(','),
      details: {
        mode: claimId ? 'claim' : 'policy',
        reason,
        claim_refs: removedIds,
        policy_ref: policyRef || null,
        policy_removed: Boolean(removedPolicy),
        ...(policyKeptNote ? { policy_kept_note: policyKeptNote } : {}),
        source_file: sourceFiles[0] ?? null,
        source_files: sourceFiles,
        claims_removed: claimSnapshots,
        ...(removedPolicy ? { policy_removed_snapshot: policySnapshot(removedPolicy), policy_figures_on_screen: policyFigures(removedPolicy) } : {}),
      },
    });
    await this.recomputeAnomalyAlerts(params.actor_role as RoleId, params.actor_id);
    return cloneCommandData({
      removed_claims: removedIds,
      policy_ref: policyRef || null,
      policy_removed: Boolean(removedPolicy),
      ...(policyKeptNote ? { policy_kept_note: policyKeptNote } : {}),
    });
  }

  async addUploadedClaims(params: { claims: ClaimPreviewRecord[]; ledger: LedgerEntryInput[]; consent_policies?: ConsentPolicyInput[]; consent_conflicts?: ConsentConflictRecord[]; actor_role: string; actor_id: string; file_name: string }): Promise<ConsentMergeOutcome> {
    this.assertUsable();
    params = cloneCommandData(params);
    // Cross-upload merge is computed once, against this organisation's stored
    // consent records (the in-memory mirror the database was loaded into):
    // compatible new facts fill unknowns; explicit disagreements are kept and
    // reported for human review, never overwritten silently.
    const incomingConsent = params.consent_policies ?? [];
    const stateById = new Map(this.state.consent_policies.map((p) => [p.policy_id, p]));
    const mergeOutcome: ConsentMergeOutcome = { consent_conflicts: [], consent_filled: [] };
    const mergedConsent: ConsentPolicyInput[] = [];
    for (const inc of incomingConsent) {
      const existing = stateById.get(inc.policy_id);
      if (!existing) { mergedConsent.push(inc); continue; }
      const res = mergeConsentPolicy(existing, inc, {
        incomingClaimRefs: params.claims.filter((c) => c.policy_ref === inc.policy_id).map((c) => c.claim_id),
        nowIso: new Date().toISOString(),
      });
      mergedConsent.push(res.merged);
      if (res.filled.length) mergeOutcome.consent_filled.push({ policy_id: inc.policy_id, fields: res.filled });
      if (res.conflicts.length) {
        mergeOutcome.consent_conflicts.push({
          policy_id: inc.policy_id,
          claim_refs: params.claims.filter((c) => c.policy_ref === inc.policy_id).map((c) => c.claim_id),
          fields: res.conflicts.map((c) => c.field).sort(),
          existing: Object.fromEntries(res.conflicts.map((c) => [c.field, c.existing])),
          incoming: Object.fromEntries(res.conflicts.map((c) => [c.field, c.incoming])),
        });
      }
    }
    if (this.pool) {
      // PostgreSQL store: write the rows first, in one transaction, so memory never shows a
      // claim the database does not hold. Row-level security (006) binds every row to this org.
      const client = await this.pool.connect();
      try {
        await client.query('BEGIN');
        for (const clm of params.claims) {
          await client.query(
            `INSERT INTO claims_preview (
              claim_id, org_id, policy_ref, deceased_alias, submitted_at,
              death_to_reg_days, inception_to_death_days, bi1663_box24_word_of_mouth,
              living_person_signal, dha_office_outlier, certifier_cluster_id,
              parlour_name, voluntary_parlour_elected, avs_r_status, agent_churn_flag,
              claim_amount, has_dispute_notice, dispute_opened_at, dispute_reason, status,
              routing_source, sample_book
            ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22)`,
            [clm.claim_id, DEFAULT_ORG_ID, clm.policy_ref, clm.deceased_alias, clm.submitted_at,
              clm.death_to_reg_days, clm.inception_to_death_days, clm.bi1663_box24_word_of_mouth,
              clm.living_person_signal, clm.dha_office_outlier, clm.certifier_cluster_id,
              clm.parlour_name, clm.voluntary_parlour_elected, clm.avs_r_status, clm.agent_churn_flag,
              clm.claim_amount, clm.has_dispute_notice, clm.dispute_opened_at, clm.dispute_reason, clm.status,
              clm.routing_source ? JSON.stringify(clm.routing_source) : null,
              clm.sample_book === true],
          );
        }
        for (const l of params.ledger) {
          await client.query(
            `INSERT INTO ledger_entries (
              entry_id, org_id, case_ref, basis, event_type, description,
              amount_at_stake, legal_costs, flagged_before_payout, existing_controls_flagged,
              human_confirmed, bank_reconciled, forensics_signoff, forensics_signoff_by,
              finance_signoff, finance_signoff_by, cleared_fp, review_hours, event_date
            ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)`,
            [l.entry_id, DEFAULT_ORG_ID, l.case_ref, l.basis, l.event_type, l.description,
              l.amount_at_stake, l.legal_costs, l.flagged_before_payout, l.existing_controls_flagged,
              l.human_confirmed, l.bank_reconciled, l.forensics_signoff, l.forensics_signoff_by ?? null,
              l.finance_signoff, l.finance_signoff_by ?? null, l.cleared_fp, l.review_hours, l.event_date],
          );
        }
        for (const p of mergedConsent) {
          await client.query(
            `INSERT INTO consent_policies (
              policy_id, org_id, product_type, proposer_alias, assured_alias, payer_alias,
              proposer_ne_assured, payer_ne_assured, cover_amount, accidental_multiplier,
              cover_increase_12m, unrelated_lives_same_payer, beneficiary_relationship,
              independent_contact_on_file, contact_source, consent_record_exists,
              consent_via_independent_channel, preferred_language, duress_alert, cert_hash, import_claim_amount, conflict_review
            ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22)
            ON CONFLICT (policy_id) DO UPDATE SET
              product_type=EXCLUDED.product_type, proposer_alias=EXCLUDED.proposer_alias,
              assured_alias=EXCLUDED.assured_alias, payer_alias=EXCLUDED.payer_alias,
              proposer_ne_assured=EXCLUDED.proposer_ne_assured, payer_ne_assured=EXCLUDED.payer_ne_assured,
              cover_amount=EXCLUDED.cover_amount, accidental_multiplier=EXCLUDED.accidental_multiplier,
              cover_increase_12m=EXCLUDED.cover_increase_12m, unrelated_lives_same_payer=EXCLUDED.unrelated_lives_same_payer,
              beneficiary_relationship=EXCLUDED.beneficiary_relationship,
              independent_contact_on_file=EXCLUDED.independent_contact_on_file, contact_source=EXCLUDED.contact_source,
              consent_record_exists=EXCLUDED.consent_record_exists,
              consent_via_independent_channel=EXCLUDED.consent_via_independent_channel,
              preferred_language=EXCLUDED.preferred_language, duress_alert=EXCLUDED.duress_alert,
              cert_hash=EXCLUDED.cert_hash, import_claim_amount=EXCLUDED.import_claim_amount, conflict_review=EXCLUDED.conflict_review`,
            [
              p.policy_id, DEFAULT_ORG_ID, p.product_type, p.proposer_alias, p.assured_alias, p.payer_alias,
              p.proposer_ne_assured, p.payer_ne_assured, p.cover_amount, p.accidental_multiplier,
              p.cover_increase_12m, p.unrelated_lives_same_payer, p.beneficiary_relationship,
              p.independent_contact_on_file, p.contact_source, p.consent_record_exists,
              p.consent_via_independent_channel, p.preferred_language, p.duress_alert, p.cert_hash ?? null, p.import_claim_amount ?? null,
              p.conflict_review ? JSON.stringify(p.conflict_review) : null,
            ],
          );
        }
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw error;
      } finally { client.release(); }
    }
    this.state.claims_preview = [...params.claims, ...this.state.claims_preview];
    this.state.ledger_entries = [...params.ledger, ...this.state.ledger_entries];
    if (mergedConsent.length) {
      const mergedById = new Map(mergedConsent.map((p) => [p.policy_id, p]));
      const kept = this.state.consent_policies.map((p) => mergedById.get(p.policy_id) ?? p);
      const fresh = mergedConsent.filter((p) => !stateById.has(p.policy_id));
      this.state.consent_policies = [...fresh, ...kept];
    }
    await this.persistLocal();
    await this.logAudit({ actor_role: params.actor_role as RoleId, actor_id: params.actor_id, action: insurerData() ? 'UPLOAD_STORED' : 'UPLOAD_STORED_SAMPLE', object_type: 'claim', object_id: params.file_name, details: { claims: params.claims.length, ...(params.consent_policies?.length ? { consent_policies: params.consent_policies.length } : {}), ...(params.consent_conflicts?.length ? { consent_conflicts: params.consent_conflicts.length } : {}), ...(mergeOutcome.consent_conflicts.length ? { consent_merge_conflicts: mergeOutcome.consent_conflicts.length } : {}), ...((params.consent_conflicts?.length || mergeOutcome.consent_conflicts.length) ? { consent_conflict_details: [...(params.consent_conflicts ?? []), ...mergeOutcome.consent_conflicts] } : {}), ...(mergeOutcome.consent_filled.length ? { consent_fields_filled: mergeOutcome.consent_filled } : {}) } });
    return cloneCommandData(mergeOutcome);
  }

  // Sealed originals: PostgreSQL is the durable home whenever the store is
  // database-backed, so bytes survive a redeploy (a fresh container reads
  // them back). The content-addressed files remain only for the JSON-file
  // mode, and as a read-through fallback: a byte string found on disk in
  // database mode is copied into PostgreSQL on first read, never the other
  // way round. Every read recomputes SHA-256 from the stored bytes.
  private postgresOriginals(): boolean { return Boolean(this.pool || this.wsRepo); }

  private async putOriginalToPostgres(contentHash: string, bytes: Buffer): Promise<void> {
    if (this.pool) {
      await this.pool.query(
        'INSERT INTO evidence_original_store (store_key, content_hash, bytes, byte_size) VALUES ($1, $2, $3, $4) ON CONFLICT (store_key, content_hash) DO NOTHING',
        [this.workspaceId, contentHash, bytes, bytes.length],
      );
      return;
    }
    if (this.wsRepo) await this.wsRepo.putOriginal(this.workspaceId, contentHash, bytes);
  }

  private async readOriginalFromPostgres(contentHash: string): Promise<Buffer | null> {
    if (this.pool) {
      const r = await this.pool.query<{ bytes: Buffer }>(
        'SELECT bytes FROM evidence_original_store WHERE store_key = $1 AND content_hash = $2',
        [this.workspaceId, contentHash],
      );
      return r.rows[0] ? Buffer.from(r.rows[0].bytes) : null;
    }
    if (this.wsRepo) return this.wsRepo.readOriginal(this.workspaceId, contentHash);
    return null;
  }

  /** Validate (size + SHA-256, as the file store always did) and durably store one original's bytes. */
  private async putEvidenceOriginal(contentHash: string, bytes: Uint8Array): Promise<void> {
    if (!bytes.length || bytes.length > 5 * 1024 * 1024 || sha256Bytes(bytes) !== contentHash) throw Error('Original evidence hash or size mismatch');
    const buf = Buffer.from(bytes);
    if (this.postgresOriginals()) { await this.putOriginalToPostgres(contentHash, buf); return; }
    this.originals.put(this.workspaceId, contentHash, buf);
  }

  /** Read one original's bytes, recomputing SHA-256. Falls back to a pre-existing disk file in database mode and copies it into PostgreSQL. */
  private async readEvidenceOriginalBytes(contentHash: string): Promise<Buffer> {
    if (this.postgresOriginals()) {
      const fromDb = await this.readOriginalFromPostgres(contentHash);
      if (fromDb) {
        if (sha256Bytes(fromDb) !== contentHash) throw Error('Original evidence integrity check failed');
        return fromDb;
      }
      // Pre-existing disk file (sealed before originals moved to PostgreSQL):
      // serve it and copy it into the durable store, so it survives the next redeploy.
      const fromDisk = this.originals.read(this.workspaceId, contentHash);
      await this.putOriginalToPostgres(contentHash, fromDisk);
      return fromDisk;
    }
    return this.originals.read(this.workspaceId, contentHash);
  }

  /** Verify one retained original against its sealed hash: verified, missing, or changed. Always recomputes from stored bytes. */
  async verifyEvidenceOriginal(contentHash: string, expectedByteSize?: number | null): Promise<OriginalFileVerifyOutcome> {
    this.assertUsable();
    const outcome = (bytes: Buffer | null): OriginalFileVerifyOutcome => {
      if (!bytes) return { status: 'missing_original', expected_sha256: contentHash, actual_sha256: null, byte_size_on_disk: null };
      const actual = sha256Bytes(bytes);
      const sizeMismatch = typeof expectedByteSize === 'number' && bytes.length !== expectedByteSize;
      return actual === contentHash && !sizeMismatch
        ? { status: 'verified', expected_sha256: contentHash, actual_sha256: actual, byte_size_on_disk: bytes.length }
        : { status: 'hash_mismatch', expected_sha256: contentHash, actual_sha256: actual, byte_size_on_disk: bytes.length };
    };
    if (this.postgresOriginals()) {
      const fromDb = await this.readOriginalFromPostgres(contentHash);
      if (fromDb) return cloneCommandData(outcome(fromDb));
      const disk = this.originals.verify(this.workspaceId, contentHash, expectedByteSize);
      if (disk.status !== 'missing_original' && disk.actual_sha256 === contentHash) {
        // Genuine bytes found on disk: move them into PostgreSQL now.
        try { await this.putOriginalToPostgres(contentHash, this.originals.read(this.workspaceId, contentHash)); } catch { /* read-back stays honest below */ }
      }
      return cloneCommandData(disk);
    }
    return cloneCommandData(this.originals.verify(this.workspaceId, contentHash, expectedByteSize));
  }

  async readEvidenceOriginal(evidenceId: string): Promise<{ bytes: Buffer; item: EvidenceItemRecord }> {
    this.assertUsable();
    const item = this.state.evidence_items.find((e) => e.evidence_id === evidenceId);
    if (!item?.original_stored || !item.attachment_meta) throw new Error('No retained original is available for this evidence record');
    const bytes = await this.readEvidenceOriginalBytes(item.attachment_meta.binary_sha256);
    return cloneCommandData({ bytes, item });
  }

  // One append at a time. The next evidence id and prev_chain_hash are read
  // before the database write is awaited; two overlapping appends would
  // otherwise take the same id and fork the chain.
  private evidenceQueue: Promise<void> = Promise.resolve();
  private evidenceTurn(): Promise<() => void> {
    let release!: () => void;
    const done = new Promise<void>((r) => { release = r; });
    const turn = this.evidenceQueue.then(() => release);
    this.evidenceQueue = this.evidenceQueue.then(() => done);
    return turn;
  }

  async appendEvidence(params: {
    case_ref: string;
    title: string;
    content_summary: string;
    evidence_tag: EvidenceTag;
    source_adapter: string;
    uploader_id: string;
    actor_role: RoleId;
    access_authority: string;
    attachment_meta?: EvidenceItemRecord['attachment_meta'];
    /** Retained original document bytes, hash-checked before storage. */
    original_bytes?: Uint8Array;
    /**
     * CT-UX-006a defence in depth: the caller declares how `case_ref` binds
     * (claim in this workspace / consent policy in this workspace / explicitly
     * authorised synthetic reference). Without a declaration the kind is
     * inferred from this workspace's books; a reference in neither book is
     * refused as orphan evidence. See server/evidenceClaimBinding.ts.
     */
    evidence_binding?: EvidenceBindingDeclaration;
  }): Promise<EvidenceItemRecord> {
    this.assertUsable();
    params = cloneCommandData(params);
    const release = await this.evidenceTurn();
    try {
      if (!params.evidence_tag || !VALID_EVIDENCE_TAGS.has(params.evidence_tag)) {
        throw new Error('Mandatory evidence_tag missing or invalid');
      }
      if (this.state.tamper_backup_items !== null) {
        throw new Error(
          'Vault integrity failed closed: restore verified chain before appending new evidence',
        );
      }
      // WORM guard: never extend a corrupted history, even if corruption happened
      // outside the tamper flag. Append-only holds or the write is refused.
      if (!verifyEvidenceChain(this.state.evidence_items).valid) {
        throw new Error(
          'Vault integrity failed closed: chain verification failed before append',
        );
      }

      // CT-UX-006a: bind the reference to this workspace's own books (or an
      // explicitly authorised synthetic reference) before sealing anything.
      // Runs inside the append queue, after the integrity checks above, so a
      // refused binding never writes an original or extends the chain.
      const bindingKind = classifyEvidenceBinding({
        caseRef: params.case_ref,
        declaredKind: params.evidence_binding?.kind ?? null,
        workspaceClaimVerified: params.evidence_binding?.workspaceClaimVerified,
        currentClaimRefs: new Set(this.state.claims_preview.map((c) => c.claim_id)),
        currentPolicyRefs: new Set(this.state.consent_policies.map((p) => p.policy_id)),
      });

      const prev_chain_hash =
        this.state.evidence_items.length > 0
          ? this.state.evidence_items[this.state.evidence_items.length - 1]
              .chain_hash
          : GENESIS_CHAIN_HASH;

      const evidence_id = `EVD-${String(this.state.evidence_items.length + 1).padStart(4, '0')}`;
      const created_at = new Date().toISOString();
      const sha256_content = computeContentHash(params.content_summary);
      const chain_hash = computeChainHash({
        prev_chain_hash,
        sha256_content,
        evidence_id,
        org_id: this.state.org_id,
        case_ref: params.case_ref,
        evidence_tag: params.evidence_tag,
        uploader_id: params.uploader_id,
        created_at,
        // Phase 2.1: sealed records hash v2 (binding_kind in the canonical
        // metadata); records without a binding kind stay on the legacy v1 form.
        binding_kind: bindingKind,
      });

      if (params.attachment_meta && params.original_bytes) {
        await this.putEvidenceOriginal(params.attachment_meta.binary_sha256, params.original_bytes);
      }
      const originalStored = Boolean(params.attachment_meta && params.original_bytes);

      const item: EvidenceItemRecord = {
        evidence_id,
        org_id: this.state.org_id,
        case_ref: params.case_ref,
        binding_kind: bindingKind,
        title: params.title,
        content_summary: params.content_summary,
        evidence_tag: params.evidence_tag,
        source_adapter: params.source_adapter,
        sha256_content,
        prev_chain_hash,
        chain_hash,
        uploader_id: params.uploader_id,
        access_authority: params.access_authority,
        custody_log: [
          {
            actor: params.uploader_id,
            action: params.attachment_meta
              ? `SEALED_INGESTED_${params.attachment_meta.capture_mode.toUpperCase()}`
              : 'SEALED_APPEND_ONLY',
            ts: created_at,
          },
        ],
        created_at,
        ...(params.attachment_meta
          ? { attachment_meta: params.attachment_meta }
          : {}),
        ...(originalStored ? { original_stored: true } : {}),
      };

      if (this.pool) {
        await this.pool.query(
          `INSERT INTO evidence_items (
            evidence_id, org_id, case_ref, title, content_summary, evidence_tag,
            source_adapter, sha256_content, prev_chain_hash, chain_hash,
            uploader_id, access_authority, custody_log, created_at,
            attachment_meta, original_stored, binding_kind
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,$14,$15::jsonb,$16,$17)`,
          [
            item.evidence_id,
            item.org_id,
            item.case_ref,
            item.title,
            item.content_summary,
            item.evidence_tag,
            item.source_adapter,
            item.sha256_content,
            item.prev_chain_hash,
            item.chain_hash,
            item.uploader_id,
            item.access_authority,
            JSON.stringify(item.custody_log),
            item.created_at,
            JSON.stringify(item.attachment_meta ?? null),
            item.original_stored === true,
            item.binding_kind ?? null,
          ],
        );
      }

      this.state.evidence_items = [...this.state.evidence_items, item];
      await this.persistLocal();
      await this.logAudit({
        actor_role: params.actor_role,
        actor_id: params.uploader_id,
        action: 'EVIDENCE_APPENDED',
        object_type: 'evidence_item',
        object_id: item.evidence_id,
        details: {
          case_ref: item.case_ref,
          binding_kind: item.binding_kind,
          evidence_tag: item.evidence_tag,
          chain_hash: item.chain_hash,
        },
      });
      return cloneCommandData(item);
    } finally {
      release();
    }
  }

  async simulateTamperAttack(actor_role: RoleId, actor_id: string) {
    this.assertUsable();
    if (this.state.evidence_items.length < 2) {
      throw new Error('Need at least 2 evidence items to simulate tampering');
    }
    if (!this.state.tamper_backup_items) {
      this.state.tamper_backup_items = structuredClone(this.state.evidence_items);
    }
    const targetIdx = Math.min(1, this.state.evidence_items.length - 1);
    this.state.evidence_items[targetIdx] = {
      ...this.state.evidence_items[targetIdx],
      content_summary:
        this.state.evidence_items[targetIdx].content_summary +
        ' [SIMULATED_TAMPER_ALTERED_FIGURE]',
    };
    await this.persistLocal();
    const verification = verifyEvidenceChain(this.state.evidence_items);
    await this.logAudit({
      actor_role,
      actor_id,
      action: 'VAULT_TAMPER_SIMULATED',
      object_type: 'evidence_vault',
      object_id: verification.failed_evidence_id ?? 'unknown',
      details: { failed_closed: !verification.valid, reason: verification.reason },
    });
    return cloneCommandData(verification);
  }

  async restoreValidChain(actor_role: RoleId, actor_id: string) {
    this.assertUsable();
    if (this.state.tamper_backup_items) {
      this.state.evidence_items = structuredClone(this.state.tamper_backup_items);
      this.state.tamper_backup_items = null;
      await this.persistLocal();
    }
    const verification = verifyEvidenceChain(this.state.evidence_items);
    await this.logAudit({
      actor_role,
      actor_id,
      action: 'VAULT_CHAIN_RESTORED',
      object_type: 'evidence_vault',
      object_id: DEFAULT_ORG_ID,
      details: { valid: verification.valid },
    });
    return cloneCommandData(verification);
  }

  async applyConsentSimulation(params: {
    policy_id: string;
    outcome: 'confirm' | 'decline' | 'duress';
    independent_contact_on_file: boolean;
    language: ConsentPolicyInput['preferred_language'];
    actor_role: RoleId;
    actor_id: string;
  }) {
    this.assertUsable();
    params = cloneCommandData(params);
    const policy = this.state.consent_policies.find(
      (p) => p.policy_id === params.policy_id,
    );
    if (!policy) {
      throw new Error(`Policy ${params.policy_id} not found`);
    }

    policy.independent_contact_on_file = params.independent_contact_on_file;
    policy.contact_source = params.independent_contact_on_file
      ? 'KYC Bureau'
      : 'Applicant-Supplied Only';
    policy.preferred_language = params.language;

    let evidenceNote = '';
    if (params.outcome === 'confirm') {
      policy.consent_record_exists = true;
      policy.consent_via_independent_channel = params.independent_contact_on_file;
      policy.duress_alert = false;
      policy.cert_hash = `cert-${Date.now().toString(16)}`;
      evidenceNote = `Life assured confirmed cover & comprehension answer in ${params.language} (independent_contact=${params.independent_contact_on_file}).`;
    } else if (params.outcome === 'decline') {
      policy.consent_record_exists = true;
      policy.consent_via_independent_channel = params.independent_contact_on_file;
      policy.duress_alert = false;
      policy.cert_hash = null;
      evidenceNote = `Life assured DECLINED / unrecognised cover in ${params.language}; policy paused for underwriter review.`;
    } else {
      policy.consent_record_exists = true;
      policy.consent_via_independent_channel = params.independent_contact_on_file;
      policy.duress_alert = true;
      policy.cert_hash = `duress-${Date.now().toString(16)}`;
      evidenceNote = `SILENT DURESS ("Not Me") triggered in ${params.language}. External screen rendered generic system timeout; silent underwriting alert opened.`;
    }

    if (this.pool) {
      await this.pool.query(
        `UPDATE consent_policies
         SET independent_contact_on_file=$1, contact_source=$2, preferred_language=$3,
             consent_record_exists=$4, consent_via_independent_channel=$5,
             duress_alert=$6, cert_hash=$7, updated_at=NOW()
         WHERE policy_id=$8 AND org_id=$9`,
        [
          policy.independent_contact_on_file,
          policy.contact_source,
          policy.preferred_language,
          policy.consent_record_exists,
          policy.consent_via_independent_channel,
          policy.duress_alert,
          policy.cert_hash ?? null,
          policy.policy_id,
          DEFAULT_ORG_ID,
        ],
      );
    }

    let evidenceItem: EvidenceItemRecord | null = null;
    if (this.state.tamper_backup_items === null) {
      evidenceItem = await this.appendEvidence({
        case_ref: policy.policy_id,
        evidence_binding: { kind: 'policy' },
        title:
          params.outcome === 'duress'
            ? `Silent Duress Telemetry — ${policy.policy_id}`
            : `Out-of-Band Consent Response — ${policy.policy_id}`,
        content_summary: evidenceNote,
        evidence_tag: 'Verified Fact',
        source_adapter: 'SIMULATED ADAPTER (WhatsApp / USSD Gateway)',
        uploader_id: params.actor_id,
        actor_role: params.actor_role,
        access_authority: 'PPR Third-Party Consent Verification',
      });
    }

    await this.persistLocal();
    await this.logAudit({
      actor_role: params.actor_role,
      actor_id: params.actor_id,
      action:
        params.outcome === 'duress'
          ? 'CONSENT_SILENT_DURESS_TRIGGERED'
          : `CONSENT_${params.outcome.toUpperCase()}`,
      object_type: 'consent_policy',
      object_id: policy.policy_id,
      details: {
        language: params.language,
        independent_contact_on_file: params.independent_contact_on_file,
        vault_hash: evidenceItem?.chain_hash ?? null,
      },
    });

    const newlyTriggeredAlerts = await this.recomputeAnomalyAlerts(
      params.actor_role,
      params.actor_id,
    );

    const {
      assured_residential_address: _address,
      assured_address_latitude: _addressLat,
      assured_address_longitude: _addressLon,
      assured_address_accuracy_m: _addressAccuracy,
      assured_address_source: _addressSource,
      assured_address_verified_at: _addressVerifiedAt,
      consent_location_last_latitude: _captureLat,
      consent_location_last_longitude: _captureLon,
      ...safePolicy
    } = policy;
    return cloneCommandData({
      policy: {
        ...safePolicy,
        assured_address_reference_set: Number.isFinite(policy.assured_address_latitude) && Number.isFinite(policy.assured_address_longitude),
      },
      evidenceItem,
      newly_triggered_alerts: newlyTriggeredAlerts,
      external_screen_message:
        params.outcome === 'duress'
          ? 'System timeout — please try again later.'
          : params.outcome === 'confirm'
            ? 'Thank you. Your cover confirmation has been recorded.'
            : 'Thank you. Your response has been recorded and a specialist will follow up.',
    });
  }

  async resolveConsentConflict(params: {
    policy_id: string;
    values: Partial<Record<ConsentFactField, ConsentFactValue>>;
    reason: string;
    actor_role: RoleId;
    actor_id: string;
  }) {
    this.assertUsable();
    params = cloneCommandData(params);
    const policy = this.state.consent_policies.find(
      (p) => p.policy_id === params.policy_id,
    );
    if (!policy) {
      throw new Error(`Policy ${params.policy_id} not found`);
    }
    const block = policy.conflict_review;
    if (!block || block.status !== 'open') {
      throw new Error(`Policy ${params.policy_id} has no open consent-facts conflict to decide`);
    }
    const reason = String(params.reason ?? '').trim();
    if (reason.length < 4) {
      throw new Error('A reason for the decision is required — a few words on why these facts stand.');
    }
    const values: Partial<Record<ConsentFactField, ConsentFactValue>> = {};
    for (const field of block.disputed_fields) {
      const chosen = params.values?.[field];
      if (chosen === null || chosen === undefined) {
        throw new Error(`Choose which facts stand: ${field} has no decision yet.`);
      }
      const asserted = block.observations
        .map((o) => o.facts[field])
        .filter((v) => v !== null && v !== undefined);
      if (!asserted.includes(chosen)) {
        throw new Error(`The chosen value for ${field} was not asserted by any record in the conflict.`);
      }
      values[field] = chosen;
    }
    const decidedAt = this.now().toISOString();
    const record = policy as unknown as Record<string, unknown>;
    for (const [field, value] of Object.entries(values)) record[field] = value;
    block.status = 'resolved';
    block.resolution = {
      values,
      decided_by: params.actor_id,
      decided_by_role: params.actor_role,
      decided_at: decidedAt,
      reason,
    };

    if (this.pool) {
      await this.pool.query(
        `UPDATE consent_policies
         SET proposer_ne_assured=$1, payer_ne_assured=$2, cover_amount=$3,
             accidental_multiplier=$4, cover_increase_12m=$5, unrelated_lives_same_payer=$6,
             beneficiary_relationship=$7, independent_contact_on_file=$8,
             consent_record_exists=$9, consent_via_independent_channel=$10,
             preferred_language=$11, duress_alert=$12, conflict_review=$13, updated_at=NOW()
         WHERE policy_id=$14 AND org_id=$15`,
        [
          policy.proposer_ne_assured,
          policy.payer_ne_assured,
          policy.cover_amount,
          policy.accidental_multiplier,
          policy.cover_increase_12m,
          policy.unrelated_lives_same_payer,
          policy.beneficiary_relationship,
          policy.independent_contact_on_file,
          policy.consent_record_exists,
          policy.consent_via_independent_channel,
          policy.preferred_language,
          policy.duress_alert,
          JSON.stringify(policy.conflict_review),
          policy.policy_id,
          DEFAULT_ORG_ID,
        ],
      );
    }

    await this.persistLocal();
    await this.logAudit({
      actor_role: params.actor_role,
      actor_id: params.actor_id,
      action: 'CONSENT_CONFLICT_RESOLVED',
      object_type: 'consent_policy',
      object_id: policy.policy_id,
      details: {
        fields: [...block.disputed_fields],
        values,
        reason,
        observations: block.observations.length,
      },
    });
    await this.recomputeAnomalyAlerts(params.actor_role, params.actor_id);
    return cloneCommandData({
      policy_id: policy.policy_id,
      status: 'resolved' as const,
      decided_at: decidedAt,
      fields: [...block.disputed_fields],
    });
  }

  private async recomputeAnomalyAlerts(
    actorRole: RoleId,
    actorId: string,
  ): Promise<AnomalyAlertRecord[]> {
    this.assertUsable();
    const evaluated = evaluateAnomalyThresholdAlerts({
      policies: this.state.consent_policies,
      thresholdPct: this.state.anomaly_threshold_pct,
      existingAlerts: this.state.anomaly_alerts ?? [],
    });
    this.state.anomaly_alerts = evaluated.alerts;
    await this.persistLocal();

    for (const item of evaluated.newlyTriggered) {
      await this.logAudit({
        actor_role: actorRole,
        actor_id: actorId,
        action: 'ANOMALY_THRESHOLD_BREACHED',
        object_type: 'anomaly_alert',
        object_id: item.alert_id,
        details: {
          product_type: item.product_type,
          pattern_id: item.pattern_id,
          density_pct: item.density_pct,
          threshold_pct: item.threshold_pct,
          affected_count: item.affected_count,
          exposure_zar: item.exposure_zar,
        },
      });
    }

    return evaluated.newlyTriggered;
  }

  async updateAnomalyThreshold(
    thresholdPct: number,
    actorRole: RoleId,
    actorId: string,
  ): Promise<{
    threshold_pct: number;
    alerts: AnomalyAlertRecord[];
    newly_triggered: AnomalyAlertRecord[];
  }> {
    this.assertUsable();
    if (!Number.isFinite(thresholdPct) || thresholdPct < 5 || thresholdPct > 100) {
      throw new Error('Anomaly alert threshold must be between 5% and 100%.');
    }
    const rounded = Math.round(thresholdPct);
    this.state.anomaly_threshold_pct = rounded;
    await this.persistLocal();

    await this.logAudit({
      actor_role: actorRole,
      actor_id: actorId,
      action: 'ANOMALY_THRESHOLD_UPDATED',
      object_type: 'anomaly_threshold',
      object_id: DEFAULT_ORG_ID,
      details: { threshold_pct: rounded },
    });

    const newlyTriggered = await this.recomputeAnomalyAlerts(actorRole, actorId);
    return cloneCommandData({
      threshold_pct: rounded,
      alerts: this.state.anomaly_alerts,
      newly_triggered: newlyTriggered,
    });
  }

  async acknowledgeAnomalyAlert(
    alertId: string,
    actorRole: RoleId,
    actorId: string,
    actorName: string,
  ): Promise<AnomalyAlertRecord[]> {
    this.assertUsable();
    const now = new Date().toISOString();
    const alerts = this.state.anomaly_alerts ?? [];
    let ackCount = 0;

    if (alertId === 'all') {
      this.state.anomaly_alerts = alerts.map((a) => {
        if (!a.acknowledged) {
          ackCount += 1;
          return {
            ...a,
            acknowledged: true,
            acknowledged_by: actorName,
            acknowledged_at: now,
          };
        }
        return a;
      });
    } else {
      const target = alerts.find((a) => a.alert_id === alertId);
      if (!target) {
        throw new Error(`Anomaly alert ${alertId} not found`);
      }
      this.state.anomaly_alerts = alerts.map((a) =>
        a.alert_id === alertId
          ? {
              ...a,
              acknowledged: true,
              acknowledged_by: actorName,
              acknowledged_at: now,
            }
          : a,
      );
      ackCount = 1;
    }

    this.state.anomaly_alerts.sort((a, b) => {
      if (a.acknowledged !== b.acknowledged) return a.acknowledged ? 1 : -1;
      return b.density_pct - a.density_pct || b.exposure_zar - a.exposure_zar;
    });

    await this.persistLocal();
    await this.logAudit({
      actor_role: actorRole,
      actor_id: actorId,
      action: 'ANOMALY_ALERT_ACKNOWLEDGED',
      object_type: 'anomaly_alert',
      object_id: alertId,
      details: {
        acknowledged_by: actorName,
        acknowledged_count: ackCount,
      },
    });
    return cloneCommandData(this.state.anomaly_alerts);
  }

  async openClaimDisputeNotice(params: {
    claim_id: string;
    notice_text: string;
    actor_role: RoleId;
    actor_id: string;
  }) {
    this.assertUsable();
    params = cloneCommandData(params);
    const claim = this.state.claims_preview.find(
      (c) => c.claim_id === params.claim_id,
    );
    if (!claim) {
      throw new Error(`Claim ${params.claim_id} not found`);
    }

    const now = new Date().toISOString();
    claim.has_dispute_notice = true;
    claim.dispute_opened_at = now;
    claim.dispute_reason = params.notice_text;
    claim.status = '14-Day Dispute Open (Basdeo Notice Sent)';

    if (this.pool) {
      await this.pool.query(
        `UPDATE claims_preview
         SET has_dispute_notice = TRUE, dispute_opened_at = $1, dispute_reason = $2, status = $3
         WHERE claim_id = $4 AND org_id = $5`,
        [now, params.notice_text, claim.status, claim.claim_id, DEFAULT_ORG_ID],
      );
    }

    await this.persistLocal();
    await this.logAudit({
      actor_role: params.actor_role,
      actor_id: params.actor_id,
      action: 'BASDEO_DISPUTE_NOTICE_ISSUED',
      object_type: 'claim_preview',
      object_id: claim.claim_id,
      details: { assessor_id: params.actor_id },
    });
    return cloneCommandData(claim);
  }

  async addKpiAuditNote(params: {
    content: string;
    actor_role: RoleId;
    actor_id: string;
    actor_name: string;
    include_in_pdf?: boolean;
  }): Promise<{ note: KpiAuditNoteRecord; notes: KpiAuditNoteRecord[] }> {
    this.assertUsable();
    params = cloneCommandData(params);
    const cleanContent = normalizeKpiAuditNoteContent(params.content);
    const now = new Date().toISOString();
    const note: KpiAuditNoteRecord = {
      note_id: `NOTE-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      org_id: this.state.org_id,
      content: cleanContent,
      created_at: now,
      author_id: params.actor_id,
      author_name: params.actor_name,
      author_role: params.actor_role,
      include_in_pdf: params.include_in_pdf ?? true,
    };

    const existing = Array.isArray(this.state.kpi_audit_notes)
      ? this.state.kpi_audit_notes
      : [];
    this.state.kpi_audit_notes = [note, ...existing].slice(0, 25);
    await this.persistLocal();

    await this.logAudit({
      actor_role: params.actor_role,
      actor_id: params.actor_id,
      action: 'KPI_AUDIT_NOTE_ADDED',
      object_type: 'kpi_audit_note',
      object_id: note.note_id,
      details: {
        author_name: params.actor_name,
        include_in_pdf: note.include_in_pdf,
        char_count: note.content.length,
      },
    });

    return cloneCommandData({ note, notes: this.state.kpi_audit_notes });
  }

  async toggleKpiAuditNotePdf(params: {
    note_id: string;
    include_in_pdf: boolean;
    actor_role: RoleId;
    actor_id: string;
  }): Promise<KpiAuditNoteRecord[]> {
    this.assertUsable();
    params = cloneCommandData(params);
    const notes = this.state.kpi_audit_notes ?? [];
    const target = notes.find((n) => n.note_id === params.note_id);
    if (!target) {
      throw new Error(`KPI audit note ${params.note_id} not found`);
    }
    this.state.kpi_audit_notes = notes.map((n) =>
      n.note_id === params.note_id
        ? { ...n, include_in_pdf: params.include_in_pdf }
        : n,
    );
    await this.persistLocal();

    await this.logAudit({
      actor_role: params.actor_role,
      actor_id: params.actor_id,
      action: 'KPI_AUDIT_NOTE_PDF_TOGGLED',
      object_type: 'kpi_audit_note',
      object_id: params.note_id,
      details: { include_in_pdf: params.include_in_pdf },
    });

    return cloneCommandData(this.state.kpi_audit_notes);
  }

  async deleteKpiAuditNote(params: {
    note_id: string;
    actor_role: RoleId;
    actor_id: string;
  }): Promise<KpiAuditNoteRecord[]> {
    this.assertUsable();
    params = cloneCommandData(params);
    const notes = this.state.kpi_audit_notes ?? [];
    const exists = notes.some((n) => n.note_id === params.note_id);
    if (!exists) {
      throw new Error(`KPI audit note ${params.note_id} not found`);
    }
    this.state.kpi_audit_notes = notes.filter(
      (n) => n.note_id !== params.note_id,
    );
    await this.persistLocal();

    await this.logAudit({
      actor_role: params.actor_role,
      actor_id: params.actor_id,
      action: 'KPI_AUDIT_NOTE_REMOVED',
      object_type: 'kpi_audit_note',
      object_id: params.note_id,
    });

    return cloneCommandData(this.state.kpi_audit_notes);
  }

  async pingStore(): Promise<{
    ok: boolean;
    mode: 'postgres' | 'local-persistent';
    latencyMs: number;
    fileBytes?: number;
  }> {
    this.assertUsable();
    const start = performance.now();
    if (this.pool) {
      await this.pool.query('SELECT 1');
      return {
        ok: true,
        mode: 'postgres',
        latencyMs: Math.round((performance.now() - start) * 10) / 10,
      };
    }

    if (this.wsRepo) {
      await this.wsRepo.ping();
      return {
        ok: true,
        mode: 'postgres',
        latencyMs: Math.round((performance.now() - start) * 10) / 10,
      };
    }

    let fileBytes = 0;
    if (fs.existsSync(this.stateFile)) {
      const stat = fs.statSync(this.stateFile);
      fileBytes = stat.size;
    }
    return {
      ok: true,
      mode: 'local-persistent',
      latencyMs: Math.round((performance.now() - start) * 10) / 10,
      fileBytes,
    };
  }

  getClaimAgentContext(claimId: string) {
    this.assertUsable();
    this.ensureAnomalyStateInitialized();
    const claim = this.state.claims_preview.find((c) => c.claim_id === claimId);
    if (!claim) {
      throw new Error(`Claim ${claimId} not found`);
    }

    // Real clock for SLA timers; tests can replace store.now with a fixed clock.
    const timer = evaluateClaimTimers(claim, this.now().toISOString());
    const relatedEvidence = this.state.evidence_items.filter(
      (ev) => ev.case_ref === claim.claim_id || ev.case_ref === claim.policy_ref,
    );
    const relatedPolicies = this.state.consent_policies.filter(
      (p) => p.policy_id === claim.policy_ref,
    );
    const relatedRecoveryCases = this.state.recovery_cases.filter(
      (rc) =>
        rc.claim_ref === claim.claim_id || rc.policy_ref === claim.policy_ref,
    );
    const runs = (this.state.agent_runs ?? []).filter(
      (r) => r.claim_id === claim.claim_id,
    );
    const proposals = (this.state.agent_proposals ?? []).filter(
      (p) => p.claim_id === claim.claim_id,
    );
    const proposalIds = new Set(proposals.map((p) => p.proposal_id));
    const evidenceIds = new Set(relatedEvidence.map((e) => e.evidence_id));
    const claimAuditTrail = this.state.audit_log.filter(
      (a) =>
        a.object_id === claim.claim_id ||
        a.object_id === claim.policy_ref ||
        proposalIds.has(a.object_id) ||
        evidenceIds.has(a.object_id) ||
        a.details?.claim_id === claim.claim_id,
    );

    return structuredClone({
      claim,
      timer,
      related_evidence: relatedEvidence,
      related_policies: relatedPolicies,
      related_recovery_cases: relatedRecoveryCases,
      adapters: ADAPTER_INVENTORY,
      runs,
      proposals,
      claim_audit_trail: claimAuditTrail,
      synthetic_only: true as const,
    });
  }

  async recordClaimAgentRun(params: {
    claim_id: string;
    agent_id: ClaimAgentId;
    prompt_text: string;
    provider_label: string;
    model_label: string;
    duration_ms?: number;
    brief: ClaimAgentBrief;
    proposals: ProposedHumanActionDraft[];
    actor_role: RoleId;
    actor_id: string;
  }): Promise<{
    run: ClaimAgentRunRecord;
    proposals: ClaimAgentProposalRecord[];
  }> {
    this.assertUsable();
    params = cloneCommandData(params);
    this.ensureAnomalyStateInitialized();
    const agent = getClaimAgentById(params.agent_id);
    const now = new Date().toISOString();
    const runId = `AGRUN-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

    const run: ClaimAgentRunRecord = {
      run_id: runId,
      org_id: this.state.org_id,
      claim_id: params.claim_id,
      agent_id: agent.id,
      agent_name: agent.name,
      requested_by_role: params.actor_role,
      requested_by_id: params.actor_id,
      prompt_text: params.prompt_text.slice(0, 400),
      provider_label: params.provider_label,
      model_label: params.model_label,
      synthetic_only: true,
      duration_ms: params.duration_ms,
      brief: params.brief,
      created_at: now,
    };

    const createdProposals: ClaimAgentProposalRecord[] = params.proposals.map(
      (draft, idx) => ({
        proposal_id: `AGPROP-${Date.now()}-${idx + 1}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
        run_id: runId,
        org_id: this.state.org_id,
        claim_id: params.claim_id,
        agent_id: agent.id,
        proposal_type: draft.proposal_type,
        title: draft.title,
        rationale: draft.rationale,
        proposed_payload: draft.proposed_payload,
        lint_ok: draft.lint_ok,
        lint_violations: draft.lint_violations,
        status: 'pending',
        reviewed_by_role: null,
        reviewed_by_id: null,
        reviewed_by_name: null,
        reviewer_note: null,
        reviewed_at: null,
        committed_ref: null,
        created_at: now,
      }),
    );

    // Publication can succeed before audit/result detachment rejects. Do not
    // expose a partially recorded analysis as usable on this instance.
    try {
      this.state.agent_runs = [run, ...(this.state.agent_runs ?? [])].slice(
        0,
        40,
      );
      this.state.agent_proposals = [
        ...createdProposals,
        ...(this.state.agent_proposals ?? []),
      ].slice(0, 80);
      await this.persistLocal();

      await this.logAudit({
        actor_role: params.actor_role,
        actor_id: params.actor_id,
        action: 'CLAIM_AGENT_ANALYSIS_RUN',
        object_type: 'claim_preview',
        object_id: params.claim_id,
        details: {
          run_id: runId,
          claim_id: params.claim_id,
          agent_id: agent.id,
          agent_name: agent.name,
          provider: params.provider_label,
          model: params.model_label,
          duration_ms: params.duration_ms ?? null,
          finding_count: params.brief.findings.length,
          proposal_count: createdProposals.length,
          synthetic_only: true,
        },
      });

      return cloneCommandData({ run, proposals: createdProposals });
    } catch (error) {
      this.failureLatched = true;
      throw error; // Preserve the first internal failure; HTTP boundary redacts it.
    }
  }

  async reviewClaimAgentProposal(params: {
    claim_id: string;
    proposal_id: string;
    decision: 'approve' | 'reject';
    reviewer_note: string;
    actor_role: RoleId;
    actor_id: string;
    actor_name: string;
  }): Promise<ClaimAgentProposalRecord> {
    this.assertUsable();
    params = cloneCommandData(params);
    this.ensureAnomalyStateInitialized();
    if (!canRoleApproveAgentProposal(params.actor_role)) {
      throw new Error(
        'RBAC Denied: Finance / CFO role cannot approve or reject claim investigation proposals (Separation of Duties).',
      );
    }

    const proposal = (this.state.agent_proposals ?? []).find(
      (p) =>
        p.proposal_id === params.proposal_id && p.claim_id === params.claim_id,
    );
    if (!proposal) {
      throw new Error(`Agent proposal ${params.proposal_id} not found`);
    }
    if (proposal.status !== 'pending') {
      throw new Error(
        `Proposal ${params.proposal_id} has already been ${proposal.status}.`,
      );
    }

    const cleanNote = params.reviewer_note.trim().slice(0, 320);
    if (cleanNote.length < 5) {
      throw new Error(
        'Please provide a brief human reviewer note / objective reason (min 5 characters).',
      );
    }

    // Synchronous reservation before the first proposal action/await; per instance only.
    if (this.proposalReviewsInFlight.has(proposal.proposal_id)) {
      throw Error('PROPOSAL_REVIEW_IN_PROGRESS: this proposal is already being reviewed; wait for its outcome before another review');
    }
    this.proposalReviewsInFlight.add(proposal.proposal_id);
    let reviewEffectsStarted = false;
    try {
      const now = new Date().toISOString();
      let committedRef: string | null = null;

      if (params.decision === 'approve') {
        if (proposal.proposal_type === 'append_evidence_finding') {
          if (this.state.tamper_backup_items !== null) {
            throw new Error(
              'Evidence Vault is currently in Tamper Simulation mode. Restore the valid chain before committing agent findings.',
            );
          }
          const tag = proposal.proposed_payload.evidence_tag ?? 'Inference';
          const summary =
            proposal.proposed_payload.evidence_summary || proposal.rationale;
          reviewEffectsStarted = true;
          const item = await this.appendEvidence({
            case_ref: proposal.claim_id,
            evidence_binding: { kind: 'claim' },
            title: `${proposal.title} (Human Approved)`,
            content_summary: `${summary} [Human Reviewer Note: ${cleanNote}]`,
            evidence_tag: VALID_EVIDENCE_TAGS.has(tag) ? tag : 'Inference',
            source_adapter: `Claims Agent (${getClaimAgentById(proposal.agent_id).name}) · Human Approved`,
            uploader_id: params.actor_id,
            actor_role: params.actor_role,
            access_authority: 'PPR Rule 2A.8 / POPIA s71 Human-Approved Review',
          });
          committedRef = item.evidence_id;
        } else if (proposal.proposal_type === 'draft_basdeo_notice') {
          const noticeText = (proposal.proposed_payload.notice_text || '').trim();
          const lint = lintOutboundMessage(noticeText);
          if (!lint.ok) {
            throw new Error(
              `FIC Act Tipping-Off Linter blocked approval: ${lint.violations.join(', ')}`,
            );
          }
          reviewEffectsStarted = true;
          const updatedClaim = await this.openClaimDisputeNotice({
            claim_id: proposal.claim_id,
            notice_text: noticeText,
            actor_role: params.actor_role,
            actor_id: params.actor_id,
          });
          committedRef = updatedClaim.claim_id;
        } else if (proposal.proposal_type === 'flag_human_review_hold') {
          const claim = this.state.claims_preview.find(
            (c) => c.claim_id === proposal.claim_id,
          );
          if (!claim) {
            throw new Error(`Claim ${proposal.claim_id} not found`);
          }
          const nextStatus =
            proposal.proposed_payload.suggested_status ||
            'Human Review Hold (Agent Escalated)';
          reviewEffectsStarted = true;
          claim.status = nextStatus;
          if (this.pool) {
            await this.pool.query(
              `UPDATE claims_preview SET status = $1 WHERE claim_id = $2 AND org_id = $3`,
              [nextStatus, claim.claim_id, DEFAULT_ORG_ID],
            );
          }
          const decisionRec = await this.recordDecision({
            target_type: 'claim_deferment',
            target_ref: claim.claim_id,
            selected_action: nextStatus,
            reviewer_id: params.actor_name,
            reviewer_role: params.actor_role,
            objective_reasons: [
              ...(proposal.proposed_payload.objective_reasons ?? []),
              cleanNote,
            ],
            counsel_note: `Approved from Claims Agent proposal ${proposal.proposal_id}`,
          });
          committedRef = decisionRec.decision_id;
        }
      }

      reviewEffectsStarted = true;
      proposal.status = params.decision === 'approve' ? 'approved' : 'rejected';
      proposal.reviewed_by_role = params.actor_role;
      proposal.reviewed_by_id = params.actor_id;
      proposal.reviewed_by_name = params.actor_name;
      proposal.reviewer_note = cleanNote;
      proposal.reviewed_at = now;
      proposal.committed_ref = committedRef;

      await this.persistLocal();
      await this.logAudit({
        actor_role: params.actor_role,
        actor_id: params.actor_id,
        action:
          params.decision === 'approve'
            ? 'CLAIM_AGENT_PROPOSAL_APPROVED'
            : 'CLAIM_AGENT_PROPOSAL_REJECTED',
        object_type: 'agent_proposal',
        object_id: proposal.proposal_id,
        details: {
          claim_id: proposal.claim_id,
          proposal_type: proposal.proposal_type,
          committed_ref: committedRef,
          reviewer_note: cleanNote,
        },
      });

      return cloneCommandData(proposal);
    } catch (error) {
      // A dispatched action can publish before rejecting; never infer rollback.
      if (reviewEffectsStarted) this.failureLatched = true;
      throw error;
    } finally {
      this.proposalReviewsInFlight.delete(proposal.proposal_id);
    }
  }
}
