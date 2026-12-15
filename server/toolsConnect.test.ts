import assert from 'node:assert/strict';
import {test} from 'node:test';
import express from 'express';
import {toolsConnectRoutes, resolveAuthConfigId, ownActiveAccounts} from './toolsConnect';

const BAKED: Record<string, string> = {
  gmail: 'ac_4QVe8XJW2NPp',
  outlook: 'ac_-n7gllAYUpYC',
  googlecalendar: 'ac__sta0ek30427',
  googledrive: 'ac_QQIGBTyH8Jtk',
  googlesheets: 'ac_qEe0lLkirSCc',
  googledocs: 'ac_V87nN0DF-ApH',
  slack: 'ac_SjG8UB790DB8',
  whatsapp: 'ac_YAZ3q9UqSu_i',
  notion: 'ac_1EFQ20XWYFzC',
  github: 'ac_X6BXb4Qo7RvN',
};

test('resolveAuthConfigId returns the baked managed ids, env override wins', () => {
  for (const [toolkit, id] of Object.entries(BAKED)) {
    assert.equal(resolveAuthConfigId(toolkit, {} as NodeJS.ProcessEnv), id);
  }
  assert.equal(resolveAuthConfigId('nope', {} as NodeJS.ProcessEnv), null);
  assert.equal(
    resolveAuthConfigId('gmail', {COMPOSIO_AC_GMAIL: 'ac_rotated'} as NodeJS.ProcessEnv),
    'ac_rotated',
  );
});

interface CapturedCall { url: string; method: string; apiKey?: string; body?: any }

function withServer(
  composioResponder: (call: CapturedCall) => { status?: number; json: unknown },
  opts: { key?: string; principal?: { id: string; role: string } | null; trustProxy?: boolean } = {},
): Promise<{ base: string; calls: CapturedCall[]; close: () => void }> {
  const calls: CapturedCall[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (url: any, init: any) => {
    if (!String(url).startsWith('https://backend.composio.dev/')) {
      return realFetch(url, init);
    }
    const call: CapturedCall = {
      url: String(url),
      method: init?.method || 'GET',
      apiKey: init?.headers?.['x-api-key'],
      body: init?.body ? JSON.parse(init.body) : undefined,
    };
    calls.push(call);
    const r = composioResponder(call);
    return new Response(JSON.stringify(r.json), { status: r.status || 200, headers: { 'content-type': 'application/json' } });
  }) as any;
  if (opts.key) process.env.COMPOSIO_API_KEY = opts.key; else delete process.env.COMPOSIO_API_KEY;
  const app = express();
  if (opts.trustProxy) app.set('trust proxy', 1);
  app.use(express.json());
  app.use('/api/tools', toolsConnectRoutes(() => (opts.principal === undefined ? { id: 'user-1', role: 'admin' } : opts.principal)));
  return new Promise((resolve) => {
    const srv = app.listen(0, () => {
      const port = (srv.address() as any).port;
      resolve({
        base: `http://127.0.0.1:${port}`,
        calls,
        close: () => { srv.close(); globalThis.fetch = realFetch; delete process.env.COMPOSIO_API_KEY; },
      });
    });
  });
}

test('connect issues the exact Composio link request and returns only the redirect URL', async () => {
  const { base, calls, close } = await withServer(
    () => ({ json: { redirect_url: 'https://links.composio.dev/connect/session-1' } }),
    { key: 'test-key' },
  );
  try {
    const r = await fetch(base + '/api/tools/connect', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ toolkit: 'gmail' }),
    });
    assert.equal(r.status, 200);
    const j = await r.json();
    assert.equal(j.redirect_url, 'https://links.composio.dev/connect/session-1');
    assert.equal(j.toolkit, 'gmail');
    assert.equal(calls.length, 1);
    const c = calls[0];
    assert.equal(c.url, 'https://backend.composio.dev/api/v3/connected_accounts/link');
    assert.equal(c.method, 'POST');
    assert.equal(c.apiKey, 'test-key');
    assert.equal(c.body.auth_config_id, 'ac_4QVe8XJW2NPp');
    assert.equal(c.body.user_id, 'user-1');
    assert.match(c.body.callback_url, /\/tools\?connected=gmail$/);
  } finally { close(); }
});

