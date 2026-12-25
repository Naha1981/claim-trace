// Collision rules: storage and API (Fraud Network Investigation, Phase 2).
//
// Runs the rules in src/lib/engine/collisionRules.ts over one tenant's stored
// book (party tokens from migration 008, claim facts from migration 009) and
// keeps each lead in lead_flag with its review status. Every query runs through
// scoped(), so forced row-level security limits it to one tenant.
//
// A lead is a pattern for a person to check. Only a lead marked hold asks for
// the payment to wait; every other claim stays in the 4-hour lane.
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createHash, createHmac } from 'node:crypto';
import { rateLimit } from 'express-rate-limit';
import { authUserOf } from './auth';
import { isDisabled } from './incidentControl';
import { scoped } from './coreDb';
import { retentionDaysFrom, type ReconDb, type UploadIntake } from './reconciliation';
import type { PartyStore } from './partyCards';
import {
  CROSS_INSURER_FEEDS, HONEST_LIMITS, RULES, RULE_IDS, cleanConfig, defaultConfig, isLocalNote, netClaimFromRow, partyConfidence, runCollisionRules,
  type CollisionConfig, type NetClaim, type NetLead, type RuleRun,
} from '../src/lib/engine/collisionRules';
import { personKey } from './userRateLimit';

const MIGRATION = () => path.resolve(process.cwd(), 'db/migrations/009_collision_rules.sql');
const MIGRATION_K_L = () => path.resolve(process.cwd(), 'db/migrations/010_network_rules_k_l.sql');
const MIGRATION_M = () => path.resolve(process.cwd(), 'db/migrations/014_network_rule_m.sql');
const CHUNK = 500;

export const LEAD_STATUSES = ['open', 'looking', 'explained', 'referred'] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];
/** Statuses where a hold still applies. "Explained" releases it. */
const HOLDING = ['open', 'looking', 'referred'];

const READ_ROLES = new Set(['assessor', 'claims_manager', 'investigator', 'senior_investigator', 'head_of_recoveries', 'finance', 'compliance', 'legal', 'insurer_admin']);
const REVIEW_ROLES = new Set(['claims_manager', 'investigator', 'senior_investigator', 'head_of_recoveries', 'insurer_admin']);
const RUN_ROLES = new Set(['investigator', 'senior_investigator', 'head_of_recoveries', 'insurer_admin']);
const CONFIG_ROLES = new Set(['head_of_recoveries', 'insurer_admin']);

export type StoredLead = Omit<NetLead, 'subject_key' | 'id'> & {
  lead_id: string;
  status: LeadStatus;
  status_note: string | null;
  status_by: string | null;
  status_at: string | null;
  first_raised_at: string;
  last_seen_at: string;
  not_seen_since: string | null;
  config_version: number;
  thresholds: 'illustrative' | 'calibrated';
  /** True while the hold applies: marked hold, still seen, and not explained. */
  holding: boolean;
};
/** lane: 'not_assessed' when the claim is not in this organisation's stored book, so the rules have
 *  never looked at it (Phase 2 F-22: before, an unknown number was reported as safely in the lane). */
export type ClaimLane = { claim_ref: string; lane: 'in_lane' | 'hold' | 'not_assessed'; hold_reasons: string[]; leads: StoredLead[]; thresholds: 'illustrative' };
export type RunSummary = { checked_at: string; claims: number; leads: number; new_leads: number; no_longer_seen: number; held_claims: number; rules: RuleRun[]; config_version: number };

type LeadRow = {
  lead_id: string; rule: string; rule_label: string; variant: string; pattern: string; subject_kind: string; subject_label: string; claim_refs: string[];
  matched: NetLead['matched']; measure: NetLead['measure']; match_confidence: string | number; match_basis: string; strength: 'moderate' | 'strong';
  innocent: string; next_check: string; hold: boolean; hold_reason: string | null; thresholds: 'illustrative' | 'calibrated'; config_version: number;
  status: LeadStatus; status_note: string | null; status_by: string | null; status_at: string | Date | null;
  first_raised_at: string | Date; last_seen_at: string | Date; not_seen_since: string | Date | null;
};
const iso = (v: string | Date | null): string | null => (v === null ? null : v instanceof Date ? v.toISOString() : new Date(v).toISOString());
const isoDate = (v: string | Date | null): string | null => (v === null ? null : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));
const json = <T>(v: T | string): T => (typeof v === 'string' ? JSON.parse(v) as T : v);

