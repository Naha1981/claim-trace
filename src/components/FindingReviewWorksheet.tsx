import React from 'react';
import { formatDateTime } from '../utils/format';
import type { RoleId } from '../lib/engine/types';
import { FindingWorksheetFollowUps } from './FindingWorksheetFollowUps';
import { FindingReviewSummary, validSecondReviewDisplay, type FindingReviewItem, type CitationMetadata } from './DocumentFindingReviewsPanel';
import { safeErrorText } from '../lib/friendlyError';

type Citation = { evidence_id: string; availability: 'available_metadata' | 'unavailable'; hash?: string; evidence_class?: string; document_id?: string;
  comparison?: 'unchanged_metadata' | 'metadata_changed' | 'unavailable' | 'not_captured'; review_metadata?: CitationMetadata };
export type FindingWorksheet = {
  schema_version: 1; status: 'draft_only'; claim_id: string; prepared_by: string; generated_at: string;
  counts: { findings: number; not_reviewed: number; recorded: number; source_changed: number; unavailable_citations: number };
  items: (FindingReviewItem & { citations: Citation[] })[];
  source_verified: false; final_report: false; automatic_adverse_action: false; limitations: string[];
};
type Request = (role: RoleId, method: string, url: string, body?: unknown) => Promise<unknown>;
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every(x => typeof x === 'string');
const findingShape = (v: unknown) => record(v) && typeof v.finding_id === 'string' && typeof v.kind === 'string' && typeof v.summary === 'string'
  && typeof v.evidence_class === 'string' && strings(v.innocent_explanations) && typeof v.next_human_step === 'string';

const metadataShape = (v: unknown): v is CitationMetadata & Record<string, unknown> => record(v) && typeof v.evidence_id === 'string' && typeof v.hash === 'string'
  && /^sha256:[0-9a-f]{64}$/i.test(v.hash) && typeof v.evidence_class === 'string' && (v.document_id === undefined || typeof v.document_id === 'string');
const sameMetadata = (a: CitationMetadata, b: CitationMetadata) => a.evidence_id === b.evidence_id && a.hash.toLowerCase() === b.hash.toLowerCase() && a.evidence_class === b.evidence_class && a.document_id === b.document_id;

