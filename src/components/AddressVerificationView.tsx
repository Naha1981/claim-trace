// P1-1 (Test 1) panel: claim -> enter address -> Verify address -> evidence
// panel. Talks to the /api/v1/maps endpoints. Every state is honest: adapter
// mode shown, SIMULATED banner when simulated, data gaps shown with innocent
// explanations, human action buttons, and "Request proof of residence"
// creates an approval card - it never sends anything.

import React from 'react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Loader2, ShieldCheck, AlertTriangle, FileText } from 'lucide-react';
import { authHeader } from '../lib/auth/clientAuth';
import { addressCheckBlock } from '../lib/auth/roleAccess';
import { InfoNote } from './Note';
import { ExternalMapLinks } from './ExternalMapLinks';
import { evidenceLabel } from '../lib/maps/externalLinks';
import { friendlyMessage, safeErrorText } from '../lib/friendlyError';
import { GoogleAddressCheck } from './GoogleAddressCheck';
import { useDataMode } from '../lib/uiSettings';

maplibregl.setWorkerUrl('/maplibre-worker.mjs');

function GeocodedMap({ lat, lon, label }: { lat: number; lon: number; label: string }) {
  const ref = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (!ref.current) return;
    const map = new maplibregl.Map({
      container: ref.current,
      style: 'https://tiles.openfreemap.org/styles/liberty',
      center: [lon, lat], zoom: 15,
    });
    new maplibregl.Marker().setLngLat([lon, lat]).addTo(map);
    map.addControl(new maplibregl.NavigationControl(), 'top-right');
    return () => map.remove();
  }, [lat, lon]);
  return (
    <div>
      <div ref={ref} style={{ height: 320 }} className="rounded-xl overflow-hidden border border-slate-200" aria-label={`Map of geocoded address: ${label}`} />
      <p className="text-xs text-slate-500 mt-1">OpenFreeMap (c) OpenMapTiles. Data (c) OpenStreetMap contributors. A map match does not confirm residence or occupancy.</p>
    </div>
  );
}

function GeocodeRecord({ g, verificationId }: { g: { lat: number; lon: number; normalized_address: string; provider?: string }; verificationId: string }) {
  const [hash, setHash] = React.useState('');
  const [at] = React.useState(() => new Date().toISOString());
  React.useEffect(() => {
    const rec = JSON.stringify({ verification_id: verificationId, address: g.normalized_address, lat: g.lat, lon: g.lon, source: g.provider ?? 'nominatim (OpenStreetMap)', captured_at: at });
    void crypto.subtle.digest('SHA-256', new TextEncoder().encode(rec)).then(b => setHash(Array.from(new Uint8Array(b)).map(x => x.toString(16).padStart(2, '0')).join('')));
  }, [g, verificationId, at]);
  return (
    <div className="text-xs mt-2 rounded-lg border border-slate-300 p-3" data-testid="geocode-evidence">
      <p className="font-semibold">Evidence record for this lookup</p>
      <p className="font-mono break-all" data-testid="geocode-sha">sha256: {hash || 'computing...'}</p>
      <p>Computed in your browser over the address, coordinates, source and capture time ({at}). It proves this record was not edited afterwards. It is not an image and does not prove the address is real.</p>
      <p><a className="underline text-blue-700" href={`https://www.mapillary.com/app/?lat=${g.lat.toFixed(6)}&lng=${g.lon.toFixed(6)}&z=17`} target="_blank" rel="noopener noreferrer">Look for street-level photos on Mapillary (free, external, coverage varies)</a> · <a className="underline text-blue-700" href={`https://api.panoramax.xyz/#focus=map&map=18/${g.lat.toFixed(6)}/${g.lon.toFixed(6)}`} target="_blank" rel="noopener noreferrer">or on Panoramax</a></p>
    </div>
  );
}

interface EvidenceRef { evidence_id: string; sha256: string; provider: string; licence: string; attribution: string; capture_time: string; image_date: string | null; mode: string }
interface Verification {
  verification_id: string; mode: 'live' | 'simulated' | 'unavailable' | 'nominatim'; banner?: string; never_a_verdict?: string;
  geocode: { lat: number; lon: number; normalized_address: string; confidence_label: string; coverage_confidence: string; provider?: string };
  street_view: { status: 'captured' | 'data_gap'; reason?: string; evidence_id?: string; provider?: string; image_url?: string; viewer_url?: string; image_date?: string | null; licence?: string; attribution?: string };
  building_footprint: { status: string; source: string; innocent_explanations: string[] };
  evidence_ids: string[]; innocent_explanations: string[]; human_actions: string[];
}

