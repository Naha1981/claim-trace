import React from 'react';
import { authHeader } from '../lib/auth/clientAuth';
import type { RoleId } from '../lib/engine/types';
import { DocumentFindingReviewsPanel } from './DocumentFindingReviewsPanel';
import { FindingReviewWorksheet } from './FindingReviewWorksheet';
import { WorkspaceFindingClaimPicker } from './WorkspaceFindingClaimPicker';

// No static-preview success simulation: the server must verify a signed session.
async function request(role: RoleId, method: string, url: string, body?: unknown) {
  const response = await fetch(url, { method, cache: 'no-store', headers: {
    ...authHeader(), 'x-nahashield-role': role,
    ...(body === undefined ? {} : { 'Content-Type': 'application/json', 'Idempotency-Key': crypto.randomUUID() }),
  }, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw Error(data?.error?.message ?? `Workspace request failed (${response.status}).`);
  return data;
}

export function WorkspaceFindingReviewDesk({ role, sampleCaseShown = true }: { role: RoleId; sampleCaseShown?: boolean }) {
  const [input, setInput] = React.useState('');
  const [selected, setSelected] = React.useState('');
  const [error, setError] = React.useState('');
  return <section aria-label="Workspace finding review desk" className="finding-review-surface rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-900">
    <h2 className="font-semibold">Workspace finding reviews and draft worksheet</h2>
    <p className="mt-1 text-xs">{sampleCaseShown ? 'Enter an existing workspace claim ID. This is a separate workspace record, not an automatic link to the sample case above.' : 'Find or enter an independent workspace claim ID. This does not link a core sample case.'} Sign-in and full evidence access are required; no sample or preview success is substituted.</p>
    <WorkspaceFindingClaimPicker role={role} request={request} sampleCaseShown={sampleCaseShown} onSelect={id => { setInput(id); setSelected(id); setError(''); }} />
    <form className="mt-3 space-y-2" onSubmit={event => {
      event.preventDefault(); const id = input.trim();
      if (!id || id.length > 256 || /[\u0000-\u001f\u007f]/.test(id)) { setError('Enter a workspace claim ID of up to 256 characters without control characters.'); setSelected(''); return; }
      setError(''); setSelected(id);
    }}>
      <label className="block">Workspace claim ID<input required maxLength={256} value={input} onChange={event => { setInput(event.target.value); setSelected(''); setError(''); }} className="mt-1 block w-full rounded border p-2" /></label>
      <button type="submit" className="rounded border px-3 py-1">Open workspace finding reviews</button>
    </form>
    {error && <p role="alert" className="mt-2 text-red-700">{error}</p>}
    {selected && <div key={`${role}:${selected}`} className="mt-3">
      <p className="mb-2 break-all text-xs">Selected workspace record: {selected}. Record identity and permissions are checked by the server.</p>
      <DocumentFindingReviewsPanel claimId={selected} role={role} request={request} />
      <FindingReviewWorksheet claimId={selected} role={role} request={request} />
    </div>}
  </section>;
}