function toStored(r: LeadRow): StoredLead {
  const notSeen = iso(r.not_seen_since);
  return {
    lead_id: r.lead_id, rule: r.rule as NetLead['rule'], rule_label: r.rule_label, variant: r.variant, pattern: r.pattern, subject_kind: r.subject_kind, subject_label: r.subject_label,
    claim_refs: [...r.claim_refs].sort(), matched: json(r.matched), measure: json(r.measure), match_confidence: Number(r.match_confidence), match_basis: r.match_basis, strength: r.strength,
    innocent: r.innocent, next_check: r.next_check, hold: r.hold, hold_reason: r.hold_reason, thresholds: r.thresholds, config_version: r.config_version,
    status: r.status, status_note: r.status_note, status_by: r.status_by, status_at: iso(r.status_at),
    first_raised_at: iso(r.first_raised_at)!, last_seen_at: iso(r.last_seen_at)!, checked_at: iso(r.last_seen_at)!, not_seen_since: notSeen,
    holding: r.hold && !notSeen && HOLDING.includes(r.status),
  };
}

export class CollisionStore {
  constructor(public readonly db: ReconDb, private readonly parties: PartyStore, private readonly opts: { retentionDays: number; now?: () => Date }) {}
  private now(): Date { return this.opts.now ? this.opts.now() : new Date(); }

  async init(): Promise<void> {
    await this.db.exec(fs.readFileSync(MIGRATION(), 'utf8'));
    await this.db.exec(fs.readFileSync(MIGRATION_K_L(), 'utf8'));
    await this.db.exec(fs.readFileSync(MIGRATION_M(), 'utf8'));
  }

  /** Saves the claim-level fields the rules need. Written once per claim; a second capture adds nothing. */
  async captureFacts(tenant: string, actor: string, source: string, claims: NetClaim[]): Promise<number> {
    let added = 0;
    for (let i = 0; i < claims.length; i += CHUNK) {
      const chunk = claims.slice(i, i + CHUNK);
      if (!chunk.length) continue;
      added += await scoped(this.db, { tenant }, async (q) => {
        const key = await this.parties.key(q, tenant);
        const tok = (policy: string) => (policy ? createHmac('sha256', key).update(`policy\u001f${policy}`).digest('hex') : null);
        const at = this.now();
        const retain = new Date(at.getTime() + this.opts.retentionDays * 86400000).toISOString();
        const r = await q.query<{ claim_ref: string }>(
          `INSERT INTO claim_fact (tenant_id, claim_ref, policy_token, death_date, inception_date, registered_date, province, dha_office, claimant_link, parlour_informant, source, captured_at, captured_by, retain_until, death_province)
           SELECT $1, c, pt, dd::date, id::date, rd::date, pr, o, CASE WHEN l IS NULL THEN NULL ELSE string_to_array(l, ',') END, pi, $11, $12, $13, $14, dp
           FROM unnest($2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[], $8::text[], $9::text[], $10::boolean[], $15::text[]) AS x(c, pt, dd, id, rd, pr, o, l, pi, dp)
           ON CONFLICT DO NOTHING RETURNING claim_ref`,
          [
            tenant,
            chunk.map((c) => c.ref.slice(0, 120)), chunk.map((c) => tok(c.policy)), chunk.map((c) => c.death), chunk.map((c) => c.inception), chunk.map((c) => c.registered),
            chunk.map((c) => c.province.slice(0, 80)), chunk.map((c) => c.office.slice(0, 120)), chunk.map((c) => (c.link === null ? null : c.link.join(','))), chunk.map((c) => c.parlour_informant),
            source.slice(0, 300), at.toISOString(), actor, retain, chunk.map((c) => (c.death_province ?? '').slice(0, 80)),
          ],
        );
        return r.rows.length;
      });
    }
    return added;
  }

