// Connect-your-tools API: per-user tool connections via Composio hosted auth.
// SECURITY: COMPOSIO_API_KEY and the per-toolkit auth config IDs live in
// server environment variables ONLY. They are never shipped to the browser:
// this router is the sole caller of Composio, and it returns only a hosted
// redirect URL and per-toolkit connection status. Agents act read-only by
// default; sends/writes are approved per action elsewhere in the app.

import express from 'express';
import { SEARCH_TOOLS, MAX_RESULTS, LIVE_NOTICE, RateLimiter, checkQuery, normaliseResults } from './composioSearch';

const BASE = 'https://backend.composio.dev/api/v3';
// Tool execution lives on the v3.1 path (docs.composio.dev, December 2026).
const EXECUTE_BASE = 'https://backend.composio.dev/api/v3.1/tools/execute/';

/**
 * Live read-only search is a demo feature and needs BOTH the API key and
 * COMPOSIO_LIVE_SEARCH=on, so a deployment never calls out by accident.
 */
export function liveSearchEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.COMPOSIO_API_KEY) && env.COMPOSIO_LIVE_SEARCH === 'on';
}

// toolkit slug -> Composio auth config id. The baked ids are non-secret
// identifiers for this project's managed auth configs; the matching env var
// overrides them (rotation without a redeploy). They stay server-side: this
// module is imported only by server.ts, never by the browser bundle.
const AUTH_CONFIGS: Record<string, { env: string; id: string }> = {
  gmail: { env: 'COMPOSIO_AC_GMAIL', id: 'ac_4QVe8XJW2NPp' },
  outlook: { env: 'COMPOSIO_AC_OUTLOOK', id: 'ac_-n7gllAYUpYC' },
  googlecalendar: { env: 'COMPOSIO_AC_GOOGLECALENDAR', id: 'ac__sta0ek30427' },
  googledrive: { env: 'COMPOSIO_AC_GOOGLEDRIVE', id: 'ac_QQIGBTyH8Jtk' },
  googlesheets: { env: 'COMPOSIO_AC_GOOGLESHEETS', id: 'ac_qEe0lLkirSCc' },
  googledocs: { env: 'COMPOSIO_AC_GOOGLEDOCS', id: 'ac_V87nN0DF-ApH' },
  slack: { env: 'COMPOSIO_AC_SLACK', id: 'ac_SjG8UB790DB8' },
  whatsapp: { env: 'COMPOSIO_AC_WHATSAPP', id: 'ac_YAZ3q9UqSu_i' },
  notion: { env: 'COMPOSIO_AC_NOTION', id: 'ac_1EFQ20XWYFzC' },
  github: { env: 'COMPOSIO_AC_GITHUB', id: 'ac_X6BXb4Qo7RvN' },
};

/** Auth config id for a toolkit: env override wins, then the baked id. */
export function resolveAuthConfigId(toolkit: string, env: NodeJS.ProcessEnv = process.env): string | null {
  const entry = AUTH_CONFIGS[toolkit];
  if (!entry) return null;
  return env[entry.env] || entry.id;
}

function key(): string {
  const k = process.env.COMPOSIO_API_KEY;
  if (!k) throw Error('COMPOSIO_NOT_CONFIGURED');
  return k;
}

