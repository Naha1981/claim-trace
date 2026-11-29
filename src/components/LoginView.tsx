// Sign-in screen: Google sign-in primary, email + password fallback. Both
// end in the same app session. Visitors can keep using ClaimTrace without
// signing in; sign-in is needed for per-user features like Connect your
// tools. When this host has no Google client id configured, the Google
// button is replaced by an honest note.

import React from 'react';
import { LogIn, ShieldCheck, Loader2 } from 'lucide-react';
import {
  signInWithGoogle,
  signInWithPassword,
  renderGoogleButton,
  googleClientId,
  type AuthSession,
} from '../lib/auth/clientAuth';
import { OrgAccountAuth } from './OrgAccountAuth';

export function LoginView(props: { onSignedIn: (s: AuthSession) => void; onContinueAsVisitor: () => void }) {
  const googleRef = React.useRef<HTMLDivElement>(null);
  const [googleReady, setGoogleReady] = React.useState(false);
  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');

  React.useEffect(() => {
    let cancelled = false;
    if (googleRef.current && googleClientId()) {
      renderGoogleButton(googleRef.current, (credential) => {
        setBusy(true);
        setError('');
        signInWithGoogle(credential)
          .then((s) => { if (!cancelled) props.onSignedIn(s); })
          .catch((e) => { if (!cancelled) { setError(e instanceof Error ? e.message : String(e)); setBusy(false); } });
      }).then((ok) => { if (!cancelled) setGoogleReady(ok); })
        .catch((e) => { if (!cancelled) setError(e instanceof Error ? e.message : String(e)); });
    }
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submitPassword = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setBusy(true);
    setError('');
    try {
      props.onSignedIn(await signInWithPassword(email, password));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };

  return (
    <div className="max-w-md mx-auto space-y-4 p-4">
      <div className="rounded-2xl border border-slate-200 bg-white ns-light-surface p-4">
        <h2 className="text-xl font-bold flex items-center gap-2"><LogIn size={20} /> Sign in</h2>
        <p className="text-sm text-slate-600 mt-1">
          Sign in to connect your own tools and keep your work under your name.
        </p>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white ns-light-surface p-4 space-y-3">
        {googleClientId() ? (
          <div ref={googleRef} className="min-h-[44px]" aria-label="Google sign-in" />
        ) : (
          <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded p-2">
            Google sign-in is not configured on this host yet. Use email and password below where available.
          </p>
        )}
        {googleReady && <p className="sr-only">Google sign-in ready</p>}

        <div className="flex items-center gap-2 text-xs text-slate-400" aria-hidden="true">
          <span className="h-px flex-1 bg-slate-200" />or<span className="h-px flex-1 bg-slate-200" />
        </div>

        <form onSubmit={(e) => void submitPassword(e)} className="space-y-3">
          <label className="block text-sm font-semibold">
            Email
            <input
              type="email"
              required
              autoComplete="email"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          <label className="block text-sm font-semibold">
            Password
            <input
              type="password"
              required
              autoComplete="current-password"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          <button
            type="submit"
            disabled={busy}
            className="w-full inline-flex items-center justify-center gap-1 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white px-4 py-2 text-sm font-bold disabled:opacity-40"
          >
            {busy && <Loader2 size={14} className="animate-spin" />}
            Sign in with email
          </button>
        </form>

        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      </div>

      <OrgAccountAuth onSignedIn={props.onSignedIn} />

      <p className="text-sm text-slate-600 flex items-start gap-1 px-1">
        <ShieldCheck size={16} className="mt-0.5 shrink-0 text-emerald-700" />
        ClaimTrace never sees your Google password. Google confirms your sign-in directly.
      </p>

      <button className="text-sm font-semibold text-emerald-700 underline px-1" onClick={props.onContinueAsVisitor}>
        Continue as visitor
      </button>
    </div>
  );
}
