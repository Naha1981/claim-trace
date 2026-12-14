// Address check. The server runs six checks on the policy address (address match, reuse on other
// claims in this organisation, address type, a building on the spot, distance from the funeral parlour,
// documents) and a named person records the review. The result is the address report: seven lines,
// each Clear, Check or High, with one sentence. The building check is the property agent (PropertyLook).
// Street View, when switched on, is shown from memory for this view and
// never stored, cached or added to the case file. Nothing here ever says the address is "verified".

import React from 'react';
import { Loader2, Camera, UserCheck, Plus, Trash2 } from 'lucide-react';
import { authHeader } from '../lib/auth/clientAuth';
import { googleAddressCheckBlock } from '../lib/auth/roleAccess';
import { safeErrorText } from '../lib/friendlyError';
import { AddressReportBlock, addressApi as api, SEVERITY_TAG, SEVERITY_TONE, type AddressReportData } from './AddressReport';
import { PropertyLook, type PropertyData } from './PropertyLook';

type Precision = 'rooftop' | 'street_range' | 'suburb_only' | 'not_resolved';
type Imagery = 'exists' | 'none' | 'address_not_resolved' | 'unavailable' | 'off';
type Decision = 'matches_schedule' | 'does_not_match' | 'cannot_tell';
type DocMatch = 'same' | 'same_street' | 'same_area' | 'different';
export interface AddressCheck {
  check_id: string; claim_ref: string; address: string; address_normalised: string; precision: Precision;
  point: { lat: number; lng: number } | null;
  imagery: { status: Imagery; pano_id: string | null; capture_date: string | null };
  address_type: { type: string; basis: string };
  parlour: null | { name: string; point: { lat: number; lng: number } | null; source: string };
  documents: Array<{ document: string; address_normalised: string; match: DocMatch }>;
  flags: string[];
  run_by: string; run_at: string;
  conclusion: null | { decision: Decision; note: string; by: string; at: string };
  property: PropertyData | null;
  verdict: string[];
  report: AddressReportData;
  address_input?: string;
  formatted_address?: string | null;
}
interface Parlour { parlour_id: string; name: string; address: string; point: { lat: number; lng: number } | null }
interface Status { configured: boolean; provider: string; sources?: { geocoder: { label: string }; address_type: { label: string }; parlour_registry: { label: string }; document_addresses: { label: string }; street_view: { enabled: boolean } }; property?: { browser: 'ready' | 'off' | 'not_installed'; browser_note: string; approved_sites: string[]; sources: Array<{ id: string; name: string; connected: boolean }>; radius_m: number } }

const IMAGERY_TONE: Record<Imagery, string> = { exists: 'bg-emerald-700 text-white ct-on-strong', none: 'bg-amber-400 text-amber-950', address_not_resolved: 'bg-slate-600 text-white ct-on-strong', unavailable: 'bg-slate-600 text-white ct-on-strong', off: 'bg-slate-600 text-white ct-on-strong' };
const IMAGERY_TAG: Record<Imagery, string> = { exists: 'Imagery', none: 'No imagery', address_not_resolved: 'No point', unavailable: 'Data gap', off: 'Street View off' };
const DECISION_TAG: Record<Decision, string> = { matches_schedule: 'Matches schedule', does_not_match: 'Does not match', cannot_tell: 'Cannot tell' };
const MATCH_TAG: Record<DocMatch, string> = { same: 'Same', same_street: 'Same street', same_area: 'Same area', different: 'Different' };
const input = 'mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm';

