# Backups and restore for the insurer service (Render)

For the operator (NahaLabs). Rehearsed on 16 Dec 2026: `qa/staging-rehearsal/REHEARSAL_2026-12-16.json`
(scenarios 4 and 5).

## What is backed up, where

| Data | Lives in | Backup | How far back |
|---|---|---|---|
| Claims, users, organisations, audit trails, decisions, the ledger, recovery cases, incidents, kill switches, routing | PostgreSQL (`claimtrace-insurer-db`, `basic-1gb`) | Render point-in-time recovery, continuous | 3 days on a Hobby workspace, 7 days on Pro |
| Same | Same | Render logical exports (**Create export**, downloadable) | Each export kept 7 days; download to keep longer |
| Evidence originals, investigations (forensic desk), look-back jobs, verification costs, agent operations, enterprise operations | The persistent disk at `/var/data` | Render disk snapshot, every 24 hours | 7 days |

The free database plan has no backups at all and is deleted after 30 days; the insurer blueprint
never uses it.

## Never do this

- **Never run `pg_dump` with the app's own database user.** It fails, because every table forces
  row-level security. That failure is correct.
- **Never "fix" that with `pg_dump --enable-row-security`.** It succeeds and writes a backup that is
  silently missing almost everything (rehearsal: 98 KB instead of 1.8 MB, exit code 0).
- **Never run `ALTER TABLE ... NO FORCE ROW LEVEL SECURITY`** to take a backup. While it is off, the
  running app can read across insurers. (The app also refuses to start if any table lacks it.)

Use Render's point-in-time recovery and Render's exports; Render runs those itself.

## Restore after data loss or corruption

1. **Pick the moment T** to go back to: just before the problem. Prefer the time of the latest disk
   snapshot before the problem, so the database and the evidence files match.
2. **Database**: the database's **Recovery** page, **Restore database**, time T. Render creates a
   *new* database; the original is untouched.
3. **Disk**: the service's **Disk** page, restore the snapshot closest to T (it replaces the whole disk).
4. **Point the service at the new database**: in the service's **Environment**, set `DATABASE_URL` to
   the new database's **external** URL with `?sslmode=verify-full` at the end. Render redeploys.
5. **Check**: `node scripts/post-deploy-check.mjs https://<address>` must pass. Sign in as an admin,
   check the claim count, and download one evidence original you know.
6. **Anything added between the disk snapshot and T**: its record is back but its file is not. The
   app says "Original unavailable or integrity verification failed. No replacement was generated."
   and never serves a wrong file (rehearsal scenario 5). Ask the insurer to upload those documents
   again from their own system.
7. Keep the old database suspended for a week, then delete it.

## Restore from a downloaded export into a new database

Rehearsed (scenario 4) with the app's own non-superuser user, like a new Render database's default
user. Use PostgreSQL client tools of the database's major version.

```sh
tar -zxvf <export>.dir.tar.gz
pg_restore --no-owner --no-acl --exit-on-error -d "<new database external URL>?sslmode=verify-full" <extracted directory>
```

Then steps 3 to 5 above. On start the app re-checks that all 30 tenant tables force row-level
security and refuses to start otherwise.

## Drill

Once a month, and before the first insurer goes live: restore the latest export into a scratch
database, start a scratch copy of the service against it, and run the post-deploy check. Write the
date and result in the release gate document.