let idemCounter = 0;
const idemKey = () => `addr-${Date.now()}-${++idemCounter}`;

async function post<T>(path: string, body: unknown): Promise<T> {
  const r = await fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'idempotency-key': idemKey(), ...authHeader() },
    body: JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Error(friendlyMessage(r.status, j));
  return j as T;
}

/** Shows a sealed street-level photo. The bytes come from ClaimTrace, not from Mapillary or
 *  Panoramax, so the reviewer's browser never contacts the photo provider. */
function EvidencePhoto({ evidenceId, alt }: { evidenceId?: string; alt: string }) {
  const [src, setSrc] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (!evidenceId) return;
    let url: string | null = null; let live = true;
    fetch(`/api/v1/maps/evidence/${encodeURIComponent(evidenceId)}/image`, { headers: authHeader() })
      .then((r) => (r.ok ? r.blob() : null))
      .then((b) => { if (b && live) { url = URL.createObjectURL(b); setSrc(url); } })
      .catch(() => undefined);
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [evidenceId]);
  if (!src) return <div className="ct-photo-wait" role="img" aria-label={`${alt} (loading)`} />;
  return <img src={src} alt={alt} className="w-full max-h-72 object-cover rounded-lg border border-slate-200" />;
}

/** With a map service on the server and a signed-in user, the full address check replaces the open-data screen.
 *  Otherwise (or for signed-out visitors) the open-data screen stays and says how to switch the full check on. */