test('connect callback uses X-Forwarded-Host behind the custom-domain proxy', async () => {
  const { base, calls, close } = await withServer(
    () => ({ json: { redirect_url: 'https://links.composio.dev/connect/session-2' } }),
    { key: 'test-key', trustProxy: true },
  );
  try {
    const r = await fetch(base + '/api/tools/connect', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-forwarded-host': 'claimtrace.nahalabs.co.za',
        'x-forwarded-proto': 'https',
      },
      body: JSON.stringify({ toolkit: 'gmail' }),
    });
    assert.equal(r.status, 200);
    assert.equal(calls[0].body.callback_url, 'https://claimtrace.nahalabs.co.za/tools?connected=gmail');
  } finally { close(); }
});

test('connect fails closed without the key and rejects unknown toolkits', async () => {
  const noKey = await withServer(() => ({ json: {} }));
  try {
    const r = await fetch(noKey.base + '/api/tools/connect', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ toolkit: 'gmail' }),
    });
    assert.equal(r.status, 400);
    assert.equal((await r.json()).error, 'COMPOSIO_NOT_CONFIGURED');
    assert.equal(noKey.calls.length, 0);
  } finally { noKey.close(); }

  const badTool = await withServer(() => ({ json: {} }), { key: 'test-key' });
  try {
    const r = await fetch(badTool.base + '/api/tools/connect', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ toolkit: 'evil' }),
    });
    assert.equal((await r.json()).error, 'UNKNOWN_TOOLKIT');
    assert.equal(badTool.calls.length, 0);
  } finally { badTool.close(); }
});

test('status maps ACTIVE connected accounts to catalog toolkits', async () => {
  const { base, close } = await withServer(
    () => ({ json: { items: [{ id: 'ca_1', user_id: 'user-1', status: 'ACTIVE', toolkit: { slug: 'gmail' }, data: { email: 'real-user@example.com' } }] } }),
    { key: 'test-key' },
  );
  try {
    const r = await fetch(base + '/api/tools/status');
    const j = await r.json();
    assert.equal(j.tools.length, 10);
    const gmail = j.tools.find((t: any) => t.toolkit === 'gmail');
    assert.equal(gmail.connected, true);
    assert.equal(gmail.accountLabel, 'real-user@example.com');
    const slack = j.tools.find((t: any) => t.toolkit === 'slack');
    assert.equal(slack.connected, false);
  } finally { close(); }
});

test('disconnect disables the connected account and is idempotent when absent', async () => {
  const { base, calls, close } = await withServer(
    (call) => call.url.includes('/connected_accounts?')
      ? { json: { items: [{ id: 'ca_1', user_id: 'user-1', status: 'ACTIVE', toolkit: 'slack' }] } }
      : { json: {} },
    { key: 'test-key' },
  );
  try {
    const r = await fetch(base + '/api/tools/disconnect', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ toolkit: 'slack' }),
    });
    assert.deepEqual(await r.json(), { ok: true, toolkit: 'slack' });
    assert.equal(calls.length, 2);
    assert.equal(calls[1].url, 'https://backend.composio.dev/api/v3/connected_accounts/ca_1/disable');
    assert.equal(calls[1].method, 'POST');
  } finally { close(); }
});

test('signed-out visitors see a static not-connected status; every other tools route needs a principal', async () => {
  const { base, calls, close } = await withServer(() => ({ json: {} }), { key: 'test-key', principal: null });
  try {
    const r = await fetch(base + '/api/tools/status');
    assert.equal(r.status, 200);
    const j = await r.json();
    assert.equal(j.signed_in, false);
    assert.ok(j.tools.every((t: { connected: boolean }) => t.connected === false));
    for (const path of ['/api/tools/search', '/api/tools/connect', '/api/tools/disconnect']) {
      const x = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
      assert.equal(x.status, 401, path);
      assert.equal((await x.json()).error, 'AUTH_REQUIRED');
    }
    assert.equal(calls.length, 0, 'a visitor never reaches Composio');
  } finally { close(); }
});

