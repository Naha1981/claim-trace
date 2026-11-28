// Connect-your-tools API: per-user tool connections via Composio hosted auth.
// SECURITY: COMPOSIO_API_KEY and the per-toolkit auth config IDs live in
// server environment variables ONLY. They are never shipped to the browser:
// this router is the sole caller of Composio, and it returns only a hosted
// redirect URL and per-toolkit connection status. Agents act read-only by
// default; sends/writes are approved per action elsewhere in the app.

import express from 'express';

const BASE = 'https://backend.composio.dev/api/v3';

// toolkit slug -> env var holding its Composio auth config id
const AUTH_CONFIG_ENV: Record<string, string> = {
  gmail: 'COMPOSIO_AC_GMAIL',
  outlook: 'COMPOSIO_AC_OUTLOOK',
  googlecalendar: 'COMPOSIO_AC_GOOGLECALENDAR',
  googledrive: 'COMPOSIO_AC_GOOGLEDRIVE',
  googlesheets: 'COMPOSIO_AC_GOOGLESHEETS',
  googledocs: 'COMPOSIO_AC_GOOGLEDOCS',
  slack: 'COMPOSIO_AC_SLACK',
  whatsapp: 'COMPOSIO_AC_WHATSAPP',
  notion: 'COMPOSIO_AC_NOTION',
  github: 'COMPOSIO_AC_GITHUB',
};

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

export function toolsConnectRoutes(authorize: (q: express.Request) => { id: string; role: string } | null): express.Router {
  const r = express.Router();
  r.use((q, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    const p = authorize(q);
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
    const userId = (q as any).principal.id;
    const j = await composio('/connected_accounts?user_id=' + encodeURIComponent(userId) + '&status=ACTIVE&limit=100');
    const items: any[] = j.items || j.connected_accounts || [];
    const tools = Object.keys(AUTH_CONFIG_ENV).map((toolkit) => {
      const hit = items.find((a: any) => (a.toolkit?.slug || a.toolkit || '').toLowerCase() === toolkit);
      return {
        toolkit,
        connected: Boolean(hit),
        accountLabel: hit ? (hit.data?.email || hit.data?.user || hit.id || '') : undefined,
        connectedAccountId: hit?.id,
      };
    });
    return { tools };
  }));

  // Connect: create a hosted auth link session; browser only gets the URL.
  r.post('/connect', wrap(async (q) => {
    const toolkit = String(q.body?.toolkit || '');
    const envName = AUTH_CONFIG_ENV[toolkit];
    if (!envName) throw Error('UNKNOWN_TOOLKIT');
    const authConfigId = process.env[envName];
    if (!authConfigId) throw Error('TOOLKIT_NOT_CONFIGURED:' + toolkit);
    const userId = (q as any).principal.id;
    const callback = `${q.protocol}://${q.get('host')}${(process.env.BASE_PATH || '')}/tools?connected=${encodeURIComponent(toolkit)}`;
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
    if (!AUTH_CONFIG_ENV[toolkit]) throw Error('UNKNOWN_TOOLKIT');
    const userId = (q as any).principal.id;
    const j = await composio('/connected_accounts?user_id=' + encodeURIComponent(userId) + '&status=ACTIVE&limit=100');
    const items: any[] = j.items || j.connected_accounts || [];
    const hit = items.find((a: any) => (a.toolkit?.slug || a.toolkit || '').toLowerCase() === toolkit);
    if (!hit) return { ok: true, already: true };
    const id = String(hit.id || '').replace(/[^A-Za-z0-9_-]/g, '');
    if (!id) throw Error('ACCOUNT_ID_REFUSED');
    await composio('/connected_accounts/' + id + '/disable', { method: 'POST' });
    return { ok: true, toolkit };
  }));

  return r;
}