export function AddressVerificationView(props: { claimId?: string }) {
  const [google, setGoogle] = React.useState<'loading' | 'on' | 'off'>('loading');
  React.useEffect(() => {
    let live = true;
    fetch('/api/v1/address-checks/status', { headers: authHeader() })
      .then((r) => (r.ok ? r.json() : { configured: false }))
      .then((j: { configured?: boolean; signed_in?: boolean }) => { if (live) setGoogle(j.configured && j.signed_in ? 'on' : 'off'); })
      .catch(() => { if (live) setGoogle('off'); });
    return () => { live = false; };
  }, []);
  if (google === 'loading') return <div className="p-6 text-sm text-slate-500" role="status">Loading address check...</div>;
  if (google === 'on') return <div className="max-w-2xl mx-auto p-4"><GoogleAddressCheck claimId={props.claimId} /></div>;
  return (
    <>
      <p role="note" data-testid="google-check-off" className="max-w-2xl mx-auto mt-4 text-xs text-slate-600 bg-slate-50 border border-slate-200 ns-light-surface rounded-lg px-3 py-2">
        The full address check (five checks and the address report, then a person's review) is used when you are signed in and the server has a map service: GOOGLE_MAPS_API_KEY, the free OpenStreetMap service (CLAIMTRACE_GEOCODER=osm, the default on a live server), or an outside geocoder. Until then this open-data lookup is used.
      </p>
      <OpenDataAddressCheck {...props} />
    </>
  );
}

function OpenDataAddressCheck(props: { claimId?: string }) {
  const [claimId, setClaimId] = React.useState(props.claimId ?? '');
  const insurer = useDataMode() === 'insurer';
  const [address, setAddress] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  // Say up front when the signed-in role may not run a check, instead of refusing after the click.
  const blocked = addressCheckBlock();
  const [error, setError] = React.useState('');
  const [result, setResult] = React.useState<Verification | null>(null);
  const [evidence, setEvidence] = React.useState<EvidenceRef[]>([]);
  const [draftNote, setDraftNote] = React.useState('');

  const verify = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setBusy(true); setError(''); setResult(null); setEvidence([]); setDraftNote('');
    try {
      const v = await post<Verification & { status?: string; reason?: string }>(`/api/v1/claims/${encodeURIComponent(claimId || 'clm_walkthrough')}/address-verification`, { address });
      if (v.status === 'data_gap' || !v.geocode) {
        setError(`${v.reason ?? 'The address could not be matched.'} This is a data gap, not a finding. A person checks the address against source records.`);
        return;
      }
      setResult(v);
      const refs = await Promise.all(v.evidence_ids.map(async (id) => {
        const r = await fetch(`/api/v1/maps/evidence/${id}`, { headers: authHeader() });
        return r.ok ? (await r.json()) as EvidenceRef : null;
      }));
      setEvidence(refs.filter((e): e is EvidenceRef => e !== null));
    } catch (e) {
      setError(safeErrorText(e));
    } finally { setBusy(false); }
  };

  const requestProof = async () => {
    if (!result) return;
    // F-21: on an insurer's own data the draft belongs to a real claim in the book.
    if (insurer && !claimId.trim()) { setError('Type the claim number first. The draft is filed against that claim.'); return; }
    setBusy(true); setError('');
    try {
      await post(`/api/v1/claims/${encodeURIComponent(claimId.trim() || 'clm_walkthrough')}/request-proof-of-residence`, {});
      setDraftNote('Approval card created. It is a draft: a person approves the wording and sends it from the insurer\'s own systems. ClaimTrace never sends it.');
    } catch (e) { setError(safeErrorText(e)); }
    finally { setBusy(false); }
  };

  return (
    <div className="max-w-2xl mx-auto space-y-4 p-4">
      <div className="ct-inline-note text-sm text-slate-600">It never labels an address; a person decides every next step.
        <InfoNote title="How the address check works"><p>The address is found on OpenStreetMap. ClaimTrace records the map point, any building outline nearby and, where one exists, an openly licensed street-level photo from Panoramax or Mapillary. Each item is sealed with a SHA-256 hash.</p><p>A failed lookup or a missing photo is a data gap, not a finding. Nothing is taken from Google.</p></InfoNote>
      </div>

      {blocked && <p role="note" data-testid="address-role-note" className="text-sm text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">{blocked}</p>}
      <form onSubmit={(e) => void verify(e)} className="rounded-2xl border border-slate-200 bg-white ns-light-surface p-4 space-y-3">
        <label className="block text-sm font-semibold">
          Claim reference
          <input className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            value={claimId} onChange={(e) => setClaimId(e.target.value)} placeholder="e.g. CLM-2026-00421 (sample)" />
        </label>
        <label className="block text-sm font-semibold">
          Address
          <input required className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Street address to verify" />
        </label>
        <button type="button" data-testid="sample-address" className="text-xs underline text-slate-600" onClick={() => { setAddress('1 Adderley Street, Cape Town'); if (!claimId) setClaimId('CLM-2026-00421'); }}>Use a sample address that OpenStreetMap can find</button>
        <p className="text-xs text-slate-500">A found address shows the open map, an open street-level photo where one exists, and a SHA-256 of each record.</p>
        <button type="submit" disabled={busy || !!blocked}
          className="w-full inline-flex items-center justify-center gap-1 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white px-4 py-2 text-sm font-bold disabled:opacity-40">
          {busy && <Loader2 size={14} className="animate-spin" />} Verify address
        </button>
      </form>

      {error && <p role="alert" className="text-sm text-red-600 px-1">{error}</p>}

      {result && (
        <div className="space-y-4">
          {result.mode === 'simulated' && (
            <p role="note" className="text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
              SIMULATED results. No live map provider is configured on this server; the data below is a labelled
              stand-in so the workflow can be reviewed end to end.
            </p>
          )}

          {result.mode === 'nominatim' && (
            <p role="note" className="text-xs text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
              Live open data: the address was matched by OpenStreetMap Nominatim and buildings come from OpenStreetMap. Nothing here is simulated. A map match does not confirm residence.
            </p>
          )}

          <div className="rounded-2xl border border-slate-200 bg-white ns-light-surface p-4 space-y-2 text-sm">
            <h3 className="font-bold">Where the address resolves</h3>
            <p>{result.geocode.normalized_address}</p>
            <p className="text-xs text-slate-600">
              {result.geocode.lat.toFixed(5)}, {result.geocode.lon.toFixed(5)} · geocoder confidence {result.geocode.confidence_label} · {result.mode === 'simulated' ? 'stand-in coordinates, not a real geocode' : `source ${result.geocode.provider ?? result.mode}`}
            </p>
            <GeocodedMap lat={result.geocode.lat} lon={result.geocode.lon} label={result.geocode.normalized_address} />
            <ExternalMapLinks lat={result.geocode.lat} lon={result.geocode.lon} />
            <GeocodeRecord g={result.geocode} verificationId={result.verification_id} />
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white ns-light-surface p-4 space-y-2 text-sm">
            <h3 className="font-bold">Street-level imagery</h3>
            {result.street_view.status === 'captured' ? (
              result.street_view.image_url ? (
                <figure className="space-y-1" data-testid="street-level-capture">
                  <EvidencePhoto evidenceId={result.street_view.evidence_id} alt={`Street-level photo near the address from ${result.street_view.provider}`} />
                  <figcaption className="text-xs text-slate-600">{result.street_view.provider}{result.street_view.image_date ? ` · taken ${result.street_view.image_date}` : ''} · {result.street_view.licence} · {result.street_view.attribution}. Sealed in the Evidence Vault. A photo nearby does not prove anyone lives here. {result.street_view.viewer_url && <a className="underline" href={result.street_view.viewer_url} target="_blank" rel="noopener noreferrer">Open the original</a>}</figcaption>
                </figure>
              ) : (
                <p className="flex items-center gap-1"><ShieldCheck size={14} className="text-emerald-700" /> {result.mode === 'live' ? 'Imagery captured and sealed into the Evidence Vault (hash below).' : 'Simulated stand-in record sealed into the Evidence Vault (hash below). This is not real imagery of the address.'} Image date: {evidence[0]?.image_date ?? 'not supplied by the provider'}.</p>
              )
            ) : (
              <p className="flex items-start gap-1"><AlertTriangle size={14} className="mt-0.5 text-amber-600" /> {result.street_view.reason} This is a data gap, not a finding.</p>
            )}
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white ns-light-surface p-4 space-y-2 text-sm">
            <h3 className="font-bold">Building footprint</h3>
            <p>{result.building_footprint.status === 'found' ? 'A building footprint exists at these coordinates.' : `No building outline found in the source data at these coordinates. That is a data gap, not a finding about the address.`} <span className="text-xs text-slate-500">Source: {result.building_footprint.source}.</span></p>
          </div>

          {result.innocent_explanations.length > 0 && (
            <div className="rounded-2xl border border-slate-200 bg-white ns-light-surface p-4 space-y-1 text-sm">
              <h3 className="font-bold">Ordinary explanations to keep in mind</h3>
              <ul className="list-disc pl-5 text-xs text-slate-700 space-y-0.5">
                {result.innocent_explanations.map((x) => <li key={x}>{x}</li>)}
              </ul>
            </div>
          )}

          {evidence.length > 0 && (
            <div className="rounded-2xl border border-slate-200 bg-white ns-light-surface p-4 space-y-2 text-sm">
              <h3 className="font-bold flex items-center gap-1"><FileText size={14} /> Evidence sealed</h3>
              {evidence.map((e) => (
                <div key={e.evidence_id} className="text-xs border-t border-slate-100 pt-2">
                  <p className="font-mono break-all">sha256: {e.sha256}</p>
                  <p className="text-slate-600">{e.provider} · {e.licence} · {e.attribution} · captured {e.capture_time} · image date {e.image_date ?? 'unknown'} · {evidenceLabel(result.mode, e.mode)}</p>
                </div>
              ))}
            </div>
          )}

          <div className="rounded-2xl border border-slate-200 bg-white ns-light-surface p-4 space-y-2">
            <h3 className="font-bold text-sm">Next step - a person decides</h3>
            <div className="flex gap-2 flex-wrap">
              <button onClick={() => void requestProof()} disabled={busy}
                className="rounded-lg bg-slate-800 text-white px-3 py-1.5 text-sm font-bold disabled:opacity-40">
                Request proof of residence
              </button>
            </div>
            {draftNote && <p role="status" className="text-xs text-emerald-700">{draftNote}</p>}
            <p className="text-xs text-slate-500">{result.never_a_verdict}</p>
          </div>
        </div>
      )}
    </div>
  );
}
