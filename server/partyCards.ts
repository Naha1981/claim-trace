// Party cards: storage and API (Fraud Network Investigation, Phase 1).
//
// Every query runs through scoped(), so forced row-level security limits it to
// one tenant (db/migrations/008_party_cards.sql). Bank account digits are
// turned into a token here and never stored, logged or returned.
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { rateLimit } from 'express-rate-limit';
import { authUserOf } from './auth';
import { scoped } from './coreDb';
import { PERSONAL_ROLES, retentionDaysFrom, type ReconDb, type Q, type UploadIntake } from './reconciliation';
import { partiesFromLodge, partiesFromRow, roleLabel, sharedNote, validateCheck, type CheckStatus, type PartyCard, type PartyCardEntry, type PartyDraft } from '../src/lib/engine/partyCards';
import { personKey } from './userRateLimit';
export type { PartyCard, PartyCardEntry };

const MIGRATION = () => path.resolve(process.cwd(), 'db/migrations/008_party_cards.sql');
const CHUNK = 500; // claims per insert batch

const READ_ROLES = new Set(['assessor', 'claims_manager', 'investigator', 'senior_investigator', 'head_of_recoveries', 'finance', 'compliance', 'legal', 'insurer_admin']);
const CHECK_ROLES = new Set(['assessor', 'claims_manager', 'investigator', 'senior_investigator', 'insurer_admin']);

export class PartyStore {
  private keys = new Map<string, Buffer>();
  constructor(public readonly db: ReconDb, private readonly opts: { retentionDays: number; now?: () => Date }) {}

  private now(): Date { return this.opts.now ? this.opts.now() : new Date(); }

  async init(): Promise<void> {
    await this.db.exec(fs.readFileSync(MIGRATION(), 'utf8'));
  }

  /** The tenant's token key, shared with the collision rules (policy tokens). */
  async key(q: Q, tenant: string): Promise<Buffer> {
    const hit = this.keys.get(tenant);
    if (hit) return hit;
    await q.query('INSERT INTO party_token_key (tenant_id, key) VALUES ($1, $2) ON CONFLICT (tenant_id) DO NOTHING', [tenant, randomBytes(32)]);
    const r = await q.query<{ key: Buffer | Uint8Array }>('SELECT key FROM party_token_key WHERE tenant_id = $1', [tenant]);
    const k = Buffer.from(r.rows[0].key);
    this.keys.set(tenant, k);
    return k;
  }

  /** Saves the parties of many claims. Re-running for the same claim adds nothing. Returns the number of claim-party links added. */
  async capture(tenant: string, actor: string, source: string, claims: { claim_ref: string; parties: PartyDraft[] }[]): Promise<number> {
    let added = 0;
    for (let i = 0; i < claims.length; i += CHUNK) {
      const chunk = claims.slice(i, i + CHUNK).filter((c) => c.claim_ref && c.parties.length);
      if (!chunk.length) continue;
      added += await scoped(this.db, { tenant }, async (q) => {
        const key = await this.key(q, tenant);
        const tok = (p: PartyDraft) => createHmac('sha256', key).update(`${p.kind}\u001f${p.match_key}`).digest('hex');
        const uniq = new Map<string, { kind: string; token: string; label: string }>();
        for (const c of chunk) for (const p of c.parties) { const t = tok(p); uniq.set(`${p.kind}:${t}`, { kind: p.kind, token: t, label: p.label }); }
        const list = [...uniq.values()];
        await q.query(
          `INSERT INTO party (tenant_id, party_id, kind, token, label)
           SELECT $1, 'pty_' || md5($1 || k || t), k, t, l FROM unnest($2::text[], $3::text[], $4::text[]) AS x(k, t, l)
           ON CONFLICT DO NOTHING`,
          [tenant, list.map((x) => x.kind), list.map((x) => x.token), list.map((x) => x.label)],
        );
        const ids = await q.query<{ party_id: string; kind: string; token: string }>(
          'SELECT party_id, kind, token FROM party WHERE tenant_id = $1 AND token = ANY($2::text[])', [tenant, list.map((x) => x.token)]);
        const idOf = new Map(ids.rows.map((r) => [`${r.kind}:${r.token}`, r.party_id]));
        const at = this.now();
        const retain = new Date(at.getTime() + this.opts.retentionDays * 86400000).toISOString();
        const cols: string[][] = [[], [], [], [], [], [], [], [], []];
        for (const c of chunk) {
          for (const p of c.parties) {
            const pid = idOf.get(`${p.kind}:${tok(p)}`);
            if (!pid) continue;
            const bankNoValue = p.kind === 'bank_account';
            [c.claim_ref.slice(0, 120), p.role, pid, bankNoValue ? null : p.raw_value, bankNoValue ? null : p.normalised, p.name_raw, p.name_normalised, `${source}, ${p.source_field}`.slice(0, 300), p.notes.join(' ').slice(0, 500)]
              .forEach((v, j) => cols[j].push(v as string));
          }
        }
        const r = await q.query<{ party_id: string }>(
          `INSERT INTO claim_party (tenant_id, claim_ref, role, party_id, raw_value, normalised, name_raw, name_normalised, source, notes, captured_at, captured_by, retain_until)
           SELECT $1, c, r, p, rv, nv, nr, nn, s, n, $11, $12, $13
           FROM unnest($2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[], $8::text[], $9::text[], $10::text[]) AS x(c, r, p, rv, nv, nr, nn, s, n)
           ON CONFLICT DO NOTHING RETURNING party_id`,
          [tenant, ...cols, at.toISOString(), actor, retain],
        );
        return r.rows.length;
      });
    }
    return added;
  }

