import React from 'react';
import { googleMapsLinks, NO_IMAGERY_NOTE } from '../lib/maps/externalLinks';

/** Two outbound links to Google Maps for these coordinates, plus an honest no-imagery note. */
export function ExternalMapLinks({ lat, lon, tone = 'light' }: { lat: number; lon: number; tone?: 'light' | 'dark' }) {
  let links: { map: string; streetView: string } | null = null;
  try { links = googleMapsLinks(lat, lon); } catch { links = null; }
  if (!links) return null;
  const a = tone === 'dark' ? 'text-emerald-300 underline' : 'text-blue-700 underline';
  const p = tone === 'dark' ? 'text-slate-300' : 'text-slate-600';
  return (
    <div className="text-xs space-y-1 mt-2" data-testid="external-map-links">
      <p className="flex flex-wrap gap-x-4 gap-y-1">
        <a className={a} href={links.map} target="_blank" rel="noopener noreferrer">Open in Google Maps (external site)</a>
        <a className={a} href={links.streetView} target="_blank" rel="noopener noreferrer">Try Google Street View (external site)</a>
      </p>
      <p className={p}>{NO_IMAGERY_NOTE}</p>
    </div>
  );
}
