// P0-7: Settings for authenticated tenants - users, roles, MFA, plus honest
// integrations and retention sections. Admin-only actions call /api/v1/auth;
// a non-admin signed-in user sees their own profile and MFA controls.
// Visitor sample mode has no account and sees a sign-in prompt instead.

import React from 'react';
import { LEGACY_AUDIT_NOTICE, RETENTION_NOTICE } from '../lib/privacy/retention';
import { AiConnectionCard } from './AiConnectionCard';
import { ClaimsAgentsBridgeCard } from './ClaimsAgentsBridgeCard';
import { Settings, Users, ShieldCheck, Loader2, Plug, Archive } from 'lucide-react';
import { EmptyState } from './EmptyState';
import { storedAuth, storedAuthEvenIfExpired, type AuthSession } from '../lib/auth/clientAuth';
import { EXPIRED_SETTINGS_MESSAGE, SettingsRequestError, settingsErrorMessage } from '../lib/auth/settingsMessages';
import { makerCheckerHelp, settingsRoleWords } from '../lib/auth/settingsAccess';
import { useDataMode } from '../lib/uiSettings';
import {
  tenantMe, tenantUsers, tenantCreateUserResult, tenantAssignRoleResult, tenantResetLink,
  tenantApproveRole, tenantRefuseRole, tenantSetStatus, tenantEraseProfile, tenantExport, SECOND_ADMIN_ROLES,
  mfaSetup, mfaEnable, mfaDisable, ASSIGNABLE_ROLES, type TenantUser, type TenantInfo,
} from '../lib/auth/tenantAuth';

const roleWords = settingsRoleWords;
const needsSecond = (r: string) => (SECOND_ADMIN_ROLES as readonly string[]).includes(r);

