// Outbound Google Maps links for the address screens. These open Google's own site in a new tab. Nothing is
// embedded or fetched from Google by NahaShield, and no imagery is stored.

const fix = (n: number) => Number(n.toFixed(6)).toString();

export function googleMapsLinks(lat: number, lon: number): { map: string; streetView: string } {
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) throw new Error('Invalid coordinates');
  const q = `${fix(lat)},${fix(lon)}`;
  return {
    map: `https://www.google.com/maps/search/?api=1&query=${q}`,
    streetView: `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${q}`,
  };
}

export const NO_IMAGERY_NOTE =
  'Street-level imagery can be missing or out of date at any address, including this one. No free street-level imagery source is connected, so none is shown. That is a coverage gap. It says nothing about whether the address is real.';

/** The evidence-row label. "Verified Fact" only for a live licensed provider capture. Open data says what it is. */
export function evidenceLabel(verificationMode: string, evidenceMode?: string): string {
  const mode = evidenceMode ?? verificationMode;
  if (verificationMode === 'simulated' || mode === 'simulated') return 'Simulated sample, not a verified fact';
  if (mode === 'nominatim') return 'Open data record (OpenStreetMap), not proof of residence';
  if (verificationMode === 'live' && mode === 'live') return 'Verified Fact';
  return 'Simulated sample, not a verified fact';
}