  /** The tenant's book, as the rules see it: party tokens and claim facts. No raw values are read. */
  async book(tenant: string): Promise<NetClaim[]> {
    return scoped(this.db, { tenant }, async (q) => {
      const parties = await q.query<{ claim_ref: string; role: string; kind: string; token: string; label: string; source: string; notes: string }>(
        `SELECT cp.claim_ref, cp.role, p.kind, p.token, p.label, cp.source, cp.notes
         FROM claim_party cp JOIN party p ON p.tenant_id = cp.tenant_id AND p.party_id = cp.party_id
         WHERE cp.tenant_id = $1`, [tenant]);
      const facts = await q.query<{ claim_ref: string; policy_token: string | null; death_date: string | Date | null; inception_date: string | Date | null; registered_date: string | Date | null; province: string; death_province: string; dha_office: string; claimant_link: string[] | null; parlour_informant: boolean | null }>(
        `SELECT claim_ref, policy_token, death_date, inception_date, registered_date, province, death_province, dha_office, claimant_link, parlour_informant
         FROM claim_fact WHERE tenant_id = $1`, [tenant]);
      const claims = new Map<string, NetClaim>();
      const get = (ref: string) => {
        let c = claims.get(ref);
        if (!c) { c = { ref, policy: '', death: null, inception: null, registered: null, province: '', death_province: '', office: '', link: null, parlour_informant: null, parties: [] }; claims.set(ref, c); }
        return c;
      };
      for (const f of facts.rows) {
        const c = get(f.claim_ref);
        c.policy = f.policy_token ?? ''; c.death = isoDate(f.death_date); c.inception = isoDate(f.inception_date); c.registered = isoDate(f.registered_date);
        c.province = f.province; c.death_province = f.death_province ?? ''; c.office = f.dha_office; c.link = f.claimant_link; c.parlour_informant = f.parlour_informant;
      }
      for (const p of parties.rows) {
        const local = isLocalNote(p.notes);
        // The column part of "upload claims.csv, column phone": the upload name stays on the party card.
        const source = /(columns? .*)$/.exec(p.source)?.[1] ?? p.source;
        get(p.claim_ref).parties.push({ role: p.role, kind: p.kind, key: p.token, label: p.label, source, local, confidence: partyConfidence(p.kind, p.notes, local) });
      }
      return [...claims.values()];
    });
  }

  async config(tenant: string): Promise<{ version: number; config: CollisionConfig; note: string | null; set_by: string | null; set_at: string | null }> {
    return scoped(this.db, { tenant }, async (q) => {
      const r = await q.query<{ version: number; config: unknown; note: string; set_by: string; set_at: string | Date }>(
        'SELECT version, config, note, set_by, set_at FROM collision_rule_config WHERE tenant_id = $1 ORDER BY version DESC LIMIT 1', [tenant]);
      if (!r.rows.length) return { version: 0, config: defaultConfig(), note: null, set_by: null, set_at: null };
      const row = r.rows[0];
      return { version: row.version, config: cleanConfig(json(row.config as string)), note: row.note, set_by: row.set_by, set_at: iso(row.set_at) };
    });
  }

  async setConfig(tenant: string, by: { actor: string; role: string }, body: unknown): Promise<{ ok: true; version: number } | { ok: false; error: string }> {
    const b = (body && typeof body === 'object' ? body : {}) as { config?: unknown; note?: unknown };
    const note = typeof b.note === 'string' ? b.note.trim() : '';
    if (note.length < 3 || note.length > 500) return { ok: false, error: 'Say why the settings changed (3 to 500 characters).' };
    if (!b.config || typeof b.config !== 'object') return { ok: false, error: 'Settings are required.' };
    const config = cleanConfig(b.config);
    return scoped(this.db, { tenant }, async (q) => {
      const v = await q.query<{ v: number }>('SELECT COALESCE(MAX(version), 0) + 1 AS v FROM collision_rule_config WHERE tenant_id = $1', [tenant]);
      const version = Number(v.rows[0].v);
      await q.query('INSERT INTO collision_rule_config (tenant_id, version, config, note, set_by, set_role, set_at) VALUES ($1, $2, $3, $4, $5, $6, $7)',
        [tenant, version, JSON.stringify(config), note, by.actor, by.role, this.now().toISOString()]);
      return { ok: true as const, version };
    });
  }