export function SettingsView(props: { onSignIn: () => void }) {
  const insurerData = useDataMode() === 'insurer';
  const [session] = React.useState<AuthSession | null>(() => storedAuth());
  const [me, setMe] = React.useState<TenantUser | null>(null);
  const [tenant, setTenant] = React.useState<TenantInfo | null>(null);
  const [users, setUsers] = React.useState<TenantUser[] | null>(null);
  const [error, setError] = React.useState('');
  const [notice, setNotice] = React.useState('');
  const [orgAccount, setOrgAccount] = React.useState(true);
  const [expired, setExpired] = React.useState(() => !storedAuth() && Boolean(storedAuthEvenIfExpired()));

  // user creation form
  const [newEmail, setNewEmail] = React.useState('');
  const [newPassword, setNewPassword] = React.useState('');
  const [newRole, setNewRole] = React.useState<string>('claims_manager');
  const [busy, setBusy] = React.useState(false);
  const [eraseUser, setEraseUser] = React.useState<TenantUser | null>(null);
  const [erasureConfirmed, setErasureConfirmed] = React.useState(false);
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
      if (e instanceof SettingsRequestError && e.status === 401) setExpired(true);
      else setError(settingsErrorMessage(e));
    });
  }, [session, sampleLogin, refresh]);

  if (expired) return <div className="ct-card" data-testid="settings-expired-session"><h1>Sign in again</h1><p role="status">{EXPIRED_SETTINGS_MESSAGE}</p><button type="button" className="rounded-lg bg-emerald-700 text-white px-3 py-2 text-sm font-bold disabled:opacity-40" onClick={props.onSignIn}>Sign in</button></div>;

  if (!session) {
    return (
      <div className="max-w-2xl mx-auto p-4">
        <a href="/settings/integrations" className="ct-link">Integrations</a>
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
        <a href="/settings/integrations" className="ct-link">Integrations</a>
        <div className="ct-card">
          <p className="ct-eyebrow">Signed in</p>
          <h2>{session.email}</h2>
          <p className="ct-muted">Role: {session.role.replace(/_/g, ' ')}. This is a sample role login, so there are no organisation settings to change.</p>
          <p className="ct-muted">Users, MFA and retention belong to an organisation account. Create one on the sign-in page.</p>
          <div className="flex flex-wrap gap-2"><button type="button" className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold disabled:opacity-40" onClick={props.onSignIn}>Open sign-in</button></div>
        </div>
      </div>
    );
  }

  const act = async (fn: () => Promise<unknown>, ok: string | ((r: unknown) => string)) => {
    setBusy(true); setError(''); setNotice('');
    try { const r = await fn(); await refresh(session); setNotice(typeof ok === 'function' ? ok(r) : ok); }
    catch (e) {
      if (e instanceof SettingsRequestError && e.status === 401 && e.code !== 'MFA_CODE_INVALID') setExpired(true);
      else setError(settingsErrorMessage(e));
    }
    finally { setBusy(false); }
  };

  return (
    <div className="max-w-2xl mx-auto space-y-4 p-4">
      <div className="rounded-2xl border border-slate-200 bg-white ns-light-surface p-4">
        <h2 className="text-xl font-bold flex items-center gap-2"><Settings size={20} /> Settings</h2>
        <p className="text-sm text-slate-600 mt-1">
          {tenant ? <>Organisation <strong>{tenant.name}</strong> ({tenant.tenant_id}). </> : null}
          Signed in as {me?.email ?? session.email} ({roleWords(me?.role ?? session.role)}).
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
        {!isAdmin && <p className="text-xs text-slate-600">Only an organisation administrator can manage users and roles. Ask your administrator for changes.</p>}
        {isAdmin && users && (
          <>
            <p className="text-xs text-slate-600" data-testid="second-admin-rule">
              Nobody can change their own role. Roles that can record a payment or a money decision
              ({SECOND_ADMIN_ROLES.map(roleWords).join(', ')}) take effect only when a <strong>second administrator</strong> approves.
              {users.filter((u) => u.role === 'insurer_admin' && u.status === 'active').length < 2 ? ' Add a second administrator first so someone can approve.' : ''}
            </p>
            {users.filter((u) => u.role === 'insurer_admin' && u.status === 'active').length < 2 && (
              <p className="text-sm" style={{ color: 'var(--ct-ink)', backgroundColor: 'var(--ct-surface)' }} data-testid="seg-duties-helper">
                {makerCheckerHelp}
              </p>
            )}
            <ul className="divide-y divide-slate-100 text-sm" data-testid="org-users">
              {users.map((u) => {
                const self = u.user_id === me?.user_id;
                const p = u.pending_role;
                const asker = p ? users.find((x) => x.user_id === p.requested_by)?.email ?? 'another administrator' : '';
                const iAsked = p?.requested_by === me?.user_id;
                const approveWhy = !p ? '' : p.state !== 'pending' ? (p.state === 'expired' ? 'This request expired. Ask again.' : 'Refused. Ask again with a new request.') : iAsked ? 'You asked for this, so a different administrator must approve it.' : self ? 'You cannot approve a role for yourself.' : '';
                return (
                <li key={u.user_id} className="py-2 space-y-1" data-testid={`org-user-${u.erased_at ? u.user_id : u.email}`}>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-medium">{u.erased_at ? `Erased profile (${u.user_id})` : u.email}{self ? ' (you)' : ''}</span>
                    {u.status !== 'active' && <span className="rounded border border-slate-300 bg-slate-100 px-1.5 text-[11px] font-semibold text-slate-700">Switched off</span>}
                    <select aria-label={`Role for ${u.email}`} value={u.role} disabled={busy || self || Boolean(u.erased_at)} title={self ? 'Another administrator changes your role.' : undefined}
                      onChange={(e) => { const role = e.target.value; void act(() => tenantAssignRoleResult(session, u.user_id, role), (r) => (r as { awaitingSecondAdmin?: boolean })?.awaitingSecondAdmin ? `Request saved: ${u.email} as ${roleWords(role)}. A second administrator must approve it.` : `Role updated for ${u.email}.`); }}
                      className="ml-auto rounded-lg border border-slate-300 px-2 py-1 text-xs min-h-[32px]">
                      {ASSIGNABLE_ROLES.map((r) => <option key={r} value={r}>{roleWords(r)}{needsSecond(r) ? ' (needs 2nd admin)' : ''}</option>)}
                    </select>
                    <span className="text-xs text-slate-500">{u.mfa_enabled ? 'MFA on' : 'MFA off'}</span>
                    <button type="button" disabled={busy || Boolean(u.erased_at)} onClick={() => void act(async () => { const r = await tenantResetLink(session, u.user_id); setResetUrl(`${u.email}: ${r.url}`); }, `Reset link ready for ${u.email}. It works once and lasts 30 minutes.`)}
                      className="rounded-lg border border-slate-300 px-2 py-1 text-xs font-semibold">Reset link</button>
                    {!self && !p?.activate && !u.erased_at && (
                      <button type="button" disabled={busy} onClick={() => void act(() => tenantSetStatus(session, u.user_id, u.status === 'active' ? 'disabled' : 'active'), u.status === 'active' ? `${u.email} is switched off and signed out.` : `${u.email} is switched on.`)}
                        className="rounded-lg border border-slate-300 px-2 py-1 text-xs font-semibold">{u.status === 'active' ? 'Switch off' : 'Switch on'}</button>
                    )}
                  </div>
                  {!self && u.status === 'disabled' && !u.erased_at && <button type="button" className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold disabled:opacity-40" disabled={busy || u.profile_hold || insurerData} onClick={() => { setEraseUser(u); setErasureConfirmed(false); }}>Erase disabled user profile</button>}
                  {u.profile_hold && <p role="status">Legal hold: this profile cannot be erased.</p>}
                  {self && <p className="text-[11px] text-slate-500">Another administrator changes your role.</p>}
                  {p && (
                    <div className="rounded-lg border border-amber-300 bg-amber-50 px-2 py-1.5 text-xs flex items-center gap-2 flex-wrap" role="status" data-testid="pending-role">
                      <span>
                        <strong>{p.state === 'pending' ? 'Waiting for a second administrator:' : p.state === 'expired' ? 'Request expired:' : 'Refused:'}</strong>{' '}
                        {p.activate ? 'new account as ' : `${roleWords(p.from ?? u.role)} to `}<strong>{roleWords(p.role)}</strong>. Asked by {iAsked ? 'you' : asker} on {p.requested_at.slice(0, 10)}.
                        {p.activate && p.state === 'pending' ? ' The account stays switched off until approved.' : ''}
                      </span>
                      <span className="ml-auto flex gap-2">
                        {p.state === 'pending' && (
                          <button type="button" disabled={busy || Boolean(approveWhy)} aria-describedby={approveWhy ? `why-${u.user_id}` : undefined}
                            onClick={() => void act(() => tenantApproveRole(session, u.user_id, p.request_id), `Approved: ${u.email} is now ${roleWords(p.role)}. They sign in again.`)}
                            className="rounded-lg bg-slate-900 text-white px-2.5 py-1 font-semibold disabled:opacity-40 min-h-[32px]">Approve</button>
                        )}
                        {p.state === 'pending' && (
                          <button type="button" disabled={busy} onClick={() => void act(() => tenantRefuseRole(session, u.user_id, p.request_id), iAsked ? 'Request withdrawn.' : 'Request refused.')}
                            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-semibold min-h-[32px]">{iAsked ? 'Withdraw' : 'Refuse'}</button>
                        )}
                      </span>
                      {approveWhy && <span id={`why-${u.user_id}`} className="basis-full text-[11px] text-slate-600">{approveWhy}</span>}
                    </div>
                  )}
                </li>
                );
              })}
            </ul>
            {eraseUser && <section className="rounded-lg border border-slate-300 p-3 space-y-2" role="region" aria-label="Confirm profile erasure">
              <h4>Erase disabled user profile</h4>
              <p>This permanently replaces the contact email with a non-personal reference and clears the profile name, password hash, MFA secret and sessions. It does not delete claim records or audit history.</p>
              <p>{LEGACY_AUDIT_NOTICE}</p>
              <label><input type="checkbox" checked={erasureConfirmed} onChange={e => setErasureConfirmed(e.target.checked)} /> I have reviewed retention and legal holds for this disabled profile and confirm erasure.</label>
              <div className="flex flex-wrap gap-2"><button type="button" className="rounded-lg bg-emerald-700 text-white px-3 py-2 text-sm font-bold disabled:opacity-40" disabled={busy || !erasureConfirmed} onClick={() => void act(async () => { await tenantEraseProfile(session, eraseUser.user_id); setEraseUser(null); setResetUrl(''); }, 'Disabled profile erased. Audit history remains read-only.')}>Confirm profile erasure</button><button type="button" className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold disabled:opacity-40" onClick={() => setEraseUser(null)}>Cancel</button></div>
            </section>}
            {resetUrl && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs space-y-1" role="status">
                <p className="font-semibold">One-time reset link. Send it to the person yourself. It works once.</p>
                <input readOnly value={resetUrl.slice(resetUrl.indexOf(': ') + 2)} onFocus={(e) => e.currentTarget.select()} className="w-full rounded border border-slate-300 px-2 py-1 bg-white" aria-label="Reset link" />
              </div>
            )}
            <form className="border-t border-slate-100 pt-3 space-y-2" onSubmit={(e) => { e.preventDefault(); void act(async () => {
              const r = await tenantCreateUserResult(session, newEmail, newPassword, newRole);
              setNewEmail(''); setNewPassword('');
              return r;
            }, (r) => (r as { awaitingSecondAdmin?: boolean })?.awaitingSecondAdmin ? `Account ${newEmail} created but switched off. A second administrator must approve the ${roleWords(newRole)} role before they can sign in.` : `User ${newEmail} created.`); }}>
              <p className="text-xs font-semibold">Add a user to {tenant?.name ?? 'this organisation'}</p>
              <div className="flex gap-2 flex-wrap">
                <input type="email" required placeholder="email" value={newEmail} onChange={(e) => setNewEmail(e.target.value)}
                  className="flex-1 min-w-40 rounded-lg border border-slate-300 px-2 py-1.5 text-sm" />
                <input type="password" required minLength={10} placeholder="temporary password (10+ chars)" value={newPassword} onChange={(e) => setNewPassword(e.target.value)}
                  className="flex-1 min-w-40 rounded-lg border border-slate-300 px-2 py-1.5 text-sm" />
                <select aria-label="Role for new user" value={newRole} onChange={(e) => setNewRole(e.target.value)}
                  className="rounded-lg border border-slate-300 px-2 py-1.5 text-sm">
                  {ASSIGNABLE_ROLES.map((r) => <option key={r} value={r}>{roleWords(r)}{needsSecond(r) ? ' (needs 2nd admin)' : ''}</option>)}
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
        <a href="/settings/integrations" className="text-sm font-bold flex items-center gap-2 underline"><Plug size={16} /> Integrations</a>
        <p className="text-xs text-slate-600">View all primary and additional adapters and their connection status.</p>
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white ns-light-surface p-4 space-y-3 text-sm" data-testid="retention-offboarding">
        <h3 className="text-sm font-bold flex items-center gap-2"><Archive size={16} /> Data Retention, Export &amp; Offboarding</h3>
        <p>{RETENTION_NOTICE}</p>
        <p>{LEGACY_AUDIT_NOTICE}</p>
        <p>Blanket organisation deletion is blocked. No deletion of active insurer records is enabled here. Production profile erasure is also blocked until formal retention and hold verification is available.</p>
        <p>Pre-offboarding Secret-Free Tenant Export: claims, routing, decisions, evidence metadata, savings ledger and audit trail, with an inclusion/omission manifest. Pseudonymous references preserve links; profiles, free text, passwords, MFA secrets, tokens and API keys are excluded. This metadata archive is not a complete backup: original evidence files, separate worker stores and backups need a separately reviewed handover.</p>
        {isAdmin ? <button type="button" className="rounded-lg bg-emerald-700 text-white px-3 py-2 text-sm font-bold disabled:opacity-40" disabled={busy} onClick={() => void act(() => tenantExport(session), 'Tenant review archive downloaded. Read its inclusion/omission manifest before offboarding.')}>Download secret-free tenant export</button> : <p>Only an organisation administrator can export tenant data.</p>}
        <p className="ct-muted">{insurerData ? 'Existing retention jobs cover reconciliation personal values, party cards and claim-matching facts only; this is not whole-organisation erasure.' : 'Fictional-data deployment. No live organisation is deleted by these controls.'}</p>
      </section>
    </div>
  );
}
