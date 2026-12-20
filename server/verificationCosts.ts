// Verification cost optimisation API (PRD v0.2). Synthetic evaluation only:
// every provider is a simulated adapter, the policy book is fictional, and no
// plain ID number is ever stored. ID numbers are HMAC-hashed with a per-tenant
// key derived from a 0600 key file next to the SQLite database.
//
// Ledger rows are append-only (SQLite triggers refuse UPDATE/DELETE) and
// hash-chained per tenant. Request keys are written BEFORE submission; an
// uncertain timeout must be status-checked before any retry, because batch
// fees follow input requests received (Gazette Notice 6336).

import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { lazyJsPdf } from './lazyModules';
import type { RoleId } from '../src/lib/engine/types';
import { insurerData } from './dataMode';
import { saIdChecksumValid } from '../src/lib/engine/docForensics';
import {
  PROVIDERS, REFERENCE_RATES, WORKFLOWS, LEVER_LABELS, DEFAULT_COST_SETTINGS, routeLookup, workflowOf, providerName,
  parseInvoiceCsv, reconcileInvoice, invoiceGroups, summariseSavings, successMetrics, verifyLedgerChain, formatRand,
  type CostSettings, type FieldId, type InvoiceMatch, type LedgerEvent, type LedgerRow, type RateEntry, type Tier, type WorkflowId,
} from '../src/lib/engine/verificationCosts';
import { BOOK_SIZE, sweepCandidates, simulatedResult, routeSweepHit, type ProviderResult } from '../src/lib/engine/verificationBook';

const sha = (s: string) => createHash('sha256').update(s).digest('hex');

export interface VerificationSettings {
  pilot_mode: 'shadow' | 'active';
  result_reuse: { enabled: boolean; attestation: string; contract_ref: string; set_by: string; set_at: string } | null;
  dedupe_window_hours: number;
  retention_days: number;
  fees: CostSettings;
}
const DEFAULT_SETTINGS: VerificationSettings = { pilot_mode: 'active', result_reuse: null, dedupe_window_hours: 24, retention_days: 90, fees: DEFAULT_COST_SETTINGS };

type Sim = 'none' | 'timeout_received' | 'timeout_lost';
interface RequestRow {
  tenant: string; request_key: string; hashed_id: string; workflow: WorkflowId; fields: FieldId[]; tier: Tier | ''; provider_id: string;
  status: 'recorded' | 'completed' | 'uncertain' | 'not_received' | 'blocked_invalid_id' | 'blocked_duplicate' | 'reused';
  attempts: number; batch_ref: string; claim_ref: string; reason_code: string; request_ref: string; result: ProviderResult | null;
  sim: Sim; cost_cents: number; baseline_cents: number; tier_shift_cents: number; field_min_cents: number; mode: 'active' | 'shadow';
  created_at: string; updated_at: string;
}

export const LEGAL_CHECKS = [
  { id: 'access', label: 'Home Affairs access agreement held by the insurer or its provider' },
  { id: 'role', label: 'ClaimTrace role confirmed: agent, operator or reseller' },
  { id: 'caching', label: 'Each provider contract permits batching and any result reuse' },
  { id: 'popia', label: 'POPIA operator agreement, lawful basis and retention signed off' },
  { id: 'residency', label: 'Outsourcing and SA data-residency expectations met' },
];

