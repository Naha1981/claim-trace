import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { intakeRoutes } from './insurerIntake';

// The insurer webhook is open to the internet (its shared secret is the check), so a
// caller that floods it is slowed down instead of tying up the server.
test('insurer webhook is rate limited per caller', async () => {
  const app = express();
  app.use(express.json());
  app.use('/intake', intakeRoutes().router);
  const srv = app.listen(0);
  await new Promise((r) => srv.once('listening', r));
  const url = `http://127.0.0.1:${(srv.address() as { port: number }).port}/intake/webhook/no-such-profile`;
  try {
    const first = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    assert.equal(first.status, 404, 'an unknown connector is refused in plain words');
    let last = 0;
    for (let i = 1; i < 1201 && last !== 429; i++) {
      const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
      last = r.status; await r.arrayBuffer();
    }
    assert.equal(last, 429, 'the 1,201st push in a minute is turned away');
    const body = await (await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).json();
    assert.match(String(body.error), /Too many pushes/);
  } finally { srv.close(); }
});