  /** Runs every enabled rule over the stored book and records the leads. */
  async run(tenant: string): Promise<RunSummary> {
    const [book, cfg] = await Promise.all([this.book(tenant), this.config(tenant)]);
    const at = this.now();
    // Emergency stop (server/incidentControl.ts): a rule switched off by this insurer's compliance
    // officer or administrator does not run, whatever the saved settings say.
    const stopped = new Set<string>(RULE_IDS.filter((id) => isDisabled('rule', 'collision-rules', tenant) || isDisabled('rule', `collision-${id}`, tenant)));
    const config = stopped.size
      ? { ...cfg.config, ...Object.fromEntries([...stopped].map((id) => [id, { ...cfg.config[id as keyof CollisionConfig], enabled: false }])) } as CollisionConfig
      : cfg.config;
    const result = runCollisionRules(book, { config, now: at });
    for (const r of result.rules) if (stopped.has(r.rule)) r.reason = `Switched off by the kill switch (rule collision-${r.rule}). A compliance officer or administrator re-enables it.`;
    const atIso = at.toISOString();
    const fp = (l: NetLead) => createHash('sha256').update(`${l.rule}\u001f${l.variant}\u001f${l.subject_key ?? l.subject_label}`).digest('hex');
    let created = 0;
    let gone = 0;
    await scoped(this.db, { tenant }, async (q) => {
      for (let i = 0; i < result.leads.length; i += CHUNK) {
        for (const l of result.leads.slice(i, i + CHUNK)) {
          const f = fp(l);
          const r = await q.query<{ inserted: boolean }>(
            `INSERT INTO lead_flag (tenant_id, lead_id, fingerprint, rule, rule_label, variant, pattern, subject_kind, subject_label, claim_refs, matched, measure,
               match_confidence, match_basis, strength, innocent, next_check, hold, hold_reason, thresholds, config_version, first_raised_at, last_seen_at)
             VALUES ($1, 'lfl_' || substr($2, 1, 32), $2, $3, $4, $5, $6, $7, $8, $9::text[], $10::jsonb, $11::jsonb, $12, $13, $14, $15, $16, $17, $18, 'illustrative', $19, $20, $20)
             ON CONFLICT (tenant_id, fingerprint) DO UPDATE SET
               rule_label = EXCLUDED.rule_label, pattern = EXCLUDED.pattern, subject_label = EXCLUDED.subject_label, claim_refs = EXCLUDED.claim_refs,
               matched = EXCLUDED.matched, measure = EXCLUDED.measure, match_confidence = EXCLUDED.match_confidence, match_basis = EXCLUDED.match_basis,
               strength = EXCLUDED.strength, innocent = EXCLUDED.innocent, next_check = EXCLUDED.next_check, hold = EXCLUDED.hold, hold_reason = EXCLUDED.hold_reason,
               config_version = EXCLUDED.config_version, last_seen_at = EXCLUDED.last_seen_at, not_seen_since = NULL
             RETURNING (xmax = 0) AS inserted`,
            [tenant, f, l.rule, l.rule_label, l.variant, l.pattern, l.subject_kind, l.subject_label, l.claim_refs, JSON.stringify(l.matched), JSON.stringify(l.measure),
              l.match_confidence, l.match_basis, l.strength, l.innocent, l.next_check, l.hold, l.hold_reason, cfg.version, atIso],
          );
          if (r.rows[0]?.inserted) created++;
        }
      }
      const g = await q.query('UPDATE lead_flag SET not_seen_since = $2 WHERE tenant_id = $1 AND last_seen_at < $2 AND not_seen_since IS NULL RETURNING lead_id', [tenant, atIso]);
      gone = g.rows.length;
    });
    return { checked_at: atIso, claims: result.claims, leads: result.leads.length, new_leads: created, no_longer_seen: gone, held_claims: result.lane.hold_claims.length, rules: result.rules, config_version: cfg.version };
  }

  async leads(tenant: string, filter: { status?: string; rule?: string; limit?: number } = {}): Promise<StoredLead[]> {
    return scoped(this.db, { tenant }, async (q) => {
      const r = await q.query<LeadRow>(
        `SELECT * FROM lead_flag WHERE tenant_id = $1 AND ($2::text IS NULL OR status = $2) AND ($3::text IS NULL OR rule = $3)
         ORDER BY (not_seen_since IS NULL) DESC, hold DESC, (strength = 'strong') DESC, last_seen_at DESC LIMIT $4`,
        [tenant, filter.status ?? null, filter.rule ?? null, Math.min(Math.max(filter.limit ?? 200, 1), 1000)]);
      return r.rows.map(toStored);
    });
  }