/** Fetches the image for this view only. Held as an in-memory blob, released when the view closes. */
function StreetViewImage({ check }: { check: AddressCheck }) {
  const [src, setSrc] = React.useState<string | null>(null);
  const [failed, setFailed] = React.useState('');
  React.useEffect(() => {
    let url: string | null = null; let live = true;
    setSrc(null); setFailed('');
    fetch(`/api/v1/address-checks/${encodeURIComponent(check.check_id)}/street-view`, { headers: authHeader(), cache: 'no-store' })
      .then(async (r) => { if (!r.ok) { const j = await r.json().catch(() => ({})); throw Error(j?.error?.message ?? `HTTP ${r.status}`); } return r.blob(); })
      .then((b) => { if (live) { url = URL.createObjectURL(b); setSrc(url); } })
      .catch((e) => { if (live) setFailed(safeErrorText(e)); });
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [check.check_id]);
  if (failed) return <p role="alert" className="text-sm text-red-700">The image could not be loaded: {failed}</p>;
  if (!src) return <div className="ct-photo-wait h-72 rounded-xl" role="img" aria-label="Street View image loading" />;
  return <img src={src} alt={`Google Street View at the geocoded point for ${check.address}`} data-testid="street-view-image" className="w-full max-w-[640px] aspect-square object-cover rounded-xl border-2 border-slate-300" />;
}

/** Document addresses: typed in as documents arrive. Up to 10 rows. */
function DocumentRows({ rows, setRows }: { rows: Array<{ document: string; address: string }>; setRows: (r: Array<{ document: string; address: string }>) => void }) {
  const set = (i: number, k: 'document' | 'address', v: string) => setRows(rows.map((r, n) => (n === i ? { ...r, [k]: v } : r)));
  return (
    <div className="space-y-2" data-testid="document-rows">
      {rows.map((r, i) => (
        <div key={i} className="grid grid-cols-1 sm:grid-cols-[10rem_1fr_auto] gap-2 items-end">
          <label className="block text-xs font-semibold">Document
            <input className={input} value={r.document} onChange={(e) => set(i, 'document', e.target.value)} placeholder="e.g. Death certificate" maxLength={60} />
          </label>
          <label className="block text-xs font-semibold">Address on the document
            <input className={input} value={r.address} onChange={(e) => set(i, 'address', e.target.value)} placeholder="As written on the document" maxLength={300} />
          </label>
          <button type="button" aria-label={`Remove document ${i + 1}`} onClick={() => setRows(rows.filter((_, n) => n !== i))} className="rounded-lg border border-slate-300 px-2 py-2 text-slate-600 hover:bg-slate-100"><Trash2 size={14} /></button>
        </div>
      ))}
      {rows.length < 10 && (
        <button type="button" onClick={() => setRows([...rows, { document: '', address: '' }])} className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 underline"><Plus size={12} />Add a document address</button>
      )}
    </div>
  );
}

export function AddressCheckResult({ check, onChange }: { check: AddressCheck; onChange: (c: AddressCheck) => void }) {
  const [note, setNote] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const [docs, setDocs] = React.useState<Array<{ document: string; address: string }> | null>(null);
  const blocked = googleAddressCheckBlock();
  const conclude = async (decision: Decision) => {
    setBusy(true); setError('');
    try { onChange(await api<AddressCheck>(`/api/v1/address-checks/${encodeURIComponent(check.check_id)}/conclusion`, { method: 'POST', body: JSON.stringify({ decision, note }) })); }
    catch (e) { setError(safeErrorText(e)); } finally { setBusy(false); }
  };
  const saveDocs = async () => {
    if (!docs) return;
    setBusy(true); setError('');
    try { onChange(await api<AddressCheck>(`/api/v1/address-checks/${encodeURIComponent(check.check_id)}/documents`, { method: 'POST', body: JSON.stringify({ documents: docs.filter((d) => d.document || d.address) }) })); setDocs(null); }
    catch (e) { setError(safeErrorText(e)); } finally { setBusy(false); }
  };
  const personTone = check.conclusion ? (check.conclusion.decision === 'matches_schedule' ? 'bg-emerald-700 text-white ct-on-strong' : check.conclusion.decision === 'does_not_match' ? 'bg-red-700 text-white ct-on-strong' : 'bg-amber-400 text-amber-950') : 'bg-blue-700 text-white ct-on-strong';
  return (
    <section className="space-y-3" data-testid="address-check-result" aria-label="Address check result">
      <AddressReportBlock report={check.report} address={check.address} meta={`${check.claim_ref || 'No claim reference'} · checked by ${check.run_by} · ${check.run_at.replace('T', ' ').slice(0, 16)} UTC`} />
      <div className="rounded-2xl border border-slate-200 bg-white ns-light-surface p-4 space-y-3">
        {check.formatted_address && <p className="text-xs text-slate-600">The map service matched: {check.formatted_address} <span>(shown now, not stored)</span></p>}
        {check.point && <p className="text-xs text-slate-600">Map point {check.point.lat.toFixed(6)}, {check.point.lng.toFixed(6)}{check.parlour?.point ? ` · parlour ${check.parlour.name} at ${check.parlour.point.lat.toFixed(5)}, ${check.parlour.point.lng.toFixed(5)}` : ''}</p>}
        {check.documents.length > 0 && (
          <ul className="text-xs space-y-1" data-testid="document-matches">
            {check.documents.map((d, i) => (
              <li key={i} className="flex flex-wrap gap-2 items-center"><span className={`rounded-full px-2 py-0.5 font-bold ${d.match === 'same' ? SEVERITY_TONE.clear : d.match === 'different' ? SEVERITY_TONE.high : SEVERITY_TONE.check}`}>{MATCH_TAG[d.match]}</span><span className="font-semibold">{d.document}</span><span className="text-slate-600">{d.address_normalised}</span></li>
            ))}
          </ul>
        )}
        {!blocked && (docs === null
          ? <button type="button" className="text-xs font-semibold text-blue-700 underline" onClick={() => setDocs(check.documents.map((d) => ({ document: d.document, address: d.address_normalised })))}>{check.documents.length ? 'Change document addresses' : 'Add document addresses'}</button>
          : (
            <div className="rounded-xl border border-slate-200 p-3 space-y-2">
              <p className="text-sm font-bold">Document addresses</p>
              <DocumentRows rows={docs} setRows={setDocs} />
              <div className="flex gap-2">
                <button type="button" disabled={busy} onClick={() => void saveDocs()} className="rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white px-3 py-1.5 text-sm font-bold disabled:opacity-40">Save documents</button>
                <button type="button" onClick={() => setDocs(null)} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm">Cancel</button>
              </div>
            </div>
          ))}
        {check.imagery.status !== 'off' && (
          <p className="flex items-start gap-3" data-testid="verdict-imagery">
            <span className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-bold whitespace-nowrap ${IMAGERY_TONE[check.imagery.status]}`}><Camera size={16} />{IMAGERY_TAG[check.imagery.status]}</span>
            <span className="text-sm pt-0.5">{check.verdict[1]}</span>
          </p>
        )}
        {check.imagery.status === 'exists' && check.imagery.pano_id && (
          <figure className="space-y-1">
            <StreetViewImage check={check} />
            <figcaption className="text-xs text-slate-600">
              Imagery © Google. Fetched live for this view and not stored. Panorama {check.imagery.pano_id}.{' '}
              <a className="underline text-blue-700" target="_blank" rel="noopener noreferrer" href={`https://www.google.com/maps/@?api=1&map_action=pano&pano=${encodeURIComponent(check.imagery.pano_id)}`}>Open this same view on Google Maps</a>
            </figcaption>
          </figure>
        )}
      </div>

      <PropertyLook check={check} onChange={onChange} blocked={blocked} />

      <div className="rounded-xl bg-slate-50 border border-slate-200 ns-light-surface p-3 space-y-2">
        <p className="text-sm font-bold">Does the property match the policy schedule?</p>
        <p className="flex items-start gap-3" data-testid="verdict-person">
          <span className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-bold whitespace-nowrap ${personTone}`}><UserCheck size={16} />{check.conclusion ? DECISION_TAG[check.conclusion.decision] : 'Needs a person'}</span>
          <span className="text-sm pt-0.5">{check.verdict[2]}</span>
        </p>
        {check.conclusion?.note && <p className="text-xs text-slate-600">Note from {check.conclusion.by}: {check.conclusion.note}</p>}
        {blocked ? <p className="text-xs text-slate-600" role="note">{blocked}</p> : (
          <>
            <label className="block text-xs font-semibold">Note (optional)
              <input className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm" value={note} onChange={(e) => setNote(e.target.value)} placeholder="What you compared, e.g. double-storey, face brick" maxLength={500} />
            </label>
            <div className="flex flex-wrap gap-2">
              <button disabled={busy || check.precision === 'not_resolved'} onClick={() => void conclude('matches_schedule')} className="rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white px-3 py-1.5 text-sm font-bold disabled:opacity-40">Matches the schedule</button>
              <button disabled={busy} onClick={() => void conclude('does_not_match')} className="rounded-lg bg-red-700 hover:bg-red-600 text-white px-3 py-1.5 text-sm font-bold disabled:opacity-40">Does not match</button>
              <button disabled={busy} onClick={() => void conclude('cannot_tell')} className="rounded-lg bg-amber-400 hover:bg-amber-300 text-amber-950 px-3 py-1.5 text-sm font-bold disabled:opacity-40">Cannot tell</button>
            </div>
            <p className="text-xs text-slate-500">Your name and the time are recorded with your answer.</p>
          </>
        )}
        {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
      </div>
    </section>
  );
}

/** The organisation's own funeral parlour list, used for the distance check. */
function ParlourList({ items, reload }: { items: Parlour[]; reload: () => void }) {
  const [name, setName] = React.useState('');
  const [address, setAddress] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const blocked = googleAddressCheckBlock();
  const add = async (ev: React.FormEvent) => {
    ev.preventDefault(); setBusy(true); setError('');
    try { await api('/api/v1/address-checks/parlours', { method: 'POST', body: JSON.stringify({ name, address }) }); setName(''); setAddress(''); reload(); }
    catch (e) { setError(safeErrorText(e)); } finally { setBusy(false); }
  };
  const remove = async (id: string) => {
    setError('');
    try { await api(`/api/v1/address-checks/parlours/${encodeURIComponent(id)}`, { method: 'DELETE' }); reload(); } catch (e) { setError(safeErrorText(e)); }
  };
  return (
    <details className="rounded-2xl border border-slate-200 bg-white ns-light-surface p-4" data-testid="parlour-list">
      <summary className="font-bold text-sm cursor-pointer">Your funeral parlour list ({items.length})</summary>
      <p className="text-xs text-slate-600 mt-2">Parlours on this list are placed on the map once, then used for the distance check on every claim. Only your organisation sees it.</p>
      {items.length > 0 && (
        <ul className="divide-y divide-slate-100 mt-2">
          {items.map((p) => (
            <li key={p.parlour_id} className="py-1.5 flex items-center gap-2 text-sm">
              <span className="flex-1 min-w-0 truncate"><span className="font-semibold">{p.name}</span>{p.address ? ` · ${p.address}` : ''}</span>
              {!blocked && <button type="button" aria-label={`Remove ${p.name}`} onClick={() => void remove(p.parlour_id)} className="text-slate-500 hover:text-red-700"><Trash2 size={14} /></button>}
            </li>
          ))}
        </ul>
      )}
      {!blocked && (
        <form onSubmit={(e) => void add(e)} className="grid grid-cols-1 sm:grid-cols-[1fr_1.4fr_auto] gap-2 items-end mt-3">
          <label className="block text-xs font-semibold">Parlour name<input required minLength={2} maxLength={120} className={input} value={name} onChange={(e) => setName(e.target.value)} /></label>
          <label className="block text-xs font-semibold">Parlour street address<input required minLength={5} maxLength={300} className={input} value={address} onChange={(e) => setAddress(e.target.value)} /></label>
          <button type="submit" disabled={busy} className="rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white px-3 py-2 text-sm font-bold disabled:opacity-40">Add parlour</button>
        </form>
      )}
      {error && <p role="alert" className="text-xs text-red-700 mt-2">{error}</p>}
    </details>
  );
}

export function GoogleAddressCheck(props: { claimId?: string }) {
  const [claimRef, setClaimRef] = React.useState(() => props.claimId ?? (typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('claim') ?? '' : ''));
  const [address, setAddress] = React.useState('');
  const [parlourId, setParlourId] = React.useState('');
  const [parlourName, setParlourName] = React.useState('');
  const [parlourAddress, setParlourAddress] = React.useState('');
  const [docs, setDocs] = React.useState<Array<{ document: string; address: string }>>([]);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const [current, setCurrent] = React.useState<AddressCheck | null>(null);
  const [earlier, setEarlier] = React.useState<AddressCheck[]>([]);
  const [parlours, setParlours] = React.useState<Parlour[]>([]);
  const [status, setStatus] = React.useState<Status | null>(null);
  const blocked = googleAddressCheckBlock();

  const loadEarlier = React.useCallback(() => {
    api<{ items: AddressCheck[] }>('/api/v1/address-checks').then((j) => setEarlier(j.items)).catch(() => setEarlier([]));
  }, []);
  const loadParlours = React.useCallback(() => {
    api<{ items: Parlour[] }>('/api/v1/address-checks/parlours').then((j) => setParlours(j.items)).catch(() => setParlours([]));
  }, []);
  React.useEffect(() => {
    loadEarlier(); loadParlours();
    api<Status>('/api/v1/address-checks/status').then(setStatus).catch(() => setStatus(null));
    // Opened from the AI room: ?check=<id> shows that check, with the property agent's screenshots.
    const openId = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('check') : null;
    if (openId && /^adc_[a-z0-9]{6,32}$/.test(openId)) api<AddressCheck>(`/api/v1/address-checks/${encodeURIComponent(openId)}`).then(setCurrent).catch((e) => setError(safeErrorText(e)));
  }, [loadEarlier, loadParlours]);

  const run = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setBusy(true); setError(''); setCurrent(null);
    const parlour = parlourId === 'other' ? (parlourName.trim() ? { name: parlourName, address: parlourAddress } : undefined) : parlourId ? { parlour_id: parlourId } : undefined;
    try {
      const c = await api<AddressCheck>('/api/v1/address-checks', { method: 'POST', body: JSON.stringify({ address, claim_ref: claimRef, parlour, documents: docs.filter((d) => d.document || d.address) }) });
      setCurrent(c); loadEarlier();
    } catch (e) { setError(safeErrorText(e)); } finally { setBusy(false); }
  };
  const update = (c: AddressCheck) => { setCurrent((p) => (p && p.check_id === c.check_id ? { ...c, formatted_address: p.formatted_address } : c)); loadEarlier(); };

  return (
    <div className="space-y-4" data-testid="google-address-check">
      <div className="rounded-2xl bg-emerald-800 text-white p-4 space-y-1">
        <h2 className="text-lg font-bold">Address check</h2>
        <p className="text-sm">Six checks on the policy address: how precisely it is found on the map, whether it appears on other claims in your organisation, what kind of place it is, whether a building stands on the spot (the property agent looks on the open map), how far it is from the funeral parlour, and whether the documents show the same address. A person then compares the property with the policy schedule.</p>
        {status?.sources && <p className="text-xs opacity-90" data-testid="address-sources">Map: {status.sources.geocoder.label}. Address type: {status.sources.address_type.label}. Parlours: {status.sources.parlour_registry.label}. Documents: {status.sources.document_addresses.label}. Street View: {status.sources.street_view.enabled ? 'on, never stored' : 'off'}.</p>}
        {status?.property && <p className="text-xs opacity-90" data-testid="property-sources-status">Property agent: browser {status.property.browser === 'ready' ? 'ready' : status.property.browser === 'off' ? 'switched off' : `not installed (${status.property.browser_note})`}; approved sites {status.property.approved_sites.join(', ')}; building data {status.property.sources.filter((x) => x.connected).map((x) => x.name).join(', ') || 'none connected'}.</p>}
      </div>
      {blocked && <p role="note" data-testid="google-address-role-note" className="text-sm text-slate-600 bg-slate-50 border border-slate-200 ns-light-surface rounded-lg px-3 py-2">{blocked}</p>}
      <form onSubmit={(e) => void run(e)} className="rounded-2xl border border-slate-200 bg-white ns-light-surface p-4 space-y-3">
        <label className="block text-sm font-semibold">Claim reference
          <input className={input} value={claimRef} onChange={(e) => setClaimRef(e.target.value)} placeholder="e.g. CLM-2026-00421" maxLength={64} />
        </label>
        <label className="block text-sm font-semibold">Policy address
          <input required minLength={5} maxLength={300} className={input} value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Street number, street, suburb, town" />
        </label>
        <label className="block text-sm font-semibold">Funeral parlour on the claim (optional)
          <select className={input} value={parlourId} onChange={(e) => setParlourId(e.target.value)} data-testid="parlour-select">
            <option value="">No parlour given</option>
            {parlours.map((p) => <option key={p.parlour_id} value={p.parlour_id}>{p.name}</option>)}
            <option value="other">A parlour not on your list…</option>
          </select>
        </label>
        {parlourId === 'other' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <label className="block text-xs font-semibold">Parlour name<input maxLength={120} className={input} value={parlourName} onChange={(e) => setParlourName(e.target.value)} /></label>
            <label className="block text-xs font-semibold">Parlour address (optional)<input maxLength={300} className={input} value={parlourAddress} onChange={(e) => setParlourAddress(e.target.value)} /></label>
          </div>
        )}
        <fieldset className="space-y-1">
          <legend className="text-sm font-semibold">Addresses on the claim documents (optional)</legend>
          <DocumentRows rows={docs} setRows={setDocs} />
        </fieldset>
        <button type="submit" disabled={busy || !!blocked} className="w-full inline-flex items-center justify-center gap-1 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white px-4 py-2 text-sm font-bold disabled:opacity-40">
          {busy && <Loader2 size={14} className="animate-spin" />} Check address
        </button>
      </form>
      {error && <p role="alert" className="text-sm text-red-700 px-1">{error}</p>}
      {current && <AddressCheckResult key={current.check_id} check={current} onChange={update} />}
      <ParlourList items={parlours} reload={loadParlours} />
      {earlier.length > 0 && (
        <section className="rounded-2xl border border-slate-200 bg-white ns-light-surface p-4">
          <h3 className="font-bold text-sm mb-2">Earlier checks in your organisation</h3>
          <ul className="divide-y divide-slate-100">
            {earlier.map((c) => (
              <li key={c.check_id} className="py-1.5 flex flex-wrap items-center gap-2 text-sm">
                <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${SEVERITY_TONE[c.report.overall]}`}>{SEVERITY_TAG[c.report.overall]}</span>
                <span className="flex-1 min-w-0 truncate">{c.claim_ref ? `${c.claim_ref} · ` : ''}{c.address}</span>
                <span className="text-xs text-slate-500">{c.conclusion ? DECISION_TAG[c.conclusion.decision] : 'Needs a person'}</span>
                <button className="text-xs underline text-blue-700" onClick={() => setCurrent(c)}>Open</button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
