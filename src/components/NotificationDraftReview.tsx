import React from 'react';
import { authHeader } from '../lib/auth/clientAuth';
import type { RoleId } from '../lib/engine/types';
import { safeErrorText } from '../lib/friendlyError';

type Draft = { notification_id: string; claim_id: string; recipient_id: string; channel: 'sms'; language: 'en'; template_id: string;
  rendered_body: string; wording_warnings: string[]; status: 'draft_requires_human_approval' | 'draft_needs_rewording' | 'draft_approved_not_sent';
  draft_sha256: string; send_disabled: true; approval_integrity: 'not_recorded' | 'recorded_metadata_matches' | 'review_required'; approved_by?: string; approved_at?: string; approved_draft_sha256?: string; approval_receipt_sha256?: string };
const ref = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0 && v.length <= 256 && !/[\u0000-\u001f\u007f]/.test(v);
const digest = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v);
export function parseNotificationDraft(value: unknown, id: string): Draft {
  const invalid = () => { throw Error('A complete disabled-delivery draft for this notification was not returned.'); };
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid();
  const v = value as Record<string, unknown>;
  if (v.notification_id !== id || ![v.notification_id, v.claim_id, v.recipient_id, v.template_id].every(ref) || v.channel !== 'sms' || v.language !== 'en' || v.send_disabled !== true
    || typeof v.rendered_body !== 'string' || !v.rendered_body.trim() || v.rendered_body.length > 16384 || !digest(v.draft_sha256)
    || !Array.isArray(v.wording_warnings) || v.wording_warnings.length > 64 || !v.wording_warnings.every(w => typeof w === 'string')
    || !['draft_requires_human_approval', 'draft_needs_rewording', 'draft_approved_not_sent'].includes(String(v.status))
    || !['not_recorded', 'recorded_metadata_matches', 'review_required'].includes(String(v.approval_integrity))) return invalid();
  if (v.approval_integrity === 'recorded_metadata_matches' && (v.status !== 'draft_approved_not_sent' || !ref(v.approved_by)
    || typeof v.approved_at !== 'string' || !Number.isFinite(Date.parse(v.approved_at)) || v.approved_draft_sha256 !== v.draft_sha256 || !digest(v.approval_receipt_sha256) || v.wording_warnings.length)) return invalid();
  if (v.approval_integrity === 'not_recorded' && (v.status === 'draft_approved_not_sent' || [v.approved_by, v.approved_at, v.approved_draft_sha256, v.approval_receipt_sha256].some(x => x !== undefined))) return invalid();
  return value as Draft;
}
async function request(role: RoleId, method: string, url: string, body?: unknown) {
  const headers = authHeader(); if (!headers.authorization) throw Error('Sign in to read or review an independent notification draft. No sample approval is substituted.');
  const response = await fetch(url, { method, cache: 'no-store', headers: { ...headers, 'x-nahashield-role': role,
    ...(body === undefined ? {} : { 'Content-Type': 'application/json', 'Idempotency-Key': crypto.randomUUID() }) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await response.json().catch(() => null);
  if (authHeader().authorization !== headers.authorization) throw Error('The signed session changed. Read the draft again.');
  if (!response.ok) throw Error(typeof data?.error?.message === 'string' ? data.error.message : `Draft review request failed (${response.status}).`);
  return data;
}

/** Independent API record, not an automatic join to the case or worksheet above. */
export function NotificationDraftReview({ role }: { role: RoleId }) {
  const session = authHeader().authorization ?? '';
  const [input, setInput] = React.useState(''); const [ack, setAck] = React.useState(false);
  const [result, setResult] = React.useState<{ id: string; role: RoleId; session: string; data?: Draft; error?: string; busy?: boolean }>();
  const attempt = React.useRef(0);
  React.useEffect(() => { setResult(undefined); setAck(false); return () => { attempt.current++; }; }, [role, session]);
  const current = result?.id === input.trim() && result.role === role && result.session === session ? result : undefined;
  async function read() {
    const id = input.trim(); const seq = ++attempt.current; setAck(false); setResult({ id, role, session, busy: true });
    try { if (!ref(id)) throw Error('Enter an independent notification ID of up to 256 characters without control characters.');
      const data = parseNotificationDraft(await request(role, 'GET', `/api/v1/notifications/${encodeURIComponent(id)}`), id);
      if (seq === attempt.current) setResult({ id, role, session, data });
    } catch (e) { if (seq === attempt.current) setResult({ id, role, session, error: safeErrorText(e, 'Draft could not be read.') }); }
  }
  async function approve() {
    if (!current?.data || !ack || current.busy || !canApprove(current.data)) return;
    const old = current.data; const id = current.id; const seq = ++attempt.current; setAck(false); setResult({ id, role, session, data: old, busy: true });
    try {
      const data = parseNotificationDraft(await request(role, 'POST', `/api/v1/notifications/${encodeURIComponent(id)}/approval`, { expected_draft_sha256: old.draft_sha256, acknowledged_not_sent: true }), id);
      if (data.status !== 'draft_approved_not_sent' || data.approval_integrity !== 'recorded_metadata_matches' || data.approved_draft_sha256 !== old.draft_sha256) throw Error('The exact reviewed wording approval was not returned. Read the draft again; no successful approval is inferred.');
      if (seq === attempt.current) setResult({ id, role, session, data });
    } catch (e) { if (seq === attempt.current) setResult({ id, role, session, error: safeErrorText(e, 'Wording approval could not be recorded.') }); }
  }
  return <section aria-label="Independent notification wording review" className="finding-review-surface rounded-xl border p-4 text-sm" style={{ backgroundColor: 'var(--ns-surface)', color: 'var(--ns-ink)' }}>
    <h2 className="font-semibold">Claimant-message draft review — wording only</h2>
    <p className="mt-2 text-xs">Enter an existing independent notification API ID. It is not automatically linked to the selected finding or sample case. Signed-in identity and full server permission are required; view roles grant no access.</p>
    <p className="mt-2 text-xs text-amber-900">This app never sends claimant messages. Wording approval is not a claim decision, source verification, legal/consent clearance, report approval or evidence of delivery. Check factual accuracy and your authorised communication process separately.</p>
    <form className="mt-3 space-y-2" onSubmit={e => { e.preventDefault(); void read(); }}><label className="block">Independent notification API ID<input maxLength={256} value={input} onChange={e => { attempt.current++; setInput(e.target.value); setResult(undefined); setAck(false); }} className="mt-1 block w-full rounded border p-2" /></label><button type="submit" disabled={current?.busy} className="rounded border px-3 py-2 disabled:opacity-50">Read notification draft</button></form>
    {current?.error && <p role="alert" className="mt-2 text-red-700">{current.error}</p>}
    {current?.data && <div aria-label="Notification draft snapshot" className="mt-3 space-y-2">
      <p className="break-all">Notification {current.data.notification_id} · Claim {current.data.claim_id} · Recipient reference {current.data.recipient_id} · SMS draft · English only</p>
      <p className="whitespace-pre-wrap break-words rounded border p-3">{current.data.rendered_body}</p><p className="break-all text-xs">Reviewed content/target fingerprint: {current.data.draft_sha256}. Local metadata consistency only, not a signature or original-source verification.</p>
      {current.data.wording_warnings.length > 0 && <p role="alert" className="text-amber-900">Wording checks flagged: {current.data.wording_warnings.join(', ')}. Approval is unavailable; no warning was cleared.</p>}
      {current.data.approval_integrity === 'review_required' && <p role="alert" className="text-amber-900">Retained approval metadata needs review. No approval is inferred or replaced.</p>}
      {current.data.status === 'draft_needs_rewording' && <p className="text-amber-900">Draft needs rewording. Read a separately corrected draft after authorised review; this panel does not edit it.</p>}
      {current.data.approval_integrity === 'recorded_metadata_matches' && <p role="status">Wording approval recorded — not sent. {current.data.approved_by} · {current.data.approved_at}. Local metadata matches this snapshot only.</p>}
      {canApprove(current.data) && <><label className="block"><input type="checkbox" checked={ack} disabled={current.busy} onChange={e => setAck(e.target.checked)} /> I reviewed this exact wording and target reference. I understand this records wording approval only and sends nothing.</label><button type="button" disabled={!ack || current.busy} className="rounded border px-3 py-2 disabled:opacity-50" onClick={() => void approve()}>Record wording approval — do not send</button></>}
      <p className="text-xs">Point-in-time draft. Read again after changes. No send, edit, claimant contact, payment or automatic approval action is available here.</p>
    </div>}
  </section>;
}
function canApprove(data: Draft) { return data.status === 'draft_requires_human_approval' && data.approval_integrity === 'not_recorded' && data.wording_warnings.length === 0; }
