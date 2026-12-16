# Phase 2 QA harness

These scripts drive a **disposable local** ClaimTrace server with synthetic data. `lib.mjs` refuses any base URL that is not localhost.

**Never point these scripts at production.** Tokens are kept in `/tmp/p2-state.json`, outside the repo. Never commit that file.

## Rig

1. Start a fresh Postgres database. Start the server in insurer mode with sign-in on, on port 3320 (`P2_BASE`, default `http://127.0.0.1:3320`).
2. `node qa/phase2/seed.mjs`: creates the Alpha and Beta tenants, the 5 fixture roles plus the extra product roles, and the claims in both stores, then uploads the evidence originals.

## Runs (each writes `qa/phase2/evidence/…`)

| Script | What |
|---|---|
| `routes.mjs` | Route inventory parsed from the server code (395 routes) |
| `sweep.mjs <attacker> <victim>` | Object-level (id) sweep, all roles |
| `listsweep.mjs <attacker> <victim>` | List and report routes searched for the victim's data |
| `proofs.mjs tenant\|auth\|rbac` | Targeted proofs |
| `bizlogic.mjs`, `tc012.mjs` | Business rules, concurrency |
| `inputs.mjs` | XSS, SQL injection, traversal, uploads, SSRF, headers |
| `extra.mjs`, `collision.mjs`, `vault2.mjs`, `intakelog.mjs`, `ks3.mjs` | SEC-TENANT-05/07/08, TC-029/030, vault retest, intake log, kill switch without sign-in |
| `auth2.mjs` | Expired tokens, login throttle (needs `P2_AUTH_SECRET` from the test server's environment) |
| `ui.mjs` | Playwright and axe, all routes and roles (`CHROME`, `P2_AXE`, `P2_SHOTS`) |
| `perf.mjs` | 1 then 2 VUs, 1 s think time (`P2_PERF_SECONDS`, `P2_THINK_MS`) |
| `defects.mjs` | Regenerates `reports/defect_register.csv` (retest outcomes from `retest.json`) |

## Clean rerun

1. Reset the database.
2. Clear the server's data folder.
3. Restart the server; restarting invalidates old tokens.
4. Run `seed.mjs` again, then run the scripts.

Several scripts create data (claims, savings, notes, switches), so run order changes later counts.