  /** The card for one claim. Personal values only when `showPersonal`; bank digits never. Logs the view. */
  async card(tenant: string, claimRef: string, viewer: { actor: string; role: string }, showPersonal: boolean): Promise<PartyEntryList> {
    return scoped(this.db, { tenant }, async (q) => {
      const rows = await q.query<{
        party_id: string; kind: string; label: string; role: string; raw_value: string | null; name_raw: string | null;
        source: string; notes: string; captured_at: string | Date; erased_at: string | Date | null;
      }>(
        `SELECT cp.party_id, p.kind, p.label, cp.role, cp.raw_value, cp.name_raw, cp.source, cp.notes, cp.captured_at, cp.erased_at
         FROM claim_party cp JOIN party p ON p.tenant_id = cp.tenant_id AND p.party_id = cp.party_id
         WHERE cp.tenant_id = $1 AND cp.claim_ref = $2`, [tenant, claimRef]);
      await q.query('INSERT INTO party_view_log (tenant_id, actor_id, actor_role, claim_ref, personal_shown) VALUES ($1,$2,$3,$4,$5)', [tenant, viewer.actor, viewer.role, claimRef, showPersonal]);
      if (!rows.rows.length) return [];
      const pids = [...new Set(rows.rows.map((r) => r.party_id))];
      // Other claims each party is on, and how many of those share this claim's household.
      const others = await q.query<{ party_id: string; claim_ref: string; same_household: boolean }>(
        `WITH hh AS (
           SELECT cp.party_id FROM claim_party cp JOIN party p ON p.tenant_id = cp.tenant_id AND p.party_id = cp.party_id
           WHERE cp.tenant_id = $1 AND cp.claim_ref = $2 AND p.kind = 'household')
         SELECT DISTINCT o.party_id, o.claim_ref,
           EXISTS (SELECT 1 FROM claim_party h WHERE h.tenant_id = $1 AND h.claim_ref = o.claim_ref AND h.party_id IN (SELECT party_id FROM hh)) AS same_household
         FROM claim_party o WHERE o.tenant_id = $1 AND o.party_id = ANY($3::text[]) AND o.claim_ref <> $2`, [tenant, claimRef, pids]);
      const checks = await q.query<{ party_id: string; check_name: string; status: CheckStatus; source: string; answer_received: string; checked_at: string | Date; checked_by: string; cost_cents: number | null }>(
        `SELECT DISTINCT ON (party_id) party_id, check_name, status, source, answer_received, checked_at, checked_by, cost_cents
         FROM party_verification WHERE tenant_id = $1 AND party_id = ANY($2::text[]) ORDER BY party_id, checked_at DESC, recorded_at DESC`, [tenant, pids]);
      const checkOf = new Map(checks.rows.map((c) => [c.party_id, c]));
      const byParty = new Map<string, { refs: string[]; same: number }>();
      for (const o of others.rows) {
        const e = byParty.get(o.party_id) ?? { refs: [], same: 0 };
        if (!e.refs.includes(o.claim_ref)) { e.refs.push(o.claim_ref); if (o.same_household) e.same += 1; }
        byParty.set(o.party_id, e);
      }
      const iso = (v: string | Date) => (v instanceof Date ? v.toISOString() : new Date(v).toISOString());
      return rows.rows.map((r): PartyCardEntry => {
        const o = byParty.get(r.party_id) ?? { refs: [], same: 0 };
        const note = sharedNote(r.kind, o.refs.length, o.same);
        const c = checkOf.get(r.party_id);
        const erased = !!r.erased_at;
        const shown = showPersonal && !erased && r.kind !== 'bank_account';
        return {
          party_id: r.party_id, kind: r.kind, role: r.role, role_label: roleLabel(r.role), label: r.label,
          value: shown ? r.raw_value : null, name: shown ? r.name_raw : null,
          value_state: erased ? 'erased' : shown ? 'shown' : 'masked',
          source: r.source, notes: r.notes, captured_at: iso(r.captured_at),
          other_claims: note.other_claims, other_claim_refs: o.refs.sort().slice(0, 20), same_household: note.same_household, shared_text: note.text,
          latest_check: c ? { check_name: c.check_name, status: c.status, source: c.source, answer_received: c.answer_received, checked_at: iso(c.checked_at), checked_by: c.checked_by, cost_zar: c.cost_cents === null ? null : Number(c.cost_cents) / 100 } : null,
        };
      }).sort((a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role) || a.label.localeCompare(b.label));
    });
  }

