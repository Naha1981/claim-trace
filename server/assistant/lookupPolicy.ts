// ClaimTrace Assistant register lookups (Phase E): the rules, kept apart from the browser so
// every rule has a plain unit test.
//
//  - A lookup may only open the six approved register sites (allowlist.ts), HTTPS, port 443,
//    exact host. Every navigation, every redirect and every sub-request is checked.
//  - A lookup stops the moment a page asks someone to sign in, solve a captcha or pay.
//    It never types a password, never solves a captcha, never pays, never downloads.
//  - A lookup only reads: it may type ONE search word into a site's search box. Nothing else.
//  - Limits: pages, seconds and runs per day are capped. Runs need a person; schedules can't.
import { APPROVED_LOOKUP_SITES, isApprovedLookupHost, type LookupSite } from './allowlist';

export type LookupStop = 'stopped_login' | 'stopped_captcha' | 'stopped_payment';
export type LookupStatus = 'queued' | 'running' | 'done' | LookupStop | 'page_changed' | 'refused_not_on_list' | 'stopped_by_person' | 'timeout' | 'failed';
export const TERMINAL: readonly LookupStatus[] = ['done', 'stopped_login', 'stopped_captcha', 'stopped_payment', 'page_changed', 'refused_not_on_list', 'stopped_by_person', 'timeout', 'failed'];

/** Why a run reported "Page looks different". Fixed codes only, never page text. */
export type PageChange = 'no_search_box' | 'results_not_shown' | 'start_sign_missing' | 'result_sign_missing';

export const LOOKUP_LIMITS = Object.freeze({ maxPages: 6, maxSeconds: 60, perDay: 40, searchMax: 80 });

export interface UrlVerdict { ok: boolean; code?: 'BAD_URL' | 'NOT_HTTPS' | 'NOT_ON_LIST' | 'CREDENTIALS_IN_URL'; host?: string; site?: LookupSite['id'] }

/** Local, non-network schemes a page may use internally (inline images, blobs, blank frames). */
const LOCAL_SCHEMES = new Set(['data:', 'blob:', 'about:']);

/** The single rule every page and every request in a lookup must pass. */
export function checkLookupUrl(raw: string): UrlVerdict {
  let u: URL;
  try { u = new URL(String(raw)); } catch { return { ok: false, code: 'BAD_URL' }; }
  if (LOCAL_SCHEMES.has(u.protocol)) return { ok: true };
  const host = u.hostname.toLowerCase().replace(/\.$/, '');
  if (u.protocol !== 'https:') return { ok: false, code: 'NOT_HTTPS', host };
  if (u.username || u.password) return { ok: false, code: 'CREDENTIALS_IN_URL', host };
  const port = u.port ? Number(u.port) : 443;
  if (!isApprovedLookupHost(host, port)) return { ok: false, code: 'NOT_ON_LIST', host };
  const site = APPROVED_LOOKUP_SITES.find((s) => s.hosts.includes(host));
  return { ok: true, host, site: site?.id };
}

/** What the browser reports about a page. Booleans and counts only: never page text. */
export interface PageSignals {
  url: string;
  status?: number;
  passwordFields: number;
  /** Elements or frames from known captcha providers or challenge pages. */
  captchaMarkers: number;
  /** Card-number, CVV or expiry fields, or known payment gateway frames. */
  paymentFields: number;
  /** Words seen in the page title or main heading (lower-case), for the sign-in and pay checks. */
  heading?: string;
}

const LOGIN_PATH = /(^|\/)(login|log-in|signin|sign-in|logon|auth|sso|oauth2?|account\/login|register\/login|wp-login\.php)(\/|$|\?|\.)/i;
const PAY_PATH = /(^|\/)(checkout|payment|pay|cart|billing)(\/|$|\?|\.)/i;
const CAPTCHA_PATH = /(^|\/)(captcha|challenge|cdn-cgi\/challenge-platform)(\/|$|\?)/i;
const LOGIN_WORDS = /\b(sign in|log in|login|enter your password)\b/i;
const PAY_WORDS = /\b(checkout|payment details|card number|pay now)\b/i;
const CAPTCHA_WORDS = /\b(captcha|verify you are human|are you a robot|checking your browser)\b/i;

/** Decides whether the run must stop on this page. Order: captcha, payment, sign-in. */
export function stopReason(s: PageSignals): LookupStop | null {
  let path = '';
  try { const u = new URL(s.url); path = `${u.pathname}${u.search}`; } catch { /* checked elsewhere */ }
  const heading = String(s.heading ?? '');
  if (s.captchaMarkers > 0 || CAPTCHA_PATH.test(path) || CAPTCHA_WORDS.test(heading)) return 'stopped_captcha';
  if (s.paymentFields > 0 || PAY_PATH.test(path) || PAY_WORDS.test(heading) || s.status === 402) return 'stopped_payment';
  if (s.passwordFields > 0 || LOGIN_PATH.test(path) || LOGIN_WORDS.test(heading) || s.status === 401) return 'stopped_login';
  return null;
}

/** The one search word a person may send to a register. Letters, digits, spaces and . - ' only. */
export function cleanSearch(raw: unknown): { ok: true; value: string } | { ok: false; error: string } {
  const v = String(raw ?? '').trim();
  if (!v) return { ok: true, value: '' };
  if (v.length > LOOKUP_LIMITS.searchMax) return { ok: false, error: `Use a search of up to ${LOOKUP_LIMITS.searchMax} characters.` };
  if (!/^[\p{L}\p{N} .'-]+$/u.test(v)) return { ok: false, error: 'Use letters, numbers, spaces, dots, dashes or apostrophes only.' };
  return { ok: true, value: v };
}

export const STOP_TEXT: Record<Exclude<LookupStatus, 'queued' | 'running'>, string> = {
  done: 'Lookup finished. Read the pages yourself and record what you found.',
  stopped_login: 'Stopped: the site asked someone to sign in. ClaimTrace never signs in. A person can continue on the site.',
  stopped_captcha: 'Stopped: the site showed a captcha. ClaimTrace never solves captchas. A person can continue on the site.',
  stopped_payment: 'Stopped: the site asked for payment. ClaimTrace never pays. A person decides what to do.',
  page_changed: 'Page looks different: ClaimTrace could not complete the search. Do not record Not found from this. Open the register yourself.',
  refused_not_on_list: 'Stopped: the site tried to send the lookup to a website that is not on the approved list.',
  stopped_by_person: 'Stopped by a person.',
  timeout: 'Stopped: the lookup took longer than the time limit.',
  failed: 'The lookup could not finish. Nothing was changed.',
};
