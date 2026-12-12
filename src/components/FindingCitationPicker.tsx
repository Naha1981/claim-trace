import React from 'react';
import type { RoleId } from '../lib/engine/types';
import { safeErrorText } from '../lib/friendlyError';
type Request = (role: RoleId, method: string, url: string, body?: unknown) => Promise<unknown>;
type CitationPage = { claim_id: string; items: { evidence_id: string }[]; page: number; page_size: number; total_count: number; has_more: boolean; source_verified: false };
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const validId = (v: unknown): v is string => typeof v === 'string' && !!v.trim() && v.length <= 256 && !/[\u0000-\u001f\u007f]/.test(v);

export function parseFindingCitationPage(value: unknown, claimId: string, page: number, query: string): CitationPage {
  const invalid = () => { throw Error('A complete citation ID list for this claim was not returned.'); };
  if (!record(value) || value.claim_id !== claimId || value.source_verified !== false || value.page !== page || value.page_size !== 10
    || !Number.isSafeInteger(value.total_count) || (value.total_count as number) < 0 || !Array.isArray(value.items) || value.items.length > 10 || typeof value.has_more !== 'boolean') return invalid();
  const result = value as CitationPage;
  const ids = result.items.map(item => record(item) && Object.keys(item).length === 1 && validId(item.evidence_id) ? item.evidence_id : '');
  if (ids.some(id => !id || !id.toLowerCase().includes(query.trim().toLowerCase())) || new Set(ids).size !== ids.length || ids.some((id, i) => i > 0 && ids[i - 1] >= id)
    || ids.length !== Math.min(10, Math.max(0, result.total_count - (page - 1) * 10)) || result.has_more !== (page * 10 < result.total_count)) return invalid();
  return result;
}

export function appendFindingCitation(text: string, id: string): string {
  const ids = text.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  if (!validId(id) || ids.some(v => !validId(v)) || new Set(ids).size !== ids.length) throw Error('Correct the existing citation IDs before adding another record.');
  if (!ids.includes(id)) ids.push(id);
  if (ids.length > 256) throw Error('Use at most 256 citation IDs. No citation was removed or replaced.');
  return ids.join('\n');
}

export function FindingCitationPicker({ claimId, role, request, disabled, onSelect }: { claimId: string; role: RoleId; request: Request; disabled: boolean; onSelect: (id: string) => void }) {
  const [query, setQuery] = React.useState('');
  const [result, setResult] = React.useState<{ claimId: string; role: RoleId; request: Request; query: string; busy?: boolean; error?: string; data?: CitationPage }>();
  const [notice, setNotice] = React.useState(''); const attempt = React.useRef(0);
  React.useEffect(() => {
    const pending = attempt; // Mutable sequence container, not a DOM ref or captured counter value.
    setResult(undefined); setNotice('');
    return () => { pending.current++; };
  }, [claimId, role, request]);
  const current = result?.claimId === claimId && result.role === role && result.request === request && result.query === query ? result : undefined;
  async function load(page: number) {
    if (disabled) return;
    const seq = ++attempt.current; const context = { claimId, role, request, query }; setResult({ ...context, busy: true }); setNotice('');
    try {
      if (query.length > 256 || /[\u0000-\u001f\u007f]/.test(query)) throw Error('Search by up to 256 characters of an evidence ID.');
      const params = new URLSearchParams({ q: query, page: String(page), page_size: '10' });
      const data = parseFindingCitationPage(await request(role, 'GET', `/api/v1/claims/${encodeURIComponent(claimId)}/finding-review-evidence?${params}`), claimId, page, query);
      if (attempt.current === seq) setResult({ ...context, data });
    } catch (e) { if (attempt.current === seq) setResult({ ...context, error: safeErrorText(e, 'Citation IDs could not be loaded.') }); }
  }
  return <section aria-label="Find citation record IDs" className="rounded border p-3 space-y-2">
    <p className="text-xs">Find existing evidence IDs on this workspace claim only. IDs are citation candidates, not source verification or a finding. Inspect the source through your authorised evidence process before citing it. Saving rechecks current metadata.</p>
    <label className="block">Search citation IDs<input value={query} maxLength={256} disabled={disabled} className="block w-full rounded border p-2" onChange={e => { attempt.current++; setQuery(e.target.value); setResult(undefined); setNotice(''); }} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void load(1); } }} /></label>
    <button type="button" disabled={disabled || current?.busy} className="rounded border px-3 py-1 disabled:opacity-50" onClick={() => void load(1)}>{current?.busy ? 'Loading citation IDs…' : 'Find same-claim citation IDs'}</button>
    {current?.error && <p role="alert" className="text-red-700">{current.error}</p>}
    {notice && <p role="status">{notice}</p>}
    {current?.data && <div className="space-y-2">
      <p role="status">{current.data.total_count} matching citation IDs · Page {current.data.page}</p>
      {!current.data.items.length && <p>No matching citation IDs on this claim. No sample or other-claim evidence was substituted.</p>}
      <ul>{current.data.items.map(item => <li key={item.evidence_id}><button type="button" disabled={disabled} className="break-all rounded border px-3 py-1 disabled:opacity-50" onClick={() => {
        if (disabled) return;
        try { onSelect(item.evidence_id); setNotice(`Citation list includes ${item.evidence_id}. Review and save explicitly; nothing has been recorded yet.`); }
        catch (e) { setNotice(safeErrorText(e, 'Citation could not be added.')); }
      }}>Add citation {item.evidence_id}</button></li>)}</ul>
      <button type="button" disabled={disabled || current.data.page <= 1} className="rounded border px-3 py-1 disabled:opacity-50" onClick={() => void load(current.data!.page - 1)}>Previous citation IDs</button>
      <button type="button" disabled={disabled || !current.data.has_more || current.data.page >= 100000} className="ml-2 rounded border px-3 py-1 disabled:opacity-50" onClick={() => void load(current.data!.page + 1)}>Next citation IDs</button>
    </div>}
  </section>;
}
