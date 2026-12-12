import React from 'react';
import type { RoleId } from '../lib/engine/types';
import { safeErrorText } from '../lib/friendlyError';
type Request = (role: RoleId, method: string, url: string, body?: unknown) => Promise<unknown>;
export type FindingClaimPage = { items: { claim_id: string }[]; page: number; page_size: number; total_count: number; has_more: boolean };
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
export function parseFindingClaimPage(value: unknown, page: number, query: string): FindingClaimPage {
  if (!record(value) || value.page !== page || value.page_size !== 10 || !Number.isSafeInteger(value.total_count) || (value.total_count as number) < 0
    || !Array.isArray(value.items) || value.items.length > 10 || typeof value.has_more !== 'boolean') throw Error('Workspace record list was incomplete or inconsistent.');
  const result = value as FindingClaimPage;
  const ids = result.items.map(item => record(item) && Object.keys(item).length === 1 && typeof item.claim_id === 'string' ? item.claim_id : '');
  if (ids.some(id => !id.trim() || id.length > 256 || /[\u0000-\u001f\u007f]/.test(id) || !id.toLowerCase().includes(query.trim().toLowerCase()))
    || new Set(ids).size !== ids.length || ids.some((id, i) => i > 0 && ids[i - 1] >= id)
    || ids.length !== Math.min(10, Math.max(0, result.total_count - (page - 1) * 10))
    || result.has_more !== (page * 10 < result.total_count)) throw Error('Workspace record list was incomplete or inconsistent.');
  return result;
}

export function WorkspaceFindingClaimPicker({ role, request, onSelect, sampleCaseShown = true }: { role: RoleId; request: Request; onSelect: (id: string) => void; sampleCaseShown?: boolean }) {
  const [query, setQuery] = React.useState('');
  const [result, setResult] = React.useState<{ role: RoleId; request: Request; query: string; busy?: boolean; data?: FindingClaimPage; error?: string }>();
  const attempt = React.useRef(0);
  React.useEffect(() => {
    // Discard cached pages as well as in-flight responses on a scope change.
    // Returning to an earlier role must require another signed server read.
    setResult(undefined);
    return () => { attempt.current++; };
  }, [role, request]);
  const current = result?.role === role && result.request === request && result.query === query ? result : undefined;
  async function load(page: number) {
    const seq = ++attempt.current; const context = { role, request, query };
    setResult({ ...context, busy: true });
    try {
      if (query.length > 256 || /[\u0000-\u001f\u007f]/.test(query)) throw Error('Search by up to 256 characters of a workspace claim ID.');
      const params = new URLSearchParams({ q: query, page: String(page), page_size: '10' });
      const data = parseFindingClaimPage(await request(role, 'GET', `/api/v1/finding-review-claims?${params}`), page, query);
      if (attempt.current === seq) setResult({ ...context, data });
    } catch (e) { if (attempt.current === seq) setResult({ ...context, error: safeErrorText(e, 'Workspace records could not be loaded.') }); }
  }
  return <section aria-label="Find workspace review records" className="mt-3 rounded border p-3">
    <p className="text-xs">List workspace IDs permitted by your signed session. No names, policy details or amounts are included. {sampleCaseShown ? 'Selecting an ID does not link it to the sample case above.' : 'Selecting an ID opens that workspace record only; it does not join it to any sample case.'}</p>
    <form onSubmit={e => { e.preventDefault(); void load(1); }} className="mt-2 space-y-2">
      <label className="block">Search workspace claim IDs<input value={query} maxLength={256} onChange={e => { attempt.current++; setQuery(e.target.value); setResult(undefined); }} className="mt-1 block w-full rounded border p-2" /></label>
      <button type="submit" disabled={current?.busy} className="rounded border px-3 py-1 disabled:opacity-50">{current?.busy ? 'Loading permitted records…' : 'Find permitted workspace records'}</button>
    </form>
    {current?.error && <p role="alert" className="mt-2 text-red-700">{current.error}</p>}
    {current?.data && <div className="mt-2 space-y-2">
      <p role="status">{current.data.total_count} matching workspace records · Page {current.data.page}</p>
      {!current.data.items.length && <p>No permitted matching records on this page. No sample record was substituted.</p>}
      <ul>{current.data.items.map(item => <li key={item.claim_id}><button type="button" className="break-all rounded border px-3 py-1 my-1" onClick={() => onSelect(item.claim_id)}>Select workspace record {item.claim_id}</button></li>)}</ul>
      <button type="button" disabled={current.data.page <= 1} className="rounded border px-3 py-1 disabled:opacity-50" onClick={() => void load(current.data!.page - 1)}>Previous workspace records</button>
      <button type="button" disabled={!current.data.has_more || current.data.page >= 100000} className="ml-2 rounded border px-3 py-1 disabled:opacity-50" onClick={() => void load(current.data!.page + 1)}>Next workspace records</button>
    </div>}
  </section>;
}
