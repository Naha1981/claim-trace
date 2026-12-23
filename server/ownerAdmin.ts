import express from 'express';
import { identityOverview, identityUserFromBearer } from './identity';

/**
 * Platform owner page data. Visible only to the account whose email matches
 * CLAIMTRACE_OWNER_EMAIL. Returns organisations, users, dates and a count of
 * claims loaded per organisation. Never returns claim contents (POPIA).
 */
export function ownerAdminRoutes(claimsLoaded: (tenantId: string) => Promise<number>, env: NodeJS.ProcessEnv = process.env) {
  const r = express.Router();
  // Lets Settings and the owner page ask "am I the owner?" without a refused request in every browser console.
  r.get('/me', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const owner = String(env.CLAIMTRACE_OWNER_EMAIL || '').trim().toLowerCase();
    const user = identityUserFromBearer(req.headers.authorization);
    if (!user) return res.status(401).json({ error: 'Sign in first.' });
    res.json({ owner: Boolean(owner) && user.email.toLowerCase() === owner });
  });
  r.use((req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    const owner = String(env.CLAIMTRACE_OWNER_EMAIL || '').trim().toLowerCase();
    const user = identityUserFromBearer(req.headers.authorization);
    if (!user) return res.status(401).json({ error: 'Sign in first.' });
    if (!owner || user.email.toLowerCase() !== owner) return res.status(403).json({ error: 'Only the platform owner can open this page.' });
    next();
  });
  r.get('/overview', async (_req, res) => {
    const orgs = identityOverview();
    const out = [];
    try {
      for (const o of orgs) out.push({ ...o, claims_loaded: await claimsLoaded(o.tenant_id) });
    } catch {
      return res.status(503).json({ error: 'Claim counts are temporarily unavailable. Try again shortly.' });
    }
    res.json({
      generated_at: new Date().toISOString(),
      totals: { organisations: out.length, users: out.reduce((n, o) => n + o.users.length, 0), claims_loaded: out.reduce((n, o) => n + o.claims_loaded, 0) },
      organisations: out,
      note: 'Counts only. Insurer claim contents are not shown here.',
    });
  });
  return r;
}
