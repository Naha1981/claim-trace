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
   PostgreSQL advisory lock on its own connection. This covers servers on
   different machines sharing one database. If that connection drops, the
   server stops, so the platform restarts it and it takes the lock again.

Heavy file analysis runs on worker threads inside that one process
(`server/leakageJob.ts`), so one large book does not stall other users.

## Consequences

- Deploy with exactly one instance and no zero-downtime overlap. A new server
  waits for the old one to stop; if they overlap, the new one exits and the
  platform retries.
- Capacity comes from a bigger machine, not more machines. Measured on 2 vCPU
  and 4 GB: a 184,550-row, 49 MB claims file is analysed in about 43 seconds
  while the server keeps answering in milliseconds.
- Scaling out later needs a shared job queue and leases first; then this guard
  can be relaxed.
