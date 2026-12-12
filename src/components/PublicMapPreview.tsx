import React from 'react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Camera, Download, ExternalLink, MapPin } from 'lucide-react';
import { safeErrorText } from '../lib/friendlyError';
maplibregl.setWorkerUrl('/maplibre-worker.mjs');

// Map check: one fictional public address, an interactive open map, and a
// capture a person reviews. Styled with the app's light cards (ns-light-surface,
// which also handles dark mode). The map only gives context: it never verifies
// residence, occupancy or ownership, and never decides anything.

const LAT = -26.1885859;
const LON = 28.0425438;
const STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';
const OSM_URL = `https://www.openstreetmap.org/?mlat=${LAT.toFixed(6)}&mlon=${LON.toFixed(6)}#map=18/${LAT.toFixed(6)}/${LON.toFixed(6)}`;

export const EARLIER_CAPTURES = [
  { file: 'map-wide.png', title: 'Surrounding area', hash: '68ae4c4bc79274fe05527c707faeaee867d921b0ee694f955f728da93e73c6d7' },
  { file: 'map-close.png', title: 'Close view', hash: 'af3f2ff69004a0ae2da62dcda71edf18cbdda7033610a68543ba72b3626dd8c7' },
] as const;

const card = 'rounded-2xl border border-slate-200 bg-white ns-light-surface';
const chip = 'map-chip';
const primaryBtn = 'inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white px-4 py-2 text-sm font-bold disabled:opacity-40';
const link = 'inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:underline';

interface Capture { url: string; hash: string; at: string; center: { lat: number; lng: number }; zoom: number }

