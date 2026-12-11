import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { ROOMS, botReply, mentionedBots, teamRoomsRoutes } from './teamRooms';

async function withServer(fn: (base: string) => Promise<void>) {
  const app = express();
  app.use(express.json());
  app.use('/api/rooms', teamRoomsRoutes({ botDelayMs: 10 }));
  const srv = app.listen(0);
  try { await fn(`http://127.0.0.1:${(srv.address() as AddressInfo).port}`); } finally { srv.closeAllConnections?.(); srv.close(); }
}

test('mentions pick the named bot; @team asks the Chief', () => {
  const room = ROOMS[0];
  assert.deepEqual(mentionedBots('@policy what is the waiting period?', room), ['policy']);
  assert.deepEqual(mentionedBots('@team status?', room), ['chief']);
  assert.deepEqual(mentionedBots('@recovery hello', room), ['recovery']);
  assert.deepEqual(mentionedBots('no mention here', room), []);
  assert.match(botReply('chief', 'x', room).text, /No fraud finding/);
});

test('rooms list, seeded history, post and bot reply over the live stream', async () => {
  await withServer(async (base) => {
    const list = await (await fetch(`${base}/api/rooms`)).json();
    assert.equal(list.rooms.length, 4);
    const hist = await (await fetch(`${base}/api/rooms/ct-10482/messages`)).json();
    assert.ok(hist.messages.length >= 5);
    const last = hist.messages.at(-1).seq;

    const ctrl = new AbortController();
    const stream = await fetch(`${base}/api/rooms/ct-10482/stream?name=Ann&after=${last}`, { signal: ctrl.signal });
    assert.equal(stream.headers.get('content-type'), 'text/event-stream; charset=utf-8');
    const reader = stream.body!.getReader();
    let buf = '';
    const until = async (re: RegExp) => { while (!re.test(buf)) { const { value, done } = await reader.read(); if (done) break; buf += new TextDecoder().decode(value); } };

    const bad = await fetch(`${base}/api/rooms/ct-10482/messages`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'hi' }) });
    assert.equal(bad.status, 400);
    const ok = await fetch(`${base}/api/rooms/ct-10482/messages`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Ann', role: 'Investigator', text: '@policy check the waiting period' }) });
    assert.equal(ok.status, 201);
    assert.deepEqual((await ok.json()).bots_answering, ['policy']);
    await until(/Policy Bot/);
    assert.match(buf, /joined the room/);
    assert.match(buf, /check the waiting period/);
    assert.match(buf, /waiting-period clause/);
    ctrl.abort();

    const cross = await fetch(`${base}/api/rooms/ct-10482/messages`, { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://evil.example' }, body: JSON.stringify({ name: 'X', text: 'hi' }) });
    assert.equal(cross.status, 403);
    assert.equal((await fetch(`${base}/api/rooms/nope/messages`)).status, 404);
  });
});

test('an @mention reaches an agent that is not listed in the room', () => {
  const room = ROOMS.find((r) => r.id === 'ct-10482')!;
  assert.ok(!room.bots.includes('address'));
  assert.deepEqual(mentionedBots('@address can you confirm the street?', room), ['address']);
  assert.deepEqual(mentionedBots('just people talking', room), []);
});

test('only signed-in roles that may request documents can record an approval; visitors are labelled', async () => {
  const app = express();
  app.use(express.json());
  // Stand-in for the auth middleware: x-test-role attaches a signed-in user.
  app.use((req, _res, next) => {
    const role = req.headers['x-test-role'];
    if (role) (req as express.Request & { authUser?: unknown }).authUser = { user: { user_id: 'u1', email: `${role}@sample.test`, role, tenant_id: 't1' } };
    next();
  });
  app.use('/api/rooms', teamRoomsRoutes({ botDelayMs: 10 }));
  const srv = app.listen(0);
  const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  const post = (body: unknown, role?: string) => fetch(`${base}/api/rooms/ct-10482/messages`, { method: 'POST', headers: { 'content-type': 'application/json', ...(role ? { 'x-test-role': role } : {}) }, body: JSON.stringify(body) });
  try {
    const approval = { name: 'Vee', role: 'Claims manager', text: 'I approve the recommendation.', approval: true };
    assert.equal((await post(approval)).status, 401, 'a visitor cannot approve');
    assert.equal((await post(approval, 'legal')).status, 403, 'a role without request_documents cannot approve');
    const ok = await post(approval, 'claims_manager');
    assert.equal(ok.status, 201);
    assert.equal((await ok.json()).message.role, 'Claims manager');
    const chat = await post({ name: 'Vee', role: 'Claims manager', text: 'hello' });
    assert.equal(chat.status, 201);
    assert.equal((await chat.json()).message.role, 'Claims manager (visitor)', 'a visitor cannot pass as staff');
  } finally { srv.closeAllConnections?.(); srv.close(); }
});
