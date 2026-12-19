/**
 * ClaimTrace SaaS sign-in: Google sign-in (Google Identity Services) as the
 * primary login, scrypt password login as the fallback. Both end in the same
 * app bearer token, stored in this browser and sent as an Authorization
 * header to routes that need a signed-in user (today: Connect your tools).
 * Visitors keep full read access without signing in; sign-in is only needed
 * for per-user features.
 */

export interface AuthSession {
  token: string;
  userId: string;
  email: string;
  name: string;
  role: string;
  /** Grants held on top of `role`. Only an organisation's creator has one (view-only routing_viewer), set by the server at sign-up. */
  extraRoles?: string[];
  expiresAt: number; // ms epoch
}

export interface StorageLike {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
}

const SESSION_KEY = 'nahashield-auth-session';

function store(s?: StorageLike): StorageLike | null {
  return s ?? (typeof localStorage !== 'undefined' ? localStorage : null);
}

export function saveAuth(session: AuthSession, s?: StorageLike): void {
  store(s)?.setItem(SESSION_KEY, JSON.stringify(session));
}

export function storedAuth(s?: StorageLike): AuthSession | null {
  const raw = store(s)?.getItem(SESSION_KEY);
  if (!raw) return null;
  try {
    const p = JSON.parse(raw) as AuthSession;
    if (!p.token || !p.userId || !(p.expiresAt > Date.now())) return null;
    return p;
  } catch {
    return null;
  }
}

/** The stored session as written, even when its access token has expired (the session keeper
 *  uses it to renew). Never use this to authorise anything. */
export function storedAuthEvenIfExpired(s?: StorageLike): AuthSession | null {
  const raw = store(s)?.getItem(SESSION_KEY);
  if (!raw) return null;
  try { const p = JSON.parse(raw) as AuthSession; return p.token && p.userId ? p : null; } catch { return null; }
}

/** Who is signed in, for "did the person change?" checks. Stays the same when the access token is
 *  renewed in the background, so screens are not wiped by a silent renewal; changes on sign-out or
 *  when someone else signs in. */
export function sessionIdentity(s?: StorageLike): string {
  const a = storedAuth(s);
  return a ? `u:${a.userId}` : '';
}

export function clearAuth(s?: StorageLike): void {
  store(s)?.removeItem(SESSION_KEY);
}

/** Authorization header for API calls that accept a signed-in user. */
export function authHeader(s?: StorageLike): Record<string, string> {
  const a = storedAuth(s);
  return a ? { authorization: 'Bearer ' + a.token } : {};
}

/** Public Google OAuth client id for this host; empty when not configured. */
export function googleClientId(): string {
  return ((import.meta.env?.VITE_GOOGLE_CLIENT_ID as string) || '').trim();
}

interface AuthResponse {
  access_token?: string;
  expires_in?: number;
  user?: { user_id: string; email: string; role: string; name?: string };
  error?: string;
}

async function postAuth(path: string, body: unknown): Promise<AuthSession> {
  const r = await fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(body),
  });
  const j = (await r.json().catch(() => ({}))) as AuthResponse;
  if (!r.ok || !j.access_token || !j.user) {
    // The status travels with the message so the one sign-in form can tell "not this kind of
    // account" (401/429) from "sign-in is down" and try the organisation sign-in next.
    throw Object.assign(Error(j.error || 'Sign-in is not available on this host.'), { status: r.status });
  }
  return {
    token: j.access_token,
    userId: j.user.user_id,
    email: j.user.email,
    name: j.user.name || j.user.email,
    role: j.user.role,
    expiresAt: Date.now() + (j.expires_in || 8 * 3600) * 1000,
  };
}

export function signInWithPassword(email: string, password: string): Promise<AuthSession> {
  return postAuth('/api/auth/login', { email, password });
}

export function signInWithGoogle(credential: string): Promise<AuthSession> {
  return postAuth('/api/auth/google', { credential });
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: {
          initialize: (cfg: { client_id: string; callback: (resp: { credential?: string }) => void }) => void;
          renderButton: (el: HTMLElement, opts: Record<string, unknown>) => void;
        };
      };
    };
  }
}

let gisLoading: Promise<void> | null = null;

/** Load the Google Identity Services script once. */
export function loadGisScript(doc: Document = document): Promise<void> {
  if (window.google?.accounts?.id) return Promise.resolve();
  if (gisLoading) return gisLoading;
  gisLoading = new Promise<void>((resolve, reject) => {
    const s = doc.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.defer = true;
    s.onload = () => resolve();
    s.onerror = () => { gisLoading = null; reject(Error('Google sign-in could not load. Check your connection.')); };
    doc.head.appendChild(s);
  });
  return gisLoading;
}

/** Render the GIS button into el; calls onCredential with the ID token. */
export async function renderGoogleButton(el: HTMLElement, onCredential: (credential: string) => void): Promise<boolean> {
  const clientId = googleClientId();
  if (!clientId) return false;
  await loadGisScript(el.ownerDocument);
  const id = window.google?.accounts?.id;
  if (!id) return false;
  id.initialize({ client_id: clientId, callback: (resp) => { if (resp.credential) onCredential(resp.credential); } });
  id.renderButton(el, { theme: 'outline', size: 'large', width: 280, text: 'signin_with' });
  return true;
}
