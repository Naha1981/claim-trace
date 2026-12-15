// Shown when the workspace bootstrap fails: sign-in, access code or retry.
import React from 'react';
import { LoginView } from '../LoginView';
import { saveAuth } from '../../lib/auth/clientAuth';
import { isSignInError } from '../../lib/auth/signInError';
import { useDataMode } from '../../lib/uiSettings';

const WorkforceView = React.lazy(() => import('../WorkforceView').then(m => ({ default: m.WorkforceView })));

export function AppConnectionError({ error, onRetry, onAccessCode }: {
  error: string | null;
  onRetry: () => void;
  onAccessCode: (code: string) => void;
}) {
  const loginRequired = Boolean(error && error.includes('access code'));
  const signInRequired = isSignInError(error);
  // On an insurer service there is no sample to fall back to: never show fictional screens here.
  const insurer = useDataMode() === 'insurer';
  if (signInRequired) {
    // Sign-in is on and this person has no session: show the sign-in page, not an error.
    return <div className="min-h-screen" style={{ background: '#f5f4f0', color: '#1e293b' }}><div className="max-w-xl mx-auto p-6 space-y-4"><h1 className="text-2xl font-bold" style={{ color: '#355241' }}>ClaimTrace</h1><LoginView onSignedIn={(s)=>{saveAuth(s); window.location.assign('/');}} onContinueAsVisitor={()=>window.location.assign('/review')}/></div></div>;
  }
  return (
    <div className="min-h-screen bg-[#0B1120] text-red-300 flex flex-col items-center justify-center p-6 gap-4">
      <div className="text-sm font-semibold">
        {error ?? 'Failed to initialize ClaimTrace'}
      </div>
      {loginRequired && (
        <form
          className="flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const input = (e.target as HTMLFormElement).elements.namedItem('access_code') as HTMLInputElement;
            onAccessCode(input.value.trim());
          }}
        >
          <input
            name="access_code"
            type="password"
            placeholder="Access code"
            aria-label="Access code"
            className="px-3 py-2 text-xs rounded bg-slate-900 border border-slate-700 text-slate-200"
          />
          <button type="submit" className="px-4 py-2 text-xs font-semibold rounded bg-emerald-600 text-white">
            Sign in
          </button>
        </form>
      )}
      {signInRequired && (
        <a href="/login" className="px-4 py-2 text-xs font-semibold rounded bg-emerald-600 text-white">
          Sign in
        </a>
      )}
      <button
        type="button"
        onClick={onRetry}
        className="px-4 py-2 text-xs font-semibold rounded bg-emerald-600 text-white"
      >
        Retry Connection
      </button>{!insurer && <><a href="/review" className="underline">Open the public sample review</a><div className="w-full max-w-2xl"><React.Suspense fallback={<div className="p-6 text-sm text-slate-500">Loading…</div>}><WorkforceView onRecorded={onRetry}/></React.Suspense></div></>}
    </div>
  );
}
