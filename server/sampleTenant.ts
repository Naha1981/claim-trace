import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import * as T from '../src/lib/engine/tenantAccess';
import { SAMPLE, signOff, totals, fee, billable, type Entry } from '../src/lib/engine/valueBoard';
import { lazyJsPdf } from './lazyModules';
import { authSecret, verifyToken } from './auth';

// Sample tenant sessions and a shared per-tenant sign-off ledger. Fictional data only, held in memory.
const secret = randomBytes(32);
const sign = (p: string) => createHmac('sha256', secret).update(p).digest('base64url');
const mint = (u: T.SampleUser) => { const p = Buffer.from(JSON.stringify({ e: u.email, x: Date.now() + 8 * 3600_000 })).toString('base64url'); return `${p}.${sign(p)}`; };
export function userOf(tok: string | undefined): T.SampleUser | null {
  if (!tok) return null; const [p, s] = tok.split('.'); if (!p || !s || sign(p) !== s) return null;
  try { const o = JSON.parse(Buffer.from(p, 'base64url').toString()); if (o.x < Date.now()) return null; return T.USERS.find(u => u.email === o.e) ?? null; } catch { return null; }
}
// The main role login may also use this desk. Finance and the claims manager sign off; audit-type
// roles read only. Other roles have no desk. The sample role book shares sample tenant A's ledger;
// a real organisation gets its own empty ledger.
const ACCOUNT_DESK_ROLE: Record<string, T.Role> = {
  finance: 'finance', claims_manager: 'manager',
  // Read-only desk access follows the main permission table (view_savings_ledger),
  // so Legal has no desk.
  head_of_recoveries: 'auditor', compliance: 'auditor', executive: 'auditor', insurer_admin: 'admin',
};
export const SAMPLE_ROLE_TENANT = 'ten_sample_roles';
function deskUserOf(q: express.Request): T.SampleUser | null {
  const tok = String(q.headers.authorization || '').replace(/^Bearer /, '');
  const sample = userOf(tok);
  if (sample) return sample;
  const acct = tok ? verifyToken(tok, authSecret()) : null;
  const role = acct ? ACCOUNT_DESK_ROLE[String(acct.role)] : undefined;
  if (!acct || !role) return null;
  // Tenant is a ledger key here; real organisations never share sample tenant A or B.
  const tenant = (acct.tenant_id === SAMPLE_ROLE_TENANT ? 'A' : `org:${acct.tenant_id}`) as T.SampleUser['tenant'];
  return { email: acct.email, name: acct.email, tenant, role };
}
const fails = new Map<string, number>();
const ledgers = new Map<string, Entry[]>();
const ledgerFor = (tenant: string) => { if (!ledgers.has(tenant)) ledgers.set(tenant, tenant === 'A' ? structuredClone(SAMPLE) : []); return ledgers.get(tenant)!; };
const recoveries = new Map<string, unknown>();
const recDefault = () => ({ id: 'R1', claim: 'CLM-2026-00412', owed: 30000, paid: 0, state: 'open', log: [] as string[] });
const audit: { at: string; who: string; action: string; result: string; tenant: string }[] = [];
const log = (u: T.SampleUser | null, who: string, action: string, result: string) => { audit.unshift({ at: new Date().toISOString(), who, action, result, tenant: u?.tenant ?? '-' }); audit.length = Math.min(audit.length, 200); };

