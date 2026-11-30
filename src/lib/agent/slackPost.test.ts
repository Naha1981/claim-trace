import test from 'node:test';
import assert from 'node:assert/strict';
import { loadWebhook, saveWebhook, forgetWebhook, slackMessage, postToSlack } from './slackPost.ts';
import { extractMeeting } from './meetingActions.ts';

function mem() { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); } }; }

test('the webhook address is kept only when saved, and can be forgotten', () => {
  const s = mem(); assert.equal(loadWebhook(s), ''); saveWebhook(' https://hooks.slack.com/services/T0AB12CD3/B0EF45GH6/abcDEF123456 ', s);
  assert.equal(loadWebhook(s), 'https://hooks.slack.com/services/T0AB12CD3/B0EF45GH6/abcDEF123456'); forgetWebhook(s); assert.equal(loadWebhook(s), '');
});

test('the message carries the action points and the check-by-a-person note, capped at 3000 characters', () => {
  const m = slackMessage(extractMeeting('Sipho: I will send the request by Friday.'));
  assert.match(m, /fictional test data, a person must check/); assert.match(m, /Sipho: I will send the request/);
  const big = extractMeeting(Array.from({ length: 200 }, (_, i) => `Sipho: I will check item number ${i} by Friday.`).join('\n'));
  assert.ok(slackMessage(big).length <= 3000);
});

test('nothing is sent without approval or an address; failures are shown, success quotes Slack', async () => {
  let calls = 0; const ok = (async () => { calls++; return new Response(JSON.stringify({ ok: true, slack_status: 200, slack_reply: 'ok' }), { status: 200 }); }) as any;
  assert.equal((await postToSlack('https://hooks.slack.com/services/T0AB12CD3/B0EF45GH6/abcDEF123456', 'hello there', false, ok)).ok, false);
  assert.equal((await postToSlack('', 'hello there', true, ok)).ok, false); assert.equal(calls, 0);
  const good = await postToSlack('https://hooks.slack.com/services/T0AB12CD3/B0EF45GH6/abcDEF123456', 'hello there', true, ok); assert.equal(good.ok, true); assert.match(good.message, /Slack replied "ok" \(status 200\)/); assert.equal(calls, 1);
  const bad = (async () => new Response(JSON.stringify({ error: 'Slack did not accept it (status 403).' }), { status: 502 })) as any;
  const r = await postToSlack('https://hooks.slack.com/services/T0AB12CD3/B0EF45GH6/abcDEF123456', 'hello there', true, bad); assert.equal(r.ok, false); assert.match(r.message, /403/);
  const boom = (async () => { throw new Error('x'); }) as any; assert.match((await postToSlack('https://hooks.slack.com/services/T0AB12CD3/B0EF45GH6/abcDEF123456', 'hello there', true, boom)).message, /Nothing was posted/);
});