  /** Leads touching one claim, and whether its payment stays in the 4-hour lane. */
  async claim(tenant: string, claimRef: string): Promise<ClaimLane> {
    return scoped(this.db, { tenant }, async (q) => {
      const r = await q.query<LeadRow>('SELECT * FROM lead_flag WHERE tenant_id = $1 AND claim_refs @> ARRAY[$2]::text[] ORDER BY hold DESC, last_seen_at DESC', [tenant, claimRef]);
      const leads = r.rows.map(toStored);
      const holds = leads.filter((l) => l.holding);
      if (!leads.length) {
        // F-22: no leads is only "in the lane" if the rules actually saw this claim.
        const seen = await q.query('SELECT 1 FROM claim_fact WHERE tenant_id = $1 AND claim_ref = $2 LIMIT 1', [tenant, claimRef]);
        if (!seen.rows.length) return { claim_ref: claimRef, lane: 'not_assessed', hold_reasons: [], leads, thresholds: 'illustrative' };
      }
      return { claim_ref: claimRef, lane: holds.length ? 'hold' : 'in_lane', hold_reasons: holds.map((l) => l.hold_reason ?? l.pattern), leads, thresholds: 'illustrative' };
    });
  }

  async setStatus(tenant: string, leadId: string, by: { actor: string; role: string }, body: unknown): Promise<{ ok: true; lead: StoredLead } | { ok: false; status: number; code: string; error: string }> {
    const b = (body && typeof body === 'object' ? body : {}) as { status?: unknown; note?: unknown };
    const to = String(b.status ?? '') as LeadStatus;
    const note = typeof b.note === 'string' ? b.note.trim() : '';
    if (!LEAD_STATUSES.includes(to)) return { ok: false, status: 400, code: 'INVALID', error: `Status must be one of: ${LEAD_STATUSES.join(', ')}.` };
    if (note.length < 3 || note.length > 1000) return { ok: false, status: 400, code: 'INVALID', error: 'Add a note saying what was checked (3 to 1,000 characters).' };
    return scoped(this.db, { tenant }, async (q) => {
      const cur = await q.query<{ status: LeadStatus }>('SELECT status FROM lead_flag WHERE tenant_id = $1 AND lead_id = $2 FOR UPDATE', [tenant, leadId]);
      if (!cur.rows.length) return { ok: false as const, status: 404, code: 'NOT_FOUND', error: 'That lead was not found.' };
      if (cur.rows[0].status === to) return { ok: false as const, status: 409, code: 'NO_CHANGE', error: `The lead is already ${to}.` };
      const at = this.now().toISOString();
      await q.query('INSERT INTO lead_flag_event (tenant_id, lead_id, from_status, to_status, note, actor_id, actor_role, at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)', [tenant, leadId, cur.rows[0].status, to, note, by.actor, by.role, at]);
      const r = await q.query<LeadRow>('UPDATE lead_flag SET status = $3, status_note = $4, status_by = $5, status_at = $6 WHERE tenant_id = $1 AND lead_id = $2 RETURNING *', [tenant, leadId, to, note, by.actor, at]);
      return { ok: true as const, lead: toStored(r.rows[0]) };
    });
  }

  async history(tenant: string, leadId: string): Promise<{ from_status: string; to_status: string; note: string; actor_id: string; actor_role: string; at: string }[]> {
    return scoped(this.db, { tenant }, async (q) => {
      const r = await q.query<{ from_status: string; to_status: string; note: string; actor_id: string; actor_role: string; at: string | Date }>(
        'SELECT from_status, to_status, note, actor_id, actor_role, at FROM lead_flag_event WHERE tenant_id = $1 AND lead_id = $2 ORDER BY at', [tenant, leadId]);
      return r.rows.map((e) => ({ ...e, at: iso(e.at)! }));
    });
  }

  /** Deletes claim facts past their retention date, for every tenant. Leads keep only masked labels and claim numbers. */
  async purgeExpired(): Promise<number> {
    const at = this.now().toISOString();
    const r = await scoped(this.db, { service: true }, (q) => q.query('DELETE FROM claim_fact WHERE retain_until < $1 AND retain_until < now() RETURNING claim_ref', [at]));
    return r.rows.length;
  }

  /** Restarts the retention clock for a claim that has just closed. */
  async extendRetention(tenant: string, claimRef: string): Promise<void> {
    const until = new Date(this.now().getTime() + this.opts.retentionDays * 86400000).toISOString();
    await scoped(this.db, { tenant }, (q) => q.query('UPDATE claim_fact SET retain_until = $3 WHERE tenant_id = $1 AND claim_ref = $2 AND retain_until < $3', [tenant, claimRef, until]));
  }
}

