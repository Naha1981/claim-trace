# Tenant persistence check and "add a connector pull to the queue" (15 Dec 2026)

## What was reported

With `DATABASE_URL` set, a newly signed-up organisation lost its data on the next deploy. The report
said: `workspace_state` has 0 rows before and after a 16-claim pull, and the tenant store reports
`local-persistent` with 0 claims.

## What the measurements show

Every reading below comes from real HTTP calls and real SQL. Raw output is in `before-main.txt` and
`after-branch.txt`. The test setup:

- Main's own code (`067d40f`, `tsx server.ts`), with `render.yaml`'s settings: sample data, sign-in on,
  production mode.
- A brand-new PostgreSQL 17 database over verify-full TLS, owned by a non-superuser role without
  BYPASSRLS, the same kind of account Render provides.

1. **Tenant workspaces already persist on main.**
   - At first use, a new organisation gets its own `workspace_state` row (`kind=tenant`), and its
     `/api/state` reports `db_mode=postgres`.
   - An upload of 16 claims plus one hand-added claim moved the row from version 1 to 5, with all 17
     claims inside it.
   - Then a redeploy: stop, wipe the disk folder, start. The same organisation came back in the same
     workspace, `db_mode=postgres`, with all 17 claims. The disk never held a `workspaces/` folder.
2. **"0 rows" is what the table owner sees.** `workspace_state` has forced row-level security, so the
   owning role sees no rows until it names a workspace. `rls-owner-count.txt` shows the same database
   read two ways: 0 rows as the owner, every row as a superuser.
3. **The 16-claim pull never saved anything.** "Pull claims" on the Harbour Mutual test feed reported
   16 claims, but the organisation's row stayed at version 6 with no new claims.
   - That route (`POST /api/intake/fetch`) only analyses.
   - The screen had no "Add these claims to my queue" button after a pull, only after a file
     (`before-main-1-after-pull-no-button.png`: "read only, not yet in your queue").
4. A tenant reporting `local-persistent` could not be reproduced on main or on this branch.

## What changed

The screen now shows the same "Add these claims to my queue" section after a connector pull as after a
file.

- **Server reads the connector again.** Pressing the button calls `POST /api/intake/store-pull`. The
  browser sends only which connector to use and its address, never claim rows. The server re-reads
  that connector through the code "Pull claims" uses: the same profile lookup, the same real-data gate,
  the same readers.
- **Same save path as a file.** The rows are then saved exactly like a file upload: the same row
  checks, no claim added twice, the 2,000-row limit, the intake snapshot, and no savings credit.
- **Sign-in rules unchanged.** Only the signed-in organisation's own workspace is used, with the same
  sign-in and role rules.
- **Test-feed claims are never saved on insurer data.** On an organisation working on its own data,
  claims from a built-in test feed are made up. The screen does not offer them, and the server refuses
  them with 403 `TEST_FEED_ON_INSURER_DATA` (`after-insurer-data-test-feed-refused.png`).

**After** (this branch, built server, the same Render settings, a fresh database):

- A pull followed by the button added 15 claims. The feed holds `LIB-SYN-013` twice (a planted
  duplicate payment), and the repeat is listed as not added.
- The organisation's row went to version 3 with 15 claims, and the claims queue shows them.
- After a redeploy (disk wiped), the same organisation had the same workspace, `db_mode=postgres` and
  15 claims.
- The original workspace (10 claims) and the signed-out demo (a new visitor workspace with 10 sample
  claims) read the same as on main.

Not changed: the store, the database schema, sign-in, roles, row-level security, the screens hidden on
insurer data, and "Pull claims" itself, which still only reads.
