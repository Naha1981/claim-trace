# ADR-006: One server per data store, enforced at start

Status: accepted (11 Dec 2026)

## Context

Several parts of ClaimTrace keep working state inside the server process: job
queues, review reservations, the order of evidence-chain appends, upload slots
and rate counters. Two servers writing the same data could fork an evidence
chain or run the same job twice. A distributed queue with leases would remove
that limit, but it is not built.

## Decision

ClaimTrace runs as **one server process per data store**, and the server
enforces it (`server/singleInstance.ts`):

1. **Data-folder lease.** At start the server creates `.claimtrace-writer.lock`
   in its data folder with an atomic create and refreshes it every 5 seconds. A
   second server finds a live lease and refuses to start with a plain message.
   A lease not refreshed for 30 seconds, or left by a process that is no longer
   running on the same host, is taken over, so a crash never blocks a restart.
2. **Database lock.** When `DATABASE_URL` is set, the server also takes a
   PostgreSQL advisory lock on its own connection before it accepts traffic.
   This covers servers on different machines sharing one database. The
   behaviour is set by `CLAIMTRACE_DB_LOCK`:
   - `takeover` (default): the new server ends the old server's lock session,
     waits up to 15 seconds for the lock, and the old server stops itself as
     soon as it notices. This fits platforms that start the new version before
     stopping the old one (Render's zero-downtime deploys).
   - `refuse`: a second server exits instead of taking over.
   - `off`: no database lock (single-machine setups that rely on the lease).
   If the lock connection drops, the server stops, so the platform restarts it
   and it takes the lock again.
3. **The lease is never copied.** The lease belongs to one process on one
   machine. The optional evaluation mirror (`server/durableMirror.ts`) and the
   offline backup script (`scripts/evaluation-backup.mjs`) skip it, and a
   mirror written by an older build that still holds a lease is not restored.
   Copying it made a freshly deployed server think another server owned its
   new, empty folder, and stop (found on the PR #71 test deploy, 11 Dec 2026).
4. **Lock before load.** The database lock is taken straight after the lease
   and before any saved state is read. During a deploy the old server has
   stopped writing before the new one loads, so the new one never starts from
   a stale copy.
5. **Saved state carries a version.** With a database, the API state that used
   to be JSON files lives in `app_state` (migration 007), one row per store,
   stored as exact text. Every write checks the row version it last saw. If
   another server changed the row, this server stops writing and
   `/api/health` answers 503, instead of overwriting the other server's data.
   A failed write is retried every 2 seconds and also turns health to 503.

Heavy file analysis runs on worker threads inside that one process
(`server/leakageJob.ts`), so one large book does not stall other users.

## Consequences

- Deploy with exactly one instance. During a deploy the new server takes over
  the database lock and the old one stops; on one machine, a second server on
  the same data folder exits with a plain message.
- Capacity comes from a bigger machine, not more machines. Measured on 2 vCPU
  and 4 GB: a 184,550-row, 49 MB claims file is analysed in about 43 seconds
  while the server keeps answering in milliseconds.
- Scaling out later needs a shared job queue and leases first; then this guard
  can be relaxed.
