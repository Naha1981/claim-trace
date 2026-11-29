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

test('all tools routes require an authenticated principal', async () => {
  const { base, calls, close } = await withServer(() => ({ json: {} }), { key: 'test-key', principal: null });
  try {
    const r = await fetch(base + '/api/tools/status');
    assert.equal(r.status, 401);
    assert.equal((await r.json()).error, 'AUTH_REQUIRED');
    assert.equal(calls.length, 0);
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

test('connect rejects lookalike redirect hosts and embedded credentials', async () => {
  for (const redirect_url of ['https://attackercomposio.dev/connect/1', 'https://composio.dev.attacker.invalid/connect/1', 'https://user:pass@links.composio.dev/connect/1', 'http://links.composio.dev/connect/1']) {
    const { base, close } = await withServer(() => ({ json: { redirect_url } }), { key: 'test-key' });
    try {
      const r = await fetch(base + '/api/tools/connect', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ toolkit: 'gmail' }) });
      assert.equal(r.status, 400);
      assert.equal((await r.json()).error, 'CONNECT_LINK_REFUSED');
    } finally { close(); }
  }});
