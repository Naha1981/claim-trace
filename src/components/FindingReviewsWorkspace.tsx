import React from 'react';
import type { RoleId } from '../lib/engine/types';
import { WorkspaceFindingReviewDesk } from './WorkspaceFindingReviewDesk';
import { NotificationDraftReview } from './NotificationDraftReview';
import { SyntheticExtractPreflight } from './SyntheticExtractPreflight';
import { usePracticeHidden } from '../lib/practiceScreens';

/** Direct entry to the existing signed workspace APIs; never a sample-case join. */
export function FindingReviewsWorkspace({ role, onSignIn }: { role: RoleId; onSignIn: () => void }) {
  const practiceHidden = usePracticeHidden();
  return <section aria-label="Finding review workspace" className="finding-review-surface mx-auto max-w-5xl space-y-4 p-4">
    <header className="rounded-xl border border-slate-200 bg-white p-4 text-slate-900">
      <p className="text-xs font-semibold uppercase tracking-wide text-amber-800">Human lead review · DRAFT outputs only</p>
      <h1 className="mt-1 text-2xl font-semibold">Finding review workspace</h1>
      <p className="mt-2 text-sm">Work directly with records permitted by your signed session. No sample case is selected or linked on this page. Navigation and view roles do not grant access; the server checks identity, tenant and permissions.</p>
      <button type="button" className="mt-3 rounded border px-3 py-2 text-sm" onClick={onSignIn}>Sign in for workspace access</button>
    </header>
    <section aria-label="Finding review workflow" className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-900">
      <h2 className="font-semibold">Review workflow</h2>
      <ol className="mt-2 ml-5 list-decimal space-y-1">
        <li>Find a permitted workspace claim or enter its ID explicitly.</li>
        <li>Inspect the source through your authorised evidence process, then record a reason and any same-claim citation IDs. A different eligible signed-in reviewer may add an independent second review.</li>
        <li>Prepare a fresh DRAFT worksheet to compare retained review metadata with current records. Reconciliation warnings remain visible.</li>
      </ol>
      <p className="mt-2 text-xs text-amber-900">Reviews do not authenticate original documents, decide or pay claims, approve reports or produce a court-ready submission. No automatic source linkage or sample success is substituted.</p>
    </section>
    <WorkspaceFindingReviewDesk role={role} sampleCaseShown={false} />
    <NotificationDraftReview role={role} />
    {!practiceHidden && <SyntheticExtractPreflight />}
  </section>;
}
