import { protectedDeployment } from './deploymentConfig';
// Google sign-in (free, Google Identity Services): the browser sends the ID
// token that Google's button issued; the server verifies it with Google and
// mints the app's own HMAC bearer token, so every downstream route sees one
// token shape. The scrypt password auth in auth.ts stays as the fallback.
// GOOGLE_CLIENT_ID (a public, non-secret identifier) lives in server env for
// the audience check; no Google secret is needed for the GIS button flow.

import express from 'express';
import { createHash } from 'node:crypto';
import { signToken, verifyToken, authSecret, loadSeedUsers, type AuthUser } from './auth';
import type { SpecRole } from './rbacMatrix';

const TOKENINFO = 'https://oauth2.googleapis.com/tokeninfo?id_token=';

// Self-serve Google sign-ups land on a conservative internal role; an
// insurer admin promotes people at onboarding. Env can override the default.
const DEFAULT_ROLE: SpecRole = 'agent';

export interface GoogleIdentity {
  sub: string;
  email: string;
  name: string;
}

type FetchLike = (url: string, init?: unknown) => Promise<{ ok: boolean; json: () => Promise<any> }>;

/** Verify a GIS ID token with Google. Returns the identity, or null. */
export async function verifyGoogleIdToken(
  idToken: string,
  clientId: string,
  fetchImpl: FetchLike = fetch as unknown as FetchLike,
): Promise<GoogleIdentity | null> {
  if (!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(idToken)) return null;
  const r = await fetchImpl(TOKENINFO + encodeURIComponent(idToken), { headers: { accept: 'application/json' } });
  if (!r.ok) return null;
  const j = await r.json();
  if (j.aud !== clientId) return null;
  if (j.iss !== 'accounts.google.com' && j.iss !== 'https://accounts.google.com') return null;
  if (j.email_verified !== 'true' && j.email_verified !== true) return null;
  if (!j.sub || !j.email) return null;
  if (!(Number(j.exp) * 1000 > Date.now())) return null;
  return { sub: String(j.sub), email: String(j.email).toLowerCase().trim(), name: String(j.name || j.email) };
}

/** Map a verified Google identity to an app user. */
export function googleUser(identity: GoogleIdentity, env: NodeJS.ProcessEnv = process.env): AuthUser {
  // A verified email is not insurer membership. Each unprovisioned identity
  // receives its own stable namespace, including public email domains.
  const identityHash = createHash('sha256').update(identity.sub).digest('hex').slice(0, 32);
  return {
    user_id: 'g_' + identity.sub.replace(/[^A-Za-z0-9]/g, ''),
    email: identity.email,
    role: (env.NAHASHIELD_GOOGLE_ROLE as SpecRole) || DEFAULT_ROLE,
    tenant_id: 'ten_google_' + identityHash,
  };
}

export function googleAuthRoutes(
  env: NodeJS.ProcessEnv = process.env,
  fetchImpl?: FetchLike,
): express.Router {
  const r = express.Router();
  r.post('/google', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const clientId = env.GOOGLE_CLIENT_ID;
    if (!clientId) return res.status(400).json({ error: 'GOOGLE_AUTH_NOT_CONFIGURED' });
    const credential = String(req.body?.credential ?? '');
    if (!credential) return res.status(400).json({ error: 'GOOGLE_CREDENTIAL_REQUIRED' });
    try {
      const identity = await verifyGoogleIdToken(credential, clientId, fetchImpl);
      if (!identity) return res.status(401).json({ error: 'Google sign-in failed. Please try again.' });
      const provisioned = protectedDeployment(env) ? loadSeedUsers(env).find(user => user.email.toLowerCase().trim() === identity.email) : undefined;
      if (protectedDeployment(env) && !provisioned) return res.status(403).json({ error: 'This verified identity has not been provisioned for this deployment.' });
      const user: AuthUser = provisioned ? { user_id: provisioned.user_id, email: provisioned.email, role: provisioned.role, tenant_id: provisioned.tenant_id } : googleUser(identity, env);
      res.json({
        access_token: signToken(user, authSecret(env)),
        token_type: 'Bearer',
        expires_in: 8 * 3600,
        user: { ...user, name: identity.name },
      });
    } catch {
      res.status(502).json({ error: 'Google verification is unavailable. Please try again.' });
    }
  });
  return r;
}

/**
 * Resolve a bearer-token principal for routes that also accept the reviewer
 * cookie session (e.g. /api/tools). Returns null when no valid token.
 */
export function bearerPrincipal(req: express.Request, env: NodeJS.ProcessEnv = process.env): { id: string; role: string } | null {
  const header = String(req.headers.authorization ?? '');
  if (!header.startsWith('Bearer ')) return null;
  const user = verifyToken(header.slice(7), authSecret(env));
  return user ? { id: user.user_id, role: user.role } : null;
}