/** Upload hook: claim facts for every claim the upload accepted. */
export async function captureUploadFacts(store: CollisionStore | null, who: { tenant: string; actor: string }, u: Pick<UploadIntake, 'file_name' | 'rows' | 'refs'>): Promise<number> {
  if (!store) return 0;
  const seen = new Set<string>();
  const claims: NetClaim[] = [];
  for (const row of u.rows) {
    const c = netClaimFromRow(row);
    if (!c || !u.refs.has(c.ref) || seen.has(c.ref)) continue;
    seen.add(c.ref);
    claims.push(c);
  }
  return store.captureFacts(who.tenant, who.actor, `upload ${String(u.file_name).slice(0, 120)}`, claims);
}

/** Runs the rules for a tenant a few seconds after its last upload; uploads close together share one run. */
export function debouncedRunner(getStore: () => CollisionStore | null, waitMs = 5000, log: (m: string) => void = (m) => console.warn(m)) {
  const timers = new Map<string, NodeJS.Timeout>();
  return (tenant: string) => {
    const s = getStore();
    if (!s) return;
    clearTimeout(timers.get(tenant));
    const t = setTimeout(() => {
      timers.delete(tenant);
      s.run(tenant).catch(() => log('[ClaimTrace] collision rules: run after upload failed; run it from the leads screen'));
    }, waitMs);
    t.unref?.();
    timers.set(tenant, t);
  };
}

function err(res: express.Response, status: number, code: string, error: string) {
  res.status(status).json({ error, code });
}

export function collisionRoutes(deps: { getStore: () => CollisionStore | null; loginOn: () => boolean; unavailable?: () => string | null }): express.Router {
  const r = express.Router();
  r.use(rateLimit({ windowMs: 60_000, limit: 300, standardHeaders: 'draft-8', legacyHeaders: false, keyGenerator: personKey, message: { error: 'Too many requests. Wait a minute and try again.', code: 'RATE_LIMITED' } }));
  r.use((_q, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });
  const who = (req: express.Request, res: express.Response, roles: Set<string>) => {
    if (!deps.loginOn()) { err(res, 403, 'SIGN_IN_OFF', 'Claim network leads need sign-in, which is off on this server.'); return null; }
    const au = authUserOf(req);
    if (!au || au.via !== 'token') { err(res, 401, 'SIGN_IN_REQUIRED', 'Sign in to see claim network leads.'); return null; }
    if (!roles.has(au.user.role)) { err(res, 403, 'FORBIDDEN', 'Your role cannot do this here.'); return null; }
    return { tenant: au.user.tenant_id, actor: au.user.user_id, role: au.user.role };
  };
  const store = (res: express.Response) => {
    const s = deps.getStore();
    if (!s) err(res, 503, deps.unavailable?.() ? 'DATABASE_NOT_READY' : 'DATABASE_NOT_CONNECTED', 'Claim network leads need the database, which is not available right now.');
    return s;
  };
  const safe = (fn: (req: express.Request, res: express.Response) => Promise<unknown>) => (req: express.Request, res: express.Response) => {
    fn(req, res).catch(() => { if (!res.headersSent) err(res, 500, 'NETWORK_FAILED', 'That did not work. Nothing was changed. Try again in a moment.'); });
  };
  const okRef = (v: unknown) => typeof v === 'string' && v.length > 0 && v.length <= 120 && !/[\u0000-\u001f]/.test(v);
  const okLead = (v: unknown) => typeof v === 'string' && /^lfl_[0-9a-f]{32}$/.test(v);
  const runBusy = new Set<string>();

  r.get('/rules', (req, res) => {
    const w = who(req, res, READ_ROLES); if (!w) return;
    res.json({ rules: RULE_IDS.map((id) => RULES[id]), thresholds: 'illustrative', own_book_only: true, cross_insurer_feeds: CROSS_INSURER_FEEDS, honest_limits: HONEST_LIMITS, statuses: LEAD_STATUSES });
  });

  r.get('/leads', safe(async (req, res) => {
    const w = who(req, res, READ_ROLES); if (!w) return;
    const s = store(res); if (!s) return;
    const status = typeof req.query.status === 'string' && (LEAD_STATUSES as readonly string[]).includes(req.query.status) ? req.query.status : undefined;
    const rule = typeof req.query.rule === 'string' && (RULE_IDS as readonly string[]).includes(req.query.rule) ? req.query.rule : undefined;
    const leads = await s.leads(w.tenant, { status, rule, limit: Number(req.query.limit) || undefined });
    res.json({ leads, thresholds: 'illustrative', can_review: REVIEW_ROLES.has(w.role), can_run: RUN_ROLES.has(w.role), can_configure: CONFIG_ROLES.has(w.role) });
  }));

  r.get('/claims/:ref', safe(async (req, res) => {
    const w = who(req, res, READ_ROLES); if (!w) return;
    const s = store(res); if (!s) return;
    if (!okRef(req.params.ref)) return err(res, 400, 'BAD_CLAIM_REF', 'That claim number is not valid.');
    res.json({ ...(await s.claim(w.tenant, req.params.ref)), can_review: REVIEW_ROLES.has(w.role), can_run: RUN_ROLES.has(w.role) });
  }));

  r.get('/leads/:id/history', safe(async (req, res) => {
    const w = who(req, res, READ_ROLES); if (!w) return;
    const s = store(res); if (!s) return;
    if (!okLead(req.params.id)) return err(res, 400, 'BAD_LEAD', 'That lead is not valid.');
    res.json({ events: await s.history(w.tenant, req.params.id) });
  }));

  r.post('/leads/:id/status', express.json({ limit: '16kb' }), safe(async (req, res) => {
    const w = who(req, res, REVIEW_ROLES); if (!w) return;
    const s = store(res); if (!s) return;
    if (!okLead(req.params.id)) return err(res, 400, 'BAD_LEAD', 'That lead is not valid.');
    const out = await s.setStatus(w.tenant, req.params.id, w, req.body);
    if (!out.ok) return err(res, out.status, out.code, out.error);
    res.json(out.lead);
  }));

  r.post('/run', safe(async (req, res) => {
    const w = who(req, res, RUN_ROLES); if (!w) return;
    const s = store(res); if (!s) return;
    if (runBusy.has(w.tenant)) return err(res, 429, 'RUN_BUSY', 'The rules are already running for your book. Try again in a minute.');
    runBusy.add(w.tenant);
    try { res.json(await s.run(w.tenant)); } finally { runBusy.delete(w.tenant); }
  }));

  r.get('/config', safe(async (req, res) => {
    const w = who(req, res, READ_ROLES); if (!w) return;
    const s = store(res); if (!s) return;
    res.json({ ...(await s.config(w.tenant)), defaults: defaultConfig(), thresholds: 'illustrative', can_configure: CONFIG_ROLES.has(w.role) });
  }));

  r.put('/config', express.json({ limit: '32kb' }), safe(async (req, res) => {
    const w = who(req, res, CONFIG_ROLES); if (!w) return;
    const s = store(res); if (!s) return;
    const out = await s.setConfig(w.tenant, w, req.body);
    if (!out.ok) return err(res, 400, 'INVALID', out.error);
    res.json(await s.config(w.tenant));
  }));

  return r;
}