async function composio(path: string, init?: { method?: string; body?: unknown }): Promise<any> {
  const r = await fetch(BASE + path, {
    method: init?.method || 'GET',
    headers: { 'x-api-key': key(), 'content-type': 'application/json', accept: 'application/json' },
    ...(init?.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Error('COMPOSIO_HTTP_' + r.status);
  return j;
}

/**
 * Active connected accounts that belong to exactly this user. Composio's list
 * API filters on `user_ids` and `statuses` (plural); the singular names are
 * ignored and return every account in the project, which would show one
 * user's connection to another. We query with the plural filters and also
 * re-check each returned row, failing closed on any row that is not this
 * user's ACTIVE account.
 */
export function ownActiveAccounts(items: any[], userId: string): any[] {
  return (items || []).filter(
    (a: any) => a && a.user_id === userId && String(a.status || '').toUpperCase() === 'ACTIVE',
  );
}

async function listOwnActive(userId: string): Promise<any[]> {
  const j = await composio(
    '/connected_accounts?user_ids=' + encodeURIComponent(userId) + '&statuses=ACTIVE&limit=100',
  );
  return ownActiveAccounts(j.items || j.connected_accounts || [], userId);
}

export function toolsConnectRoutes(authorize: (q: express.Request) => { id: string; role: string } | null): express.Router {
  const r = express.Router();
  r.use((q, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    const p = authorize(q);
    // A signed-out visitor sees every tool as not connected, not an error.
    if (!p && q.method === 'GET' && q.path === '/status') {
      return res.json({ tools: Object.keys(AUTH_CONFIGS).map((toolkit) => ({ toolkit, connected: false })), live_search: false, searchable: [], signed_in: false });
    }
    if (!p) return res.status(401).json({ error: 'AUTH_REQUIRED' });
    (q as any).principal = p;
    next();
  });
  const wrap = (f: (q: express.Request) => Promise<any>): express.RequestHandler =>
    async (q, res) => {
      try { res.json(await f(q)); } catch (e) { res.status(400).json({ error: e instanceof Error ? e.message : 'TOOLS_FAILED' }); }
    };

  // Status: which toolkits have an ACTIVE connected account for this user.
  r.get('/status', wrap(async (q) => {
    // The optional connector service is not set up on this host: every tool is simply not connected.
    if (!process.env.COMPOSIO_API_KEY) return { tools: Object.keys(AUTH_CONFIGS).map((toolkit) => ({ toolkit, connected: false })), live_search: false, searchable: [], configured: false };
    const userId = (q as any).principal.id;
    const items: any[] = await listOwnActive(userId);
    const tools = Object.keys(AUTH_CONFIGS).map((toolkit) => {
      const hit = items.find((a: any) => (a.toolkit?.slug || a.toolkit || '').toLowerCase() === toolkit);
      return {
        toolkit,
        connected: Boolean(hit),
        accountLabel: hit ? (hit.data?.email || hit.data?.user || hit.id || '') : undefined,
        connectedAccountId: hit?.id,
      };
    });
    return {
      tools,
      live_search: liveSearchEnabled(),
      searchable: Object.keys(SEARCH_TOOLS),
    };
  }));

  // Live read-only search (demo only). The client names a toolkit and a query;
  // the tool slug comes from the server allowlist, and the connected account
  // must be this user's own ACTIVE account. Nothing is sent, written or shared.
  const limiter = new RateLimiter();
  r.post('/search', wrap(async (q) => {
    if (!liveSearchEnabled()) throw Error(process.env.COMPOSIO_API_KEY ? 'LIVE_SEARCH_OFF' : 'COMPOSIO_NOT_CONFIGURED');
    const toolkit = String(q.body?.toolkit || '');
    const tool = SEARCH_TOOLS[toolkit];
    if (!tool) throw Error('TOOLKIT_NOT_SEARCHABLE');
    const checked = checkQuery(q.body?.query);
    if (!checked.ok) throw Error(checked.error);
    const requested = Number(q.body?.max);
    const max = Number.isInteger(requested) && requested > 0 ? Math.min(requested, MAX_RESULTS) : 5;
    const userId = (q as any).principal.id;
    if (!limiter.allow(userId)) throw Error('RATE_LIMITED');
    const items: any[] = await listOwnActive(userId);
    const hit = items.find((a: any) => (a.toolkit?.slug || a.toolkit || '').toLowerCase() === toolkit);
    if (!hit) throw Error('NOT_CONNECTED:' + toolkit);
    const accountId = String(hit.id || '').replace(/[^A-Za-z0-9_-]/g, '');
    if (!accountId) throw Error('ACCOUNT_ID_REFUSED');
    const res = await fetch(EXECUTE_BASE + tool.slug, {
      method: 'POST',
      headers: { 'x-api-key': key(), 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ connected_account_id: accountId, user_id: userId, arguments: tool.args(checked.query, max) }),
    });
    const j: any = await res.json().catch(() => ({}));
    if (!res.ok) throw Error('COMPOSIO_HTTP_' + res.status);
    if (j.successful === false) throw Error('TOOL_FAILED');
    const results = normaliseResults(toolkit, j.data, max);
    // Audit line without the query text or any result content.
    console.log(JSON.stringify({ event: 'composio_live_search', user_id: userId, toolkit, slug: tool.slug, results: results.length, log_id: j.log_id ?? null }));
    return { toolkit, label: tool.label, source: 'live', results, count: results.length, log_id: j.log_id ?? null, notice: LIVE_NOTICE };
  }));

  // Connect: create a hosted auth link session; browser only gets the URL.
  r.post('/connect', wrap(async (q) => {
    const toolkit = String(q.body?.toolkit || '');
    if (!AUTH_CONFIGS[toolkit]) throw Error('UNKNOWN_TOOLKIT');
    const authConfigId = resolveAuthConfigId(toolkit);
    if (!authConfigId) throw Error('TOOLKIT_NOT_CONFIGURED:' + toolkit);
    const userId = (q as any).principal.id;
    // Public origin: behind Railway's custom-domain proxy the Host header is
    // the internal railway.app name; req.hostname honours X-Forwarded-Host
    // (app.set('trust proxy', 1) in server.ts), so the Composio return lands
    // back on the domain the user actually used.
    const callback = `${q.protocol}://${q.hostname}${(process.env.BASE_PATH || '')}/tools?connected=${encodeURIComponent(toolkit)}`;
    const j = await composio('/connected_accounts/link', {
      method: 'POST',
      body: { auth_config_id: authConfigId, user_id: userId, callback_url: callback },
    });
    const redirect = j.redirect_url || j.redirectUrl || j.link_url;
    if (!redirect || !/^https:\/\/[^/]*composio\.dev\//.test(redirect)) throw Error('CONNECT_LINK_REFUSED');
    return { redirect_url: redirect, toolkit };
  }));

  // Disconnect: disable this user's connected account for the toolkit.
  r.post('/disconnect', wrap(async (q) => {
    const toolkit = String(q.body?.toolkit || '');
    if (!AUTH_CONFIGS[toolkit]) throw Error('UNKNOWN_TOOLKIT');
    const userId = (q as any).principal.id;
    const items: any[] = await listOwnActive(userId);
    const hit = items.find((a: any) => (a.toolkit?.slug || a.toolkit || '').toLowerCase() === toolkit);
    if (!hit) return { ok: true, already: true };
    const id = String(hit.id || '').replace(/[^A-Za-z0-9_-]/g, '');
    if (!id) throw Error('ACCOUNT_ID_REFUSED');
    await composio('/connected_accounts/' + id + '/disable', { method: 'POST' });
    return { ok: true, toolkit };
  }));

  return r;
}
