import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client } from 'pg';
import { verifiedPostgresConfig } from './postgresTransport';

// ADR-006: ClaimTrace runs as ONE server process per data store.
//
// Several parts keep state in the process (job queues, review reservations,
// evidence-chain ordering, upload slots). Two servers writing the same data
// could fork the evidence chain or run the same job twice. Rather than pretend
// a second instance is safe, the server refuses to start when another one
// already holds the data:
//   1. a lease file in the data folder, refreshed every few seconds, so a
//      crashed server never leaves a permanent lock; and
//   2. a PostgreSQL advisory lock whenever DATABASE_URL is set, which also
//      covers servers on different machines sharing one database.
// Scaling out later needs a shared job queue and leases first (see
// docs/adr/ADR-006-one-server-per-data-store.md).

export const LEASE_FILE = '.claimtrace-writer.lock';

/**
 * True for the lease file and its working copies (`.stale`, `.<pid>.<random>`).
 * The lease belongs to one running process on one machine: copying it (the
 * durable mirror, a backup) and restoring it on another machine would make the
 * new server believe a different server owns the folder. Never copy it.
 */
export function isLeaseFile(name: string): boolean {
  const base = name.split(/[\\/]/).pop() ?? name;
  return base === LEASE_FILE || base.startsWith(`${LEASE_FILE}.`);
}
export const LEASE_REFRESH_MS = 5_000;
export const LEASE_STALE_MS = 30_000;
/** Fixed advisory-lock key: "ClaimTrace writer". */
export const PG_LOCK_KEY = 72_635_490;

export class SecondInstanceError extends Error {
  constructor(message: string) { super(message); this.name = 'SecondInstanceError'; }
}

type LeaseBody = { pid: number; host: string; started: string };

function alive(pid: number): boolean {
  try { process.kill(pid, 0); return true; } catch (e) { return (e as NodeJS.ErrnoException).code === 'EPERM'; }
}

function readLease(file: string): { body: LeaseBody | null; ageMs: number } | null {
  try {
    const st = fs.statSync(file);
    let body: LeaseBody | null = null;
    try { body = JSON.parse(fs.readFileSync(file, 'utf8')) as LeaseBody; } catch { body = null; }
    return { body, ageMs: Date.now() - st.mtimeMs };
  } catch { return null; }
}

/** Take the data-folder lease, or throw SecondInstanceError. */
export function acquireLease(dataDir: string, now: () => number = Date.now): { release: () => void } {
  fs.mkdirSync(dataDir, { recursive: true });
  const file = path.join(dataDir, LEASE_FILE);
  const me: LeaseBody = { pid: process.pid, host: os.hostname(), started: new Date(now()).toISOString() };
  const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}`;
  fs.writeFileSync(tmp, JSON.stringify(me), { mode: 0o600 });
  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      try { fs.linkSync(tmp, file); break; } // atomic: fails if the lease exists
      catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'EEXIST' || attempt === 1) {
          if ((e as NodeJS.ErrnoException).code === 'EEXIST') throw new SecondInstanceError('Another ClaimTrace server took the data folder at the same moment. Only one server may run per data store.');
          throw e;
        }
        const held = readLease(file);
        const sameHostDead = held?.body && held.body.host === me.host && held.body.pid !== me.pid && !alive(held.body.pid);
        const stale = !held || held.ageMs > LEASE_STALE_MS || sameHostDead;
        if (!stale) {
          const who = held?.body ? `process ${held.body.pid} on ${held.body.host}, started ${held.body.started}` : 'another process';
          throw new SecondInstanceError(`Another ClaimTrace server is already using this data folder (${who}). Only one server may run per data store. Stop the other one first; if it has just stopped, wait ${Math.round(LEASE_STALE_MS / 1000)} seconds and start again.`);
        }
        // Move the stale lease aside. Only one starter can win this rename.
        try { fs.renameSync(file, `${file}.stale`); } catch { /* someone else moved it: retry the link */ }
      }
    }
  } finally {
    try { fs.unlinkSync(tmp); } catch { /* already gone */ }
  }
  const timer = setInterval(() => {
    try { const t = new Date(); fs.utimesSync(file, t, t); } catch { /* checked below */ }
    const held = readLease(file);
    if (!held?.body || held.body.pid !== me.pid || held.body.host !== me.host) {
      console.error('[ClaimTrace] the single-server lease was lost; stopping so two servers never write the same data.');
      process.exit(1);
    }
  }, LEASE_REFRESH_MS);
  timer.unref();
  return {
    release: () => {
      clearInterval(timer);
      const held = readLease(file);
      if (held?.body?.pid === me.pid && held.body.host === me.host) { try { fs.unlinkSync(file); } catch { /* gone */ } }
    },
  };
}

export type DatabaseLockMode = 'takeover' | 'refuse' | 'off';

/** CLAIMTRACE_DB_LOCK: takeover (default), refuse or off. */
export function databaseLockMode(env: NodeJS.ProcessEnv = process.env): DatabaseLockMode {
  const v = String(env.CLAIMTRACE_DB_LOCK || 'takeover').toLowerCase();
  return v === 'refuse' || v === 'off' ? v : 'takeover';
}

/**
 * Take the PostgreSQL advisory lock on a dedicated connection.
 *
 * "takeover" is for hosts that start the new server before stopping the old one
 * (zero-downtime deploys): the newest server ends the old holder's lock
 * connection, the old server sees the lock is gone and stops cleanly, and only
 * one server ever holds the lock. "refuse" throws SecondInstanceError instead.
 */
export async function acquireDatabaseLock(databaseUrl: string, caPem: string | undefined, onLost: () => void, mode: 'takeover' | 'refuse' = 'refuse', waitMs = 15_000): Promise<{ release: () => Promise<void> }> {
  const client = new Client(verifiedPostgresConfig(databaseUrl, caPem));
  await client.connect();
  const tryLock = async () => (await client.query<{ ok: boolean }>('SELECT pg_try_advisory_lock($1) AS ok', [PG_LOCK_KEY])).rows[0]?.ok === true;
  let ok = await tryLock();
  if (!ok && mode === 'takeover') {
    console.warn('[ClaimTrace] another server holds the database lock; taking over (the older server will stop).');
    const deadline = Date.now() + waitMs;
    while (!ok && Date.now() < deadline) {
      await client.query(
        `SELECT pg_terminate_backend(pid) FROM pg_locks
          WHERE locktype = 'advisory' AND classid = 0 AND objid = $1 AND objsubid = 1 AND granted AND pid <> pg_backend_pid()`,
        [PG_LOCK_KEY],
      ).catch(() => undefined);
      await new Promise((r) => setTimeout(r, 250));
      ok = await tryLock();
    }
  }
  if (!ok) {
    await client.end().catch(() => undefined);
    throw new SecondInstanceError('Another ClaimTrace server already holds this database. Only one server may run per data store. Stop the other one first.');
  }
  let releasing = false;
  let reported = false;
  const lost = (why: string) => {
    if (releasing || reported) return;
    reported = true;
    console.error(`[ClaimTrace] the database single-server lock was lost (${why}); stopping so two servers never write the same data.`);
    onLost();
  };
  client.on('error', (e) => lost(e.message));
  client.on('end', () => lost('connection closed'));
  return {
    release: async () => {
      releasing = true;
      await client.query('SELECT pg_advisory_unlock($1)', [PG_LOCK_KEY]).catch(() => undefined);
      await client.end().catch(() => undefined);
    },
  };
}
