// Sign-in screen: Google sign-in primary, email + password fallback. Both
// end in the same app session. Visitors can keep using ClaimTrace without
// signing in; sign-in is needed for per-user features like Connect your
// tools. When this host has no Google client id configured, the Google
// option is hidden (no dead button, no warning banner).
import { openSample } from '../lib/sampleAccess';
import { SAMPLE_PASSWORD } from '../lib/engine/tenantAccess';

import React from 'react';
import { ShieldCheck, Loader2 } from 'lucide-react';
import {
  signInWithGoogle,
  signInWithPassword,
  renderGoogleButton,
  googleClientId,
  type AuthSession,
} from '../lib/auth/clientAuth';
import { OrgAccountAuth } from './OrgAccountAuth';
import { signInAnyAccount } from '../lib/auth/signInAny';
import { tenantLogin, tenantLoginMfa } from '../lib/auth/tenantAuth';
import { safeErrorText } from '../lib/friendlyError';
import { useDataMode } from '../lib/uiSettings';

export function LoginView(props: { onSignedIn: (s: AuthSession) => void; onContinueAsVisitor: () => void }) {
  // Insurer service: accounts live in each insurer's organisation (/api/v1/auth). The older named-user
  // form, sample roles and visitor entry do not apply there, so only the organisation sign-in shows.
  const insurer = useDataMode() === 'insurer';
  const googleRef = React.useRef<HTMLDivElement>(null);
  const [googleReady, setGoogleReady] = React.useState(false);
  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  // Set when an organisation account typed into this form asks for its authenticator code.
  const [mfaToken, setMfaToken] = React.useState('');
  const [code, setCode] = React.useState('');
  const [sample, setSample] = React.useState<{ password: string | null; roles: Array<{ email: string; role: string; label: string }> }>({ password: null, roles: [] });
  React.useEffect(() => {
    let live = true;
    if (insurer) return () => { live = false; };
    // The endpoint returns which fictional accounts exist, never a password (Step 1). The
    // published sample password is the client-side constant, same as the seeded sign-in.
    fetch('/api/auth/sample-roles').then((r) => (r.ok ? r.json() : null)).then((j) => { if (live && j && Array.isArray(j.roles)) setSample({ password: SAMPLE_PASSWORD, roles: j.roles }); }).catch(() => { /* optional list */ });
    return () => { live = false; };
  }, [insurer]);

  React.useEffect(() => {
    let cancelled = false;
    if (googleRef.current && googleClientId()) {
      renderGoogleButton(googleRef.current, (credential) => {
        setBusy(true);
        setError('');
        signInWithGoogle(credential)
          .then((s) => { if (!cancelled) props.onSignedIn(s); })
          .catch((e) => { if (!cancelled) { setError(safeErrorText(e)); setBusy(false); } });
      }).then((ok) => { if (!cancelled) setGoogleReady(ok); })
        .catch((e) => { if (!cancelled) setError(safeErrorText(e)); });
    }
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submitPassword = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (mfaToken) { props.onSignedIn(await tenantLoginMfa(mfaToken, code)); return; }
      // One form for every account: an organisation account is recognised here too (signInAny.ts).
      const r = await signInAnyAccount(email, password, { named: signInWithPassword, organisation: tenantLogin });
      if (r.kind === 'mfa') { setMfaToken(r.mfaToken); setBusy(false); return; }
      props.onSignedIn(r.session);
    } catch (e) {
      setError(safeErrorText(e));
      setBusy(false);
    }
  };

  const hasGoogle = Boolean(googleClientId());
  return (
    <div className="ct-login">
      <div className="ct-login-brand">
        <img src="/brand/claimtrace-icon.svg" alt="" width={88} height={88} />
        <h2>Sign in to ClaimTrace</h2>
        <p>Revenue protection and recovery</p>
      </div>

      {!insurer && <div className="ct-login-card">
        <form onSubmit={(e) => void submitPassword(e)} className="ct-login-form">
          {mfaToken ? (
            <label>
              <span>Authenticator code</span>
              <input inputMode="numeric" pattern="[0-9]{6}" required autoFocus autoComplete="one-time-code" placeholder="6-digit code" value={code} onChange={(e) => setCode(e.target.value)} />
            </label>
          ) : <>
          <label>
            <span>Email</span>
            <input type="email" required autoComplete="email" placeholder="you@company.co.za" value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <label>
            <span>Password</span>
            <input type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>
          </>}
          <button type="submit" disabled={busy} className="ct-login-primary">
            {busy && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
            {mfaToken ? 'Confirm code' : 'Sign in with email'}
          </button>
        </form>
        {error && <p role="alert" className="ct-login-error">{error}</p>}
        {hasGoogle && (
          <>
            <div className="ct-login-or" aria-hidden="true">or</div>
            <div ref={googleRef} className="ct-login-google" aria-label="Google sign-in" />
            {googleReady && <p className="sr-only">Google sign-in ready</p>}
          </>
        )}
      </div>}

      {!insurer && sample.roles.length > 0 && sample.password && (
        <details className="ct-login-card ct-login-roles" data-testid="sample-roles">
          <summary>Sign in as a sample role ({sample.roles.length})</summary>
          <p>Fictional accounts on sample data. Tap a role, then press Sign in. Password: <code>{sample.password}</code></p>
          <ul>
            {sample.roles.map((r) => (
              <li key={r.email}>
                <button type="button" onClick={() => { setEmail(r.email); setPassword(sample.password ?? ''); setError(''); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>
                  <strong>{r.label}</strong><span>{r.email}</span>
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}

      <OrgAccountAuth onSignedIn={props.onSignedIn} insurer={insurer} />

      {!insurer && <><p className="ct-login-note">
        <ShieldCheck size={16} aria-hidden="true" />
        Sample workspace. No real accounts. {hasGoogle ? 'ClaimTrace never sees your Google password.' : 'Ask your admin for a sign-in.'}
      </p>
      <button type="button" className="ct-login-visitor" onClick={() => { openSample(); props.onContinueAsVisitor(); }}>
        Continue as visitor
      </button></>}
    </div>
  );
}
