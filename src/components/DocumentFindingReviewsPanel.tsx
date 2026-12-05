import React from 'react';
import type { RoleId } from '../lib/engine/types';
import type { DocumentFinding } from '../lib/engine/docForensics';

export const FINDING_REVIEW_CHOICES = [
  ['needs_source_check', 'Needs source check'],
  ['explained', 'Explained after review'],
  ['escalate_for_review', 'Escalate for human review'],
] as const;
type ReviewOutcome = typeof FINDING_REVIEW_CHOICES[number][0];
export type CitationMetadata = { evidence_id: string; hash: string; evidence_class: string; document_id?: string };
type Review = {
  review_id: string; finding_id: string; outcome: ReviewOutcome; reason: string; evidence_ids: string[];
  reviewed_by: string; reviewed_at: string; source_verified: false; finding_sha256: string;
  finding_snapshot: DocumentFinding; citation_snapshots?: CitationMetadata[];
};
export type FindingReviewItem = { finding: DocumentFinding; review: Review | null; review_state: 'not_reviewed' | 'recorded' | 'source_changed' };
type Request = (role: RoleId, method: string, url: string, body?: unknown) => Promise<unknown>;

export function findingReviewPayload(outcome: string, reason: string, evidenceText: string, acknowledged: boolean) {
  if (!FINDING_REVIEW_CHOICES.some(([value]) => value === outcome)) throw Error('Choose a review outcome.');
  if (!reason.trim() || reason.length > 2000 || /[\u0000-\u0008\u000b-\u001f\u007f]/.test(reason)) throw Error('Give a review reason of up to 2000 characters.');
  if (!acknowledged) throw Error('Acknowledge that this review does not authenticate the source.');
  const evidence_ids = evidenceText.split(/\r?\n/).map(x => x.trim()).filter(Boolean);
  if (evidence_ids.length > 256 || evidence_ids.some(x => x.length > 256 || /[\u0000-\u001f\u007f]/.test(x)) || new Set(evidence_ids).size !== evidence_ids.length) throw Error('Use at most 256 unique evidence record IDs, one per line.');
  return { outcome, reason: reason.trim(), evidence_ids, acknowledged_unverified: true };
}

export function FindingReviewSummary({ item }: { item: FindingReviewItem }) {
  const { finding, review } = item;
  return <>
    <p className="font-semibold">{finding.kind.replace(/_/g, ' ')}</p>
    <p className="mt-1">{finding.summary}</p>
    <p className="mt-1 text-xs text-amber-800">Unverified lead · human review required. Recorded class: {finding.evidence_class.replace(/_/g, ' ')}.</p>
    <details className="mt-2"><summary className="cursor-pointer">Source-check guidance and innocent explanations</summary>
      <ul className="ml-5 list-disc">{finding.innocent_explanations.map((text, i) => <li key={i}>{text}</li>)}</ul>
      <p className="mt-1">{finding.next_human_step}</p>
    </details>
    {review && <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
      <p className="font-semibold">Recorded review: {FINDING_REVIEW_CHOICES.find(([value]) => value === review.outcome)?.[1] ?? review.outcome}</p>
      <p className="whitespace-pre-wrap">{review.reason}</p>
      <p className="mt-1 text-xs">{review.reviewed_by} · {review.reviewed_at}</p>
      <p className="mt-1 text-xs">Citations: {review.evidence_ids.length ? review.evidence_ids.join(', ') : 'None recorded'}</p>
      <p className="mt-1 text-xs">This is a retained lead review, not source verification or a claim decision.</p>
      {review.evidence_ids.length > 0 && <details className="mt-2 text-xs"><summary className="cursor-pointer">Citation metadata at review time</summary>
        {review.citation_snapshots === undefined ? <p>Not captured at review time. Current metadata must not be substituted for the historical record.</p>
          : <><ul>{review.citation_snapshots.map(c => <li key={c.evidence_id} className="break-all">{c.evidence_id} · {c.evidence_class} · {c.hash}{c.document_id ? ` · Registered document: ${c.document_id}` : ''}</li>)}</ul><p>Captured metadata only, not authenticated original bytes or custody proof. Prepare a fresh worksheet to compare with current metadata.</p></>}
      </details>}

      {item.review_state === 'source_changed' && <p role="alert" className="mt-2 font-semibold text-amber-900">Finding changed after review. Original review retained; reconciliation is required before a new review.</p>}
      <details className="mt-2 text-xs"><summary className="cursor-pointer">Original reviewed snapshot</summary>
        <p>{review.finding_snapshot.summary}</p><p className="break-all">Snapshot hash: {review.finding_sha256}</p>
      </details>
    </div>}
  </>;
}

