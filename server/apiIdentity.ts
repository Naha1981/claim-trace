import type express from 'express';
import { authUserOf, requireAuth, type AuthContext } from './auth';
import { DEMO_ROLE_MAP, type SpecRole } from './rbacMatrix';

/** Bridge cookie-based demo workspaces and bearer APIs without trusting tenant headers. */
export function apiIdentity(
  workspace: () => string,
  reviewer: (req: express.Request) => { id: string; role: string } | null,
  env: NodeJS.ProcessEnv = process.env,
): express.RequestHandler {
  return (req, res, next) => {
    if (authUserOf(req)) return next();
    // A supplied token is always verified, even when public demo login is off.
    if (req.headers.authorization) return requireAuth(env)(req, res, next);
    const id = workspace();
    if (id === 'original') {
      const p = reviewer(req);
      if (!p && req.path.startsWith('/v1/')) return res.status(401).json({ error: 'Named reviewer sign-in required.' });
      if (p) {
        const role = DEMO_ROLE_MAP[p.role] ?? p.role as SpecRole;
        (req as express.Request & { authUser?: AuthContext }).authUser = {
          user: { user_id: p.id, role, email: '', tenant_id: 'reviewer_original_synthetic' }, via: 'token',
        };
      }
    }
    (req as express.Request & { sampleTenant?: string }).sampleTenant = id;
    next();
  };
}
