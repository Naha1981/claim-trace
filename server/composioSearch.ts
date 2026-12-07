// Live, read-only search through Composio for DEMOS ONLY.
//
// Owner decision (December 2026): use Composio's free plan so a demo can
// search a connected demo mailbox, drive, calendar, Slack or Notion, and
// replace it with the insurer's own integrations at onboarding.
//
// Safety rules enforced here:
// - Only the read-only tool slugs below can ever be executed. The browser
//   sends a toolkit name and a query; it never chooses a tool slug.
// - No write, send, share, delete or update slug is listed, so none can run.
// - Queries that contain an SA ID-sized or account-sized number are refused,
//   so ID numbers and bank details are never sent to an outside service.
// - Results are trimmed to short text and http(s) links before they reach
//   the browser, and are labelled as live demo data, never as evidence.

export interface SearchTool {
  toolkit: string;
  slug: string;
  label: string;
  /** Build the tool's arguments from a validated query and result cap. */
  args: (query: string, max: number) => Record<string, unknown>;
}

export const MAX_RESULTS = 10;

export const SEARCH_TOOLS: Record<string, SearchTool> = {
  gmail: { toolkit: 'gmail', slug: 'GMAIL_FETCH_EMAILS', label: 'Gmail', args: (q, n) => ({ query: q, max_results: n, verbose: false, include_payload: false }) },
  outlook: { toolkit: 'outlook', slug: 'OUTLOOK_SEARCH_MESSAGES', label: 'Outlook', args: (q, n) => ({ query: q, size: Math.min(n, 25) }) },
  googlecalendar: { toolkit: 'googlecalendar', slug: 'GOOGLECALENDAR_FIND_EVENT', label: 'Google Calendar', args: (q, n) => ({ query: q, max_results: n }) },
  googledrive: { toolkit: 'googledrive', slug: 'GOOGLEDRIVE_FIND_FILE', label: 'Google Drive', args: (q) => ({ q }) },
  slack: { toolkit: 'slack', slug: 'SLACK_SEARCH_MESSAGES', label: 'Slack', args: (q, n) => ({ query: q, count: n }) },
  notion: { toolkit: 'notion', slug: 'NOTION_SEARCH_NOTION_PAGE', label: 'Notion', args: (q, n) => ({ query: q, page_size: n }) },
};

/** Words that would indicate a non-read action. Used as a belt-and-braces check on the allowlist. */
const WRITE_WORDS = /(SEND|REPLY|FORWARD|DELETE|TRASH|CREATE|UPDATE|PATCH|INSERT|SHARE|UPLOAD|POST|MOVE|ARCHIVE|MODIFY|REMOVE|ADD_|INVITE)/;

export function allowlistIsReadOnly(tools: Record<string, SearchTool> = SEARCH_TOOLS): boolean {
  return Object.values(tools).every((t) => !WRITE_WORDS.test(t.slug.replace(/^[A-Z]+_/, '')));
}

export type QueryCheck = { ok: true; query: string } | { ok: false; error: string };

/**
 * Validate a search query. Refuses empty or long queries and any query that
 * carries an SA ID number (13 digits) or a long digit run that could be a
 * bank account or card number. A South African phone number is allowed
 * because the owner approved phone lookups on approved cases.
 */
export function checkQuery(raw: unknown): QueryCheck {
  if (typeof raw !== 'string') return { ok: false, error: 'QUERY_REQUIRED' };
  const query = raw.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!query) return { ok: false, error: 'QUERY_REQUIRED' };
  if (query.length > 200) return { ok: false, error: 'QUERY_TOO_LONG' };
  // ID and card numbers (13+ digits), even when written with spaces or hyphens.
  const allJoined = query.replace(/(?<=\d)[\s-](?=\d)/g, '');
  if (/\d{13,}/.test(allJoined)) return { ok: false, error: 'QUERY_HAS_ID_OR_ACCOUNT_NUMBER' };
  // Account-sized numbers (9-12 digits) written with spaces. Hyphens are left
  // alone here so claim references like CLM-2026-00887 stay searchable.
  const joined = query.replace(/(?<=\d)\s(?=\d)/g, '');
  for (const run of joined.match(/\+?\d{9,}/g) ?? []) {
    const digits = run.replace('+', '');
    const saPhone = /^0[1-8]\d{8}$/.test(digits) || /^27[1-8]\d{8}$/.test(digits);
    if (!saPhone) return { ok: false, error: 'QUERY_HAS_ID_OR_ACCOUNT_NUMBER' };
  }
  return { ok: true, query };
}

