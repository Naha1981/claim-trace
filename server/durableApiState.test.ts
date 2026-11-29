import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { workspaceApiRoutes } from './workspaceApi';
import { recoveryRoutes } from './recoveryApi';
import { DurableApiState } from './durableApiState';

async function serve(router: express.Router, action: (base: string) => Promise<void>) {
  const app = express(); app.use(express.json()); app.use('/api', router);
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  try { await action('http://127.0.0.1:' + (server.address() as any).port + '/api'); }
  finally { await new Promise<void>(resolve => server.close(() => resolve())); }
}
const post = async (url: string, body: unknown, key: string) => {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': key }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
};

test('versioned claims and recovery data plus replay responses survive a new router/store instance', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'claimtrace-durable-'));
  const database = path.join(dir, 'api.sqlite');
  try {
    for (const [factory, endpoint, data] of [
      [workspaceApiRoutes, '/claims', { policy_id: 'SYN-POL-01', claim_type: 'funeral', amount_claimed_cents: 10000 }],
      [recoveryRoutes, '/', { claim_id: 'SYN-CLM-01', amount_paid_cents: 10000, reason: 'Synthetic review' }],
    ] as const) {
      let first: any;
      let router = factory({ database });
      await serve(router, async base => { first = await post(base + endpoint, data, 'restart-key'); assert.equal(first.status, 201); });
      router.closeStore!();
      router = factory({ database });
      await serve(router, async base => {
        assert.deepEqual(await post(base + endpoint, data, 'restart-key'), first);
        assert.equal((await post(base + endpoint, { ...data, notes: 'changed' }, 'restart-key')).status, 409);
        const id = first.body.claim_id && endpoint === '/claims' ? first.body.claim_id : first.body.recovery_case_id;
        assert.equal((await fetch(base + (endpoint === '/' ? '' : endpoint) + '/' + id)).status, 200);
      });
      router.closeStore!();
    }
    const db = new DatabaseSync(database);
    const receipts = db.prepare('SELECT status FROM api_receipts').all();
    assert(receipts.some(r => r.status === 409));
    db.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('failed requests roll back mutations; corrupt snapshots are never silently reseeded', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'claimtrace-rollback-'));
  const database = path.join(dir, 'api.sqlite');
  const values = new Map<string, any>();
  const durable = new DurableApiState(database, 'probe', { values });
  const router = express.Router(); router.use(durable.middleware);
  router.post('/reject', (_req, res) => { values.set('uncommitted', true); res.status(422).json({ error: 'reject' }); });
  router.post('/accept', (_req, res) => { values.set('committed', true); res.json({ ok: true }); });
  try {
    await serve(router, async base => {
      assert.equal((await post(base + '/reject', {}, 'r')).status, 422);
      assert.equal(values.size, 0);
      assert.equal((await post(base + '/accept', {}, 'a')).status, 200);
    });
    durable.close();
    const db = new DatabaseSync(database);
    db.prepare('UPDATE api_state SET payload=? WHERE namespace=?').run('{"values":[]}', 'probe'); db.close();
    assert.throws(() => new DurableApiState(database, 'probe', { values: new Map() }), /checksum mismatch/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