export type CollisionStartup = { store: CollisionStore | null; unavailable: string | null; stop: () => void };

/** Runs the migration after party cards. A failure never stops the server: the routes answer 503. */
export async function startCollisionRules(db: ReconDb | null, parties: PartyStore | null, env: NodeJS.ProcessEnv = process.env, opts: { log?: (m: string) => void; purgeEveryMs?: number } = {}): Promise<CollisionStartup> {
  const log = opts.log ?? ((m: string) => console.warn(m));
  if (!db || !parties) return { store: null, unavailable: db ? 'party_cards_unavailable' : null, stop: () => undefined };
  try {
    const store = new CollisionStore(db, parties, { retentionDays: retentionDaysFrom(env) });
    await store.init();
    const purge = () => store.purgeExpired().then((n) => { if (n) log(`[ClaimTrace] collision rules: deleted ${n} claim fact(s) past retention`); }, () => log('[ClaimTrace] collision rules: retention delete failed; will retry'));
    await purge();
    const every = opts.purgeEveryMs ?? 6 * 3600 * 1000;
    const timer = every > 0 ? setInterval(() => { void purge(); }, every) : null;
    timer?.unref?.();
    return { store, unavailable: null, stop: () => { if (timer) clearInterval(timer); } };
  } catch (e) {
    const code = String((e as Error)?.message ?? e).split(':')[0].slice(0, 80);
    log(`[ClaimTrace] collision rules unavailable (${code}); network routes answer 503 until the database is fixed`);
    return { store: null, unavailable: 'database_not_ready', stop: () => undefined };
  }
}
