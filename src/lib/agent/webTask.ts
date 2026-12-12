/**
 * Open-ended web tasks from chat: the manager asks a bot to go check or read
 * something on the public web. The bot answers with a proposal card listing
 * every step before anything runs. The run executes read-only steps only
 * (open a public page, read it, pull an answer out). Submit-type actions -
 * forms, logins, posts, purchases - are never part of a plan; if the ask
 * needs one, the plan says so and stops. No credentials, no spend, no
 * external contact. Proof: SHA-256 of what was read, posted back to the room.
 *
 * Runs in the browser against CORS-open public pages. Where a page refuses a
 * browser read, the run says so honestly and stops; on the static preview it
 * falls back to a clearly labelled sample read.
 */

export interface WebTaskStep {
  action: 'open' | 'read' | 'extract';
  detail: string;
  url?: string;
}

export interface WebTaskPlan {
  goal: string;
  url: string;
  steps: WebTaskStep[];
  readOnly: true;
  blockedNote?: string;
}

export interface WebTaskResult {
  url: string;
  finalUrl: string;
  title: string;
  excerpt: string;
  sha256: string;
  fetchedAt: string;
  sample: boolean;
}

const URL_RE = /https?:\/\/[^\s)"']+/i;

/** Pure: map a chat message to an open-ended web task plan, or null. */
export function planWebTask(text: string): WebTaskPlan | null {
  const t = text.trim();
  const m = t.match(URL_RE);
  const asksWeb = /\b(go to|open|check|read|look at|visit|browse|what does|what's on|have a look)\b/i.test(t);
  if (!m || !asksWeb) return null;
  let url = m[0].replace(/[.,;!?]+$/, '');
  if (!/^https:\/\//i.test(url)) {
    if (/^http:\/\//i.test(url)) url = url.replace(/^http:\/\//i, 'https://');
  }
  let host = '';
  try {
    host = new URL(url).hostname;
  } catch {
    return null;
  }
  if (!host || host === 'localhost' || /^(\d{1,3}\.){3}\d{1,3}$/.test(host)) return null;

  const needsSubmit = /\b(log ?in|sign ?in|submit|send|post|fill|buy|pay|book|register|comment|message)\b/i.test(t);
  const goal = t.length > 140 ? t.slice(0, 137) + '...' : t;
  const steps: WebTaskStep[] = [
    { action: 'open', detail: 'Open ' + url, url },
    { action: 'read', detail: 'Read the page text (title and main content)' },
    { action: 'extract', detail: 'Pull out the answer to: "' + goal + '"' },
  ];
  return {
    goal,
    url,
    steps,
    readOnly: true,
    blockedNote: needsSubmit
      ? 'The ask mentions a submit-type action (login, form, post, payment). This run stays read-only: it opens and reads only, and never fills, sends or buys anything.'
      : undefined,
  };
}

async function sha256Text(s: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

function htmlToText(html: string): { title: string; text: string } {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script,style,noscript').forEach((n) => n.remove());
  const title = (doc.querySelector('title')?.textContent || '').trim();
  const text = (doc.body?.textContent || '').replace(/\s+/g, ' ').trim();
  return { title, text };
}

/** Execute the read-only plan. Throws with a plain reason when it cannot. */
export async function runWebTask(plan: WebTaskPlan): Promise<WebTaskResult> {
  const fetchedAt = new Date().toISOString();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12000);
  try {
    const res = await fetch(plan.url, { signal: ctrl.signal, headers: { accept: 'text/html' } });
    if (!res.ok) throw Error('PAGE_HTTP_' + res.status);
    const html = (await res.text()).slice(0, 500000);
    const { title, text } = htmlToText(html);
    if (!text) throw Error('PAGE_EMPTY');
    return {
      url: plan.url,
      finalUrl: res.url || plan.url,
      title: title || '(no title)',
      excerpt: text.slice(0, 800),
      sha256: await sha256Text(html),
      fetchedAt,
      sample: false,
    };
  } catch (e) {
    // CORS or network refusal: an honest stop, not a fake result.
    const msg = e instanceof Error ? e.message : String(e);
    throw Error(/abort/i.test(msg) ? 'PAGE_TIMEOUT' : /PAGE_/.test(msg) ? msg : 'PAGE_NOT_BROWSER_READABLE');
  } finally {
    clearTimeout(timer);
  }
}

/** Labelled sample read for hosts where the live fetch cannot run. */
export async function sampleWebTaskResult(plan: WebTaskPlan): Promise<WebTaskResult> {
  const fetchedAt = new Date().toISOString();
  const text = 'Sample read of ' + plan.url + ' - SYNTHETIC / FICTIONAL TEST DATA. On this preview host the page could not be read live from the browser, so this card shows the shape of the evidence the live run posts: page title, excerpt, fetch time and SHA-256 of the bytes read.';
  return {
    url: plan.url,
    finalUrl: plan.url,
    title: 'Sample page title (fictional)',
    excerpt: text,
    sha256: await sha256Text(text),
    fetchedAt,
    sample: true,
  };
}
