import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { acquireLease, acquireDatabaseLock, databaseLockMode, LEASE_FILE, LEASE_STALE_MS, SecondInstanceError } from './singleInstance';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ct-lease-'));

test('a second server on the same data folder is refused; after release it may start', () => {
  const dir = tmp();
  const first = acquireLease(dir);
  assert.throws(() => acquireLease(dir), (e: unknown) => e instanceof SecondInstanceError && /already using this data folder/.test(e.message));
  first.release();
  assert.ok(!fs.existsSync(path.join(dir, LEASE_FILE)));
  acquireLease(dir).release();
});

test('a lease left by a crashed server is taken over', () => {
  const dir = tmp();
  const file = path.join(dir, LEASE_FILE);
  // Same host, a process id that is not running.
  fs.writeFileSync(file, JSON.stringify({ pid: 2 ** 22 + 12345, host: os.hostname(), started: 'earlier' }));
  acquireLease(dir).release();
  // Another host, but not refreshed for longer than the stale window.
  fs.writeFileSync(file, JSON.stringify({ pid: 1, host: 'other-host', started: 'earlier' }));
  const old = new Date(Date.now() - LEASE_STALE_MS - 5_000);
  fs.utimesSync(file, old, old);
  acquireLease(dir).release();
  // Another host, refreshed just now: refused.
  fs.writeFileSync(file, JSON.stringify({ pid: 1, host: 'other-host', started: 'now' }));
  assert.throws(() => acquireLease(dir), SecondInstanceError);
});

test('PostgreSQL: refuse mode lets only one server hold the lock; takeover mode hands it to the newest', { skip: !process.env.CT_TEST_PG_TLS_URL && 'set CT_TEST_PG_TLS_URL (sslmode=verify-full) and CT_TEST_PG_CA_PEM to run' }, async () => {
  const url = process.env.CT_TEST_PG_TLS_URL!;
  const ca = process.env.CT_TEST_PG_CA_PEM;
  const first = await acquireDatabaseLock(url, ca, () => assert.fail('lock lost'), 'refuse');
  await assert.rejects(acquireDatabaseLock(url, ca, () => undefined, 'refuse'), (e: unknown) => e instanceof SecondInstanceError && /already holds this database/.test(e.message));
  await first.release();

  let oldStopped = false;
  const old = await acquireDatabaseLock(url, ca, () => { oldStopped = true; }, 'refuse');
  const newest = await acquireDatabaseLock(url, ca, () => assert.fail('newest lost'), 'takeover');
  for (let i = 0; i < 40 && !oldStopped; i++) await new Promise((r) => setTimeout(r, 50));
  assert.ok(oldStopped, 'the older server is told to stop');
  await assert.rejects(acquireDatabaseLock(url, ca, () => undefined, 'refuse'), SecondInstanceError);
  await newest.release();
  await old.release();
});

test('lock mode setting', () => {
  assert.equal(databaseLockMode({}), 'takeover');
  assert.equal(databaseLockMode({ CLAIMTRACE_DB_LOCK: 'refuse' }), 'refuse');
  assert.equal(databaseLockMode({ CLAIMTRACE_DB_LOCK: 'OFF' }), 'off');
  assert.equal(databaseLockMode({ CLAIMTRACE_DB_LOCK: 'nonsense' }), 'takeover');
});

// ---------- Phase 2 F-34: a database blip is not an outage ----------
import { retakeLockWithin, type RelockAttempt } from './singleInstance';

function fakeClock() {
  let t = 0;
  return { now: () => t, sleep: async (ms: number) => { t += ms; } };
}

test('F-34 the lock is taken back after a short outage instead of stopping the server', async () => {
  const c = fakeClock();
  const answers: RelockAttempt[] = ['unreachable', 'unreachable', 'unreachable', 'regained'];
  const r = await retakeLockWithin(async () => answers.shift()!, 30_000, 2_000, c.now, c.sleep);
  assert.equal(r, 'regained');
});

test('F-34 another server holding the lock means stop at once (never a takeover back)', async () => {
  const c = fakeClock();
  let tries = 0;
  assert.equal(await retakeLockWithin(async () => { tries++; return 'other_holder'; }, 30_000, 2_000, c.now, c.sleep), 'other_holder');
  assert.equal(tries, 1);
});

test('F-34 a database that stays away for the whole window still stops the server (the host restarts it)', async () => {
  const c = fakeClock();
  let tries = 0;
  const r = await retakeLockWithin(async () => { tries++; return 'unreachable'; }, 30_000, 2_000, c.now, c.sleep);
  assert.equal(r, 'gave_up');
  assert.ok(tries >= 10 && tries <= 16, `kept trying through the window (${tries})`);
  assert.ok(c.now() <= 31_000, 'gave up within the window');
  // A thrown error counts as unreachable, not a crash.
  const c2 = fakeClock();
  assert.equal(await retakeLockWithin(async () => { throw new Error('ECONNREFUSED'); }, 4_000, 2_000, c2.now, c2.sleep), 'gave_up');
});

test('F-34 PostgreSQL: killing the lock connection (the Phase 2 repro) no longer stops the server', { skip: !process.env.CT_TEST_PG_TLS_URL && 'set CT_TEST_PG_TLS_URL (sslmode=verify-full) and CT_TEST_PG_CA_PEM to run' }, async () => {
  const url = process.env.CT_TEST_PG_TLS_URL!;
  const ca = process.env.CT_TEST_PG_CA_PEM;
  let stopped = false;
  const held = await acquireDatabaseLock(url, ca, () => { stopped = true; }, 'refuse', 15_000, 20_000);
  const { Client } = await import('pg');
  const { verifiedPostgresConfig } = await import('./postgresTransport');
  const admin = new Client(verifiedPostgresConfig(url, ca)); await admin.connect();
  try {
    const killed = await admin.query(`SELECT pg_terminate_backend(pid) AS ok FROM pg_locks WHERE locktype = 'advisory' AND objid = $1 AND granted AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`, [72_635_490]);
    assert.equal(killed.rows.length, 1, 'the lock connection was terminated');
    // Wait for the server to take it back.
    let back = false;
    for (let i = 0; i < 80 && !back; i++) {
      await new Promise((r) => setTimeout(r, 100));
      back = (await admin.query(`SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND objid = $1 AND granted AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`, [72_635_490])).rows.length === 1;
    }
    assert.ok(back, 'the lock is held again');
    assert.equal(stopped, false, 'the server kept running');
    await assert.rejects(acquireDatabaseLock(url, ca, () => undefined, 'refuse'), SecondInstanceError, 'still exactly one holder');
  } finally { await held.release(); await admin.end(); }
});
