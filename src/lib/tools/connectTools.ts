/**
 * Connect your tools: each ClaimTrace user connects their own accounts
 * (Gmail, Outlook, Calendar, Drive, Slack, Sheets, ...) through Composio's
 * hosted per-user auth link - the "tap Allow" flow. The API key and auth
 * config IDs live server-side in environment variables only, never in the
 * browser bundle. Agents use connected tools read-only by default and ask
 * Approve before any send or write.
 */

import { authHeader } from '../auth/clientAuth';

export interface ToolEntry {
  toolkit: string; // Composio toolkit slug
  name: string;
  category: 'Email' | 'Calendar' | 'Files' | 'Chat' | 'Sheets' | 'Docs';
  note: string;
}

export interface ToolStatus {
  toolkit: string;
  connected: boolean;
  accountLabel?: string;
  connectedAccountId?: string;
}

export const TOOL_CATALOG: ToolEntry[] = [
  { toolkit: 'gmail', name: 'Gmail', category: 'Email', note: 'Read mail; sending needs your Approve each time.' },
  { toolkit: 'outlook', name: 'Outlook', category: 'Email', note: 'Read mail; sending needs your Approve each time.' },
  { toolkit: 'googlecalendar', name: 'Google Calendar', category: 'Calendar', note: 'Read events; creating or changing events needs Approve.' },
  { toolkit: 'googledrive', name: 'Google Drive', category: 'Files', note: 'Read files; uploading or sharing needs Approve.' },
  { toolkit: 'googlesheets', name: 'Google Sheets', category: 'Sheets', note: 'Read sheets; editing needs Approve.' },
  { toolkit: 'googledocs', name: 'Google Docs', category: 'Docs', note: 'Read docs; editing needs Approve.' },
  { toolkit: 'slack', name: 'Slack', category: 'Chat', note: 'Read channels; posting needs Approve.' },
  { toolkit: 'whatsapp', name: 'WhatsApp Business', category: 'Chat', note: 'Read messages; sending needs Approve.' },
  { toolkit: 'notion', name: 'Notion', category: 'Docs', note: 'Read pages; editing needs Approve.' },
  { toolkit: 'github', name: 'GitHub', category: 'Files', note: 'Read repos; pushes and issues need Approve.' },
];

async function getJson(url: string): Promise<unknown> {
  const r = await fetch(url, { headers: { accept: 'application/json', ...authHeader() } });
  if (!r.ok) {
    const body = (await r.json().catch(() => ({}))) as { error?: string };
    throw Error(body.error || 'TOOLS_API_' + r.status);
  }
  return r.json();
}

/** Where the tools API answer leaves the screen. */
export type ToolsApiState = 'live' | 'not-configured' | 'sign-in-required' | 'unavailable';

/** Map a listToolStatus failure to what the screen should say. */
export function classifyToolsError(e: unknown): Exclude<ToolsApiState, 'live'> {
  const msg = e instanceof Error ? e.message : String(e);
  if (msg === 'AUTH_REQUIRED') return 'sign-in-required';
  if (msg === 'COMPOSIO_NOT_CONFIGURED') return 'not-configured';
  return 'unavailable';
}

/**
 * Composio returns the user to /tools?connected=<toolkit> after the hosted
 * Allow flow. Returns the toolkit slug when it is one we know, else null.
 */
export function readConnectedCallback(search: string): string | null {
  const toolkit = new URLSearchParams(search).get('connected') || '';
  return TOOL_CATALOG.some((t) => t.toolkit === toolkit) ? toolkit : null;
}

/** URL with only the Composio return params removed (path + remaining query). */
export function cleanCallbackUrl(pathname: string, search: string): string {
  const params = new URLSearchParams(search);
  for (const k of ['connected', 'status', 'connected_account_id']) params.delete(k);
  const rest = params.toString();
  return rest ? `${pathname}?${rest}` : pathname;
}

export interface ComposioReturn {
  returned: boolean;
  toolkit: string | null; // null when Composio returned its own params without the toolkit
}

/**
 * Detect landing back from the Composio hosted flow. Our callback asks for
 * ?connected=<toolkit>, but Composio may return with its own params
 * (?status=success&connected_account_id=...) and drop ours - accept both.
 */
export function readComposioReturn(search: string): ComposioReturn {
  const toolkit = readConnectedCallback(search);
  if (toolkit) return { returned: true, toolkit };
  const params = new URLSearchParams(search);
  if (params.get('status') === 'success' && params.get('connected_account_id')) {
    return { returned: true, toolkit: null };
  }
  return { returned: false, toolkit: null };
}

