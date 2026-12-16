// First-run onboarding checklist for a brand-new organisation account.
// Shown after signup until dismissed. The person who creates the organisation
// can load and review claims straight away; adding a team is optional.
// Dismissal is remembered per user in this browser (localStorage only; it is
// a UI aid, never audit or evidence data).

import React from 'react';
import { CheckCircle2, Circle, UserPlus, FilePlus2, X } from 'lucide-react';
import { storedAuth } from '../lib/auth/clientAuth';
import type { NavRoute } from '../routes';

export function onboardingDoneKey(userId: string): string {
  return 'ct-onboarding-done:' + userId;
}

export function isOnboardingDone(userId: string, storage: Pick<Storage, 'getItem'> | undefined = typeof localStorage !== 'undefined' ? localStorage : undefined): boolean {
  try { return storage?.getItem(onboardingDoneKey(userId)) === '1'; } catch { return false; }
}

// The signed-in line must match the actual account role: an investigator is
// not the organisation admin. Pure so it can be tested without a DOM.
export function signedInRoleLine(role: string): string {
  if (role === 'tenant_admin' || role === 'org_admin' || role === 'admin') {
    return 'You are the organisation admin and can work claims yourself.';
  }
  return `You are signed in with the ${role.replace(/_/g, ' ')} role. Your organisation admin manages team access.`;
}

/** What the welcome card says, from the claims really in the workspace (Phase 2 F-30: it used to
 *  say "It is empty" and leave "Load your claims" unticked with 14 claims loaded). Pure for tests. */
export function firstRunSummary(claimsLoaded: number): { intro: string; loaded: boolean; loadLine: string; loadButton: string } {
  const n = Number.isFinite(claimsLoaded) && claimsLoaded > 0 ? Math.floor(claimsLoaded) : 0;
  if (!n) return { intro: 'It is empty and only your organisation can see it. Two steps to your first findings.', loaded: false, loadLine: 'Upload a CSV or Excel file. Findings show at once; save them to keep them.', loadButton: 'Open Intake' };
  const count = `${n.toLocaleString('en-ZA')} claim${n === 1 ? '' : 's'}`;
  return { intro: `It holds ${count} and only your organisation can see it.`, loaded: true, loadLine: `${count} in your workspace. Add more files at any time.`, loadButton: 'Add more claims' };
}

export function FirstRunChecklist(props: { onNavigate: (route: NavRoute) => void; claimsLoaded?: number }) {
  const session = storedAuth();
  const [dismissed, setDismissed] = React.useState(() => (session ? isOnboardingDone(session.userId) : true));
  if (!session || dismissed) return null;

  const dismiss = () => {
    try { localStorage.setItem(onboardingDoneKey(session.userId), '1'); } catch { /* private mode: show again next time */ }
    setDismissed(true);
  };
  const summary = firstRunSummary(props.claimsLoaded ?? 0);
  const btn = 'inline-flex items-center gap-1 rounded-lg border border-emerald-700 text-emerald-900 text-sm font-semibold px-3 py-1.5 bg-white';

  return (
    <section aria-label="Set up your workspace" className="ns-light-surface rounded-2xl border border-emerald-200 p-5 space-y-4" style={{ background: '#f1f6f2', color: '#1e293b' }}>
      <header className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold" style={{ color: '#1e293b' }}>Welcome. Your workspace is ready.</h2>
          <p className="text-sm mt-1" style={{ color: '#475569' }}>{summary.intro}</p>
        </div>
        <button onClick={dismiss} aria-label="Dismiss setup" className="p-1" style={{ color: '#64748b' }}><X size={18} /></button>
      </header>
      <ol className="space-y-3">
        <li className="flex items-center gap-2 text-sm flex-wrap">
          <CheckCircle2 size={18} className="text-emerald-600 shrink-0" />
          <span><strong>Signed in as {session.email}.</strong> {signedInRoleLine(session.role)}</span>
        </li>
        <li className="flex items-center gap-2 text-sm flex-wrap">
          {summary.loaded
            ? <CheckCircle2 size={18} className="text-emerald-600 shrink-0" aria-label="Done" />
            : <Circle size={18} className="shrink-0" style={{ color: '#94a3b8' }} aria-label="Not done yet" />}
          <span><strong>{summary.loaded ? 'Claims loaded.' : 'Load your claims.'}</strong> {summary.loadLine}</span>
          <button onClick={() => props.onNavigate('/intake')} className={btn}><FilePlus2 size={14} /> {summary.loadButton}</button>
        </li>
        <li className="flex items-center gap-2 text-sm flex-wrap">
          <Circle size={18} className="shrink-0" style={{ color: '#94a3b8' }} />
          <span><strong>Add your team</strong> when you are ready. Each person gets a role and a password you can reset.</span>
          <button onClick={() => props.onNavigate('/settings')} className={btn}><UserPlus size={14} /> Open Settings</button>
        </li>
      </ol>
    </section>
  );
}
