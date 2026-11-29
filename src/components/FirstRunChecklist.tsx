// First-run onboarding checklist for a brand-new organisation account.
// Shown after signup until dismissed. The signup account is the organisation
// admin and cannot capture claims itself, so step 2 adds a claims manager.
// Dismissal is remembered per user in this browser (localStorage only; it is
// a UI aid, never audit or evidence data).

import React from 'react';
import { CheckCircle2, Circle, UserPlus, FilePlus2, X, Loader2 } from 'lucide-react';
import { storedAuth, authHeader } from '../lib/auth/clientAuth';
import type { NavRoute } from '../routes';

const ROLES: Array<{ id: string; label: string }> = [
  { id: 'claims_manager', label: 'Claims manager (captures claims)' },
  { id: 'assessor', label: 'Assessor' },
  { id: 'finance', label: 'Finance' },
  { id: 'head_of_recoveries', label: 'Head of recoveries' },
  { id: 'executive', label: 'Executive' },
  { id: 'compliance', label: 'Compliance' },
];

export function onboardingDoneKey(userId: string): string {
  return 'ct-onboarding-done:' + userId;
}

export function isOnboardingDone(userId: string, storage: Pick<Storage, 'getItem'> | undefined = typeof localStorage !== 'undefined' ? localStorage : undefined): boolean {
  try { return storage?.getItem(onboardingDoneKey(userId)) === '1'; } catch { return false; }
}

export function FirstRunChecklist(props: { onNavigate: (route: NavRoute) => void }) {
  const session = storedAuth();
  const [dismissed, setDismissed] = React.useState(() => (session ? isOnboardingDone(session.userId) : true));
  const [teamEmail, setTeamEmail] = React.useState('');
  const [teamPassword, setTeamPassword] = React.useState('');
  const [teamRole, setTeamRole] = React.useState('claims_manager');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const [added, setAdded] = React.useState('');

  if (!session || dismissed) return null;

  const dismiss = () => {
    try { localStorage.setItem(onboardingDoneKey(session.userId), '1'); } catch { /* private mode: show again next time */ }
    setDismissed(true);
  };

  const addMember = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = await fetch('/api/v1/auth/users', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...authHeader() },
        body: JSON.stringify({ email: teamEmail.trim(), password: teamPassword, role: teamRole }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw Error(j.error || 'Could not add the team member (' + r.status + ').');
      setAdded(teamEmail.trim());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label="Set up your workspace" className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5 space-y-4 text-slate-800">
      <header className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold">Welcome. Three steps and you are working.</h2>
          <p className="text-sm text-slate-600 mt-1">This shows once, so the app knows who is who in your organisation.</p>
        </div>
        <button onClick={dismiss} aria-label="Dismiss setup" className="text-slate-500 hover:text-slate-700 p-1"><X size={18} /></button>
      </header>

      <ol className="space-y-3">
        <li className="flex items-center gap-2 text-sm">
          <CheckCircle2 size={18} className="text-emerald-600 shrink-0" />
          <span><strong>Your workspace is ready.</strong> Signed in as {session.email}.</span>
        </li>

        <li className="space-y-2">
          <div className="flex items-center gap-2 text-sm">
            {added ? <CheckCircle2 size={18} className="text-emerald-600 shrink-0" /> : <Circle size={18} className="text-slate-400 shrink-0" />}
            <span><strong>Add your team.</strong> Your account is the organisation admin. Claims are captured by a claims manager, so add one here first.</span>
          </div>
          {added ? (
            <p className="text-sm text-emerald-700 pl-6">Added {added}. They can sign in on the Sign in page.</p>
          ) : (
            <form onSubmit={addMember} className="pl-6 grid sm:grid-cols-4 gap-2" aria-label="Add a team member">
              <input type="email" required value={teamEmail} onChange={(e) => setTeamEmail(e.target.value)} placeholder="teammate@yourcompany.co.za" className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white" />
              <input type="password" required minLength={10} value={teamPassword} onChange={(e) => setTeamPassword(e.target.value)} placeholder="Password (10+ characters)" autoComplete="new-password" className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white" />
              <select value={teamRole} onChange={(e) => setTeamRole(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white">
                {ROLES.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
              </select>
              <button type="submit" disabled={busy} className="rounded-lg bg-emerald-700 text-white text-sm font-semibold px-4 py-2 flex items-center justify-center gap-2 disabled:opacity-50">
                {busy ? <Loader2 size={16} className="animate-spin" /> : <UserPlus size={16} />} Add member
              </button>
            </form>
          )}
          {error && <p role="alert" className="pl-6 text-sm text-red-700">{error}</p>}
        </li>

        <li className="flex items-center gap-2 text-sm">
          <Circle size={18} className="text-slate-400 shrink-0" />
          <span><strong>Create your first claim.</strong> Sign in as the claims manager, then open Intake.</span>
          <button onClick={() => props.onNavigate('/intake')} className="ml-2 inline-flex items-center gap-1 rounded-lg border border-emerald-700 text-emerald-800 text-xs font-semibold px-3 py-1.5">
            <FilePlus2 size={14} /> Open Intake
          </button>
        </li>
      </ol>
    </section>
  );
}
