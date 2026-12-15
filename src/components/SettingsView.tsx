// P0-7: Settings for authenticated tenants - users, roles, MFA, plus honest
// integrations and retention sections. Admin-only actions call /api/v1/auth;
// a non-admin signed-in user sees their own profile and MFA controls.
// Visitor sample mode has no account and sees a sign-in prompt instead.

import React from 'react';
import { AiConnectionCard } from './AiConnectionCard';
import { ClaimsAgentsBridgeCard } from './ClaimsAgentsBridgeCard';
import { Settings, Users, ShieldCheck, Loader2, Plug, Archive } from 'lucide-react';
import { EmptyState } from './EmptyState';
import { storedAuth, type AuthSession } from '../lib/auth/clientAuth';
import { SIGN_IN_MESSAGE, safeErrorText } from '../lib/friendlyError';
import { useDataMode } from '../lib/uiSettings';
import {
  tenantMe, tenantUsers, tenantCreateUser, tenantAssignRole, tenantResetLink,
  mfaSetup, mfaEnable, mfaDisable, ASSIGNABLE_ROLES, type TenantUser, type TenantInfo,
} from '../lib/auth/tenantAuth';

export function SettingsView(props: { onSignIn: () => void }) {
  const insurerData = useDataMode() === 'insurer';
  const [session] = React.useState<AuthSession | null>(() => storedAuth());
  const [me, setMe] = React.useState<TenantUser | null>(null);
  const [tenant, setTenant] = React.useState<TenantInfo | null>(null);
  const [users, setUsers] = React.useState<TenantUser[] | null>(null);
  const [error, setError] = React.useState('');
  const [notice, setNotice] = React.useState('');
  const [orgAccount, setOrgAccount] = React.useState(true);

  // user creation form
  const [newEmail, setNewEmail] = React.useState('');
  const [newPassword, setNewPassword] = React.useState('');
  const [newRole, setNewRole] = React.useState<string>('claims_manager');
  const [busy, setBusy] = React.useState(false);
  const [resetUrl, setResetUrl] = React.useState('');
  const [isOwner, setIsOwner] = React.useState(false);
  // Sample role logins never have an organisation account: skip the calls that would only return 401.
  const sampleLogin = Boolean(session?.userId?.startsWith('usr_sample_'));
  React.useEffect(() => { if (session && !sampleLogin) fetch('/api/admin/owner/me', { headers: { authorization: `Bearer ${session.token}` } }).then(async (r) => setIsOwner(r.ok && (await r.json() as { owner?: boolean }).owner === true)).catch(() => {}); }, [session, sampleLogin]);

  // MFA
  const [mfaSecret, setMfaSecret] = React.useState('');
  const [mfaUrl, setMfaUrl] = React.useState('');
  const [mfaCode, setMfaCode] = React.useState('');

  const isAdmin = me?.role === 'insurer_admin';

  const refresh = React.useCallback(async (s: AuthSession) => {
    const m = await tenantMe(s);
    setMe(m.user);
    setTenant(m.tenant);
    if (m.user.role === 'insurer_admin') setUsers(await tenantUsers(s));
  }, []);

  React.useEffect(() => {
    if (session && sampleLogin) { setOrgAccount(false); return; }
    if (session) refresh(session).catch((e) => {
      const raw = e instanceof Error ? e.message : String(e);
      // Sample role and env-seeded logins have no organisation account: say so, no red banner.
      if (raw === SIGN_IN_MESSAGE || /sign in|401/i.test(raw)) setOrgAccount(false); else setError(safeErrorText(e));
    });
  }, [session, sampleLogin, refresh]);

  if (!session) {
    return (
      <div className="max-w-2xl mx-auto p-4">
        <EmptyState
          icon={Settings}
          title="Sign in to manage your organisation"
          body="Users, roles, MFA, connected apps and data retention belong to a signed-in organisation account."
          points={['Invite users and set roles', 'Turn on MFA', 'Connect apps and set retention']}
          action={<button type="button" onClick={props.onSignIn} className="ct-btn-primary">Sign in</button>}
          note="Visitor mode keeps working with fictional data."
        />
      </div>
    );
  }

  if (!orgAccount) {
    return (
      <div className="max-w-2xl mx-auto space-y-4 p-4" data-testid="settings-role-account">
        <div className="ct-card">
          <p className="ct-eyebrow">Signed in</p>
          <h2>{session.email}</h2>
          <p className="ct-muted">Role: {session.role.replace(/_/g, ' ')}. This is a sample role login, so there are no organisation settings to change.</p>
          <p className="ct-muted">Users, MFA and retention belong to an organisation account. Create one on the sign-in page.</p>
          <div className="ct-btn-row"><button type="button" className="ct-btn ct-btn-outline" onClick={props.onSignIn}>Open sign-in</button></div>
        </div>
      </div>
    );
  }

  const act = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true); setError(''); setNotice('');
    try { await fn(); await refresh(session); setNotice(ok); }
    catch (e) { setError(safeErrorText(e)); }
    finally { setBusy(false); }
  };

  return (
    <div className="max-w-2xl mx-auto space-y-4 p-4">
      <div className="rounded-2xl border border-slate-200 bg-white ns-light-surface p-4">
        <h2 className="text-xl font-bold flex items-center gap-2"><Settings size={20} /> Settings</h2>
        <p className="text-sm text-slate-600 mt-1">
          {tenant ? <>Organisation <strong>{tenant.name}</strong> ({tenant.tenant_id}). </> : null}
          Signed in as {me?.email ?? session.email} ({me?.role ?? session.role}).
        </p>
      </div>

      {error && <p role="alert" className="text-sm text-red-600 px-1">{error}</p>}
      {notice && <p role="status" className="text-sm text-emerald-700 px-1">{notice}</p>}

      <AiConnectionCard />
      <ClaimsAgentsBridgeCard />

      <div className="rounded-2xl border border-slate-200 bg-white ns-light-surface p-4 space-y-3">
        <h3 className="text-sm font-bold flex items-center gap-2"><ShieldCheck size={16} /> Two-factor authentication (TOTP)</h3>
        <p className="text-xs text-slate-600">
          {me?.mfa_enabled
            ? 'MFA is on for your account. Logging in needs your authenticator code.'
            : 'MFA is off. Add this account to any RFC 6238 authenticator app, then confirm with a code.'}
        </p>
        {!me?.mfa_enabled && (
          <div className="space-y-2">
            {!mfaSecret ? (
              <button disabled={busy} onClick={() => void act(async () => {
                const s = await mfaSetup(session); setMfaSecret(s.secret_base32); setMfaUrl(s.otpauth_url);
              }, 'Secret generated. Add it to your authenticator, then confirm below.')}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-semibold">Generate MFA secret</button>
            ) : (
              <div className="text-xs space-y-1">
                <p>Secret (manual entry): <code className="bg-slate-100 px-1 rounded select-all">{mfaSecret}</code></p>
                <p className="break-all text-slate-500">{mfaUrl}</p>
                <div className="flex gap-2 items-center pt-1">
                  <input inputMode="numeric" placeholder="6-digit code" value={mfaCode} onChange={(e) => setMfaCode(e.target.value)}
                    className="w-32 rounded-lg border border-slate-300 px-2 py-1 text-sm tracking-widest" />
                  <button disabled={busy} onClick={() => void act(() => mfaEnable(session, mfaCode), 'MFA is now on.')}
                    className="rounded-lg bg-emerald-700 text-white px-3 py-1.5 text-sm font-bold">Enable MFA</button>
                </div>
              </div>
            )}
          </div>
        )}
        {me?.mfa_enabled && (
          <div className="flex gap-2 items-center text-xs">
            <input inputMode="numeric" placeholder="current code" value={mfaCode} onChange={(e) => setMfaCode(e.target.value)}
              className="w-32 rounded-lg border border-slate-300 px-2 py-1 text-sm tracking-widest" />
            <button disabled={busy} onClick={() => void act(() => mfaDisable(session, mfaCode), 'MFA is off.')}
              className="rounded-lg border border-red-300 text-red-700 px-3 py-1.5 text-sm font-semibold">Disable MFA</button>
          </div>
        )}
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white ns-light-surface p-4 space-y-3">
        <h3 className="text-sm font-bold flex items-center gap-2"><Users size={16} /> Users and roles</h3>
        {!isAdmin && <p className="text-xs text-slate-600">Only an insurer admin manages users. Ask your admin for changes.</p>}
        {isAdmin && users && (
          <>
            <ul className="divide-y divide-slate-100 text-sm">
              {users.map((u) => (
                <li key={u.user_id} className="py-2 flex items-center gap-2 flex-wrap">
                  <span className="font-medium">{u.email}</span>
                  <select aria-label={`Role for ${u.email}`} value={u.role} disabled={busy}
                    onChange={(e) => void act(() => tenantAssignRole(session, u.user_id, e.target.value), `Role updated for ${u.email}.`)}
                    className="ml-auto rounded-lg border border-slate-300 px-2 py-1 text-xs">
                    {ASSIGNABLE_ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                  </select>
                  <span className="text-xs text-slate-500">{u.mfa_enabled ? 'MFA on' : 'MFA off'}</span>
                  <button type="button" disabled={busy} onClick={() => void act(async () => { const r = await tenantResetLink(session, u.user_id); setResetUrl(`${u.email}: ${r.url}`); }, `Reset link ready for ${u.email}. It works once and lasts 30 minutes.`)}
                    className="rounded-lg border border-slate-300 px-2 py-1 text-xs font-semibold">Reset link</button>
                </li>
              ))}
            </ul>
            {resetUrl && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs space-y-1" role="status">
                <p className="font-semibold">One-time reset link. Send it to the person yourself. It works once.</p>
                <input readOnly value={resetUrl.slice(resetUrl.indexOf(': ') + 2)} onFocus={(e) => e.currentTarget.select()} className="w-full rounded border border-slate-300 px-2 py-1 bg-white" aria-label="Reset link" />
              </div>
            )}
            <form className="border-t border-slate-100 pt-3 space-y-2" onSubmit={(e) => { e.preventDefault(); void act(async () => {
              await tenantCreateUser(session, newEmail, newPassword, newRole);
              setNewEmail(''); setNewPassword('');
            }, `User ${newEmail} created.`); }}>
              <p className="text-xs font-semibold">Add a user to {tenant?.name ?? 'this organisation'}</p>
              <div className="flex gap-2 flex-wrap">
                <input type="email" required placeholder="email" value={newEmail} onChange={(e) => setNewEmail(e.target.value)}
                  className="flex-1 min-w-40 rounded-lg border border-slate-300 px-2 py-1.5 text-sm" />
                <input type="password" required minLength={10} placeholder="temporary password (10+ chars)" value={newPassword} onChange={(e) => setNewPassword(e.target.value)}
                  className="flex-1 min-w-40 rounded-lg border border-slate-300 px-2 py-1.5 text-sm" />
                <select aria-label="Role for new user" value={newRole} onChange={(e) => setNewRole(e.target.value)}
                  className="rounded-lg border border-slate-300 px-2 py-1.5 text-sm">
                  {ASSIGNABLE_ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
                <button type="submit" disabled={busy}
                  className="inline-flex items-center gap-1 rounded-lg bg-slate-800 text-white px-3 py-1.5 text-sm font-bold disabled:opacity-40">
                  {busy && <Loader2 size={12} className="animate-spin" />} Add user
                </button>
              </div>
            </form>
          </>
        )}
      </div>

      {isOwner && (
        <div className="rounded-2xl border border-slate-200 bg-white ns-light-surface p-4">
          <a href="/owner" className="text-sm font-bold underline">Platform owner page</a>
          <p className="text-xs text-slate-600">Organisations, users and claim counts. No claim contents.</p>
        </div>
      )}

      <div className="rounded-2xl border border-slate-200 bg-white ns-light-surface p-4 space-y-2">
        <h3 className="text-sm font-bold flex items-center gap-2"><Plug size={16} /> Integrations</h3>
        <p className="text-xs text-slate-600">
          Every external adapter declares its mode: live, simulated or unavailable. The integration auditor
          on the Connect tools screen lists each one with masked keys and quotas. Nothing simulated is ever
          labelled live.
        </p>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white ns-light-surface p-4 space-y-2">
        <h3 className="text-sm font-bold flex items-center gap-2"><Archive size={16} /> Data retention</h3>
        <p className="text-xs text-slate-600">
          {insurerData
            ? 'Your accounts, claims and evidence are kept in your organisation\'s database and survive restarts. Only your organisation can read them. Scheduled jobs erase personal values in reconciliation records, party cards and claim-matching facts once their retention period ends; deletion jobs for the other record types are not built yet (see docs/LIMITATIONS.md).'
            : 'Tenant accounts, claims and evidence persist in the server\'s local store and survive restarts. Scheduled retention and POPIA deletion jobs are not built yet; that gap is recorded in docs/LIMITATIONS.md. Synthetic sample data only on this deployment.'}
        </p>
      </div>
    </div>
  );
}