// UI shape/scope check, not proof of a source, signature or independent receipt validation.
export function parseFindingWorksheet(value: unknown, claimId: string): FindingWorksheet {
  const invalid = () => { throw Error('A complete draft worksheet for this claim was not returned.'); };
  if (!record(value) || value.schema_version !== 1 || value.status !== 'draft_only' || value.claim_id !== claimId
    || value.source_verified !== false || value.final_report !== false || value.automatic_adverse_action !== false
    || typeof value.prepared_by !== 'string' || typeof value.generated_at !== 'string' || !Number.isFinite(Date.parse(value.generated_at))
    || !strings(value.limitations) || value.limitations.length < 4 || !Array.isArray(value.items) || value.items.length > 256 || !record(value.counts)) return invalid();
  for (const item of value.items) {
    if (!record(item) || !findingShape(item.finding) || !['not_reviewed', 'recorded', 'source_changed'].includes(String(item.review_state)) || !Array.isArray(item.citations)) return invalid();
    const citations = item.citations;
    if (item.second_review !== null && item.second_review !== undefined && !validSecondReviewDisplay(item.second_review, item as FindingReviewItem)) return invalid();
    if (item.review === null) { if (item.review_state !== 'not_reviewed' || item.citations.length) return invalid(); }
    else {
      const r = item.review;
      if (!record(r) || item.review_state === 'not_reviewed' || !record(item.finding) || r.finding_id !== item.finding.finding_id || typeof r.review_id !== 'string'
        || !['needs_source_check', 'explained', 'escalate_for_review'].includes(String(r.outcome)) || typeof r.reason !== 'string' || typeof r.reviewed_by !== 'string'
        || typeof r.reviewed_at !== 'string' || !strings(r.evidence_ids) || typeof r.finding_sha256 !== 'string' || !findingShape(r.finding_snapshot) || r.source_verified !== false
        || r.evidence_ids.length !== citations.length || r.evidence_ids.some((id, n) => id !== citations[n]?.evidence_id)) return invalid();
    }
    const snapshots = record(item.review) ? item.review.citation_snapshots : undefined;
    if (snapshots !== undefined && (!Array.isArray(snapshots) || snapshots.length !== citations.length || !snapshots.every((v, i) => metadataShape(v) && v.evidence_id === citations[i]?.evidence_id))) return invalid();
    for (const [i, c] of citations.entries()) {
      if (!record(c) || typeof c.evidence_id !== 'string' || !['available_metadata', 'unavailable'].includes(String(c.availability))
        || (c.availability === 'available_metadata' && !metadataShape(c))
        || (c.availability === 'unavailable' && (c.hash !== undefined || c.evidence_class !== undefined || c.document_id !== undefined))) return invalid();
      const snapshot = Array.isArray(snapshots) ? snapshots[i] as CitationMetadata : undefined;
      if (c.comparison === undefined) { if (snapshot || c.review_metadata !== undefined) return invalid(); continue; } // older worksheet, explicitly unknown
      if (snapshot ? !metadataShape(c.review_metadata) || !sameMetadata(snapshot, c.review_metadata) : c.review_metadata !== undefined) return invalid();
      const expected = c.availability === 'unavailable' ? 'unavailable' : !snapshot ? 'not_captured' : sameMetadata(c as CitationMetadata, snapshot) ? 'unchanged_metadata' : 'metadata_changed';
      if (c.comparison !== expected) return invalid();
    }

  }
  const report = value as FindingWorksheet;
  const expected = { findings: report.items.length, not_reviewed: report.items.filter(i => i.review_state === 'not_reviewed').length,
    recorded: report.items.filter(i => i.review_state === 'recorded').length, source_changed: report.items.filter(i => i.review_state === 'source_changed').length,
    unavailable_citations: report.items.reduce((n, i) => n + i.citations.filter(c => c.availability === 'unavailable').length, 0) };
  if (Object.entries(expected).some(([key, n]) => report.counts[key as keyof typeof expected] !== n)) return invalid();
  return report;
}

export function FindingWorksheetContents({ worksheet }: { worksheet: FindingWorksheet }) {
  return <div className="mt-3 space-y-3">
    <h4 className="font-semibold">DRAFT — finding-review worksheet</h4>
    <p className="text-xs">Claim {worksheet.claim_id} · prepared by {worksheet.prepared_by} · <time dateTime={worksheet.generated_at}>{formatDateTime(worksheet.generated_at)}</time></p>
    <p>Findings: {worksheet.counts.findings} · Not reviewed: {worksheet.counts.not_reviewed} · Recorded: {worksheet.counts.recorded} · Source changed: {worksheet.counts.source_changed} · Unavailable citations: {worksheet.counts.unavailable_citations}</p>
    {(worksheet.counts.source_changed > 0 || worksheet.counts.unavailable_citations > 0 || worksheet.items.some(i => i.second_review?.outcome === 'request_reconciliation' || i.citations.some(c => c.comparison === 'metadata_changed'))) && <p role="alert" className="font-semibold text-amber-900">Reconciliation required. Do not treat this worksheet as a final report.</p>}
    {!worksheet.items.length && <p>No findings recorded. This does not verify any document.</p>}
    <FindingWorksheetFollowUps worksheet={worksheet} />
    {worksheet.items.map(item => <article key={item.finding.finding_id} className="rounded border p-3">
      <p className="break-all text-xs">Finding {item.finding.finding_id}</p><FindingReviewSummary item={item} />
      <ul className="mt-2 text-xs">{item.citations.map(c => <li key={c.evidence_id} className="break-all mt-2">
        <p>{c.evidence_id}: {c.availability === 'unavailable' ? 'Unavailable — retained reference only' : `Current metadata only · ${c.evidence_class} · ${c.hash}${c.document_id ? ` · Registered document: ${c.document_id}` : ''}`}</p>
        {c.review_metadata ? <p>At review time · {c.review_metadata.evidence_class} · {c.review_metadata.hash}{c.review_metadata.document_id ? ` · Registered document: ${c.review_metadata.document_id}` : ''}</p> : <p>Not captured at review time. Do not infer historical metadata from the current record.</p>}
        {c.comparison === 'metadata_changed' && <p className="font-semibold text-amber-900">Citation metadata changed after review. Reconciliation required.</p>}
        {c.comparison === 'unchanged_metadata' && <p>Recorded metadata matches; original bytes and custody are not authenticated.</p>}
      </li>)}</ul>
    </article>)}
    <h5 className="font-semibold">Limitations and missing report requirements</h5>
    <ul className="ml-5 list-disc text-xs">{worksheet.limitations.map((text, i) => <li key={i}>{text}</li>)}</ul>
  </div>;
}

