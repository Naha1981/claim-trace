// Keeps an organisation sign-in alive without asking the person to sign in again every hour.
// Access tokens last 60 minutes; the server also issues a one-use refresh token (30 days) that
// /api/v1/auth/refresh swaps for a new pair. Before this, nothing called it, so people were sent
// to the sign-in page after an hour, even in the middle of a meeting.
//
// Rules:
//  - renew 5 minutes before expiry while the tab is open, and on return to the tab or at start
//    when the access token has already expired but the refresh token is still valid;
//  - one renewal at a time (refresh tokens are one-use, so two at once would sign the person out);
//  - a renewal is only kept if it is for the same person; otherwise nothing is kept and the
//    stale refresh token is removed (it never switches someone into another account);
//  - sample accounts have no refresh token, so nothing happens for them.
import { saveAuth, storedAuthEvenIfExpired, type AuthSession, type StorageLike } from './clientAuth';
import { clearRefreshToken, saveRefreshToken, storedRefreshToken } from './tenantAuth';

export const RENEW_AHEAD_MS = 5 * 60_000;
export const CHECK_EVERY_MS = 30_000;

type Deps = { fetch?: typeof fetch; storage?: StorageLike; now?: () => number };

export function needsRenewal(session: AuthSession | null, hasRefreshToken: boolean, now: number): boolean {
  return Boolean(session && hasRefreshToken && session.expiresAt - now <= RENEW_AHEAD_MS);
}

let inflight: Promise<AuthSession | null> | null = null;

/** Renews the session if it is due. Resolves with the new session, or null when nothing was renewed. */
export function renewIfDue(deps: Deps = {}): Promise<AuthSession | null> {
  if (inflight) return inflight;
  const now = deps.now ?? Date.now;
  const session = storedAuthEvenIfExpired(deps.storage);
  const rt = storedRefreshToken(deps.storage);
  if (!needsRenewal(session, Boolean(rt), now())) return Promise.resolve(null);
  const f = deps.fetch ?? fetch;
  inflight = (async () => {
    try {
      const r = await f('/api/v1/auth/refresh', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ refresh_token: rt }) });
      if (r.status === 401) { clearRefreshToken(deps.storage); return null; } // expired or used: the person signs in again
      if (!r.ok) return null; // server busy or offline: try again on the next check
      const b = await r.json() as { access_token?: string; refresh_token?: string; expires_in?: number; user?: { user_id: string; email: string; role: string; extra_roles?: unknown } };
      if (!b.access_token || !b.refresh_token || !b.user) return null;
      // Another tab may have signed someone else in while this was in flight: keep nothing then.
      const current = storedAuthEvenIfExpired(deps.storage);
      if (!current || current.userId !== b.user.user_id || b.user.user_id !== session!.userId) { clearRefreshToken(deps.storage); return null; }
      saveRefreshToken(b.refresh_token, deps.storage);
      // Extra roles come from the server on every renewal (only an organisation's creator has one), so a
      // renewed session keeps exactly what the server granted: never dropped, never carried over by itself.
      const extra = Array.isArray(b.user.extra_roles) ? b.user.extra_roles.filter((x): x is string => typeof x === 'string') : [];
      const next: AuthSession = { token: b.access_token, userId: b.user.user_id, email: b.user.email, name: current.name || b.user.email, role: b.user.role, ...(extra.length ? { extraRoles: extra } : {}), expiresAt: now() + (b.expires_in ?? 3600) * 1000 };
      saveAuth(next, deps.storage);
      return next;
    } catch {
      return null; // offline: try again later
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

/** At start-up: renew an expired or nearly expired session first, waiting at most waitMs. */
export async function resumeSession(waitMs = 4000, deps: Deps = {}): Promise<void> {
  await Promise.race([renewIfDue(deps), new Promise((r) => setTimeout(r, waitMs))]);
}

/** While the tab is open: check every 30 s, and when the person comes back to the tab. */
export function startSessionKeeper(deps: Deps = {}): () => void {
  if (typeof window === 'undefined') return () => {};
  const check = () => { void renewIfDue(deps); };
  const timer = setInterval(check, CHECK_EVERY_MS);
  const onVisible = () => { if (!document.hidden) check(); };
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('focus', check);
  window.addEventListener('online', check);
  return () => { clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); window.removeEventListener('focus', check); window.removeEventListener('online', check); };
}