// Signed in but with a role that has no desk: say so plainly (403), not "sign in".
function deskRefused(q: express.Request, res: express.Response) {
  const tok = String(q.headers.authorization || '').replace(/^Bearer /, '');
  if (tok && verifyToken(tok, authSecret())) return res.status(403).json({ error: 'Your role cannot open the savings ledger. Finance, the claims manager and audit roles can.' });
  return res.status(401).json({ error: 'Sign in first. Finance, claims manager and audit roles can open this desk.' });
}
export function sampleTenantRoutes() {
  const r = express.Router();
  r.use((_q, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });
  // Per-connection request limits: generous for people, a wall for scripts.
  r.use(rateLimit({ windowMs: 60_000, limit: 600, standardHeaders: 'draft-8', legacyHeaders: false, message: { error: 'Too many requests. Wait a minute and try again.' } }));
  const loginLimit = rateLimit({ windowMs: 60_000, limit: 60, standardHeaders: 'draft-8', legacyHeaders: false, message: { error: 'Too many sign-in attempts. Wait a minute and try again.' } });
  r.post('/login', loginLimit, async (q, res) => {
    const email = String(q.body?.email || '').trim().toLowerCase(); const f = fails.get(email) ?? 0;
    const a = T.login(email, String(q.body?.password || ''), f);
    if (!a.ok || !a.user) { if (f < 3) fails.set(email, f + 1); log(null, email, 'sign-in', 'failed'); return res.status(401).json({ error: a.reason }); }
    if (!(await T.verifyTotp(String(q.body?.code || '').trim(), Date.now()))) { if (f < 3) fails.set(email, f + 1); log(a.user, email, 'MFA code', 'failed'); return res.status(401).json({ error: 'Wrong or expired code' }); }
    fails.delete(email); log(a.user, email, 'signed in with MFA', 'ok');
    res.json({ token: mint(a.user), user: a.user });
  });
  r.get('/ledger', (q, res) => {
    const u = deskUserOf(q);
    if (!u) return deskRefused(q, res);
    res.json({ tenant: u.tenant, entries: ledgerFor(u.tenant) });
  });
  r.post('/ledger/sign', (q, res) => {
    const u = deskUserOf(q);
    if (!u) return deskRefused(q, res);
    const kind = q.body?.kind === 'bank' ? 'bank' : 'finance'; const id = String(q.body?.id || '');
    if (!T.can(u, 'approve_savings')) { log(u, u.email, `${kind} sign-off ${id}`, 'denied'); return res.status(403).json({ error: 'Your role cannot approve savings' }); }
    const cur = ledgerFor(u.tenant); const next = signOff(cur, id, kind, u.email); ledgers.set(u.tenant, next);
    log(u, u.email, `${kind} sign-off ${id}`, 'allowed'); res.json({ tenant: u.tenant, entries: next });
  });
  r.get('/recovery', (q, res) => {
    const u = deskUserOf(q);
    if (!u) return deskRefused(q, res);
    res.json({ rec: recoveries.get(u.tenant) ?? recDefault() });
  });
  r.put('/recovery', (q, res) => {
    const u = deskUserOf(q);
    if (!u) return deskRefused(q, res);
    if (!T.can(u, 'approve_savings')) { log(u, u.email, 'save recovery desk', 'denied'); return res.status(403).json({ error: 'Your role cannot change the recovery desk' }); }
    const b = q.body?.rec; const states = ['open', 'part_paid', 'recovered', 'closed', 'written_off'];
    if (!b || typeof b.claim !== 'string' || !(b.owed > 0) || !(b.paid >= 0) || b.paid > b.owed || !states.includes(b.state) || !Array.isArray(b.log)) return res.status(400).json({ error: 'Bad recovery record' });
    const rec = { id: String(b.id).slice(0, 20), claim: b.claim.slice(0, 40), owed: Number(b.owed), paid: Number(b.paid), state: b.state, log: b.log.slice(-50).map((x: unknown) => String(x).slice(0, 200)) };
    recoveries.set(u.tenant, rec); log(u, u.email, `recovery desk saved (${rec.state})`, 'allowed'); res.json({ rec });
  });
  r.post('/ledger/recovery', (q, res) => {
    const u = deskUserOf(q);
    if (!u) return deskRefused(q, res);
    if (!T.can(u, 'approve_savings')) { log(u, u.email, 'post recovery', 'denied'); return res.status(403).json({ error: 'Your role cannot post a recovery' }); }
    const claim = String(q.body?.claim || '').slice(0, 40); const amount = Number(q.body?.amount); const ref = String(q.body?.bankRef || '').trim().slice(0, 40);
    if (!claim || !(amount > 0) || !ref) return res.status(400).json({ error: 'Claim, amount and bank reference are needed' });
    const id = `R-${claim}`; const evidence = `Recovery desk closed, bank ref ${ref}`;
    const entry: Entry = { id, claim, kind: 'recovered', cls: 'B', amount, evidence, sha: createHash('sha256').update(`${claim}|${amount}|${ref}`).digest('hex').slice(0, 16), humanApproved: true, financeSigned: false, signers: [], bankMatched: true, basis: 'recovery' };
    const next = [...ledgerFor(u.tenant).filter(e => e.id !== id), entry]; ledgers.set(u.tenant, next);
    log(u, u.email, `recovery posted ${claim}`, 'allowed'); res.json({ tenant: u.tenant, entries: next });
  });
  r.post('/ledger/reset', (q, res) => {
    const u = deskUserOf(q);
    if (!u || !T.can(u, 'approve_savings')) return res.status(403).json({ error: 'Your role cannot reset the sample ledger' });
    recoveries.delete(u.tenant); ledgers.set(u.tenant, u.tenant === 'A' ? structuredClone(SAMPLE) : []); log(u, u.email, 'reset sample ledger', 'allowed'); res.json({ tenant: u.tenant, entries: ledgerFor(u.tenant) });
  });
  r.post('/session/expire-demo', (q, res) => {
    const u = deskUserOf(q);
    if (!u) return deskRefused(q, res);
    const p = Buffer.from(JSON.stringify({ e: u.email, x: Date.now() - 1000 })).toString('base64url'); log(u, u.email, 'session expiry demo', 'ok');
    res.json({ token: `${p}.${sign(p)}` });
  });
  const boardLines = (u: T.SampleUser) => {
    const es = ledgerFor(u.tenant); const t = totals(es); const z = (n: number) => `R ${Math.round(n).toLocaleString('en-ZA')}`;
    const L: { t: string; s: number }[] = [];
    const add = (t: string, s = 10) => L.push({ t, s });
    add('ClaimTrace board report and Finance statement (SAMPLE DATA)', 14);
    add(`Tenant ${u.tenant}. Generated by the server ${new Date().toISOString()} for ${u.email}.`);
    add('Fictional sample data only. Figures are leads until a person decides.');
    add('Value by type (kept separate)', 12);
    for (const [k, v] of [['Protected', t.protected], ['Saved', t.saved], ['Found', t.found], ['Recovered (bank-matched only)', t.recovered], ['Recovered, not yet bank-matched', t.recoveredUnreconciled], ['Flagged (never counted as savings)', t.flagged], ['Cleared', t.cleared]] as [string, number][]) add(`${k}: ${z(v)}`);
    add('Finance statement', 12);
    for (const e of es) add(`${e.id} ${e.claim} ${e.kind} class ${e.cls} ${z(e.amount)} ${billable(e) ? `billable, fee ${z(fee(e))}` : 'not billable yet'} sha ${e.sha}`, 8);
    add(`Finance-approved value: ${z(t.financeApproved)}. Fees on approved items: ${z(t.fees)}.`, 11);
    add('Question for Finance: did the client get what it is paying for? Only items with evidence, human approval and Finance sign-off are billable.', 8);
    return L;
  };
  r.get('/board.txt', (q, res) => {
    const u = deskUserOf(q);
    if (!u) return deskRefused(q, res);
    res.json({ lines: boardLines(u).map(l => l.t) });
  });
  r.get('/board.pdf', (q, res) => {
    const u = deskUserOf(q);
    if (!u) return deskRefused(q, res);
    const d = new (lazyJsPdf())(); let y = 18;
    for (const l of boardLines(u)) { d.setFontSize(l.s); d.text(d.splitTextToSize(l.t, 180), 14, y); y += (l.s + 2) * Math.max(1, d.splitTextToSize(l.t, 180).length); if (l.s >= 12) y += 3; }
    const buf = Buffer.from(d.output('arraybuffer')); log(u, u.email, 'board PDF generated', 'ok');
    res.setHeader('Content-Type', 'application/pdf'); res.setHeader('Content-Disposition', 'attachment; filename="claimtrace-board-report.pdf"'); res.send(buf);
  });
  r.get('/audit', (q, res) => {
    const u = deskUserOf(q);
    if (!u || !T.can(u, 'view_audit')) return res.status(403).json({ error: 'Denied' });
    res.json({ audit: audit.filter(a => a.tenant === u.tenant).slice(0, 50) });
  });
  return r;
}
