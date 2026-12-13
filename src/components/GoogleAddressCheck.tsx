// Address check against Google Maps Platform. The server makes three calls (geocode, Street View
// metadata, and the image only when imagery exists). The image is shown from memory for this view
// and never stored, cached or added to the case file. The result states how precisely the address
// matched, whether imagery exists and from when, and whether a named person compared the property
// with the policy schedule. It never says the address is "verified".

import React from 'react';
import { Loader2, MapPin, Camera, UserCheck } from 'lucide-react';
import { authHeader } from '../lib/auth/clientAuth';
import { googleAddressCheckBlock } from '../lib/auth/roleAccess';
import { friendlyMessage, safeErrorText } from '../lib/friendlyError';

type Precision = 'rooftop' | 'street_range' | 'suburb_only' | 'not_resolved';
type Imagery = 'exists' | 'none' | 'address_not_resolved' | 'unavailable';
type Decision = 'matches_schedule' | 'does_not_match' | 'cannot_tell';
export interface AddressCheck {
  check_id: string; claim_ref: string; address_input: string; precision: Precision;
  point: { lat: number; lng: number } | null;
  imagery: { status: Imagery; pano_id: string | null; capture_date: string | null };
  run_by: string; run_at: string;
  conclusion: null | { decision: Decision; note: string; by: string; at: string };
  verdict: string[];
  formatted_address?: string | null;
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(path, { ...init, headers: { 'content-type': 'application/json', ...authHeader(), ...(init?.headers ?? {}) } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Error(j?.error?.message ?? friendlyMessage(r.status, j));
  return j as T;
}

const PRECISION_TONE: Record<Precision, string> = {
  rooftop: 'bg-emerald-700 text-white', street_range: 'bg-amber-500 text-slate-900',
  suburb_only: 'bg-orange-600 text-white', not_resolved: 'bg-slate-600 text-white',
};
const PRECISION_TAG: Record<Precision, string> = { rooftop: 'Rooftop', street_range: 'Street range', suburb_only: 'Suburb only', not_resolved: 'Not resolved' };
const IMAGERY_TONE: Record<Imagery, string> = { exists: 'bg-emerald-700 text-white', none: 'bg-amber-500 text-slate-900', address_not_resolved: 'bg-slate-600 text-white', unavailable: 'bg-slate-600 text-white' };
const IMAGERY_TAG: Record<Imagery, string> = { exists: 'Imagery', none: 'No imagery', address_not_resolved: 'No point', unavailable: 'Data gap' };
const DECISION_TAG: Record<Decision, string> = { matches_schedule: 'Matches schedule', does_not_match: 'Does not match', cannot_tell: 'Cannot tell' };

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
  return <img src={src} alt={`Google Street View at the geocoded point for ${check.address_input}`} data-testid="street-view-image" className="w-full max-w-[640px] aspect-square object-cover rounded-xl border-2 border-slate-300" />;
}

export function AddressCheckResult({ check, onChange }: { check: AddressCheck; onChange: (c: AddressCheck) => void }) {
  const [note, setNote] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const blocked = googleAddressCheckBlock();
  const conclude = async (decision: Decision) => {
    setBusy(true); setError('');
    try { onChange(await api<AddressCheck>(`/api/v1/address-checks/${encodeURIComponent(check.check_id)}/conclusion`, { method: 'POST', body: JSON.stringify({ decision, note }) })); }
    catch (e) { setError(safeErrorText(e)); } finally { setBusy(false); }
  };
  const tags = [
    { icon: <MapPin size={16} />, tone: PRECISION_TONE[check.precision], tag: PRECISION_TAG[check.precision], line: check.verdict[0], id: 'verdict-precision' },
    { icon: <Camera size={16} />, tone: IMAGERY_TONE[check.imagery.status], tag: IMAGERY_TAG[check.imagery.status], line: check.verdict[1], id: 'verdict-imagery' },
    { icon: <UserCheck size={16} />, tone: check.conclusion ? (check.conclusion.decision === 'matches_schedule' ? 'bg-emerald-700 text-white' : check.conclusion.decision === 'does_not_match' ? 'bg-red-700 text-white' : 'bg-amber-500 text-slate-900') : 'bg-blue-700 text-white', tag: check.conclusion ? DECISION_TAG[check.conclusion.decision] : 'Needs a person', line: check.verdict[2], id: 'verdict-person' },
  ];
  return (
    <section className="rounded-2xl border-2 border-slate-200 bg-white ns-light-surface p-4 space-y-4" data-testid="address-check-result" aria-label="Address check result">
      <header className="space-y-0.5">
        <p className="text-xs uppercase tracking-wide text-slate-500">{check.claim_ref || 'No claim reference'} · checked by {check.run_by} · {check.run_at.replace('T', ' ').slice(0, 16)} UTC</p>
        <h3 className="text-lg font-bold">{check.address_input}</h3>
        {check.formatted_address && <p className="text-sm text-slate-600">Google matched: {check.formatted_address} <span className="text-xs">(shown now, not stored)</span></p>}
      </header>
      <ul className="space-y-2">
        {tags.map((t) => (
          <li key={t.id} className="flex items-start gap-3" data-testid={t.id}>
            <span className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-bold whitespace-nowrap ${t.tone}`}>{t.icon}{t.tag}</span>
            <span className="text-sm pt-0.5">{t.line}</span>
          </li>
        ))}
      </ul>
      {check.point && <p className="text-xs text-slate-600">Geocoded point {check.point.lat.toFixed(6)}, {check.point.lng.toFixed(6)}</p>}

      {check.imagery.status === 'exists' && check.imagery.pano_id && (
        <figure className="space-y-1">
          <StreetViewImage check={check} />
          <figcaption className="text-xs text-slate-600">
            Imagery © Google. Fetched live for this view and not stored. Panorama {check.imagery.pano_id}.{' '}
            <a className="underline text-blue-700" target="_blank" rel="noopener noreferrer" href={`https://www.google.com/maps/@?api=1&map_action=pano&pano=${encodeURIComponent(check.imagery.pano_id)}`}>Open this same view on Google Maps</a>
          </figcaption>
        </figure>
      )}

      <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-2">
        <p className="text-sm font-bold">Does the property match the policy schedule?</p>
        {check.conclusion?.note && <p className="text-xs text-slate-700">Note from {check.conclusion.by}: {check.conclusion.note}</p>}
        {blocked ? <p className="text-xs text-slate-600" role="note">{blocked}</p> : (
          <>
            <label className="block text-xs font-semibold">Note (optional)
              <input className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm" value={note} onChange={(e) => setNote(e.target.value)} placeholder="What you compared, e.g. double-storey, face brick" maxLength={500} />
            </label>
            <div className="flex flex-wrap gap-2">
              <button disabled={busy || check.precision === 'not_resolved'} onClick={() => void conclude('matches_schedule')} className="rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white px-3 py-1.5 text-sm font-bold disabled:opacity-40">Matches the schedule</button>
              <button disabled={busy} onClick={() => void conclude('does_not_match')} className="rounded-lg bg-red-700 hover:bg-red-600 text-white px-3 py-1.5 text-sm font-bold disabled:opacity-40">Does not match</button>
              <button disabled={busy} onClick={() => void conclude('cannot_tell')} className="rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-900 px-3 py-1.5 text-sm font-bold disabled:opacity-40">Cannot tell</button>
            </div>
            <p className="text-xs text-slate-500">Your name and the time are recorded with your answer.</p>
          </>
        )}
        {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
      </div>
    </section>
  );
}

export function GoogleAddressCheck(props: { claimId?: string }) {
  const [claimRef, setClaimRef] = React.useState(props.claimId ?? '');
  const [address, setAddress] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const [current, setCurrent] = React.useState<AddressCheck | null>(null);
  const [earlier, setEarlier] = React.useState<AddressCheck[]>([]);
  const blocked = googleAddressCheckBlock();

  const loadEarlier = React.useCallback(() => {
    api<{ items: AddressCheck[] }>('/api/v1/address-checks').then((j) => setEarlier(j.items)).catch(() => setEarlier([]));
  }, []);
  React.useEffect(() => { loadEarlier(); }, [loadEarlier]);

  const run = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setBusy(true); setError(''); setCurrent(null);
    try {
      const c = await api<AddressCheck>('/api/v1/address-checks', { method: 'POST', body: JSON.stringify({ address, claim_ref: claimRef }) });
      setCurrent(c); loadEarlier();
    } catch (e) { setError(safeErrorText(e)); } finally { setBusy(false); }
  };
  const update = (c: AddressCheck) => { setCurrent((p) => (p && p.check_id === c.check_id ? { ...c, formatted_address: p.formatted_address } : c)); loadEarlier(); };

  return (
    <div className="space-y-4" data-testid="google-address-check">
      <div className="rounded-2xl bg-emerald-800 text-white p-4">
        <h2 className="text-lg font-bold">Address check · Google Maps</h2>
        <p className="text-sm">Matches the policy address to a point, checks for Street View imagery there, and asks a person to compare the property with the policy schedule. The Street View image is never stored.</p>
      </div>
      {blocked && <p role="note" data-testid="google-address-role-note" className="text-sm text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">{blocked}</p>}
      <form onSubmit={(e) => void run(e)} className="rounded-2xl border border-slate-200 bg-white ns-light-surface p-4 space-y-3">
        <label className="block text-sm font-semibold">Claim reference
          <input className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" value={claimRef} onChange={(e) => setClaimRef(e.target.value)} placeholder="e.g. CLM-2026-00421" maxLength={64} />
        </label>
        <label className="block text-sm font-semibold">Policy address
          <input required minLength={5} maxLength={300} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Street number, street, suburb, town" />
        </label>
        <button type="submit" disabled={busy || !!blocked} className="w-full inline-flex items-center justify-center gap-1 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white px-4 py-2 text-sm font-bold disabled:opacity-40">
          {busy && <Loader2 size={14} className="animate-spin" />} Check address
        </button>
      </form>
      {error && <p role="alert" className="text-sm text-red-700 px-1">{error}</p>}
      {current && <AddressCheckResult key={current.check_id} check={current} onChange={update} />}
      {earlier.length > 0 && (
        <section className="rounded-2xl border border-slate-200 bg-white ns-light-surface p-4">
          <h3 className="font-bold text-sm mb-2">Earlier checks in your organisation</h3>
          <ul className="divide-y divide-slate-100">
            {earlier.map((c) => (
              <li key={c.check_id} className="py-1.5 flex flex-wrap items-center gap-2 text-sm">
                <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${PRECISION_TONE[c.precision]}`}>{PRECISION_TAG[c.precision]}</span>
                <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${IMAGERY_TONE[c.imagery.status]}`}>{IMAGERY_TAG[c.imagery.status]}</span>
                <span className="flex-1 min-w-0 truncate">{c.claim_ref ? `${c.claim_ref} · ` : ''}{c.address_input}</span>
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
