import React from 'react';
import { googleMapsLinks, NO_IMAGERY_NOTE } from '../lib/maps/externalLinks';

/** One outbound link to OpenStreetMap for these coordinates, plus an honest no-imagery note. */
export function ExternalMapLinks({ lat, lon, tone = 'light' }: { lat: number; lon: number; tone?: 'light' | 'dark' }) {
  let links: { map: string; streetView: string } | null = null;
  try { links = googleMapsLinks(lat, lon); } catch { links = null; }
  if (!links) return null;
  const a = tone === 'dark' ? 'text-emerald-300 underline' : 'text-blue-700 underline';
  const p = tone === 'dark' ? 'text-slate-300' : 'text-slate-600';
  return (
    <div className="text-xs space-y-1 mt-2" data-testid="external-map-links">
      <p className="flex flex-wrap gap-x-4 gap-y-1">
        <a className={a} href={`https://www.openstreetmap.org/?mlat=${lat.toFixed(6)}&mlon=${lon.toFixed(6)}#map=19/${lat.toFixed(6)}/${lon.toFixed(6)}`} target="_blank" rel="noopener noreferrer" data-lat={lat.toFixed(6)} data-lon={lon.toFixed(6)}>Open in OpenStreetMap (external site)</a>
      </p>
      <p className={p}>{NO_IMAGERY_NOTE}</p>
    </div>
  );
}
