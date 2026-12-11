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