export function FindingReviewWorksheet({ claimId, role, request }: { claimId: string; role: RoleId; request: Request }) {
  const [result, setResult] = React.useState<{ claimId: string; role: RoleId; request: Request; data?: FindingWorksheet; error?: string; busy?: boolean }>();
  const attempt = React.useRef(0);
  React.useEffect(() => () => { attempt.current++; }, [claimId, role, request]);
  const current = result?.claimId === claimId && result.role === role && result.request === request ? result : undefined;
  async function prepare() {
    const seq = ++attempt.current;
    const context = { claimId, role, request };
    setResult({ ...context, busy: true });
    try {
      const data = parseFindingWorksheet(await request(role, 'GET', `/api/v1/claims/${encodeURIComponent(claimId)}/document-finding-worksheet`), claimId);
      if (attempt.current === seq) setResult({ ...context, data });
    } catch (e) { if (attempt.current === seq) setResult({ ...context, error: safeErrorText(e, 'Worksheet could not be prepared.') }); }
  }
  function saveDownload(content: string, type: string, filename: string) {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const a = document.createElement('a'); a.href = url; a.download = filename; a.click();
    // Keep the object URL alive until the browser has started the download.
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function downloadHtml() {
    if (!current?.data) return;
    const context = current; const seq = attempt.current;
    try {
      const { findingWorksheetHtml } = await import('./FindingWorksheetHtml');
      // A role/claim/request change or new preparation must invalidate even a
      // pending lazy module load, including a scope change and return.
      if (attempt.current !== seq) return;
      saveDownload(findingWorksheetHtml(context.data, claimId), 'text/html;charset=utf-8', 'finding-review-worksheet-DRAFT.html');
    } catch (e) { if (attempt.current === seq) setResult({ ...context, error: safeErrorText(e, 'Draft HTML could not be prepared.') }); }
  }
  function download() {
    if (!current?.data) return;
    saveDownload(JSON.stringify(current.data, null, 2) + '\n', 'application/json', 'finding-review-worksheet-DRAFT.json');
  }
  return <section aria-label="Draft finding-review worksheet" className="mt-4 border-t pt-3">
    <p className="text-xs">Prepare a read-only draft for report preparation. Not a final insurer report, source verification or court-ready submission. Downloaded case data must be handled under your authorised disclosure and retention process.</p>
    <button type="button" disabled={current?.busy} onClick={() => void prepare()} className="mt-2 rounded border px-3 py-1 disabled:opacity-50">{current?.busy ? 'Preparing draft…' : 'Prepare draft worksheet'}</button>
    {current?.error && <p role="alert" className="mt-2 text-red-700">{current.error}</p>}
    {current?.data && <><FindingWorksheetContents worksheet={current.data} /><button type="button" onClick={download} className="mt-3 rounded border px-3 py-1">Download DRAFT JSON</button><button type="button" onClick={() => void downloadHtml()} className="mt-3 ml-2 rounded border px-3 py-1">Download printable DRAFT HTML</button><p className="mt-2 text-xs">Open the downloaded HTML locally to read or print using your browser. No automatic printing, upload or approval. Both downloads contain the same prepared snapshot, not a live report.</p></>}
  </section>;
}