test('tenant scope: status asks Composio with plural user filter and drops other users\' accounts', async () => {
  const { base, calls, close } = await withServer(
    () => ({ json: { items: [
      { id: 'ca_owner', user_id: 'owner', status: 'ACTIVE', toolkit: { slug: 'gmail' } },
      { id: 'ca_old', user_id: 'user-1', status: 'EXPIRED', toolkit: { slug: 'slack' } },
      { id: 'ca_mine', user_id: 'user-1', status: 'ACTIVE', toolkit: { slug: 'notion' } },
    ] } }),
    { key: 'test-key' },
  );
  try {
    const r = await fetch(base + '/api/tools/status');
    const j = await r.json();
    const by = Object.fromEntries(j.tools.map((t: any) => [t.toolkit, t]));
    assert.equal(by.gmail.connected, false, 'another user\'s Gmail must not show as connected');
    assert.equal(by.slack.connected, false, 'expired account is not connected');
    assert.equal(by.notion.connected, true);
    assert.match(calls[0].url, /user_ids=user-1/);
    assert.match(calls[0].url, /statuses=ACTIVE/);
    assert.doesNotMatch(calls[0].url, /[?&]user_id=/);
  } finally { close(); }
});

test('tenant scope: disconnect never disables another user\'s account', async () => {
  const { base, calls, close } = await withServer(
    (c) => c.method === 'GET'
      ? { json: { items: [{ id: 'ca_owner', user_id: 'owner', status: 'ACTIVE', toolkit: { slug: 'gmail' } }] } }
      : { json: {} },
    { key: 'test-key' },
  );
  try {
    const r = await fetch(base + '/api/tools/disconnect', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ toolkit: 'gmail' }),
    });
    const j = await r.json();
    assert.equal(j.already, true);
    assert.equal(calls.filter((c) => c.method === 'POST').length, 0, 'no disable call was made');
  } finally { close(); }
});

test('ownActiveAccounts fails closed on rows without a matching user or status', () => {
  assert.deepEqual(ownActiveAccounts([{ id: 'a' }, { id: 'b', user_id: 'u' }, { id: 'c', user_id: 'u', status: 'active' }], 'u').map((a) => a.id), ['c']);
});

// ---------- Live read-only search (demo only) ----------
const ACTIVE_GMAIL = { items: [{ id: 'ca_gm1', user_id: 'user-1', status: 'ACTIVE', toolkit: { slug: 'gmail' } }] };

function liveResponder(call: CapturedCall) {
  if (call.url.includes('/connected_accounts?')) return { json: ACTIVE_GMAIL };
  if (call.url.includes('/tools/execute/')) return { json: { successful: true, log_id: 'log_1', data: { messages: [{ subject: 'Re: CLM-2026-00887', messageText: 'Documents attached', display_url: 'https://mail.google.com/x' }] } } };
  return { status: 404, json: {} };
}

