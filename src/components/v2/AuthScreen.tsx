import React from 'react';
import { PREVIEW_CTA } from '../../lib/demoPreviewWords';
import { openSample } from '../../lib/sampleAccess';
import { CircleCheck, Loader2 } from 'lucide-react';
import { LogoLockup } from './Logo';
import { signInWithPassword, type AuthSession } from '../../lib/auth/clientAuth';
import { tenantLogin, tenantLoginMfa, tenantSignup } from '../../lib/auth/tenantAuth';
import { signInAnyAccount } from '../../lib/auth/signInAny';
import { safeErrorText } from '../../lib/friendlyError';
import { useDataMode } from '../../lib/uiSettings';
import { OrgAccountAuth } from '../OrgAccountAuth';

// Screens 01 (create organisation) and 02 (sign in, same layout). Same accounts and the same
// server routes as before (/api/v1/auth); only the screen is new.

export function AuthScreen({ onSignedIn, onVisitor, initialTab = 'signin' }: { onSignedIn: (s: AuthSession) => void; onVisitor: () => void; initialTab?: 'signin' | 'create' }) {
  const insurer = useDataMode() === 'insurer';
  const [tab, setTab] = React.useState<'signin' | 'create'>(initialTab);
  const resetToken = React.useMemo(() => { try { return new URLSearchParams(location.search).get('reset') || ''; } catch { return ''; } }, []);
  return (
    <div className="v2 v2-auth" data-ui="v2">
      <section className="v2-auth-brand" aria-label="About ClaimTrace">
        <LogoLockup />
        <div className="v2-auth-pitch">
          <h1>Catch costly claims leakage without slowing 48-hour payouts.</h1>
          <ul>
            <li><CircleCheck size={20} aria-hidden="true" />POPIA-aligned tenant isolation</li>
            <li><CircleCheck size={20} aria-hidden="true" />Decision support only: people decide</li>
            <li><CircleCheck size={20} aria-hidden="true" />Your claims system keeps paying if ClaimTrace is offline</li>
            <li><CircleCheck size={20} aria-hidden="true" />NahaLabs (Pty) Ltd, Level 1 B-BBEE</li>
          </ul>
        </div>
        <ul className="v2-auth-chips" aria-label="NahaLabs credentials">
          <li>CIPC 2026/085731/07</li>
          <li>Level 1 B-BBEE</li>
          <li>SARS Good Standing (valid to 13 Dec 2027)</li>
        </ul>
        <p className="v2-auth-foot">South Africa.</p>
      </section>
      <section className="v2-auth-side">
        <div className="v2-auth-card">
          {resetToken ? <OrgAccountAuth onSignedIn={onSignedIn} insurer={insurer} /> : <>
            <div className="v2-tabs" role="tablist" aria-label="Sign in or create an organisation">
              <button type="button" role="tab" id="v2-tab-signin" aria-controls="v2-panel-signin" aria-selected={tab === 'signin'} className={tab === 'signin' ? 'is-on' : ''} onClick={() => setTab('signin')}>Sign in</button>
              <button type="button" role="tab" id="v2-tab-create" aria-controls="v2-panel-create" aria-selected={tab === 'create'} className={tab === 'create' ? 'is-on' : ''} onClick={() => setTab('create')}>Create organisation</button>
            </div>
            {tab === 'signin'
              ? <SignInForm onSignedIn={onSignedIn} />
              : <CreateOrgForm onSignedIn={onSignedIn} insurer={insurer} />}
          </>}
        </div>
        {!insurer && (
          <p className="v2-auth-visitor">
            <button type="button" className="v2-link" onClick={() => { openSample(); onVisitor(); }}>{PREVIEW_CTA}</button>
            <span>Synthetic data, no real people.</span>
          </p>
        )}
      </section>
    </div>
  );
}

