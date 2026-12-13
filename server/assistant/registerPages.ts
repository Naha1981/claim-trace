// ClaimTrace Assistant register lookups: the exact page each register lookup opens, and the
// signs that page must show. A register with no confirmed page cannot be looked up for real.
//
// The owner checks each register by hand and sends: the exact search page, the signs the start
// page must show (for example "the search box"), and the signs a results page must show (for
// example "a results table" or "a no-results message"). Until then every real entry stays
// unconfirmed and a real lookup on it is refused (REGISTER_NOT_CONFIRMED).
//
// What the signs do:
//  - Start page: EVERY start sign must be there, or the run reports "Page looks different".
//  - Results page: AT LEAST ONE result sign must appear, or the run reports "Page looks different".
//  - "Page looks different" pauses that register at once, and greys out "Not found" on the card.
// Signs are our own labels and selectors. Page text is never stored, only "present / missing".
import type { LookupSite } from './allowlist';

export type Sign = { kind: 'selector'; value: string; label: string } | { kind: 'text'; value: string; label: string };

export interface RegisterPage {
  id: LookupSite['id'];
  /** The exact search page. Must be on that register's own approved hosts. */
  searchPage: string | null;
  /** Optional: the exact search box on that page (otherwise the usual search box shapes). */
  searchBox?: string;
  startSigns: Sign[];
  resultSigns: Sign[];
  /** Who checked the page by hand, and when. Null = not checked; real lookups refused. */
  confirmed: { by: string; on: string } | null;
}

const unconfirmed = (id: LookupSite['id']): RegisterPage => ({ id, searchPage: null, startSigns: [], resultSigns: [], confirmed: null });

/** The six real registers. All waiting for the owner's hand check (13 Dec 2026). */
export const REGISTER_PAGES: Readonly<Record<LookupSite['id'], RegisterPage>> = Object.freeze({
  hpcsa: unconfirmed('hpcsa'),
  lpc: unconfirmed('lpc'),
  fsca: unconfirmed('fsca'),
  cipc: unconfirmed('cipc'),
  saflii: unconfirmed('saflii'),
  municipal: unconfirmed('municipal'),
});

/** A real register may be looked up only when its page is confirmed and has start and result signs. */
export function readyRegisterPage(id: LookupSite['id']): RegisterPage | null {
  const p = REGISTER_PAGES[id];
  return p && isReady(p) ? p : null;
}

/** Confirmed by hand, has an exact search page, and has at least one start sign and one result sign. */
export function isReady(p: RegisterPage): boolean {
  return !!(p.confirmed && p.searchPage && p.startSigns.length > 0 && p.resultSigns.length > 0);
}

/** TESTS ONLY: the local stand-in pages (tests/e2e/fixtures/register-sites.mjs). Never used for real sites. */
export const STAND_IN_PAGES: Readonly<Record<LookupSite['id'], RegisterPage>> = Object.freeze({
  hpcsa: {
    id: 'hpcsa', searchPage: 'https://isystems.hpcsa.co.za/iregister/', searchBox: 'input[name=q]',
    startSigns: [{ kind: 'selector', value: 'input[name=q]', label: 'search box' }],
    resultSigns: [{ kind: 'selector', value: 'table', label: 'results table' }, { kind: 'text', value: 'No results', label: 'no-results message' }],
    confirmed: { by: 'test stand-in', on: '2026-12-13' },
  },
  // The other stand-ins show a stop or a block on purpose; they have no signs.
  lpc: { id: 'lpc', searchPage: 'https://www.lpc.org.za/', startSigns: [], resultSigns: [], confirmed: { by: 'test stand-in', on: '2026-12-13' } },
  fsca: { id: 'fsca', searchPage: 'https://www.fsca.co.za/', startSigns: [], resultSigns: [], confirmed: { by: 'test stand-in', on: '2026-12-13' } },
  cipc: { id: 'cipc', searchPage: 'https://www.bizportal.gov.za/', startSigns: [], resultSigns: [], confirmed: { by: 'test stand-in', on: '2026-12-13' } },
  saflii: { id: 'saflii', searchPage: 'https://www.saflii.org/', startSigns: [], resultSigns: [], confirmed: { by: 'test stand-in', on: '2026-12-13' } },
  municipal: { id: 'municipal', searchPage: 'https://www.joburg.org.za/', startSigns: [], resultSigns: [], confirmed: { by: 'test stand-in', on: '2026-12-13' } },
});
