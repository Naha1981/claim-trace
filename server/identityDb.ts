// Users, organisations, refresh sessions and the identity audit trail in
// PostgreSQL. The identity store keeps its in-memory maps as the working set;
// this repository loads them at start and writes each change before the
// response is sent.
import type { ReconDb, Q } from './reconciliation';
import { scoped } from './coreDb';
import { cleanExtraRoles } from './rbacMatrix';

export interface IdTenant { tenant_id: string; name: string; created_at: string }
/** `extra_roles` is present only when the account holds one (an organisation's creator); absent otherwise, so existing rows compare and write exactly as before. */
export interface IdUser { user_id: string; tenant_id: string; email: string; password_hash: string; role: string; mfa: { enabled: boolean; secret_base32?: string }; status: 'active' | 'disabled'; created_at: string; extra_roles?: string[]; pending_role?: unknown }
export interface IdSession { session_id: string; token_hash: string; user_id: string; tenant_id: string; expires_at: string; created_at: string }
export interface IdAudit { audit_id: string; tenant_id: string; actor_id: string; action: string; details?: Record<string, unknown>; at: string }
export interface IdSnapshot { seq: number; tenants: IdTenant[]; users: IdUser[]; sessions: IdSession[]; audit: IdAudit[] }

/** Changes since the last write. Sessions and users can be removed; audit rows are only appended. */
export interface IdChanges {
  seq: number;
  tenants: IdTenant[];
  users: IdUser[];
  sessions: IdSession[];
  removedSessions: string[];
  audit: IdAudit[];
}

const iso = (v: unknown) => new Date(v as string).toISOString();

/** The full audit history stays in identity_audit; only the latest rows are held in memory, as the file store did. */
export const AUDIT_IN_MEMORY = 5000;

export class IdentityRepo {
  constructor(private db: ReconDb) {}

  async isEmpty(): Promise<boolean> {
    return scoped(this.db, { service: true }, async (q) => {
      const r = await q.query<{ n: string }>('SELECT (SELECT count(*) FROM identity_tenants) + (SELECT count(*) FROM identity_meta) AS n');
      return Number(r.rows[0].n) === 0;
    });
  }

  async load(): Promise<IdSnapshot> {
    return scoped(this.db, { service: true }, async (q) => {
      const meta = await q.query<{ seq: string }>('SELECT seq FROM identity_meta WHERE id = 1');
      const tenants = await q.query<IdTenant>('SELECT tenant_id, name, created_at FROM identity_tenants ORDER BY created_at, tenant_id');
      const users = await q.query<IdUser & { extra_roles: unknown }>('SELECT user_id, tenant_id, email, password_hash, role, mfa, status, created_at, extra_roles, pending_role FROM identity_users ORDER BY created_at, user_id');
      const sessions = await q.query<IdSession>('SELECT session_id, token_hash, user_id, tenant_id, expires_at, created_at FROM identity_sessions ORDER BY created_at, session_id');
      const audit = await q.query<IdAudit & { details: Record<string, unknown> | null }>('SELECT audit_id, tenant_id, actor_id, action, details, at FROM (SELECT * FROM identity_audit ORDER BY seq DESC LIMIT $1) recent ORDER BY seq', [AUDIT_IN_MEMORY]);
      return {
        seq: Number(meta.rows[0]?.seq ?? 0),
        tenants: tenants.rows.map((t) => ({ ...t, created_at: iso(t.created_at) })),
        users: users.rows.map(({ extra_roles, pending_role, ...u }) => { const xr = cleanExtraRoles(extra_roles); return { ...u, created_at: iso(u.created_at), ...(xr.length ? { extra_roles: xr } : {}), ...(pending_role && typeof pending_role === 'object' ? { pending_role } : {}) }; }),
        sessions: sessions.rows.map((s) => ({ ...s, expires_at: iso(s.expires_at), created_at: iso(s.created_at) })),
        audit: audit.rows.map((a) => ({ audit_id: a.audit_id, tenant_id: a.tenant_id, actor_id: a.actor_id, action: a.action, ...(a.details ? { details: a.details } : {}), at: iso(a.at) })),
      };
    });
  }

