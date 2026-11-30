import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import http from 'node:http';
import { slackRelayRoutes, checkWebhook } from './slackRelay';

const GOOD = 'https://hooks.slack.com/services/T0AB12CD3/B0EF45GH6/abcDEF123456ghiJKL';

test('only real Slack webhook addresses are accepted, so the relay cannot reach other hosts', () => {
  assert.ok(checkWebhook(GOOD));
  for (const bad of ['http://hooks.slack.com/services/T0AB12CD3/B0EF45GH6/abcDEF123456', 'https://hooks.slack.com.evil.example/services/T0AB12CD3/B0EF45GH6/abcDEF123456', 'https://evil.example/services/T0AB12CD3/B0EF45GH6/abcDEF123456', 'https://hooks.slack.com:8443/services/T0AB12CD3/B0EF45GH6/abcDEF123456', 'https://user:pw@hooks.slack.com/services/T0AB12CD3/B0EF45GH6/abcDEF123456', 'https://hooks.slack.com/services/T0AB12CD3/B0EF45GH6/abcDEF123456?x=1', 'https://hooks.slack.com/other/T0AB12CD3/B0EF45GH6/abcDEF123456', 'https://hooks.slack.com/services/T0/B0/x', 'http://127.0.0.1:3000/services/T0AB12CD3/B0EF45GH6/abcDEF123456', 'not a url', '', 42, null, 'https://hooks.slack.com/services/T0AB12CD3/B0EF45GH6/' + 'a'.repeat(300)]) assert.equal(checkWebhook(bad as any), null, String(bad));
  assert.ok(checkWebhook('http://127.0.0.1:3000/services/T0AB12CD3/B0EF45GH6/abcDEF123456', true));
  assert.equal(checkWebhook('http://localhost:3000/services/T0AB12CD3/B0EF45GH6/abcDEF123456', true), null);
});

async function withApp(opts: any, fn: (base: string) => Promise<void>) {
  const app = express(); app.use(express.json()); app.use('/slack', slackRelayRoutes(opts));
  const s = app.listen(0, '127.0.0.1'); await new Promise<void>((r) => s.once('listening', r));
  try { await fn('http://127.0.0.1:' + (s.address() as any).port); } finally { s.close(); }
}

test('posts once after approval to a stand-in receiver, returns Slack status, never echoes the address', async () => {
  const got: any[] = [];
  const recv = http.createServer((rq, rs) => { let b = ''; rq.on('data', (c) => (b += c)); rq.on('end', () => { got.push({ url: rq.url, body: JSON.parse(b) }); rs.end('ok'); }); });
  await new Promise<void>((r) => recv.listen(0, '127.0.0.1', r)); const port = (recv.address() as any).port;
  try {
    await withApp({ allowLocalTestHost: true }, async (base) => {
      const hook = `http://127.0.0.1:${port}/services/T0AB12CD3/B0EF45GH6/abcDEF123456ghiJKL`;
      const post = (b: any, origin = base) => fetch(base + '/slack', { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(b) });
      let r = await post({ webhook_url: hook, text: 'Action points, fictional: Sipho to send the request.', approved: true });
      const j = await r.json(); assert.equal(r.status, 200); assert.equal(j.ok, true); assert.equal(j.slack_reply, 'ok'); assert.doesNotMatch(JSON.stringify(j), /abcDEF123456/);
      assert.equal(got.length, 1); assert.equal(got[0].body.text, 'Action points, fictional: Sipho to send the request.'); assert.match(got[0].url, /abcDEF123456ghiJKL$/);
      for (const bad of [{ webhook_url: hook, text: 'x', approved: true }, { webhook_url: hook, text: 'fine text here' }, { webhook_url: hook, text: 'fine text here', approved: 'yes' }, { webhook_url: hook, text: 'mail bob@example.com now', approved: true }, { webhook_url: hook, text: 'call 0821234567 now', approved: true }, { webhook_url: hook, text: 'y'.repeat(3001), approved: true }, { webhook_url: 'https://evil.example/services/T0AB12CD3/B0EF45GH6/abcDEF123456', text: 'fine text here', approved: true }]) { r = await post(bad); assert.equal(r.status, 400, JSON.stringify(bad).slice(0, 80)); }
      r = await post({ webhook_url: hook, text: 'fine text here', approved: true }, 'http://evil.example'); assert.equal(r.status, 403);
      assert.equal(got.length, 1);
    });
  } finally { recv.close(); }
});

test('without the test flag a local address is refused; Slack errors and rate limit are reported honestly', async () => {
  await withApp({}, async (base) => {
    const r = await fetch(base + '/slack', { method: 'POST', headers: { origin: base, 'content-type': 'application/json' }, body: JSON.stringify({ webhook_url: 'http://127.0.0.1:9/services/T0AB12CD3/B0EF45GH6/abcDEF123456', text: 'fine text here', approved: true }) });
    assert.equal(r.status, 400);
  });
  let calls = 0; const fake = (async () => { calls++; return new Response('invalid_token', { status: 403 }); }) as any;
  await withApp({ fetchImpl: fake }, async (base) => {
    const post = () => fetch(base + '/slack', { method: 'POST', headers: { origin: base, 'content-type': 'application/json' }, body: JSON.stringify({ webhook_url: GOOD, text: 'fine text here', approved: true }) });
    let r = await post(); const j = await r.json(); assert.equal(r.status, 502); assert.match(j.error, /status 403/); assert.equal(j.slack_status, 403);
    for (let i = 1; i < 20; i++) await post();
    r = await post(); assert.equal(r.status, 429); assert.equal(calls, 20);
  });
  const boom = (async () => { throw new Error('net'); }) as any;
  await withApp({ fetchImpl: boom }, async (base) => {
    const r = await fetch(base + '/slack', { method: 'POST', headers: { origin: base, 'content-type': 'application/json' }, body: JSON.stringify({ webhook_url: GOOD, text: 'fine text here', approved: true }) });
    assert.equal(r.status, 502); assert.match((await r.json()).error, /Nothing was posted/);
  });
});