/** Live: connection status per toolkit for the signed-in user. */
export async function listToolStatus(): Promise<ToolStatus[]> {
  const j = (await getJson('/api/tools/status')) as { tools?: ToolStatus[] };
  return j.tools || [];
}

/** Live: start the hosted connect flow; returns the Composio link to open. */
export async function startConnect(toolkit: string): Promise<string> {
  const r = await fetch('/api/tools/connect', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...authHeader() },
    body: JSON.stringify({ toolkit }),
  });
  const j = (await r.json()) as { redirect_url?: string; error?: string };
  if (!r.ok || !j.redirect_url) throw Error(j.error || 'CONNECT_LINK_FAILED');
  return j.redirect_url;
}

/** Live: disconnect a tool. */
export async function disconnectTool(toolkit: string): Promise<void> {
  const r = await fetch('/api/tools/disconnect', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...authHeader() },
    body: JSON.stringify({ toolkit }),
  });
  if (!r.ok) throw Error('DISCONNECT_FAILED');
}

/** Preview host: clearly labelled sample status so the screen is demonstrable. */
export function sampleToolStatus(): ToolStatus[] {
  return TOOL_CATALOG.map((t, i) => ({
    toolkit: t.toolkit,
    connected: i < 2,
    accountLabel: i < 2 ? 'sample-user@example.com (sample)' : undefined,
  }));
}

// ---------- Live read-only search (demo only, via Composio free plan) ----------

export interface LiveSearchResult { title: string; text: string; date?: string; link?: string; from?: string; attachments?: number }
export interface LiveSearchAnswer { toolkit: string; label: string; source: 'live'; results: LiveSearchResult[]; count: number; log_id: string | null; notice: string }
export interface LiveSearchStatus { enabled: boolean; connected: string[] }

/** Sample-panel key -> Composio toolkit that can be searched live. Others stay sample-only. */
export const LIVE_TOOLKIT_FOR_PANEL: Record<string, string> = {
  gmail: 'gmail', outlook: 'outlook', calendar: 'googlecalendar', drive: 'googledrive', slack: 'slack', notion: 'notion',
};

/** Whether live search is switched on and which searchable toolkits this user has connected. Never throws. */
export async function liveSearchStatus(): Promise<LiveSearchStatus> {
  try {
    const j = (await getJson('/api/tools/status')) as { tools?: ToolStatus[]; live_search?: boolean; searchable?: string[] };
    const searchable = new Set(j.searchable || []);
    return { enabled: Boolean(j.live_search), connected: (j.tools || []).filter((t) => t.connected && searchable.has(t.toolkit)).map((t) => t.toolkit) };
  } catch {
    return { enabled: false, connected: [] };
  }
}

/** Plain-language reason for a live-search failure. */
export function liveSearchErrorText(code: string): string {
  if (code === 'QUERY_HAS_ID_OR_ACCOUNT_NUMBER') return 'Refused: the search contains an ID or account-sized number. Those never leave ClaimTrace. Search by claim reference or name instead.';
  if (code === 'RATE_LIMITED') return 'Too many live searches in a minute. Wait a moment; the free plan has a monthly limit.';
  if (code.startsWith('NOT_CONNECTED')) return 'This app is not connected for your sign-in. Connect it on the Connected Apps page first.';
  if (code === 'LIVE_SEARCH_OFF' || code === 'COMPOSIO_NOT_CONFIGURED') return 'Live search is switched off on this server. The sample feed is shown instead.';
  if (code === 'AUTH_REQUIRED') return 'Sign in to search connected apps.';
  if (code === 'QUERY_REQUIRED' || code === 'QUERY_TOO_LONG') return 'Type a search of up to 200 characters.';
  return 'The connected app did not answer. The sample feed is still shown.';
}

/** Live: run one read-only search on a connected app. */
export async function liveSearch(toolkit: string, query: string, max = 5): Promise<LiveSearchAnswer> {
  const r = await fetch('/api/tools/search', {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json', ...authHeader() },
    body: JSON.stringify({ toolkit, query, max }),
  });
  const j = (await r.json().catch(() => ({}))) as LiveSearchAnswer & { error?: string };
  if (!r.ok) throw Error(j.error || 'TOOLS_API_' + r.status);
  return j;
}
