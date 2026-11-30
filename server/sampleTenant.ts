import express from 'express';
import { createHmac, randomBytes } from 'node:crypto';
import * as T from '../src/lib/engine/tenantAccess';
import { SAMPLE, signOff, type Entry } from '../src/lib/engine/valueBoard';

// Sample tenant sessions and a shared per-tenant sign-off ledger. Fictional data only, held in memory.
const secret = randomBytes(32);
const sign = (p: string) => createHmac('sha256', secret).update(p).digest('base64url');
const mint = (u: T.SampleUser) => { const p = Buffer.from(JSON.stringify({ e: u.email, x: Date.now() + 8 * 3600_000 })).toString('base64url'); return `${p}.${sign(p)}`; };
function userOf(tok: string | undefined): T.SampleUser | null {
  if (!tok) return null; const [p, s] = tok.split('.'); if (!p || !s || sign(p) !== s) return null;
  try { const o = JSON.parse(Buffer.from(p, 'base64url').toString()); if (o.x < Date.now()) return null; return T.USERS.find(u => u.email === o.e) ?? null; } catch { return null; }
}
const fails = new Map<string, number>();
const ledgers = new Map<string, Entry[]>();
const ledgerFor = (tenant: string) => { if (!ledgers.has(tenant)) ledgers.set(tenant, tenant === 'A' ? structuredClone(SAMPLE) : []); return ledgers.get(tenant)!; };
const audit: { at: string; who: string; action: string; result: string; tenant: string }[] = [];
const log = (u: T.SampleUser | null, who: string, action: string, result: string) => { audit.unshift({ at: new Date().toISOString(), who, action, result, tenant: u?.tenant ?? '-' }); audit.length = Math.min(audit.length, 200); };

export function sampleTenantRoutes() {
  const r = express.Router();
  r.use((_q, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });
  r.post('/login', async (q, res) => {
    const email = String(q.body?.email || '').trim().toLowerCase(); const f = fails.get(email) ?? 0;
    const a = T.login(email, String(q.body?.password || ''), f);
    if (!a.ok || !a.user) { if (f < 3) fails.set(email, f + 1); log(null, email, 'sign-in', 'failed'); return res.status(401).json({ error: a.reason }); }
    if (!(await T.verifyTotp(String(q.body?.code || '').trim(), Date.now()))) { if (f < 3) fails.set(email, f + 1); log(a.user, email, 'MFA code', 'failed'); return res.status(401).json({ error: 'Wrong or expired code' }); }
    fails.delete(email); log(a.user, email, 'signed in with MFA', 'ok');
    res.json({ token: mint(a.user), user: a.user });
  });
  r.get('/ledger', (q, res) => {
    const u = userOf(String(q.headers.authorization || '').replace(/^Bearer /, ''));
    if (!u) return res.status(401).json({ error: 'Sign in first' });
    res.json({ tenant: u.tenant, entries: ledgerFor(u.tenant) });
  });
  r.post('/ledger/sign', (q, res) => {
    const u = userOf(String(q.headers.authorization || '').replace(/^Bearer /, ''));
    if (!u) return res.status(401).json({ error: 'Sign in first' });
    const kind = q.body?.kind === 'bank' ? 'bank' : 'finance'; const id = String(q.body?.id || '');
    if (!T.can(u, 'approve_savings')) { log(u, u.email, `${kind} sign-off ${id}`, 'denied'); return res.status(403).json({ error: 'Your role cannot approve savings' }); }
    const cur = ledgerFor(u.tenant); const next = signOff(cur, id, kind, u.email); ledgers.set(u.tenant, next);
    log(u, u.email, `${kind} sign-off ${id}`, 'allowed'); res.json({ tenant: u.tenant, entries: next });
  });
  r.post('/ledger/reset', (q, res) => {
    const u = userOf(String(q.headers.authorization || '').replace(/^Bearer /, ''));
    if (!u || !T.can(u, 'approve_savings')) return res.status(403).json({ error: 'Your role cannot reset the sample ledger' });
    ledgers.set(u.tenant, u.tenant === 'A' ? structuredClone(SAMPLE) : []); log(u, u.email, 'reset sample ledger', 'allowed'); res.json({ tenant: u.tenant, entries: ledgerFor(u.tenant) });
  });
  r.get('/audit', (q, res) => {
    const u = userOf(String(q.headers.authorization || '').replace(/^Bearer /, ''));
    if (!u || !T.can(u, 'view_audit')) return res.status(403).json({ error: 'Denied' });
    res.json({ audit: audit.filter(a => a.tenant === u.tenant).slice(0, 50) });
  });
  return r;
}