export function PublicMapPreview({ embedded = false }: { embedded?: boolean }) {
  const ref = React.useRef<HTMLDivElement>(null);
  const instance = React.useRef<maplibregl.Map | null>(null);
  const [ready, setReady] = React.useState(false);
  const [error, setError] = React.useState('');
  const [capture, setCapture] = React.useState<Capture | null>(null);
  const [note, setNote] = React.useState('');
  const [downloaded, setDownloaded] = React.useState(false);

  React.useEffect(() => {
    if (!ref.current) return;
    const map = new maplibregl.Map({ container: ref.current, style: STYLE_URL, center: [LON, LAT], zoom: 15, canvasContextAttributes: { preserveDrawingBuffer: true } });
    instance.current = map;
    new maplibregl.Marker({ color: '#047857' }).setLngLat([LON, LAT]).addTo(map);
    map.addControl(new maplibregl.NavigationControl(), 'top-right');
    map.on('idle', () => { setReady(true); document.body.dataset.mapReady = 'true'; });
    map.on('error', () => setError('Some map data did not load. A blank area is not vacant land.'));
    return () => { instance.current = null; map.remove(); };
  }, []);

  async function take() {
    try {
      const map = instance.current;
      if (!map || !ready) throw Error('Wait for the map to load.');
      const url = map.getCanvas().toDataURL('image/png');
      const bytes = await (await fetch(url)).arrayBuffer();
      const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (x) => x.toString(16).padStart(2, '0')).join('');
      setCapture({ url, hash, at: new Date().toISOString(), center: map.getCenter(), zoom: map.getZoom() });
      setDownloaded(false);
      setError('');
    } catch (e) {
      setError(safeErrorText(e));
    }
  }

  return (
    <div className={embedded ? 'space-y-4' : 'max-w-5xl mx-auto space-y-4'} aria-label="Physical address review" data-testid="map-check">
      <section className={`${card} p-4`}>
        {embedded && <h2 className="text-xl font-bold flex items-center gap-2 mb-1"><MapPin size={20} aria-hidden="true" /> Map check</h2>}
        <p className="text-sm text-slate-600 flex items-center gap-2">{!embedded && <MapPin size={16} aria-hidden="true" className="shrink-0" />}Look at the public map around a sample address, then save a view for a person to review.</p>
        <div className="flex flex-wrap gap-2 mt-3">
          <span className={chip}>Sample · Constitution Hill, Johannesburg</span>
          <span className={`${chip} amber`} data-testid="match-status">Address match: unknown</span>
          <span className={`${chip} green`}>A person decides</span>
        </div>
      </section>

      <section className={`${card} overflow-hidden`}>
        <div ref={ref} style={{ height: embedded ? 'min(55vh,460px)' : 'min(60vh,520px)' }} className="map-canvas" aria-label="Interactive public map of the sample address" />
        <div className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" disabled={!ready} onClick={take} className={primaryBtn}><Camera size={16} aria-hidden="true" /> Capture this view</button>
            <span className="text-xs text-slate-500" role="status">{ready ? 'Map ready' : 'Loading map…'}</span>
          </div>
          <a className={link} href={OSM_URL} target="_blank" rel="noopener noreferrer">Open in OpenStreetMap <ExternalLink size={12} aria-hidden="true" /></a>
        </div>
        {error && <p role="alert" className="mx-4 mb-3 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">{error}</p>}
        <p className="px-4 pb-3 text-[11px] text-slate-500">© OpenFreeMap · OpenMapTiles · OpenStreetMap contributors</p>
      </section>

      {capture && (
        <section className={`${card} p-4`} data-testid="map-capture">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-bold">Your capture</h3>
            <span className={`${chip} amber`}>Awaiting review</span>
          </div>
          <div className="grid md:grid-cols-2 gap-4 mt-3">
            <img src={capture.url} alt="Captured public map view; it does not confirm an address" className="w-full rounded-lg border border-slate-200" />
            <div className="space-y-3 text-sm">
              <label className="block font-semibold">Your observation
                <textarea className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal" rows={4} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What does the map show? What still needs checking?" />
              </label>
              <p className="text-xs text-slate-500">Stays in this browser. Download the image before you leave; it resets on reload.</p>
              <a className={primaryBtn} href={capture.url} download="SYN-ADDRESS-01-public-map.png" onClick={() => setDownloaded(true)}><Download size={16} aria-hidden="true" /> {downloaded ? 'Downloaded' : 'Download PNG'}</a>
              <details className="text-xs text-slate-600">
                <summary className="cursor-pointer font-semibold">Details</summary>
                <p className="mt-2 break-all">SHA-256 {capture.hash}</p>
                <p className="mt-1">Captured {capture.at} · centre {capture.center.lat.toFixed(5)}, {capture.center.lng.toFixed(5)} · zoom {capture.zoom.toFixed(1)}</p>
              </details>
            </div>
          </div>
        </section>
      )}

      <section className={`${card} p-4`} data-testid="earlier-captures">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="font-bold">Earlier agent captures</h3>
          <span className="text-xs text-slate-500">27 Nov 2026 · SYN-RC-004</span>
        </div>
        <div className="grid sm:grid-cols-2 gap-4 mt-3">
          {EARLIER_CAPTURES.map((o) => (
            <figure key={o.file}>
              <a href={`/address-evidence/${o.file}`} target="_blank" rel="noreferrer">
                <img className="w-full rounded-lg border border-slate-200" src={`/address-evidence/${o.file}`} alt={`${o.title}, earlier map capture of the sample address`} loading="lazy" />
              </a>
              <figcaption className="flex flex-wrap items-center justify-between gap-2 mt-2 text-sm">
                <span className="font-semibold">{o.title}</span>
                <a className={link} href={`/address-evidence/${o.file}`} download><Download size={12} aria-hidden="true" /> Original</a>
              </figcaption>
              <details className="text-xs text-slate-500 mt-1"><summary className="cursor-pointer">SHA-256</summary><p className="break-all mt-1">{o.hash}</p></details>
            </figure>
          ))}
        </div>
        <a className={`${link} mt-3`} href="/address-evidence/provenance.json" download><Download size={12} aria-hidden="true" /> Capture provenance</a>
      </section>

      <details className={`${card} p-4 text-sm`} data-testid="map-limits">
        <summary className="cursor-pointer font-semibold">Limits of this check</summary>
        <ul className="list-disc pl-5 mt-2 space-y-1 text-slate-600">
          <li>A map view is context; it does not confirm residence, occupancy or ownership.</li>
          <li>A missing building or an out-of-date map never shows an address is false.</li>
          <li>This public preview captures no street-level photos. Signed-in checks use open Panoramax or Mapillary photos. Nothing is scraped from Google.</li>
          <li>Sample address only. A real disputed address goes to an authorised reviewer with source records.</li>
          <li>Named reviewers run the hosted map agent from <a className="underline" href="/ai-agents">AI agents → Run a browser task</a>.</li>
        </ul>
      </details>
    </div>
  );
}