function SignInForm({ onSignedIn }: { onSignedIn: (s: AuthSession) => void }) {
  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [mfaToken, setMfaToken] = React.useState('');
  const [code, setCode] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError('');
    try {
      if (mfaToken) { onSignedIn(await tenantLoginMfa(mfaToken, code)); return; }
      const r = await signInAnyAccount(email, password, { named: signInWithPassword, organisation: tenantLogin });
      if (r.kind === 'mfa') { setMfaToken(r.mfaToken); setBusy(false); return; }
      onSignedIn(r.session);
    } catch (err) { setError(safeErrorText(err)); setBusy(false); }
  };
  return (
    <form id="v2-panel-signin" role="tabpanel" aria-labelledby="v2-tab-signin" className="v2-form" onSubmit={(e) => void submit(e)}>
      <h2>Sign in to your workspace</h2>
      {mfaToken ? (
        <label className="v2-field"><span>Authenticator code</span>
          <input inputMode="numeric" pattern="[0-9]{6}" required autoFocus autoComplete="one-time-code" placeholder="6-digit code" value={code} onChange={(e) => setCode(e.target.value)} />
        </label>
      ) : <>
        <label className="v2-field"><span>Work email</span>
          <input type="email" required autoComplete="email" placeholder="name@yourcompany.co.za" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label className="v2-field"><span>Password</span>
          <input type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
      </>}
      <button type="submit" className="v2-btn v2-btn-primary v2-btn-block" disabled={busy}>{busy && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}{mfaToken ? 'Confirm code' : 'Sign in'}</button>
      {error && <p role="alert" className="v2-error">{error}</p>}
      <p className="v2-info">Forgot your password? Ask your organisation administrator for a one-time reset link.</p>
    </form>
  );
}

function CreateOrgForm({ onSignedIn, insurer }: { onSignedIn: (s: AuthSession) => void; insurer: boolean }) {
  const [org, setOrg] = React.useState('');
  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [confirm, setConfirm] = React.useState('');
  const [setupCode, setSetupCode] = React.useState('');
  const [popia, setPopia] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setError('');
    if (password.length < 10) { setError('The password needs at least 10 characters.'); return; }
    if (password !== confirm) { setError('The two passwords are not the same. Type them again.'); return; }
    if (!popia) { setError('Tick the box to confirm you understand the POPIA Operator Agreement comes first.'); return; }
    setBusy(true);
    try { onSignedIn(await tenantSignup(email, password, org, insurer ? setupCode : undefined)); }
    catch (err) { setError(safeErrorText(err)); setBusy(false); }
  };
  return (
    <form id="v2-panel-create" role="tabpanel" aria-labelledby="v2-tab-create" className="v2-form" onSubmit={(e) => void submit(e)}>
      <h2>Set up your workspace</h2>
      <label className="v2-field"><span>Organisation name</span>
        <input required value={org} onChange={(e) => setOrg(e.target.value)} placeholder="Your organisation" autoComplete="organization" />
      </label>
      {insurer && (
        <label className="v2-field"><span>Setup code from NahaLabs</span>
          <input required autoComplete="off" spellCheck={false} value={setupCode} onChange={(e) => setSetupCode(e.target.value)} />
        </label>
      )}
      <label className="v2-field"><span>Work email</span>
        <input type="email" required autoComplete="email" placeholder="name@yourcompany.co.za" value={email} onChange={(e) => setEmail(e.target.value)} />
      </label>
      <div className="v2-field-row">
        <label className="v2-field"><span>Password</span>
          <input type="password" required minLength={10} autoComplete="new-password" placeholder="10+ characters" value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        <label className="v2-field"><span>Confirm password</span>
          <input type="password" required minLength={10} autoComplete="new-password" placeholder="Repeat password" value={confirm} onChange={(e) => setConfirm(e.target.value)} aria-invalid={confirm.length > 0 && confirm !== password} />
        </label>
      </div>
      <label className="v2-check">
        <input type="checkbox" required checked={popia} onChange={(e) => setPopia(e.target.checked)} />
        <span>I understand that real claimant data needs a signed POPIA Operator Agreement first.</span>
      </label>
      <button type="submit" className="v2-btn v2-btn-primary v2-btn-block" disabled={busy}>{busy && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}Create isolated workspace</button>
      {error && <p role="alert" className="v2-error">{error}</p>}
      <p className="v2-info v2-info-blue">Your workspace starts empty, with no sample records. As creator you get admin access and read-only claim routes. Recording payments needs a separately assigned role.</p>
    </form>
  );
}