export class VerificationStore {
  readonly db: DatabaseSync;
  private master: Buffer;
  constructor(filename: string) {
    fs.mkdirSync(path.dirname(filename), { recursive: true, mode: 0o700 });
    const keyfile = filename + '.key';
    if (!fs.existsSync(keyfile)) {
      if (fs.existsSync(filename)) throw Error('VERIFICATION_KEY_REQUIRED_RESTORE_BACKUP');
      const fd = fs.openSync(keyfile, 'wx', 0o600);
      try { fs.writeFileSync(fd, randomBytes(32)); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    }
    this.master = fs.readFileSync(keyfile);
    if (this.master.length !== 32) throw Error('VERIFICATION_KEY_INVALID');
    this.db = new DatabaseSync(filename);
    try { fs.chmodSync(filename, 0o600); } catch { /* best effort */ }
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS ledger(seq INTEGER PRIMARY KEY AUTOINCREMENT, tenant TEXT NOT NULL, request_key TEXT NOT NULL, hashed_id TEXT NOT NULL, event TEXT NOT NULL, at TEXT NOT NULL, row TEXT NOT NULL, hash TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS ledger_tenant ON ledger(tenant, seq);
      CREATE INDEX IF NOT EXISTS ledger_id ON ledger(tenant, hashed_id, event);
      CREATE TRIGGER IF NOT EXISTS ledger_no_update BEFORE UPDATE ON ledger BEGIN SELECT RAISE(ABORT, 'LEDGER_APPEND_ONLY'); END;
      CREATE TRIGGER IF NOT EXISTS ledger_no_delete BEFORE DELETE ON ledger BEGIN SELECT RAISE(ABORT, 'LEDGER_APPEND_ONLY'); END;
      CREATE TABLE IF NOT EXISTS requests(tenant TEXT NOT NULL, request_key TEXT NOT NULL, row TEXT NOT NULL, PRIMARY KEY(tenant, request_key));
      CREATE TABLE IF NOT EXISTS rates(tenant TEXT NOT NULL, rate_id TEXT NOT NULL, row TEXT NOT NULL, PRIMARY KEY(tenant, rate_id));
      CREATE TABLE IF NOT EXISTS invoices(tenant TEXT NOT NULL, invoice_ref TEXT NOT NULL, row TEXT NOT NULL, PRIMARY KEY(tenant, invoice_ref));
      CREATE TABLE IF NOT EXISTS sweeps(tenant TEXT NOT NULL, sweep_id TEXT NOT NULL, row TEXT NOT NULL, PRIMARY KEY(tenant, sweep_id));
      CREATE TABLE IF NOT EXISTS queue(tenant TEXT NOT NULL, item_id TEXT NOT NULL, row TEXT NOT NULL, PRIMARY KEY(tenant, item_id));
      CREATE TABLE IF NOT EXISTS settings(tenant TEXT PRIMARY KEY, row TEXT NOT NULL);`);
  }
  hashId(tenant: string, idNumber: string) {
    const tenantKey = createHmac('sha256', this.master).update('tenant:' + tenant).digest();
    return createHmac('sha256', tenantKey).update(idNumber.replace(/\s+/g, '')).digest('hex');
  }
  settings(tenant: string): VerificationSettings {
    const r = this.db.prepare('SELECT row FROM settings WHERE tenant=?').get(tenant) as { row: string } | undefined;
    return r ? { ...DEFAULT_SETTINGS, ...JSON.parse(r.row) } : { ...DEFAULT_SETTINGS };
  }
  saveSettings(tenant: string, s: VerificationSettings) { this.db.prepare('INSERT INTO settings(tenant,row) VALUES(?,?) ON CONFLICT(tenant) DO UPDATE SET row=excluded.row').run(tenant, JSON.stringify(s)); }
  card(tenant: string): RateEntry[] {
    const own = (this.db.prepare('SELECT row FROM rates WHERE tenant=?').all(tenant) as { row: string }[]).map((r) => JSON.parse(r.row) as RateEntry);
    return [...REFERENCE_RATES, ...own];
  }
  addRate(tenant: string, rate: RateEntry) { this.db.prepare('INSERT INTO rates(tenant,rate_id,row) VALUES(?,?,?)').run(tenant, rate.rate_id, JSON.stringify(rate)); }
  rows(tenant: string): LedgerRow[] { return (this.db.prepare('SELECT row FROM ledger WHERE tenant=? ORDER BY seq').all(tenant) as { row: string }[]).map((r) => JSON.parse(r.row)); }
  append(tenant: string, p: Partial<LedgerRow> & { event: LedgerEvent; request_key: string; actor: string }, at: string): LedgerRow {
    const last = this.db.prepare('SELECT hash, seq FROM ledger WHERE tenant=? ORDER BY seq DESC LIMIT 1').get(tenant) as { hash: string; seq: number } | undefined;
    const prev = last?.hash ?? '0'.repeat(64);
    const next = (this.db.prepare('SELECT COALESCE(MAX(seq),0)+1 AS n FROM ledger').get() as { n: number }).n;
    const base: Omit<LedgerRow, 'prev_hash' | 'hash'> = {
      seq: next, at, tenant, event: p.event, request_key: p.request_key, hashed_id: p.hashed_id ?? '', workflow: p.workflow ?? '', fields: p.fields ?? [], tier: p.tier ?? '', provider_id: p.provider_id ?? '',
      fee_cents: p.fee_cents ?? 0, baseline_cents: p.baseline_cents ?? 0, tier_shift_cents: p.tier_shift_cents ?? 0, field_min_cents: p.field_min_cents ?? 0, dedupe_cents: p.dedupe_cents ?? 0, invalid_cents: p.invalid_cents ?? 0,
      mode: p.mode ?? 'active', batch_ref: p.batch_ref ?? '', claim_ref: p.claim_ref ?? '', reason_code: p.reason_code ?? '', invoice_ref: p.invoice_ref ?? '', actor: p.actor,
    };
    const hash = sha(prev + JSON.stringify(base));
    const row: LedgerRow = { ...base, prev_hash: prev, hash };
    this.db.prepare('INSERT INTO ledger(seq,tenant,request_key,hashed_id,event,at,row,hash) VALUES(?,?,?,?,?,?,?,?)').run(next, tenant, row.request_key, row.hashed_id, row.event, at, JSON.stringify(row), hash);
    return row;
  }
  request(tenant: string, key: string): RequestRow | null { const r = this.db.prepare('SELECT row FROM requests WHERE tenant=? AND request_key=?').get(tenant, key) as { row: string } | undefined; return r ? JSON.parse(r.row) : null; }
  putRequest(r: RequestRow) { this.db.prepare('INSERT INTO requests(tenant,request_key,row) VALUES(?,?,?) ON CONFLICT(tenant,request_key) DO UPDATE SET row=excluded.row').run(r.tenant, r.request_key, JSON.stringify(r)); }
  requests(tenant: string, limit = 50): RequestRow[] { return (this.db.prepare("SELECT row FROM requests WHERE tenant=? ORDER BY json_extract(row,'$.updated_at') DESC LIMIT ?").all(tenant, limit) as { row: string }[]).map((r) => JSON.parse(r.row)); }
  list<T>(table: 'invoices' | 'sweeps' | 'queue', tenant: string): T[] { return (this.db.prepare(`SELECT row FROM ${table} WHERE tenant=?`).all(tenant) as { row: string }[]).map((r) => JSON.parse(r.row)); }
  put(table: 'invoices' | 'sweeps' | 'queue', tenant: string, id: string, row: unknown, insertOnly = false) {
    const col = table === 'invoices' ? 'invoice_ref' : table === 'sweeps' ? 'sweep_id' : 'item_id';
    this.db.prepare(`INSERT INTO ${table}(tenant,${col},row) VALUES(?,?,?)${insertOnly ? '' : ` ON CONFLICT(tenant,${col}) DO UPDATE SET row=excluded.row`}`).run(tenant, id, JSON.stringify(row));
  }
  get<T>(table: 'invoices' | 'queue', tenant: string, id: string): T | null {
    const col = table === 'invoices' ? 'invoice_ref' : 'item_id';
    const r = this.db.prepare(`SELECT row FROM ${table} WHERE tenant=? AND ${col}=?`).get(tenant, id) as { row: string } | undefined; return r ? JSON.parse(r.row) : null;
  }
  tx<T>(fn: () => T): T { this.db.exec('BEGIN IMMEDIATE'); try { const v = fn(); this.db.exec('COMMIT'); return v; } catch (e) { this.db.exec('ROLLBACK'); throw e; } }
}

export class VerificationError extends Error { constructor(public status: number, public code: string, message: string) { super(message); } }

export interface LookupInput { workflow: string; id_number: string; request_ref: string; reason_code: string; claim_ref?: string; live_claim?: boolean; fields?: string[]; simulate?: Sim }
export interface LookupOutcome { request_key: string; status: RequestRow['status']; replayed: boolean; message: string; result: ProviderResult | null; decision: ReturnType<typeof routeLookup>; fee_cents: number }

const LOOKUP_ROLES: RoleId[] = ['head_of_forensics', 'legal_recoveries'];
const FINANCE_ROLES: RoleId[] = ['finance_cfo'];
const COMPLIANCE_ROLES: RoleId[] = ['compliance_dpo'];

export class VerificationService {
  constructor(public store: VerificationStore, private now: () => Date = () => new Date()) {}
  private iso() { return this.now().toISOString(); }
  private batchRef(tier: Tier, provider: string) { const d = this.iso().slice(0, 10).replace(/-/g, ''); return tier === 'batch' ? `B-${provider}-${d}` : `RT-${provider}-${d.slice(0, 6)}`; }

  lookup(tenant: string, actor: string, input: LookupInput): LookupOutcome {
    const wf = workflowOf(String(input.workflow));
    if (!wf) throw new VerificationError(400, 'UNKNOWN_WORKFLOW', 'Pick a workflow.');
    if (input.reason_code !== wf.reason_code) throw new VerificationError(400, 'PURPOSE_MISMATCH', `This workflow needs reason code ${wf.reason_code}.`);
    const ref = String(input.request_ref ?? '');
    if (!/^[A-Za-z0-9._:-]{3,80}$/.test(ref)) throw new VerificationError(400, 'REQUEST_REF_REQUIRED', 'Give a request reference (3 to 80 letters, digits, dot, dash or colon).');
    const id = String(input.id_number ?? '').replace(/\s+/g, '');
    if (!/^\d{1,20}$/.test(id)) throw new VerificationError(400, 'ID_FORMAT', 'An ID number has digits only.');
    const claimRef = String(input.claim_ref ?? '').slice(0, 60);
    const settings = this.store.settings(tenant);
    const at = this.iso();
    const decision = routeLookup({ workflow: wf.id, live_claim: !!input.live_claim, requested_fields: input.fields, on: at, card: this.store.card(tenant), mode: settings.pilot_mode });
    const hashed = this.store.hashId(tenant, id);
    const key = 'VK-' + sha([tenant, wf.id, hashed, decision.fields.join('+'), ref].join('|')).slice(0, 32);
    const common = { request_key: key, hashed_id: hashed, workflow: wf.id, fields: decision.fields, tier: decision.tier, provider_id: decision.provider_id ?? '', claim_ref: claimRef, reason_code: wf.reason_code, mode: decision.mode, actor } as const;

    // 1. Idempotency: the same request reference never reaches a provider twice.
    const existing = this.store.request(tenant, key);
    if (existing) {
      this.store.append(tenant, { ...common, event: 'idempotent_replay' }, at);
      return { request_key: key, status: existing.status, replayed: true, message: 'Already recorded under this request reference. Nothing was sent again.', result: existing.result, decision, fee_cents: 0 };
    }
    const base: RequestRow = { tenant, request_key: key, hashed_id: hashed, workflow: wf.id, fields: decision.fields, tier: decision.tier, provider_id: decision.provider_id ?? '', status: 'recorded', attempts: 0, batch_ref: '', claim_ref: claimRef, reason_code: wf.reason_code, request_ref: ref, result: null, sim: 'none', cost_cents: decision.cost_cents, baseline_cents: decision.baseline.cost_cents, tier_shift_cents: decision.levers.tier_shift_cents, field_min_cents: decision.levers.field_minimisation_cents, mode: decision.mode, created_at: at, updated_at: at };

    // 2. A checksum-invalid ID is stopped before anyone pays for it.
    if (id.length !== 13 || !saIdChecksumValid(id)) {
      this.store.putRequest({ ...base, status: 'blocked_invalid_id' });
      this.store.append(tenant, { ...common, event: 'blocked_invalid_id', invalid_cents: decision.mode === 'active' ? decision.cost_cents : 0 }, at);
      return { request_key: key, status: 'blocked_invalid_id', replayed: false, message: 'The ID number fails its checksum. Not sent, not charged.', result: null, decision, fee_cents: 0 };
    }

    // 3. Duplicate guard, and opt-in result reuse (off by default).
    const windowStart = new Date(this.now().getTime() - settings.dedupe_window_hours * 3600_000).toISOString();
    const reuseStart = new Date(this.now().getTime() - 30 * 86400_000).toISOString();
    const prior = this.store.db.prepare("SELECT row FROM ledger WHERE tenant=? AND hashed_id=? AND event='charged' AND at>=? ORDER BY seq DESC").all(tenant, hashed, reuseStart) as { row: string }[];
    const priorRows = prior.map((p) => JSON.parse(p.row) as LedgerRow);
    const covers = (r: LedgerRow) => decision.fields.every((f) => r.fields.includes(f));
    const dup = priorRows.find((r) => r.at >= windowStart && r.workflow === wf.id && covers(r));
    if (dup) {
      this.store.putRequest({ ...base, status: 'blocked_duplicate' });
      this.store.append(tenant, { ...common, event: 'blocked_duplicate', dedupe_cents: decision.mode === 'active' ? decision.cost_cents : 0 }, at);
      return { request_key: key, status: 'blocked_duplicate', replayed: false, message: `The same check ran within ${settings.dedupe_window_hours} hours. Blocked, not charged.`, result: null, decision, fee_cents: 0 };
    }
    if (settings.result_reuse?.enabled) {
      const reusable = priorRows.find(covers);
      const earlier = reusable ? this.store.request(tenant, reusable.request_key) : null;
      if (reusable && earlier?.result) {
        this.store.putRequest({ ...base, status: 'reused', result: earlier.result });
        this.store.append(tenant, { ...common, event: 'result_reused', dedupe_cents: decision.mode === 'active' ? decision.cost_cents : 0 }, at);
        return { request_key: key, status: 'reused', replayed: false, message: `Earlier result reused under ${settings.result_reuse.contract_ref}. Not charged.`, result: earlier.result, decision, fee_cents: 0 };
      }
    }
    if (!decision.provider_id) throw new VerificationError(422, 'NO_PROVIDER', 'No connected provider can serve this request.');

    // 4. Store the key before submission, then submit.
    const row: RequestRow = { ...base, batch_ref: this.batchRef(decision.tier, decision.provider_id), sim: input.simulate ?? 'none' };
    this.store.putRequest(row);
    this.store.append(tenant, { ...common, event: 'recorded', batch_ref: row.batch_ref }, at);
    return this.submit(tenant, actor, row, decision);
  }

  private submit(tenant: string, actor: string, row: RequestRow, decision: ReturnType<typeof routeLookup>): LookupOutcome {
    const at = this.iso();
    row.attempts += 1; row.updated_at = at;
    if (row.sim === 'timeout_received' || row.sim === 'timeout_lost') {
      row.status = 'uncertain'; this.store.putRequest(row);
      this.store.append(tenant, { request_key: row.request_key, hashed_id: row.hashed_id, workflow: row.workflow, fields: row.fields, tier: row.tier, provider_id: row.provider_id, batch_ref: row.batch_ref, claim_ref: row.claim_ref, reason_code: row.reason_code, mode: row.mode, actor, event: 'uncertain' }, at);
      return { request_key: row.request_key, status: 'uncertain', replayed: false, message: 'The provider timed out. Check status before any retry; a blind retry could be billed twice.', result: null, decision, fee_cents: 0 };
    }
    return this.charge(tenant, actor, row, decision, at);
  }

  private charge(tenant: string, actor: string, row: RequestRow, decision: ReturnType<typeof routeLookup> | null, at: string): LookupOutcome {
    const result = simulatedResult(row.hashed_id, row.workflow, row.fields);
    row.status = 'completed'; row.result = result; row.updated_at = at; this.store.putRequest(row);
    this.store.append(tenant, { request_key: row.request_key, hashed_id: row.hashed_id, workflow: row.workflow, fields: row.fields, tier: row.tier, provider_id: row.provider_id, batch_ref: row.batch_ref, claim_ref: row.claim_ref, reason_code: row.reason_code, mode: row.mode, actor, event: 'charged', fee_cents: row.cost_cents, baseline_cents: row.baseline_cents, tier_shift_cents: row.tier_shift_cents, field_min_cents: row.field_min_cents }, at);
    return { request_key: row.request_key, status: 'completed', replayed: false, message: `Done. Charged ${formatRand(row.cost_cents)} (simulated provider).`, result, decision: decision ?? (null as never), fee_cents: row.cost_cents };
  }

  statusCheck(tenant: string, actor: string, key: string) {
    const row = this.store.request(tenant, key);
    if (!row) throw new VerificationError(404, 'NOT_FOUND', 'No request with that key.');
    if (row.status !== 'uncertain') throw new VerificationError(409, 'NOT_UNCERTAIN', 'Only an uncertain request needs a status check.');
    const at = this.iso();
    const received = row.sim === 'timeout_received';
    this.store.append(tenant, { request_key: key, hashed_id: row.hashed_id, workflow: row.workflow, provider_id: row.provider_id, batch_ref: row.batch_ref, mode: row.mode, actor, event: 'status_checked' }, at);
    if (received) { const out = this.charge(tenant, actor, { ...row, sim: 'none' }, null, at); return { ...out, message: 'The provider had received it. Result collected; billed once, not twice.' }; }
    row.status = 'not_received'; row.updated_at = at; this.store.putRequest(row);
    this.store.append(tenant, { request_key: key, hashed_id: row.hashed_id, workflow: row.workflow, provider_id: row.provider_id, batch_ref: row.batch_ref, mode: row.mode, actor, event: 'not_received' }, at);
    return { request_key: key, status: row.status, replayed: false, message: 'The provider never received it. A retry is now safe.', result: null, fee_cents: 0 };
  }

  retry(tenant: string, actor: string, key: string) {
    const row = this.store.request(tenant, key);
    if (!row) throw new VerificationError(404, 'NOT_FOUND', 'No request with that key.');
    const at = this.iso();
    if (row.status === 'uncertain') {
      this.store.append(tenant, { request_key: key, hashed_id: row.hashed_id, workflow: row.workflow, provider_id: row.provider_id, mode: row.mode, actor, event: 'retry_refused' }, at);
      throw new VerificationError(409, 'STATUS_CHECK_FIRST', 'Check status first. The provider may already have this request, and a retry could be billed twice.');
    }
    if (row.status !== 'not_received') throw new VerificationError(409, 'NOTHING_TO_RETRY', 'Only a request the provider never received can be retried.');
    row.sim = 'none';
    return this.submit(tenant, actor, row, null as never);
  }

  sweep(tenant: string, actor: string, portfolio: 'funeral' | 'all', size: number) {
    const limit = Math.max(1, Math.min(5000, Math.floor(size)));
    const period = this.iso().slice(0, 7);
    const sweepId = `SW-${period}-${portfolio}-${randomUUID().slice(0, 6)}`;
    const candidates = sweepCandidates({ portfolio, limit });
    const tally = { candidates: candidates.length, charged: 0, replayed: 0, invalid: 0, duplicates: 0, hits: 0, cost_cents: 0, baseline_cents: 0, queues: { premium_after_death: 0, claims_review: 0, beneficiary_tracing: 0 } as Record<string, number> };
    this.store.tx(() => {
      for (const pol of candidates) {
        const out = this.lookup(tenant, actor, { workflow: 'book_sweep', id_number: pol.id_number, request_ref: `SWEEP-${period}-${pol.policy_ref}`, reason_code: 'BOOK_SWEEP_ALIVE_STATUS', claim_ref: pol.policy_ref });
        if (out.replayed) { tally.replayed++; continue; }
        if (out.status === 'blocked_invalid_id') { tally.invalid++; continue; }
        if (out.status === 'blocked_duplicate' || out.status === 'reused') { tally.duplicates++; continue; }
        if (out.status === 'completed') { tally.charged++; tally.cost_cents += out.fee_cents; tally.baseline_cents += out.decision.baseline.cost_cents; }
        if (out.result?.death_status === 'deceased') {
          tally.hits++;
          const hit = routeSweepHit(pol); tally.queues[hit.queue]++;
          const itemId = `Q-${period}-${pol.policy_ref}`;
          if (!this.store.get('queue', tenant, itemId)) this.store.put('queue', tenant, itemId, { item_id: itemId, sweep_id: sweepId, policy_ref: pol.policy_ref, product: pol.product, queue: hit.queue, note: hit.note, status: 'open', created_at: this.iso() }, true);
        }
      }
      this.store.put('sweeps', tenant, sweepId, { sweep_id: sweepId, at: this.iso(), portfolio, requested: limit, actor, ...tally }, true);
    });
    return { sweep_id: sweepId, ...tally };
  }

  decide(tenant: string, actor: string, itemId: string, decision: string, note: string) {
    const item = this.store.get<Record<string, unknown>>('queue', tenant, itemId);
    if (!item) throw new VerificationError(404, 'NOT_FOUND', 'No queue item with that ID.');
    if (item.status !== 'open') throw new VerificationError(409, 'ALREADY_DECIDED', 'Already decided.');
    if (!['confirmed', 'dismissed'].includes(decision)) throw new VerificationError(400, 'BAD_DECISION', 'Confirm or dismiss.');
    if (String(note ?? '').trim().length < 5) throw new VerificationError(400, 'NOTE_REQUIRED', 'Write a short reason (5 characters or more).');
    const next = { ...item, status: decision, decided_by: actor, decided_at: this.iso(), decision_note: String(note).trim().slice(0, 500) };
    this.store.put('queue', tenant, itemId, next);
    return next;
  }

  importInvoice(tenant: string, actor: string, csv: string) {
    const { lines, errors } = parseInvoiceCsv(String(csv ?? ''));
    if (errors.length) throw new VerificationError(400, 'INVOICE_INVALID', errors.slice(0, 5).join(' '));
    if (!lines.length) throw new VerificationError(400, 'INVOICE_EMPTY', 'No invoice lines.');
    const refs = [...new Set(lines.map((l) => l.invoice_ref))];
    for (const ref of refs) if (this.store.get('invoices', tenant, ref)) throw new VerificationError(409, 'INVOICE_ALREADY_IMPORTED', `Invoice ${ref} is already imported.`);
    const { matches, not_invoiced } = reconcileInvoice(lines, this.store.rows(tenant));
    const at = this.iso();
    this.store.tx(() => {
      for (const ref of refs) this.store.put('invoices', tenant, ref, { invoice_ref: ref, imported_at: at, actor, matches: matches.filter((m) => m.invoice_ref === ref) }, true);
      for (const m of matches) this.store.append(tenant, { request_key: `INV-${m.invoice_ref}-${m.batch_ref}`, provider_id: m.provider_id, batch_ref: m.batch_ref, invoice_ref: m.invoice_ref, actor, event: m.status === 'matched' ? 'invoice_matched' : 'invoice_variance' }, at);
    });
    return { matches, not_invoiced };
  }

  /** Latest invoice line per provider batch. */
  matches(tenant: string): InvoiceMatch[] {
    const byKey = new Map<string, InvoiceMatch & { imported_at: string }>();
    for (const inv of this.store.list<{ imported_at: string; matches: InvoiceMatch[] }>('invoices', tenant)) for (const m of inv.matches) {
      const k = `${m.provider_id}|${m.batch_ref}`; const cur = byKey.get(k);
      if (!cur || cur.imported_at < inv.imported_at) byKey.set(k, { ...m, imported_at: inv.imported_at });
    }
    return [...byKey.values()];
  }

  sampleInvoiceCsv(tenant: string) {
    const groups = [...invoiceGroups(this.store.rows(tenant)).values()];
    const invoiced = new Set(this.matches(tenant).map((m) => `${m.provider_id}|${m.batch_ref}`));
    const open = groups.filter((g) => !invoiced.has(`${g.provider_id}|${g.batch_ref}`));
    const ref = `INV-SAMPLE-${this.iso().slice(0, 7)}-${randomUUID().slice(0, 4).toUpperCase()}`;
    const lines = open.map((g, i) => {
      // The last line plants one extra billed input (a retried batch) so the double-billing flag shows.
      const extra = i === open.length - 1 && open.length > 1 ? 1 : 0;
      const perInput = g.inputs ? g.cents / g.inputs : 0;
      return `${ref},${g.provider_id},${g.batch_ref},${g.inputs + extra},${((g.cents + extra * perInput) / 100).toFixed(2)},${extra ? '' : 'PAY-' + ref.slice(-4)}`;
    });
    return ['invoice_ref,provider_id,batch_ref,inputs_billed,amount_rands,payment_ref', ...lines].join('\n');
  }

  purgeExpiredResults(tenant: string) {
    const cutoff = new Date(this.now().getTime() - this.store.settings(tenant).retention_days * 86400_000).toISOString();
    for (const r of this.store.requests(tenant, 100000)) if (r.result && r.updated_at < cutoff) this.store.putRequest({ ...r, result: null });
  }

  overview(tenant: string) {
    this.purgeExpiredResults(tenant);
    const rows = this.store.rows(tenant);
    const settings = this.store.settings(tenant);
    const matches = this.matches(tenant);
    const savings = summariseSavings(rows, matches, settings.fees);
    const metrics = successMetrics(rows, matches, savings);
    const period = this.iso().slice(0, 7);
    const swept = new Set(rows.filter((r) => r.event === 'charged' && r.workflow === 'book_sweep' && r.at.startsWith(period)).map((r) => r.hashed_id)).size;
    const eligible = sweepCandidates({ portfolio: 'all', limit: BOOK_SIZE }).length;
    const queue = this.store.list<{ status: string; queue: string }>('queue', tenant);
    const chain = verifyLedgerChain(rows, sha);
    return {
      synthetic_only: true, period, settings, savings, metrics, lever_labels: LEVER_LABELS,
      coverage: { swept, eligible, pct: eligible ? Math.round((swept / eligible) * 1000) / 10 : 0 },
      deceased: { surfaced: queue.length, confirmed: queue.filter((q) => q.status === 'confirmed').length, open: queue.filter((q) => q.status === 'open').length },
      chain: { ok: chain.ok, broken_at: chain.broken_at, head: chain.head, rows: rows.length },
      invoices: { lines: matches.length, flagged: matches.filter((m) => m.status !== 'matched').length },
      legal_checks: LEGAL_CHECKS,
    };
  }

  report(tenant: string): Buffer {
    const o = this.overview(tenant);
    const d = new (lazyJsPdf())(); let y = 18;
    const line = (t: string, size = 10, gap = 2) => { d.setFontSize(size); const parts = d.splitTextToSize(t, 180); if (y + parts.length * (size / 2 + 1) > 285) { d.addPage(); y = 18; } d.text(parts, 14, y); y += parts.length * (size / 2 + 1.5) + gap; };
    line('ClaimTrace: verification savings statement', 16, 3);
    line(`Period ${o.period}. SAMPLE, FICTIONAL DATA. Simulated providers; not an audited statement.`, 9, 5);
    line('Savings in three tiers', 13, 2);
    line(`Estimated (before invoices): ${formatRand(o.savings.estimated_cents)}`);
    line(`Verified (matched and paid invoices): ${formatRand(o.savings.verified_cents)}`);
    line(`Net (after ClaimTrace fee ${formatRand(o.savings.fees.claimtrace_cents)} and operating costs ${formatRand(o.savings.fees.operating_cents)}): ${formatRand(o.savings.net_cents)}`, 10, 5);
    if (o.savings.shadow_would_save_cents) line(`Shadow mode, would have saved: ${formatRand(o.savings.shadow_would_save_cents)} (not counted above)`, 10, 4);
    line('By lever (estimated)', 13, 2);
    for (const [k, v] of Object.entries(o.savings.by_lever)) line(`${LEVER_LABELS[k as keyof typeof LEVER_LABELS]}: ${formatRand(v)}`);
    y += 3; line('Success metrics', 13, 2);
    const m = o.metrics;
    line(`Cost per verification: ${m.cost_per_verification_cents === null ? 'n/a' : formatRand(m.cost_per_verification_cents)} against a baseline of ${m.baseline_per_verification_cents === null ? 'n/a' : formatRand(m.baseline_per_verification_cents)}`);
    line(`Lookups on batch: ${m.batch_share_pct ?? 'n/a'}%. Duplicates avoided: ${m.duplicates_avoided}. Invalid IDs stopped: ${m.invalid_ids_stopped}. Double submissions prevented: ${m.duplicate_submissions_prevented}.`);
    line(`Reconciliation variance: ${m.reconciliation_variance_pct ?? 'n/a'}% (target below 2%). Verified to estimated: ${m.verified_ratio_pct ?? 'n/a'}% (target above 90%).`);
    line(`Book sweep coverage this month: ${o.coverage.swept} of ${o.coverage.eligible} in-force policies (${o.coverage.pct}%). Deceased leads: ${o.deceased.surfaced}, confirmed by a person: ${o.deceased.confirmed}.`, 10, 5);
    line('Method', 13, 2);
    line('Baseline: the contracted rate card applied to the pre-pilot lookup pattern; list prices only where no contract rate exists. Estimated: baseline minus ledger cost. Verified: invoice lines matched within 2% and paid. Net: verified minus ClaimTrace fees and operating costs.', 9, 4);
    line(`Evidence: append-only ledger, ${o.chain.rows} rows, hash chain ${o.chain.ok ? 'intact' : 'BROKEN at row ' + o.chain.broken_at}. Head ${o.chain.head}.`, 9, 3);
    line('ID numbers are stored only as per-tenant HMAC hashes. No adjudication or payout decision is made by ClaimTrace.', 9, 2);
    return Buffer.from(d.output('arraybuffer'));
  }
}

export interface VerificationDeps { store: VerificationStore; workspace: () => string; actor: (req: express.Request) => { role: RoleId; userId: string }; now?: () => Date; env?: NodeJS.ProcessEnv }

export function verificationCostRoutes(deps: VerificationDeps) {
  const svc = new VerificationService(deps.store, deps.now);
  const r = express.Router();
  const env = deps.env ?? process.env;
  r.use((_q, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });
  r.use((_q, res, next) => {
    if (!insurerData(env)) return next();
    return res.status(503).json({ error: 'These provider workflows use evaluation answers and are disabled for real insurer data. No lookup was made; use an authorised provider or a separately recorded manual check.', code: 'NOT_CONNECTED', mode: 'not_connected' });
  });
  const who = (req: express.Request) => { const a = deps.actor(req); return { tenant: deps.workspace(), role: a.role, actor: a.userId }; };
  const need = (roles: RoleId[], role: RoleId, what: string) => { if (!roles.includes(role)) throw new VerificationError(403, 'ROLE_DENIED', `${what} needs ${roles.map((x) => x.replace(/_/g, ' ')).join(' or ')}.`); };
  const wrap = (fn: (req: express.Request, res: express.Response) => unknown) => (req: express.Request, res: express.Response) => {
    try { const out = fn(req, res); if (out !== undefined) res.json(out); }
    catch (e) { if (e instanceof VerificationError) res.status(e.status).json({ error: e.message, code: e.code }); else { console.error('[verification-costs]', e); res.status(500).json({ error: 'Something went wrong. Nothing was charged twice.', code: 'INTERNAL' }); } }
  };

  r.get('/config', wrap(() => ({ providers: PROVIDERS, workflows: WORKFLOWS, legal_checks: LEGAL_CHECKS })));
  // actor_role is the role the server will enforce (a signed-in token wins over the sample-view header).
  r.get('/overview', wrap((req) => { const w = who(req); return { ...svc.overview(w.tenant), actor_role: w.role }; }));
  r.get('/rate-card', wrap((req) => ({ rates: deps.store.card(who(req).tenant) })));
  r.post('/rate-card', wrap((req) => {
    const w = who(req); need(FINANCE_ROLES, w.role, 'Changing the rate card');
    const b = req.body ?? {};
    const provider = PROVIDERS.find((p) => p.provider_id === b.provider_id);
    if (!provider) throw new VerificationError(400, 'UNKNOWN_PROVIDER', 'Pick a provider.');
    if (!['realtime', 'batch'].includes(b.tier) || !provider.tiers.includes(b.tier)) throw new VerificationError(400, 'BAD_TIER', 'That provider does not offer this tier.');
    const cents = (v: unknown) => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 100000;
    if (!cents(b.per_request_cents) || !cents(b.per_field_cents)) throw new VerificationError(400, 'BAD_RATE', 'Rates are whole cents between 0 and 100 000.');
    const dateOk = (s: unknown) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
    if (!dateOk(b.effective_from) || (b.effective_to && (!dateOk(b.effective_to) || b.effective_to < b.effective_from))) throw new VerificationError(400, 'BAD_DATES', 'Give valid effective dates.');
    const contractRef = String(b.contract_ref ?? '').trim();
    if (contractRef.length < 3) throw new VerificationError(400, 'CONTRACT_REF_REQUIRED', 'A contract rate needs its contract reference.');
    const rate: RateEntry = { rate_id: `C-${randomUUID().slice(0, 8)}`, provider_id: provider.provider_id, tier: b.tier, per_request_cents: b.per_request_cents, per_field_cents: b.per_field_cents, effective_from: b.effective_from, effective_to: b.effective_to || null, source: 'contract', contract_ref: contractRef.slice(0, 60) };
    deps.store.addRate(w.tenant, rate);
    return { rate };
  }));
  r.post('/route-preview', wrap((req) => {
    const w = who(req); const b = req.body ?? {};
    if (!workflowOf(String(b.workflow))) throw new VerificationError(400, 'UNKNOWN_WORKFLOW', 'Pick a workflow.');
    return routeLookup({ workflow: b.workflow, live_claim: !!b.live_claim, requested_fields: Array.isArray(b.fields) ? b.fields : undefined, on: new Date().toISOString(), card: deps.store.card(w.tenant), mode: deps.store.settings(w.tenant).pilot_mode });
  }));
  r.post('/lookups', wrap((req) => {
    const w = who(req); need(LOOKUP_ROLES, w.role, 'Running a lookup');
    const b = req.body ?? {};
    const sim = ['none', 'timeout_received', 'timeout_lost'].includes(b.simulate) ? b.simulate : 'none';
    return svc.lookup(w.tenant, w.actor, { workflow: b.workflow, id_number: b.id_number, request_ref: b.request_ref, reason_code: b.reason_code, claim_ref: b.claim_ref, live_claim: !!b.live_claim, fields: Array.isArray(b.fields) ? b.fields : undefined, simulate: sim });
  }));
  r.get('/lookups', wrap((req) => ({ requests: deps.store.requests(who(req).tenant, 40).map((x) => ({ ...x, hashed_id: x.hashed_id.slice(0, 12) })) })));
  r.post('/lookups/:key/status-check', wrap((req) => { const w = who(req); need(LOOKUP_ROLES, w.role, 'A status check'); return svc.statusCheck(w.tenant, w.actor, String(req.params.key)); }));
  r.post('/lookups/:key/retry', wrap((req) => { const w = who(req); need(LOOKUP_ROLES, w.role, 'A retry'); return svc.retry(w.tenant, w.actor, String(req.params.key)); }));
  r.post('/sweeps', wrap((req) => {
    const w = who(req); need(LOOKUP_ROLES, w.role, 'Running a book sweep');
    const b = req.body ?? {};
    return svc.sweep(w.tenant, w.actor, b.portfolio === 'all' ? 'all' : 'funeral', Number(b.size) || 1000);
  }));
  r.get('/sweeps', wrap((req) => ({ sweeps: deps.store.list<{ at: string }>('sweeps', who(req).tenant).sort((a, b) => b.at.localeCompare(a.at)) })));
  r.get('/queue', wrap((req) => ({ items: deps.store.list<{ created_at: string; status: string }>('queue', who(req).tenant).sort((a, b) => (a.status === 'open' ? 0 : 1) - (b.status === 'open' ? 0 : 1) || a.created_at.localeCompare(b.created_at)).slice(0, 200) })));
  r.post('/queue/:id/decision', wrap((req) => { const w = who(req); need(['head_of_forensics'], w.role, 'Confirming a death lead'); return svc.decide(w.tenant, w.actor, String(req.params.id), req.body?.decision, req.body?.note); }));
  r.get('/invoices', wrap((req) => ({ matches: svc.matches(who(req).tenant) })));
  r.get('/invoices/sample', wrap((req, res) => { res.type('text/csv').send(svc.sampleInvoiceCsv(who(req).tenant)); return undefined; }));
  r.post('/invoices', wrap((req) => { const w = who(req); need(FINANCE_ROLES, w.role, 'Importing an invoice'); return svc.importInvoice(w.tenant, w.actor, req.body?.csv); }));
  r.get('/ledger', wrap((req) => {
    const t = who(req).tenant; const rows = deps.store.rows(t); const chain = verifyLedgerChain(rows, sha);
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 60));
    return { chain, rows: rows.slice(-limit).reverse().map((x) => ({ ...x, hashed_id: x.hashed_id.slice(0, 12) })) };
  }));
  r.post('/settings', wrap((req) => {
    const w = who(req); const b = req.body ?? {}; const s = deps.store.settings(w.tenant);
    if (b.pilot_mode !== undefined) {
      need([...FINANCE_ROLES, ...COMPLIANCE_ROLES], w.role, 'Changing the pilot mode');
      if (!['shadow', 'active'].includes(b.pilot_mode)) throw new VerificationError(400, 'BAD_MODE', 'Shadow or active.');
      s.pilot_mode = b.pilot_mode;
    }
    if (b.result_reuse !== undefined) {
      need(COMPLIANCE_ROLES, w.role, 'Result reuse');
      if (b.result_reuse?.enabled) {
        const att = String(b.result_reuse.attestation ?? '').trim(); const ref = String(b.result_reuse.contract_ref ?? '').trim();
        if (att.length < 20 || ref.length < 3) throw new VerificationError(400, 'ATTESTATION_REQUIRED', 'Reuse needs the contract reference and a written confirmation that the contract and Home Affairs rules allow it.');
        s.result_reuse = { enabled: true, attestation: att.slice(0, 500), contract_ref: ref.slice(0, 60), set_by: w.actor, set_at: new Date().toISOString() };
      } else s.result_reuse = null;
    }
    if (b.fees !== undefined) {
      need(FINANCE_ROLES, w.role, 'Changing the fee model');
      const f = b.fees; const ok = (v: unknown, max: number) => Number.isFinite(v) && (v as number) >= 0 && (v as number) <= max;
      if (!ok(f.gain_share_pct, 100) || !ok(f.min_platform_fee_cents, 1e10) || !ok(f.monthly_operating_cents, 1e10)) throw new VerificationError(400, 'BAD_FEES', 'Check the fee values.');
      s.fees = { gain_share_pct: Number(f.gain_share_pct), min_platform_fee_cents: Math.round(f.min_platform_fee_cents), monthly_operating_cents: Math.round(f.monthly_operating_cents) };
    }
    deps.store.saveSettings(w.tenant, s);
    return { settings: s };
  }));
  r.get('/report.pdf', wrap((req, res) => {
    const buf = svc.report(who(req).tenant);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="claimtrace-verification-savings.pdf"');
    res.send(buf); return undefined;
  }));
  return r;
}

export { providerName };