  /** Write one batch of changes in a single transaction: all of it lands, or none of it. */
  async write(c: IdChanges): Promise<void> {
    await scoped(this.db, { service: true }, (q) => applyChanges(q, c));
  }
}

async function applyChanges(q: Q, c: IdChanges): Promise<void> {
  for (const t of c.tenants) {
    await q.query(`INSERT INTO identity_tenants (tenant_id, name, created_at) VALUES ($1,$2,$3)
      ON CONFLICT (tenant_id) DO UPDATE SET name = excluded.name`, [t.tenant_id, t.name, t.created_at]);
  }
  for (const u of c.users) {
    await q.query(`INSERT INTO identity_users (user_id, tenant_id, email, password_hash, role, mfa, status, created_at, extra_roles, pending_role)
      VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9::jsonb,$10::jsonb)
      ON CONFLICT (user_id) DO UPDATE SET email = excluded.email, password_hash = excluded.password_hash,
        role = excluded.role, mfa = excluded.mfa, status = excluded.status, extra_roles = excluded.extra_roles, pending_role = excluded.pending_role`,
      [u.user_id, u.tenant_id, u.email, u.password_hash, u.role, JSON.stringify(u.mfa), u.status, u.created_at, JSON.stringify(cleanExtraRoles(u.extra_roles)), u.pending_role ? JSON.stringify(u.pending_role) : null]);
  }
  if (c.removedSessions.length) await q.query('DELETE FROM identity_sessions WHERE session_id = ANY($1::text[])', [c.removedSessions]);
  for (const s of c.sessions) {
    await q.query(`INSERT INTO identity_sessions (session_id, token_hash, user_id, tenant_id, expires_at, created_at)
      VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (session_id) DO UPDATE SET token_hash = excluded.token_hash, expires_at = excluded.expires_at`,
      [s.session_id, s.token_hash, s.user_id, s.tenant_id, s.expires_at, s.created_at]);
  }
  for (const a of c.audit) {
    await q.query('INSERT INTO identity_audit (audit_id, tenant_id, actor_id, action, details, at) VALUES ($1,$2,$3,$4,$5::jsonb,$6)',
      [a.audit_id, a.tenant_id, a.actor_id, a.action, a.details === undefined ? null : JSON.stringify(a.details), a.at]);
  }
  await q.query('INSERT INTO identity_meta (id, seq) VALUES (1, $1) ON CONFLICT (id) DO UPDATE SET seq = GREATEST(identity_meta.seq, excluded.seq)', [c.seq]);
}

/** Tracks what was last written so each save sends only the difference. */
export class IdentityDiff {
  private tenants = new Map<string, string>();
  private users = new Map<string, string>();
  private sessions = new Map<string, string>();
  private auditCount = 0;

  /** Mark a snapshot as already stored (after load or import). */
  baseline(s: IdSnapshot): void {
    this.tenants = new Map(s.tenants.map((t) => [t.tenant_id, JSON.stringify(t)]));
    this.users = new Map(s.users.map((u) => [u.user_id, JSON.stringify(u)]));
    this.sessions = new Map(s.sessions.map((x) => [x.session_id, JSON.stringify(x)]));
    this.auditCount = s.audit.length;
  }

  /** Changes between the stored baseline and the current state; the baseline then moves forward. */
  take(s: IdSnapshot): IdChanges {
    const changed = <T>(rows: T[], key: (r: T) => string, seen: Map<string, string>) => rows.filter((r) => seen.get(key(r)) !== JSON.stringify(r));
    const live = new Set(s.sessions.map((x) => x.session_id));
    const c: IdChanges = {
      seq: s.seq,
      tenants: changed(s.tenants, (t) => t.tenant_id, this.tenants),
      users: changed(s.users, (u) => u.user_id, this.users),
      sessions: changed(s.sessions, (x) => x.session_id, this.sessions),
      removedSessions: [...this.sessions.keys()].filter((id) => !live.has(id)),
      audit: s.audit.slice(this.auditCount),
    };
    this.baseline(s);
    return c;
  }

}
