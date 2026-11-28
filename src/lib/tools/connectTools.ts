/**
 * Connect your tools: each ClaimTrace user connects their own accounts
 * (Gmail, Outlook, Calendar, Drive, Slack, Sheets, ...) through Composio's
 * hosted per-user auth link - the "tap Allow" flow. The API key and auth
 * config IDs live server-side in environment variables only, never in the
 * browser bundle. Agents use connected tools read-only by default and ask
 * Approve before any send or write.
 */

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
  const r = await fetch(url, { headers: { accept: 'application/json' } });
  if (!r.ok) throw Error('TOOLS_API_' + r.status);
  return r.json();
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
    headers: { 'content-type': 'application/json' },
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
    headers: { 'content-type': 'application/json' },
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
