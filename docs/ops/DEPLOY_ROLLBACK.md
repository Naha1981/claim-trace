# Deploy and roll back the insurer service (Render)

For the operator (NahaLabs). The service is `claimtrace-insurer` from `render.insurer.yaml`.
Rehearsed end to end on 16 Dec 2026: `qa/staging-rehearsal/REHEARSAL_2026-12-16.json`.

## The one rule

**Never roll an insurer service back to a release older than `83ed5b1`.** Older releases let anyone
create an organisation without the setup code, and hide recovery cases and incidents while they run.
The first real deploy is this release or later, so any earlier deploy of the same service qualifies.

## Before a deploy (2 minutes)

1. Write down the commit that is live now (Render, the service's **Deploys** page). That is your
   rollback target.
2. If the release notes mention a database migration, create a logical backup first: the database's
   **Recovery** page, **Create export**. Point-in-time recovery runs all the time anyway.
3. Pick a quiet moment. With a persistent disk, Render stops the old instance before it starts the
   new one: a few seconds of downtime on every deploy. Insurer users see "unavailable" briefly and
   their sign-in survives.

## Deploy

`autoDeploy` is off on purpose. On the service page: **Manual Deploy**, then **Deploy latest commit**
(or **Deploy a specific commit**). Wait for "Deploy live".

## After every deploy: the check (1 minute)

```sh
node scripts/post-deploy-check.mjs https://<insurer-service-address>
```

No secrets are needed. It checks that the service is up on PostgreSQL with sign-in on, the region is
stated, the data folder is on the persistent disk, security headers and HTTPS are in place, scripts
are cached properly, signed-out requests are refused, and sign-up without the setup code is refused.

For the signed-in checks too, use a dedicated test account in a test organisation (never an
insurer's real user):

```sh
CHECK_EMAIL=ops-check@... CHECK_PASSWORD=... node scripts/post-deploy-check.mjs https://<address>
```

- **Exit 0, "Deployment checks passed"**: done.
- **Exit 1, "DO NOT hand this deployment to users"**: read the `FAIL` lines. A setting (for example
  "sign-up is closed", "region is stated") is fixed in **Environment**. Anything the new release
  broke: roll back now (below). Do not try to fix code forward while insurers are using it.
- While an insurer's first administrator is being set up, sign-up is open on purpose: run the check
  with `CHECK_SIGNUP_OPEN=1` until the code is deleted again.

## Roll back

1. Render, the service's **Deploys** page: find the last good deploy (the commit you wrote down),
   click **Rollback**, then **Rollback to this deploy**. Check it is not older than `83ed5b1`.
   Render reuses that deploy's build, so it is quicker than a normal deploy, and it switches
   automatic deploys off (they are off for this service anyway).
2. **A rollback brings back that deploy's environment variables** (render.com/docs/rollbacks). If
   `CLAIMTRACE_SIGNUP_CODE` was deleted after that deploy, the old code comes back and sign-up is open
   again with a code an insurer already has. The check below fails in that case ("sign-up is closed");
   delete the variable again.
3. Run the check again. It must pass.
4. Tell the owner what happened and which commit is live.

The disk is never rolled back (Render keeps it across all deploys); restoring a disk snapshot is a
separate step, only for data loss (`docs/ops/BACKUP_RESTORE.md`).

Rolling back is safe for the data. Database migrations only ever add things (tables, columns,
security policies); they never change or remove data. In the rehearsal, the previous release started
cleanly on the database the newer release had already migrated, and rolling forward again brought
back every record exactly (fingerprint identical).

## If the service refuses to start

Insurer mode refuses to start rather than run unsafely. The log names every setting to fix, for
example a missing `NAHASHIELD_DATA_DIR` (the disk), a `DATABASE_URL` without `sslmode=verify-full`, a
weak `NAHASHIELD_AUTH_SECRET`, or a database table without forced row-level security. Fix the setting
in **Environment**; Render redeploys.

## Never

- Never scale the service above one instance (ADR-006; the disk prevents it anyway).
- Never remove the disk or change `NAHASHIELD_DATA_DIR`: evidence originals and investigations live there.
- Never set `NAHASHIELD_SAMPLE_ROLES=on`, `NAHASHIELD_LOGIN=off` or a non-production `NODE_ENV` on this
  service (it refuses to start anyway).