function FindingReviewCard({ item, claimId, role, request, canReview, onRecorded }: { item: FindingReviewItem; claimId: string; role: RoleId; request: Request; canReview: boolean; onRecorded: () => Promise<void> }) {
  const [outcome, setOutcome] = React.useState('needs_source_check');
  const [reason, setReason] = React.useState('');
  const [citations, setCitations] = React.useState('');
  const [acknowledged, setAcknowledged] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const [recorded, setRecorded] = React.useState(false);
  async function submit(event: React.FormEvent) {
    event.preventDefault(); if (busy || recorded) return;
    setError(''); setBusy(true);
    try {
      const payload = findingReviewPayload(outcome, reason, citations, acknowledged);
      await request(role, 'POST', `/api/v1/claims/${encodeURIComponent(claimId)}/document-findings/${encodeURIComponent(item.finding.finding_id)}/review`, payload);
      setRecorded(true); await onRecorded();
    } catch (e) { setError(e instanceof Error ? e.message : 'Review could not be recorded.'); }
    finally { setBusy(false); }
  }
  return <article className="rounded-xl border border-slate-200 p-3">
    <FindingReviewSummary item={item} />
    {!item.review && canReview && <form onSubmit={event => void submit(event)} className="mt-3 space-y-2">
      <label className="block">Review outcome<select value={outcome} onChange={event => setOutcome(event.target.value)} className="mt-1 block w-full rounded border p-2" disabled={busy || recorded}>
        {FINDING_REVIEW_CHOICES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>
      <label className="block">Reason and source checks<textarea required maxLength={2000} value={reason} onChange={event => setReason(event.target.value)} className="mt-1 block w-full rounded border p-2" disabled={busy || recorded} /></label>
      <label className="block">Evidence record IDs (one per line, optional)<textarea value={citations} maxLength={65792} onChange={event => setCitations(event.target.value)} className="mt-1 block w-full rounded border p-2" disabled={busy || recorded} /></label>
      <label className="flex gap-2"><input type="checkbox" required checked={acknowledged} onChange={event => setAcknowledged(event.target.checked)} disabled={busy || recorded} />I understand this review does not authenticate a source or decide the claim.</label>
      <button type="submit" disabled={busy || recorded} className="rounded-lg bg-slate-800 px-3 py-2 font-semibold text-white disabled:opacity-50">{busy ? 'Recording review…' : recorded ? 'Review recorded — refresh history' : 'Record lead review'}</button>
    </form>}
    {!item.review && !canReview && <p className="mt-2 text-xs">No review recorded. Your role cannot record finding reviews.</p>}
    {error && <p role="alert" className="mt-2 text-red-700">{error}</p>}
  </article>;
}

export function DocumentFindingReviewsPanel({ claimId, role, request }: { claimId: string; role: RoleId; request: Request }) {
  const [items, setItems] = React.useState<FindingReviewItem[]>([]);
  const [state, setState] = React.useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = React.useState('');
  const [refresh, setRefresh] = React.useState(0);
  const [canReview, setCanReview] = React.useState(false);
  const [notice, setNotice] = React.useState('');
  React.useEffect(() => {
    let current = true; setState('loading'); setItems([]); setCanReview(false); setError('');
    void request(role, 'GET', `/api/v1/claims/${encodeURIComponent(claimId)}/document-finding-reviews`).then(data => {
      if (!current) return;
      const result = data as { items?: FindingReviewItem[]; can_record_review?: boolean };
      if (!Array.isArray(result.items)) throw Error('Review history response was unavailable.');
      setItems(result.items); setCanReview(result.can_record_review === true); setState('ready');
    }).catch(e => { if (current) { setError(e instanceof Error ? e.message : 'Review history could not be loaded.'); setState('error'); } });
    return () => { current = false; };
  }, [claimId, role, request, refresh]);
  return <section aria-label="Document finding reviews" className="rounded-2xl border border-slate-200 bg-white p-4 text-sm">
    <h3 className="font-semibold">Document finding reviews</h3>
    <p className="mt-1 text-xs text-slate-600">Sign-in and full evidence access required. Reviews retain the finding snapshot and reason; they never approve, decline or pay a claim. A recorded review cannot be overwritten here.</p>
    {notice && <p role="status" className="mt-2 text-emerald-800">{notice}</p>}
    {state === 'loading' && <p role="status" className="mt-2">Loading finding review history…</p>}
    {state === 'error' && <p role="alert" className="mt-2 text-red-700">{error}</p>}
    {state === 'ready' && !items.length && <p className="mt-2">No document findings recorded on this claim. This does not verify the documents.</p>}
    <div className="mt-3 space-y-3">{items.map(item => <FindingReviewCard key={item.finding.finding_id} item={item} claimId={claimId} role={role} request={request} canReview={canReview} onRecorded={async () => { setNotice('Review recorded. Retained history reload requested.'); setRefresh(n => n + 1); }} />)}</div>
    <button type="button" className="mt-3 rounded border px-3 py-1" onClick={() => setRefresh(n => n + 1)}>Refresh review history</button>
  </section>;
}
