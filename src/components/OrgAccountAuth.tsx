// P0-7: organisation accounts (real tenants) - sign up, log in, TOTP MFA
// step. Separate from visitor sample mode and from Google sign-in: this card
// talks to /api/v1/auth and creates or enters a real tenant.

import React from 'react';
import { Building2, Loader2, KeyRound } from 'lucide-react';
import { tenantSignup, tenantLogin, tenantLoginMfa, tenantResetPassword } from '../lib/auth/tenantAuth';
import type { AuthSession } from '../lib/auth/clientAuth';
import { safeErrorText } from '../lib/friendlyError';

export function OrgAccountAuth(props: { onSignedIn: (s: AuthSession) => void; insurer?: boolean }) {
  const [mode, setMode] = React.useState<'login' | 'signup'>('login');
  const [mfaToken, setMfaToken] = React.useState('');
  const [code, setCode] = React.useState('');
  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [tenantName, setTenantName] = React.useState('');
  const [setupCode, setSetupCode] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const resetToken = React.useMemo(() => { try { return new URLSearchParams(location.search).get('reset') || ''; } catch { return ''; } }, []);
  const [resetDone, setResetDone] = React.useState(false);

  const run = async (fn: () => Promise<AuthSession>) => {
    setBusy(true);
    setError('');
    try { props.onSignedIn(await fn()); }
    catch (e) { setError(safeErrorText(e)); setBusy(false); }
  };

  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (mfaToken) {
      await run(() => tenantLoginMfa(mfaToken, code));
      return;
    }
    if (mode === 'signup') {
      await run(() => tenantSignup(email, password, tenantName, props.insurer ? setupCode : undefined));
      return;
    }
    setBusy(true);
    setError('');
    try {
      const r = await tenantLogin(email, password);
      if (r.kind === 'mfa') { setMfaToken(r.mfaToken); setBusy(false); }
      else props.onSignedIn(r.session);
    } catch (e) {
      setError(safeErrorText(e));
      setBusy(false);
    }
  };

  if (resetToken) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white ns-light-surface p-4 space-y-3">
        <h3 className="text-sm font-bold flex items-center gap-2"><KeyRound size={16} /> Set a new password</h3>
        {resetDone ? (
          <p className="text-sm">Password changed. <a className="font-semibold underline" href="/login">Log in</a></p>
        ) : (
          <form className="space-y-3" onSubmit={async (ev) => {
            ev.preventDefault(); setBusy(true); setError('');
            try { await tenantResetPassword(resetToken, password); setResetDone(true); }
            catch (e) { setError(safeErrorText(e)); }
            setBusy(false);
          }}>
            <label className="block text-sm font-semibold">New password (at least 10 characters)
              <input type="password" required minLength={10} autoComplete="new-password" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                value={password} onChange={(e) => setPassword(e.target.value)} />
            </label>
            <button type="submit" disabled={busy} className="w-full rounded-lg bg-emerald-700 text-white px-4 py-2 text-sm font-bold disabled:opacity-40">Save new password</button>
          </form>
        )}
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-slate-200 bg-white ns-light-surface p-4 space-y-3">
      <h3 className="text-sm font-bold flex items-center gap-2"><Building2 size={16} /> {props.insurer ? 'Sign in to your organisation' : 'Organisation account'}</h3>
      <p className="text-xs text-slate-600">
        {props.insurer
          ? 'Sign in to your organisation. The first person from your company creates it with the setup code from NahaLabs. Only your own team can see your organisation\'s claims.'
          : 'For insurer teams on the pilot: create your organisation or sign in to it. This is separate from visitor sample mode, which needs no account and only shows synthetic data.'}
      </p>

      {!mfaToken && (
        <div className="flex gap-2 text-xs font-semibold" role="tablist">
          <button role="tab" aria-selected={mode === 'login'} onClick={() => setMode('login')}
            className={`px-3 py-1 rounded-full border ${mode === 'login' ? 'bg-emerald-700 text-white border-emerald-700' : 'border-slate-300'}`}>Log in</button>
          <button role="tab" aria-selected={mode === 'signup'} onClick={() => setMode('signup')}
            className={`px-3 py-1 rounded-full border ${mode === 'signup' ? 'bg-emerald-700 text-white border-emerald-700' : 'border-slate-300'}`}>Sign up</button>
        </div>
      )}

      <form onSubmit={(e) => void submit(e)} className="space-y-3">
        {mfaToken ? (
          <label className="block text-sm font-semibold">
            Authenticator code
            <input
              inputMode="numeric" pattern="[0-9]{6}" required autoFocus autoComplete="one-time-code"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tracking-widest"
              value={code} onChange={(e) => setCode(e.target.value)} placeholder="6-digit code"
            />
          </label>
        ) : (
          <>
            {mode === 'signup' && (
              <label className="block text-sm font-semibold">
                Organisation name
                <input required className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  value={tenantName} onChange={(e) => setTenantName(e.target.value)} placeholder="e.g. Northstar Mutual (Demo)" />
              </label>
            )}
            {mode === 'signup' && props.insurer && (
              <label className="block text-sm font-semibold">
                Setup code from NahaLabs
                <input required autoComplete="off" spellCheck={false} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
                  value={setupCode} onChange={(e) => setSetupCode(e.target.value)} />
              </label>
            )}
            <label className="block text-sm font-semibold">
              Work email
              <input type="email" required autoComplete="email" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <label className="block text-sm font-semibold">
              Password{mode === 'signup' ? ' (at least 10 characters)' : ''}
              <input type="password" required minLength={mode === 'signup' ? 10 : undefined}
                autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                value={password} onChange={(e) => setPassword(e.target.value)} />
            </label>
          </>
        )}
        <button type="submit" disabled={busy}
          className="w-full inline-flex items-center justify-center gap-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-white px-4 py-2 text-sm font-bold disabled:opacity-40">
          {busy ? <Loader2 size={14} className="animate-spin" /> : <KeyRound size={14} />}
          {mfaToken ? 'Confirm code' : mode === 'signup' ? 'Create organisation account' : 'Log in to organisation'}
        </button>
      </form>

      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {!mfaToken && mode === 'login' && <p className="text-xs text-slate-600">Forgot your password? Ask your organisation admin for a one-time reset link.</p>}
    </div>
  );
}