export interface LiveResult {
  title: string;
  text: string;
  date?: string;
  link?: string;
  from?: string;
  attachments?: number;
}

const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : typeof v === 'number' ? String(v) : undefined);

function clean(text: string | undefined, max: number): string {
  if (!text) return '';
  const plain = text.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
  return plain.length > max ? plain.slice(0, max - 1) + '\u2026' : plain;
}

function safeLink(v: unknown): string | undefined {
  const s = str(v);
  if (!s) return undefined;
  try {
    const u = new URL(s);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : undefined;
  } catch { return undefined; }
}

function pick(o: Record<string, any>, paths: string[]): unknown {
  for (const p of paths) {
    let cur: any = o;
    for (const part of p.split('.')) cur = cur === null || cur === undefined ? undefined : cur[part];
    if (cur !== undefined && cur !== null && cur !== '') return cur;
  }
  return undefined;
}

/** The first array of objects inside a Composio `data` payload (searches a few levels deep). */
export function firstObjectArray(data: unknown, depth = 0): Record<string, any>[] {
  if (depth > 4 || data === null || data === undefined) return [];
  if (Array.isArray(data)) return data.filter((x) => x && typeof x === 'object' && !Array.isArray(x)) as Record<string, any>[];
  if (typeof data !== 'object') return [];
  const preferred = ['messages', 'matches', 'files', 'items', 'results', 'value', 'events', 'response_data', 'data'];
  const obj = data as Record<string, unknown>;
  for (const k of [...preferred, ...Object.keys(obj)]) {
    if (!(k in obj)) continue;
    const found = firstObjectArray(obj[k], depth + 1);
    if (found.length) return found;
  }
  return [];
}

function notionTitle(o: Record<string, any>): string | undefined {
  const props = o.properties;
  if (!props || typeof props !== 'object') return undefined;
  for (const v of Object.values<any>(props)) {
    if (v?.type === 'title' && Array.isArray(v.title)) return v.title.map((t: any) => t?.plain_text ?? '').join('').trim() || undefined;
  }
  return undefined;
}

/** Normalise a Composio tool response into short, display-safe rows. */
export function normaliseResults(toolkit: string, data: unknown, max = MAX_RESULTS): LiveResult[] {
  const rows = firstObjectArray(data).slice(0, max);
  return rows.map((o) => {
    const title = str(pick(o, ['subject', 'title', 'name', 'summary'])) ?? (toolkit === 'notion' ? notionTitle(o) : undefined) ?? '(no title)';
    const text = str(pick(o, ['messageText', 'preview.body', 'bodyPreview', 'snippet', 'text', 'description', 'body.content', 'body']));
    const date = str(pick(o, ['messageTimestamp', 'receivedDateTime', 'modifiedTime', 'start.dateTime', 'start.date', 'last_edited_time', 'created_time', 'ts', 'createdTime']));
    const link = safeLink(pick(o, ['display_url', 'webLink', 'webViewLink', 'htmlLink', 'permalink', 'url']));
    const from = str(pick(o, ['sender', 'from.emailAddress.address', 'from', 'username', 'organizer.email']));
    const attachments = Array.isArray(o.attachmentList) ? o.attachmentList.length : undefined;
    return {
      title: clean(title, 160),
      text: clean(text, 500),
      ...(date ? { date } : {}),
      ...(link ? { link } : {}),
      ...(from ? { from: clean(from, 120) } : {}),
      ...(attachments !== undefined ? { attachments } : {}),
    };
  });
}

/** Simple per-user limit so a demo cannot exhaust the free plan's monthly quota. */
export class RateLimiter {
  private hits = new Map<string, number[]>();
  constructor(private readonly limit = 20, private readonly windowMs = 60_000) {}
  allow(user: string, now = Date.now()): boolean {
    const recent = (this.hits.get(user) ?? []).filter((t) => now - t < this.windowMs);
    if (recent.length >= this.limit) { this.hits.set(user, recent); return false; }
    recent.push(now);
    this.hits.set(user, recent);
    return true;
  }
}

export const LIVE_NOTICE = 'Live demo connection through Composio (free plan). Read-only. Results are leads for a person to review, not evidence. Replaced by the insurer\u2019s own integrations at onboarding.';