async function search(base: string, body: unknown) {
  const r = await fetch(base + '/api/tools/search', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { status: r.status, json: await r.json() };
}

test('search is off unless COMPOSIO_LIVE_SEARCH=on, and makes no outside call when off', async () => {
  const s = await withServer(liveResponder, { key: 'test-key' });
  try {
    delete process.env.COMPOSIO_LIVE_SEARCH;
    const r = await search(s.base, { toolkit: 'gmail', query: 'CLM-2026-00887' });
    assert.equal(r.status, 400);
    assert.equal(r.json.error, 'LIVE_SEARCH_OFF');
    assert.equal(s.calls.length, 0);
  } finally { s.close(); }
});

test('search executes the allowlisted read-only slug on the user\u2019s own active account', async () => {
  const s = await withServer(liveResponder, { key: 'test-key' });
  process.env.COMPOSIO_LIVE_SEARCH = 'on';
  try {
    const r = await search(s.base, { toolkit: 'gmail', query: 'CLM-2026-00887', max: 50, slug: 'GMAIL_SEND_EMAIL' });
    assert.equal(r.status, 200);
    assert.equal(r.json.source, 'live');
    assert.equal(r.json.count, 1);
    assert.equal(r.json.results[0].title, 'Re: CLM-2026-00887');
    assert.match(r.json.notice, /Read-only/);
    const exec = s.calls.find((c) => c.url.includes('/tools/execute/'))!;
    assert.equal(exec.url, 'https://backend.composio.dev/api/v3.1/tools/execute/GMAIL_FETCH_EMAILS');
    assert.equal(exec.apiKey, 'test-key');
    assert.equal(exec.body.connected_account_id, 'ca_gm1');
    assert.equal(exec.body.user_id, 'user-1');
    assert.deepEqual(exec.body.arguments, { query: 'CLM-2026-00887', max_results: 10, verbose: false, include_payload: false });
    const list = s.calls.find((c) => c.url.includes('/connected_accounts?'))!;
    assert.match(list.url, /user_ids=user-1/);
  } finally { s.close(); delete process.env.COMPOSIO_LIVE_SEARCH; }
});

test('search refuses ID numbers, unknown toolkits and unconnected apps before executing anything', async () => {
  const s = await withServer(liveResponder, { key: 'test-key' });
  process.env.COMPOSIO_LIVE_SEARCH = 'on';
  try {
    assert.equal((await search(s.base, { toolkit: 'gmail', query: '6001015009088' })).json.error, 'QUERY_HAS_ID_OR_ACCOUNT_NUMBER');
    assert.equal((await search(s.base, { toolkit: 'github', query: 'x' })).json.error, 'TOOLKIT_NOT_SEARCHABLE');
    assert.equal(s.calls.length, 0);
    const r = await search(s.base, { toolkit: 'slack', query: 'CLM-1' });
    assert.equal(r.json.error, 'NOT_CONNECTED:slack');
    assert.equal(s.calls.some((c) => c.url.includes('/tools/execute/')), false);
  } finally { s.close(); delete process.env.COMPOSIO_LIVE_SEARCH; }
});

test('search ignores another user\u2019s account even if Composio returns it', async () => {
  const s = await withServer((call) => call.url.includes('/connected_accounts?')
    ? { json: { items: [{ id: 'ca_other', user_id: 'someone-else', status: 'ACTIVE', toolkit: { slug: 'gmail' } }] } }
    : { json: { successful: true, data: {} } }, { key: 'test-key' });
  process.env.COMPOSIO_LIVE_SEARCH = 'on';
  try {
    assert.equal((await search(s.base, { toolkit: 'gmail', query: 'x' })).json.error, 'NOT_CONNECTED:gmail');
    assert.equal(s.calls.some((c) => c.url.includes('/tools/execute/')), false);
  } finally { s.close(); delete process.env.COMPOSIO_LIVE_SEARCH; }
});

test('search reports a tool failure honestly and requires sign-in', async () => {
  const s = await withServer((call) => call.url.includes('/connected_accounts?') ? { json: ACTIVE_GMAIL } : { json: { successful: false, error: 'quota', data: {} } }, { key: 'test-key' });
  process.env.COMPOSIO_LIVE_SEARCH = 'on';
  try {
    assert.equal((await search(s.base, { toolkit: 'gmail', query: 'x' })).json.error, 'TOOL_FAILED');
  } finally { s.close(); }
  const anon = await withServer(liveResponder, { key: 'test-key', principal: null });
  try {
    const r = await search(anon.base, { toolkit: 'gmail', query: 'x' });
    assert.equal(r.status, 401);
    assert.equal(anon.calls.length, 0);
  } finally { anon.close(); delete process.env.COMPOSIO_LIVE_SEARCH; }
});

test('status reports live_search and the searchable toolkits', async () => {
  const s = await withServer(() => ({ json: { items: [] } }), { key: 'test-key' });
  process.env.COMPOSIO_LIVE_SEARCH = 'on';
  try {
    const j = await (await fetch(s.base + '/api/tools/status')).json();
    assert.equal(j.live_search, true);
    assert.deepEqual(j.searchable, ['gmail', 'outlook', 'googlecalendar', 'googledrive', 'slack', 'notion']);
  } finally { s.close(); delete process.env.COMPOSIO_LIVE_SEARCH; }
});

// Torture test, 14 Dec 2026: with the optional connector service not set up, /status answered 400, so
// the Tools and Connected agents screens logged a failed request for every insurer.
test('status without the connector key: 200, every tool not connected, no outside call', async () => {
  const { base, calls, close } = await withServer(() => ({ json: {} }));
  try {
    const r = await fetch(base + '/api/tools/status');
    assert.equal(r.status, 200);
    const j = await r.json();
    assert.equal(j.configured, false);
    assert.ok(j.tools.length > 0);
    assert.ok(j.tools.every((t: { connected: boolean }) => t.connected === false));
    assert.equal(calls.length, 0);
  } finally { close(); }
});