  async recordCheck(tenant: string, partyId: string, by: { actor: string; role: string }, body: unknown): Promise<{ ok: true; verification_id: string } | { ok: false; status: number; code: string; error: string }> {
    const v = validateCheck(body, this.now());
    if (!v.ok) return { ok: false, status: 400, code: 'INVALID', error: v.error };
    return scoped(this.db, { tenant }, async (q) => {
      const p = await q.query('SELECT 1 FROM party WHERE tenant_id = $1 AND party_id = $2', [tenant, partyId]);
      if (!p.rows.length) return { ok: false as const, status: 404, code: 'NOT_FOUND', error: 'No such party in your workspace.' };
      const id = 'pvf_' + randomUUID();
      await q.query(
        `INSERT INTO party_verification (tenant_id, verification_id, party_id, claim_ref, check_name, status, source, answer_received, checked_at, checked_by, checked_by_role, cost_cents)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [tenant, id, partyId, v.value.claim_ref, v.value.check_name, v.value.status, v.value.source, v.value.answer_received, v.value.checked_at, by.actor, by.role, v.value.cost_cents]);
      return { ok: true as const, verification_id: id };
    });
  }

  /** Erases names and values past their retention date, for every tenant. Tokens stay, so counts still work. */
  async purgeExpired(): Promise<number> {
    const at = this.now().toISOString();
    const r = await scoped(this.db, { service: true }, (q) => q.query<{ party_id: string }>(
      `UPDATE claim_party SET raw_value = NULL, normalised = NULL, name_raw = NULL, name_normalised = NULL, erased_at = $1
       WHERE erased_at IS NULL AND retain_until < $1 RETURNING party_id`, [at]));
    return r.rows.length;
  }

  /** Restarts the retention clock for a claim that has just closed. */
  async extendRetention(tenant: string, claimRef: string): Promise<void> {
    const until = new Date(this.now().getTime() + this.opts.retentionDays * 86400000).toISOString();
    await scoped(this.db, { tenant }, (q) => q.query(
      'UPDATE claim_party SET retain_until = $3 WHERE tenant_id = $1 AND claim_ref = $2 AND erased_at IS NULL AND retain_until < $3', [tenant, claimRef, until]));
  }
}
type PartyEntryList = PartyCardEntry[];

const ROLE_ORDER = ['deceased', 'policyholder', 'claimant', 'beneficiary', 'account_holder', 'payout_account', 'contact_phone', 'contact_email', 'address', 'household', 'funeral_parlour', 'certifying_doctor', 'agent'];

/** Upload hook: parties for every claim the upload accepted. */
export async function captureUploadParties(store: PartyStore | null, who: { tenant: string; actor: string }, u: Pick<UploadIntake, 'file_name' | 'rows' | 'refs'>): Promise<number> {
  if (!store) return 0;
  const seen = new Set<string>();
  const claims: { claim_ref: string; parties: PartyDraft[] }[] = [];
  for (const row of u.rows) {
    const ref = String(row.claim_ref ?? '').trim();
    if (!ref || !u.refs.has(ref) || seen.has(ref)) continue;
    seen.add(ref);
    claims.push({ claim_ref: ref, parties: partiesFromRow(row) });
  }
  return store.capture(who.tenant, who.actor, `upload ${String(u.file_name).slice(0, 120)}`, claims);
}

/** Lodge hook: parties of one claim lodged by hand or API. */
export async function captureLodgeParties(store: PartyStore | null, who: { tenant: string; actor: string }, claimRef: string, fields: Partial<Record<string, string>>): Promise<number> {
  if (!store) return 0;
  return store.capture(who.tenant, who.actor, 'lodged claim', [{ claim_ref: claimRef, parties: partiesFromLodge(claimRef, fields) }]);
}

function err(res: express.Response, status: number, code: string, error: string) {
  res.status(status).json({ error, code });
}

export function partyRoutes(deps: { getStore: () => PartyStore | null; loginOn: () => boolean; unavailable?: () => string | null }): express.Router {
  const r = express.Router();
  r.use(rateLimit({ windowMs: 60_000, limit: 600, standardHeaders: 'draft-8', legacyHeaders: false, keyGenerator: personKey, message: { error: 'Too many requests. Wait a minute and try again.', code: 'RATE_LIMITED' } }));
  r.use((_q, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });
  const who = (req: express.Request, res: express.Response, roles: Set<string>) => {
    if (!deps.loginOn()) { err(res, 403, 'SIGN_IN_OFF', 'Party cards need sign-in, which is off on this server.'); return null; }
    const au = authUserOf(req);
    if (!au || au.via !== 'token') { err(res, 401, 'SIGN_IN_REQUIRED', 'Sign in to see party cards.'); return null; }
    if (!roles.has(au.user.role)) { err(res, 403, 'FORBIDDEN', 'Your role cannot do this here.'); return null; }
    return { tenant: au.user.tenant_id, actor: au.user.user_id, role: au.user.role };
  };
  const store = (res: express.Response) => {
    const s = deps.getStore();
    if (!s) err(res, 503, deps.unavailable?.() ? 'DATABASE_NOT_READY' : 'DATABASE_NOT_CONNECTED', 'Party cards need the database, which is not available right now.');
    return s;
  };
  const safe = (fn: (req: express.Request, res: express.Response) => Promise<unknown>) => (req: express.Request, res: express.Response) => {
    fn(req, res).catch(() => { if (!res.headersSent) err(res, 500, 'PARTY_FAILED', 'That did not work. Nothing was changed. Try again in a moment.'); });
  };
  const okRef = (v: unknown) => typeof v === 'string' && v.length > 0 && v.length <= 120 && !/[\u0000-\u001f]/.test(v);

  r.get('/claims/:ref', safe(async (req, res) => {
    const w = who(req, res, READ_ROLES); if (!w) return;
    const s = store(res); if (!s) return;
    const ref = req.params.ref;
    if (!okRef(ref)) return err(res, 400, 'BAD_CLAIM_REF', 'That claim number is not valid.');
    const showPersonal = PERSONAL_ROLES.has(w.role);
    const parties = await s.card(w.tenant, ref, w, showPersonal);
    const card: PartyCard = { claim_ref: ref, parties, can_see_personal: showPersonal, can_record_check: CHECK_ROLES.has(w.role) };
    res.json(card);
  }));

  r.post('/:partyId/checks', express.json({ limit: '16kb' }), safe(async (req, res) => {
    const w = who(req, res, CHECK_ROLES); if (!w) return;
    const s = store(res); if (!s) return;
    const pid = req.params.partyId;
    if (typeof pid !== 'string' || !/^pty_[0-9a-f]{32}$/.test(pid)) return err(res, 400, 'BAD_PARTY', 'That party is not valid.');
    const out = await s.recordCheck(w.tenant, pid, w, req.body);
    if (!out.ok) return err(res, out.status, out.code, out.error);
    res.status(201).json(out);
  }));

  return r;
}

export type PartyStartup = { store: PartyStore | null; unavailable: string | null; stop: () => void };

/** Runs the migration on the shared core database. A failure never stops the server: the routes answer 503. */
export async function startPartyCards(db: ReconDb | null, env: NodeJS.ProcessEnv = process.env, opts: { log?: (m: string) => void; purgeEveryMs?: number } = {}): Promise<PartyStartup> {
  const log = opts.log ?? ((m: string) => console.warn(m));
  if (!db) return { store: null, unavailable: null, stop: () => undefined };
  try {
    const store = new PartyStore(db, { retentionDays: retentionDaysFrom(env) });
    await store.init();
    const purge = () => store.purgeExpired().then((n) => { if (n) log(`[ClaimTrace] party cards: erased ${n} value(s) past retention`); }, () => log('[ClaimTrace] party cards: retention erase failed; will retry'));
    await purge();
    const every = opts.purgeEveryMs ?? 6 * 3600 * 1000;
    const timer = every > 0 ? setInterval(() => { void purge(); }, every) : null;
    timer?.unref?.();
    return { store, unavailable: null, stop: () => { if (timer) clearInterval(timer); } };
  } catch (e) {
    const code = String((e as Error)?.message ?? e).split(':')[0].slice(0, 80);
    log(`[ClaimTrace] party cards unavailable (${code}); party routes answer 503 until the database is fixed`);
    return { store: null, unavailable: 'database_not_ready', stop: () => undefined };
  }
}
