# Final production release gate: ClaimTrace, 16 December 2026

Run under `docs/RELEASE_PROTOCOL.md` (mandatory NahaLabs release protocol), stages 1–7 in order.

**Question asked:** "Let's give the software to the clients now."

**Build:** branch `arena/d4ca1e25-claim-trace`, with the F-01..F-07 fixes on top of `ea3ffcf`.

**Where it was tested:**
- A disposable local server: insurer mode, sign-in on, rules-only AI.
- A fresh Postgres database (`ct_phase2r`) over verified TLS.
- Synthetic insurers Alpha and Beta.
- **Production and real data were never touched.**

Anything that was not executed is marked **NOT TESTED**.

## 1. Executive assessment

**Recommendation: DO NOT SHIP to paying clients yet. Score: 56 / 100.**

**What is better since the last run.** All seven P1 findings from Phase 2 are fixed. Each fix has a test that fails on the old code, and each passed a live retest on a rebuilt server with a fresh database:
- kill-switch isolation;
- the emergency stop now actually stops;
- the cross-insurer idempotency cache;
- savings maker-checker;
- double-booked savings.

Most of the core protections held under attack, with evidence:
- sign-in and tokens, revocation, cross-site writes, uploads, injection, evidence downloads;
- the collision engine's isolation between insurers;
- the AI gate.

**Why it still cannot go to clients:**
1. One open finding lets one insurer see another insurer's activity (F-08, the intake log). Under this protocol, any cross-client exposure is a **Critical release blocker**, whatever its Phase 2 label.
2. The browser sends claim reference, amount and signer names to Google Firestore (F-19). There is no POPIA sign-off for that transfer, and South African hosting is not settled.
3. Several role rules are wrong (F-10, F-11, F-12, F-17).
4. The database lets the app's own account rewrite the audit trail (F-15).
5. Nothing that proves production readiness has been run on the real host: real-host deployment, backup and restore, load above 2 users, monitoring, and a real first-time user. All are **NOT TESTED**.
6. Any database blip takes the whole service down until the host restarts it (F-34, found in this run).

## 2. Critical and high-severity outstanding issues

| ID | Protocol severity | Issue | Why it blocks |
|---|---|---|---|
| F-08 | **Critical** | Intake log is shared by all insurers. Alpha saw Beta's delivery event (source and status). | One client sees another client's data. |
| F-19 | **Critical** (privacy) | The browser calls Google Firestore on every page. Approval sync sends claim ref, amount and signer names. | Personal information goes to a provider nobody has approved. No POPIA operator agreement or residency decision. |
| F-15 | High | The `ct_app` database role can UPDATE and DELETE audit rows. There is no append-only guard. | The audit trail can be quietly rewritten. |
| F-10, F-11, F-12 | High | The read-only executive can read the claim audit, add vault evidence and run checks. Finance can add evidence. Checks turn "no score" into 0. | Role promises are broken; a misleading 0. |
| F-17 | High | An insurer admin can create a "NahaLabs support" account and portal roles. | Vendor-level role made by the client. |
| F-09 | High | Another insurer's real id gives 403, a made-up id gives 404, and ids are sequential. | Reveals how many claims other insurers hold. |
| F-14 | High | Two people editing the same claim: last write silently wins. | Lost assignment changes. |
| F-13 | High | The documents check counts files, not the required documents. | A claim can "pass documents" with no death certificate. |
| F-20 | High | The savings screen shows R0 while the API holds confirmed savings. | Wrong figure on the commercial screen. |
| F-18 | High | No duplicate provider-invoice rule. | A common funeral fraud pattern is not raised. |
| F-34 | High | A database connection drop exits the server ("single-server lock was lost"). | Full outage until a restart. |
| F-16 | Medium | No `script-src`/`default-src` in the content security policy. | Missing defence in depth. |

The P3/P4 items (F-21..F-33) are listed in `reports/security_findings.md`.

## 3. Failed and unexecuted tests

**FAILED (open):**
- TC-002 metadata (F-09).
- TC-004 (F-08; F-01 and F-03 are now fixed).
- TC-006 (F-10/11/12).
- TC-007 (F-17).
- TC-012 (F-14).
- TC-013 (F-13).
- TC-017 (F-20; F-06 and F-07 are now fixed).
- TC-018 at the database level (F-15).
- TC-023 (F-08, F-19).
- TC-029 (F-18).
- REL-DB-01 (F-34).

**NOT TESTED:**
- TC-015 and TC-016: there is no verification state on v1 documents.
- TC-025: AI grounding, because there was no approved AI connection.
- Document-borne prompt injection.
- Keyboard-only accessibility.
- The 1024×768 screen size.
- Load at 10, 100 and 1,000 users; stress, spike and soak.
- Backup and restore.
- Deployment, rollback, HSTS and TLS on the real host (Render).
- A staging scan (Nuclei).
- Monitoring and alerting.
- Email and notification delivery.
- A real first-time user.
- Cross-browser testing beyond Chromium.
- A Threat Dragon model.
- The `NAHASHIELD_ACCESS_CODE` path (F-26; code review only).

## 4. Evidence of successful tests

| What | Result | Evidence |
|---|---|---|
| P1 fixes F-01..F-07, live retest | 8/8 checks PASS on the rebuilt server with a fresh database | `qa/phase2/evidence/retest.json`, `qa/phase2/retest.mjs` |
| Regression tests for the fixes | All pass on the fix. On the old code, F-01..F-04 had 5 failing and F-05..F-07 had 5 failing. | `server/incidentControl.test.ts`, `collisionRules.test.ts`, `idempotencyScope.test.ts`, `savingsLedger.test.ts` |
| Affected suites (maps, telco, workspace, replay, incidents, collisions, savings) | 76/76 pass | local run, 16 Dec |
| Full automated suite | 2,704 tests: 2,696 pass, 6 skipped, 2 failed. Both failures were source-hash review gates, triggered because the fixed files changed. Re-reviewed: no new AI calls and no persistence change. Hashes updated; both gates now pass (13/13). | `npm test`, `tests/ci-gates/` |
| Type check | clean | `tsc --noEmit` |
| Tenant isolation sweep | 2,849 object-level rows. The 22 real failures were the kill switch (now fixed) and proof of residence (P3, no leak). | `reports/tenant_isolation_results.md` |
| Sign-in, revocation, expiry, CSRF, login throttle | PASS | `reports/auth_rbac_results.md` |
| Uploads, SQL injection, XSS, path traversal | PASS | `qa/phase2/evidence/inputs.json` |
| Collision marker across insurers (TC-030) | PASS, no leak | `qa/phase2/evidence/collision.json` |
| UI: 400 page visits, 3 screen sizes, all roles | 0 page errors; axe found 0 critical issues | `reports/ux_audit.md`, `reports/accessibility_results.md` |
| Restart after the database drop | Sessions still valid, 12 claims and 2 confirmed savings intact | `qa/phase2/evidence/db-drop-restart.json` |
| Dependencies (`npm audit --omit=dev`) | 0 critical, 0 high, 6 moderate (archiver/glob/uuid chain via exceljs) | run 16 Dec |

## 5. Security and data-protection concerns

- **Cross-client exposure:** F-08 (intake log) is still open. F-09 lets one insurer infer the existence of another's claims.
- **Personal information leaving the platform:** F-19 (Firestore) needs a decision. Either switch it off for insurer tenants, or record an approved operator agreement and a residency decision.
- **Audit integrity:** F-15. Audit tables can be changed by the app role.
- **Retention:** the 30-day purge and South African hosting, both asked for by the client (Lawrence), are not built or verified.
- **Rate limits:** sign-in is throttled. Reads are not (F-25: about 680 requests per second from one user).
- **The positives:** tokens are never logged, row-level security is forced on all 30 tenant tables, and the tenant always comes from the sign-in token.

## 6. Performance and reliability

- At 1–2 virtual users: p95 ≤ 12 ms, 0% errors. The median page load is 2.24 s.
- That is a baseline only. **Capacity for a real insurer book is NOT TESTED.**
- Database connection drop: the server exits on purpose to avoid two writers. It needs an external restart (F-34). Data survived.
- Backup and restore, rollback, and monitoring: **NOT TESTED**.

## 7. Outstanding client requirements

From Lawrence's notes (audited, not yet built):
- collisions, including the phone check;
- a fast policy and premium check;
- click-to-inspect;
- claim forms mapped into collisions;
- the 30-day purge;
- South African hosting;
- Home Affairs and Medscheme connections;
- the money-at-risk versus savings side-by-side view, with the 15% fee.

Also outstanding:
- F-20: the savings screen shows R0.
- F-18: the duplicate-invoice rule.

## 8. Required fixes before release

1. F-08: scope the intake log to each insurer.
2. F-19: no Firestore traffic for insurer tenants unless approved in writing.
3. F-10, F-11, F-12 and F-17: role rules. Also F-12's null becoming 0.
4. F-15: append-only audit (revoke UPDATE/DELETE from `ct_app`, or add a trigger).
5. F-09: make a foreign id and a made-up id give the same "not found".
6. F-13, F-20, F-14: documents check, savings screen, edit conflict.
7. F-34: re-take the lock for a short window, and prove the host restarts the service.
8. Then run on a staging copy of the real host:
   - deployment and rollback;
   - backup and restore;
   - load at 10 and 100 users;
   - keyboard accessibility;
   - Nuclei;
   - a first-time user session.

## 9. Score: 56 / 100

| Area | Weight | Score | Note |
|---|---|---|---|
| Functional completeness and journeys | 15 | 10 | Core journeys work; documents check and savings screen are wrong |
| Authentication and authorisation | 15 | 9 | Sign-in strong; four role rules broken |
| Tenant isolation and data protection | 20 | 9 | P1 leaks fixed; F-08 and F-19 open |
| Data and financial integrity | 15 | 10 | Savings rules now hold; audit table mutable; last write wins |
| Performance and reliability | 10 | 4 | Small-scale baseline only; F-34 |
| Usability and accessibility | 10 | 7 | No critical axe issues; keyboard NOT TESTED |
| Deployment, recovery and monitoring | 10 | 3 | Not run on the real host |
| Documentation and handover | 5 | 4 | Full reports and protocol |
| **Total** | **100** | **56** | |

## 10. Recommendation: **DO NOT SHIP**

This is not a positive recommendation because the app looks finished. The evidence shows one open cross-client leak, one unapproved transfer of personal information, and an unproven production deployment. The quickest honest path is:
1. Fix items 1–5 above.
2. Retest in this rig.
3. Run item 8 on staging.

That would support **SHIP WITH CONDITIONS** as a controlled pilot with one insurer.

## Addendum, 16 Dec 2026: route lights for signed-out visitors (F-35)

**Found by the owner.** Signed out, the claims queue loaded, but every Route cell read "Route did not load" and the four-light strip never appeared. The queue (`/api/state`) was on the signed-out sample list. Routing was not, and its own visitor mode was switched on only when sign-in was off altogether.

**Decision (agent, as asked).** The lights are shown to signed-out visitors, read-only, **on sample-data servers only**. On an insurer-data server, every routing call still needs sign-in. The reasons:
- The visitor already sees the same made-up claims in the queue, and the lights are worked out from those claims. Nothing new is shown.
- The real boundary is unchanged.

**Change:**
- `server.ts`: the signed-out sample list gains exactly three GET calls: routing overview, one claim, and the rule catalogue.
- `server/claimRouting.ts`: the read-only visitor now works with sign-in on. Sample data only; no actions.
- A visitor read on a workspace with no routing yet is worked out for that answer and **never saved** (no database row, no cached copy). Anonymous traffic therefore cannot grow the store.

**Tests (each fails on the old code):**
- `server/claimRouting.test.ts`: the sample visitor reads with sign-in on; every action, the assessment run and the audit return 401; nothing is cached.
- An unknown data mode gets no visitor.
- The insurer-data 401 test is kept. It now names the insurer data mode explicitly; the test previously ran on the default mode, which is sample data.
- `server/visitorOpen.test.ts`: exactly the three GET calls, sample hosts only.

**Live, on the rebuilt server with Postgres** (`qa/phase2/evidence/route-lights-signed-out.json` and `route-lights-signed-out-*.png`):
- Sample site signed out: overview 200, 10 of 10 queue rows have a light, and the strip shows. "Route did not load" appears 0 times.
- The audit, the assessment run, decisions and rule changes all return 401.
- The database holds 0 routing rows after 42 anonymous reads.
- Insurer-data site signed out: overview, claim, catalogue and state all return 401; the browser shows only the sign-in page.

**Checks:** type check clean. Full suite: 2,707 tests, 2,701 passed, 0 failed, 6 skipped. All 466 CI gate tests were rerun after the final edit and pass. The source-fingerprint gates for `server.ts` and `claimRouting.ts` were re-reviewed before re-signing: the regenerated AI-call inventory is identical apart from the fingerprints, and there is no persistence anchor in these files.

**Correction to the earlier entry.** After the F-01..F-07 fixes, I re-signed `persistence-readiness.json` but reran only the two gates that had failed. That missed a third gate, the shipment-readiness snapshot, which fingerprints that file. It is now re-signed. Its verdict is unchanged ("not ready"), and the whole gate folder passes.

This closes the owner's blocker. It does not change the release recommendation above.

## Addendum 2, 16 Dec 2026: F-08 fixed; F-35 reversed on the owner's instruction

**F-08 (intake log shared by all insurers): FIXED.**
- Each event now carries `tenant_id`, taken from the delivering user's sign-in at write time.
- `GET /api/intake/log` returns 401 when signed out, and otherwise only the caller's own insurer's events.
- `/intake/log` is removed from the signed-out sample list.
- The fields are unchanged apart from `tenant_id`: no names, claim numbers or documents.
- Webhook pushes have no signed-in user, so they are stored with no tenant and shown to **no one** until a connector is bound to an insurer.
- Regression test: `server/intakeLogTenant.test.ts`, 4 tests, all of which fail on the old code.
- Live check: signed out 401; Alpha saw only Alpha's event and Beta only Beta's (`qa/phase2/evidence/intake-log-tenant.json`).

**F-35 reversed.** The owner decided the route lights stay behind sign-in. The signed-out opening from commit 322ce10 was removed from `server.ts`, and routing's visitor mode again needs sign-in switched off. Tests now assert that signed-out requests get 401 on both sample and insurer servers, and that neither signed-out list contains routing or the intake log.

**Diagnosis of "lights do not render when signed in"** (no routing code changed; local rebuilt servers):
- Signed in, the overview answered for 8 of the 10 roles on both servers, and the strip and row lights rendered in the browser. That held when the page was loaded signed in, and also when the user signed in through the real form and moved around inside the app without reloading.
- **insurer_admin** gets 403 by design, and the screen shows "Not shown for your role". The person who creates an insurer's account is an insurer_admin.
- **executive** gets counts only. The strip renders, but every row stays on "Loading route".
- Neither case shows "Route did not load". That text needs a routing error other than 403. It was not reproduced signed in on this build, so the live-site cause is **NOT YET IDENTIFIED**.

**New finding F-36 (P2, open):** connector profiles added at runtime are kept in one shared list, so one insurer's custom connector is visible to, and usable by, every other insurer.

## Addendum 3, 16 Dec 2026: every P1/P2 blocker fixed in code and retested; deployment still unproven

All work is on branch `arena/d4ca1e25-claim-trace`, **not merged and not deployed**. Each fix has a test that fails on the old code, and the status of each finding is in `reports/defect_register.csv`.

| ID | Now | How it was checked |
|---|---|---|
| F-08 | Fixed | Live (intake log per insurer) |
| F-19 | Fixed | Live browser: no Firebase or Firestore request on any page; sync is off unless switched on |
| F-15 | Fixed, with a limit | Live on the rig database as `ct_app`: edits and deletes change nothing, wiping is refused |
| F-10, F-11, F-12, F-17 | Fixed | Tests (role rules follow the access matrix; a check that did not run is never "passed" or 0) |
| F-09 | Fixed | Tests: another insurer's id answers exactly like a made-up id (404) |
| F-14 | Fixed | Tests: a stale edit gets 409 instead of overwriting |
| F-13 | Fixed | Tests: the documents check needs every required document |
| F-20 | Fixed | Live browser: Savings ledger shows the confirmed R 37 000.00 as a separate panel |
| F-18 | Fixed | Live: the repeated invoice is raised as a lead for review (new rule m), not held, no fraud wording |
| F-34 | Fixed | Real PostgreSQL test: a dropped lock connection is retaken; another server holding it still stops this one |
| F-16 | Fixed | Live browser: 0 policy errors from the app; an injected script was blocked |
| F-36 | Fixed | Tests |

Full suite: 2,736 tests, 0 failures, 7 skipped. Release checks (`tests/ci-gates`): 466 of 466. Phase 2 live retest: 8 of 8.

**Things that changed behaviour, so people should know:**
- Another insurer's record now answers "not found" (404), not "forbidden" (403). Older checks in 15 test files that expected 403 for another insurer were updated to 404, each marked with a "Phase 2 F-09" comment. Same-insurer role refusals still expect 403.
- An insurer admin can no longer attach claim documents. The access matrix gives that to assessors, claims managers and investigators. The upload test now has a claims manager attach the file.
- An "Invoice Number" column on an upload is now read. Migration `014_network_rule_m.sql` only widens the allowed rule letters, and changes no data.
- Firestore sync is off by default. Turning it on needs a POPIA sign-off first.

**Still not done (why this is not yet a ship):**
- Item 8 has not been run on a staging copy of the real host: deployment and rollback, backup and restore, load at 10 and 100 users, keyboard accessibility, Nuclei, a first-time user session.
- The host restarting the service after a stop is NOT TESTED.
- The app should run as a database role that does not own the audit tables, so nobody can drop the append-only triggers (deployment step).
- Under the new security policy, Google sign-in, the speech engine and the map tiles are NOT TESTED, because the rig has no internet.
- There is no silent token refresh, so users are sent to sign-in after 60 minutes.
- F-21..F-33 (P3/P4) are open, and F-35 is the owner's decision.

**Re-score: 74 / 100.**

| Area | Weight | Was | Now | Why |
|---|---|---|---|---|
| Functional completeness | 15 | 10 | 13 | Documents check, savings screen and invoice rule fixed; Lawrence's items not built |
| Authentication and authorisation | 15 | 9 | 13 | Role rules fixed; 60-minute sign-out; F-26 open |
| Tenant isolation and data protection | 20 | 9 | 16 | F-08, F-09, F-19 and F-36 fixed; non-owner DB role and operator agreements pending |
| Data and financial integrity | 15 | 10 | 13 | Append-only audit; edit conflicts caught; F-22/F-23 open |
| Performance and reliability | 10 | 4 | 5 | F-34 fixed; capacity NOT TESTED |
| Usability and accessibility | 10 | 7 | 7 | Keyboard NOT TESTED |
| Deployment, recovery and monitoring | 10 | 3 | 3 | Not run on the real host |
| Documentation and handover | 5 | 4 | 4 | |
| **Total** | **100** | **56** | **74** | |

**Recommendation: still DO NOT SHIP to paying clients today.** The code blockers are cleared. What is missing is proof that the app deploys, restores and holds up on the real host. Running item 8 on staging is the step that would support **SHIP WITH CONDITIONS** (a controlled pilot with one insurer).

## Addendum 4: no more hourly sign-out, and two corrections (16 Dec 2026)

**Built: staying signed in.** Before this, people were sent to the sign-in page every 60 minutes, because nothing used the refresh token the server already issues. Now the browser renews the session 5 minutes before it runs out, when the person comes back to the tab, and at start-up if the laptop slept past the hour (`src/lib/auth/sessionKeeper.ts`).
- Only one renewal runs at a time, because a refresh token can be used once.
- A renewal is only kept for the same person. It never switches anyone into another account.
- An expired or used refresh token leads to a clean sign-in page.
- Screens that clear themselves when the person changes now compare *who* is signed in, not the token text. A renewal no longer wipes an open investigation.
- Sample accounts have no refresh token, so they are unchanged (8-hour session).
- Proof: 7 tests (`src/lib/auth/sessionKeeper.test.ts`), one against the real sign-in server. A used refresh token is refused on replay. Live in a real browser on the production build (`qa/phase2/evidence/session_keeper_live.json`):
  - token expired an hour ago, then reload: still signed in, and the API answers 200;
  - 4 minutes left, then the person returns to the tab: renewed with no reload;
  - refresh token invalid: sign-in page.

**Correction 1: database role.** Addendum 3 said the app should run as a role that does not own the audit tables. That advice is wrong for this app as built. On every start, the server applies its own schema and security policies (migrations 001, 002, 006, 013), and PostgreSQL only lets the table owner do that. A non-owner role would stop the server from starting. Migration 013 adds no new start-up risk, because 006 already needs ownership. A managed database such as Render's gives one user who owns everything, which is the supported set-up.
- What still holds: the app can no longer change or delete audit records (trigger plus policy, proven live).
- The remaining limit: someone holding the database password could deliberately drop the triggers. Separating a migration role from the runtime role is a future change, not a ship blocker.

**Correction 2: one release check was passing for the wrong reason.** The AI-call inventory check builds its file list from Git. When I ran it before commit `c17872a`, four new files were not yet committed, so it passed locally. On a clean checkout of `c17872a` it would have failed. The inventory is now regenerated with every file committed.

**Suites after this change:** 2,743 tests, 0 failures, 7 skipped. Release checks 466 of 466, with every file committed.

**Re-score: 75 / 100.** Authentication goes from 13 to 14, because the 60-minute sign-out is gone. Isolation stays at 16: the role note is corrected, not closed. Everything else is unchanged from Addendum 3.

**Recommendation is unchanged: DO NOT SHIP to paying clients until item 8 has run on a staging copy of the real host.** Then SHIP WITH CONDITIONS as a one-insurer pilot. Item 8 needs access to the hosting account, which this review does not have.

## Addendum 5: the 13 small findings fixed, and one serious restart bug found and fixed (16 Dec 2026)

**Fixed: all P3/P4 findings F-21 to F-33.** F-35 is out of scope by the owner's decision. Each fix has a regression test that fails on the old code. Screen and API fixes were also checked live on the insurer-data server, before and after (`qa/phase2/evidence/small_fixes_ui.json`). Details per finding are in `reports/defect_register.csv`.

| ID | What changed | Live check |
|---|---|---|
| F-21 | A proof-of-residence draft is only made for a claim in your own book. A made-up id and another insurer's id get the same 404. | own claim 201; made-up 404; Beta claim 404 |
| F-22 | An unknown claim number reads "not checked yet", never "in the 4-hour lane". | `not_assessed` |
| F-23 | One rule for every export that can hold uploaded or pasted text: spreadsheet formulas are exported as plain text. | unit tests (not opened in Excel) |
| F-24 | The intake webhook secret is compared in constant time. Each push needs `X-Webhook-Id` and `X-Webhook-Timestamp`, and a replayed push is refused. **The pilot insurer's IT team must send these two headers.** | unit tests |
| F-25 | Per-person limit of 1,200 requests a minute on the claim and state routes. Above that the reply is 429 with a wait time. Other people are not affected. | 429 at request 1,198; another user 200 |
| F-26 | The shared access code no longer signs anyone in on insurer data. | 401 |
| F-27 | The logo link has a name on phones. | axe: 0 (was 1 per page) |
| F-28 | Damaged uploaded files get "The file could not be read" (400), not a misleading "no claim rows". | 400 |
| F-29 | The dark theme link colour passes contrast on the address screens. | axe: 0 (was 2 per page) |
| F-30 | The Home card counts the claims actually loaded. | "20 claims" (was "It is empty") |
| F-31 | No "View as" role switcher for signed-in people. No "fictional" wording on insurer data. The research panel still asks for a tick that the question holds no personal details, because it goes to a public website. | none found |
| F-32 | Already fixed in `3d3a621`: HSTS behind HTTPS. | header present |
| F-33 | The not-for-your-role page highlights no menu item. | none highlighted (was Home) |

**New finding F-37 (P1), fixed.** Restarting the test server during this retest showed: *"collision rules unavailable (check constraint lead_flag_rule_check ... is violated)"*. Every start re-runs migration 010, which put back an older, narrower list of rule letters. Once any rule m lead (repeated funeral invoice, added for F-18) was stored, that step failed. All fraud network rules (a to m) then answered 503 for every insurer until someone repaired the database by hand. In production this would have happened on the first redeploy after the first rule m lead. Migrations 010 and 014 now only ever widen the list. A regression test restarts with rule m leads stored; it fails on the old migrations with the same error and passes now. Live: the server starts clean. No other migration re-adds a constraint.

**Suites after this change:** 2,752 tests, 0 failures, 7 skipped. Release checks 466 of 466. ESLint 0 errors. TypeScript clean.

**Re-score: 78 / 100**

| Area | Addendum 4 | Now | Why |
|---|---|---|---|
| Functional | 13 | 14 | F-21, F-22, F-30; network rules now survive a restart (F-37) |
| Data integrity | 13 | 14 | F-23 formulas, F-28 damaged files, F-24 replay guard |
| Usability and accessibility | 7 | 8 | F-27, F-29, F-31, F-33 (keyboard pass still not done) |
| Performance and reliability | 5 | 5 | F-25 and F-37 help, but capacity on the real host is still NOT TESTED |
| Authentication | 14 | 14 | F-26 closes a side door; no change to the main sign-in |
| Isolation | 16 | 16 | Unchanged: two routes still answer 403 instead of 404 for another insurer's record (`gateway.ts:311`, `service.ts:71`) |
| Deployment, recovery and monitoring | 3 | 3 | Not run on the real host |
| Documentation | 4 | 4 | |

**Recommendation is unchanged: DO NOT SHIP to paying clients until item 8 has run on a staging copy of the real host. After that, SHIP WITH CONDITIONS as a one-insurer pilot.** F-37 shows why the staging run matters: this kind of fault only shows up when the server restarts with real data in it.

## Addendum 6: staging and operations rehearsal; two ship-blockers found and fixed (16 Dec 2026)

Item 8's deployment, rollback and backup/restore steps were rehearsed on a local imitation of
`render.insurer.yaml`: a clean build on Node 24.13.0, `NODE_ENV=production`, insurer mode, a
PostgreSQL 17 database reached over verified TLS by a non-superuser role without BYPASSRLS, and
generated secrets kept across deploys. The data was 2 insurers × 10 users, seeded through the real
API (64 of 64 steps). After every step a fingerprint signed in as all 20 users and hashed what they
see, including the bytes of every evidence original. Evidence is in `qa/staging-rehearsal/`
(`REHEARSAL_2026-12-16.json`). This is not Render. The first real deploy still needs the
post-deploy check.

**Ship-blocker F-38 (P1), fixed.** A plain redeploy erased every evidence original, investigation,
recovery case and incident in both organisations, and turned a switched-off rule back on. Claims,
users and audit trails survived. Two causes:
- The insurer blueprint had no persistent disk.
- Recovery cases, incidents and kill switches were held only in memory.

The fix:
- A disk at `/var/data`.
- Insurer mode refuses to start without `NAHASHIELD_DATA_DIR`.
- `/api/health` reports whether the data folder is on its own disk.
- Recovery cases, incidents, kill switches and the incident audit chain are saved after every change, to PostgreSQL.

After the fix, a redeploy, a roll-forward and a restore all gave an **identical** fingerprint.

**Ship-blocker F-41 (P1), fixed earlier today, now recorded.** Anyone on the internet could create
an organisation on an insurer server. Sign-up now needs a setup code that Render generates and
NahaLabs hands to the insurer's first administrator (`docs/ops/FIRST_ADMIN_SETUP.md`).

**Also found and fixed:**
- **F-39 (P2).** Internal planning notes were downloadable from every deployment.
- **F-40 (P3).** Compiled scripts were never cached.
- **F-42 (P2).** The insurer database was on Render's free plan: no backups, deleted after 44 days.

| Scenario | Result |
|---|---|
| First deploy, empty database | Started; row-level security forced on 30 of 30 tables; post-deploy check passed |
| Insurer mode without the disk setting | Refused to start, naming the fix |
| Redeploy (disk kept) | Fingerprint identical; healthy within 7 s |
| Rollback to `ee3b9d4` on the newer database | Started cleanly, so the schema is backward compatible. Claims, evidence and investigations identical. Recovery cases and incidents hidden, and sign-up open: **never roll back below `83ed5b1`** |
| Roll forward | Fingerprint identical |
| Dump restored by the app's own role into a new database, plus the disk copy | Fingerprint identical; row-level security forced on 30 of 30 |
| Database restored later than the disk snapshot | Documents added after the snapshot answer "Original unavailable"; never wrong bytes |

**Operations findings, now in the runbooks:**
- A `pg_dump` with the app's role fails because of forced row-level security. With
  `--enable-row-security` it exits 0 but silently keeps only about 5% of the data. Backups are
  therefore Render's point-in-time recovery and exports.
- A Render rollback restores the target deploy's environment, which can bring back a deleted setup
  code. The post-deploy check now fails whenever a setup code is set, except during onboarding.

**New runbooks:**
- `docs/ops/DEPLOY_ROLLBACK.md`
- `docs/ops/BACKUP_RESTORE.md`
- `docs/ops/FIRST_ADMIN_SETUP.md`
- `scripts/post-deploy-check.mjs` (20 checks, no secrets needed)

**Reviewed, not defects:**
- **`gateway.ts:311`** compares the organisation on the sign-in token with the session's
  organisation. It never looks up a record, so it reveals nothing about another insurer's data.
- **`service.ts:71`** is the guard on an insurer's own assistant copy. It refuses server-to-server
  calls labelled with another insurer, and users never reach it.

**Dependencies:** 0 high or critical advisories. The five moderate `glob` advisories are not
reachable (see `docs/SHIPPING_CHECKLIST.md`).

**Re-score: 84 / 100**

| Area | Addendum 5 | Now | Why |
|---|---|---|---|
| Functional | 14 | 14 | |
| Data integrity | 14 | 15 | Records survive deploys and restarts (F-38); restore proved |
| Usability and accessibility | 8 | 8 | Keyboard pass still not done |
| Performance and reliability | 5 | 5 | Capacity at 10 and 100 users still NOT TESTED; F-40 helps page loads |
| Authentication | 14 | 14 | F-41 closed a hole the earlier score had missed |
| Isolation | 16 | 17 | The two 403 routes reviewed: not leaks |
| Deployment, recovery and monitoring | 3 | 6 | Rehearsed with runbooks and a post-deploy check; not on the real host |
| Documentation | 4 | 5 | Operator runbooks |

**Recommendation: still DO NOT SHIP to paying clients until:**
1. The insurer service has been created on Render from `render.insurer.yaml` (paid database and disk).
2. `scripts/post-deploy-check.mjs` has passed against its real address.
3. One Render export has been restored by the drill in `docs/ops/BACKUP_RESTORE.md`.

The rest of item 8 (load at 10 and 100 users, keyboard, Nuclei, a first-time user session) is still
open. After items 1 to 3: **SHIP WITH CONDITIONS** as a one-insurer pilot.

## Addendum 7: load, memory, screen speed and security scan; six performance defects fixed (17 Dec 2026)

All of the following ran against the same staging imitation as Addendum 6 (Node 24.13.0, production
build, insurer mode, PostgreSQL 17 over verified TLS, 2 insurers × 10 users), with the alpha insurer's
book raised to 7,000 claims. Results are in `qa/load/results/`, `qa/a11y/results/` and
`qa/security/results/`. This is still not Render.

**Load (100 users, 1 s think time, 60 s; `qa/load/load.mjs`).**

| Run | Errors | p50 ms | p95 ms | p99 ms |
|---|---|---|---|---|
| Before F-43 | 160 × 429 | 11 | 70 | 125 |
| After F-43 | 0 | 14 | 88 | 203 |
| With a 512 MB memory limit and a 2,000-row upload during the run | 0 | | 181 | |

The 2,000-row upload was booked in 1.5 s. Peak memory was 409 MB.

**Defects found and fixed (all P1/P2; each has a regression test that fails on the old code):**
- **F-43 (P1).** At 100 users, one insurer's staff shared one request allowance, so 160 requests were
  refused. Limits are now per person.
- **F-44 (P2).** Replies were sent uncompressed: the work queue was 2.8 MB per load. It is now 58 KB.
- **F-45 (P1).** On Node 24 the memory cap was ignored (512 MB heap on a 512 MB plan), so a large upload
  could crash the server. The heap is capped at 368 MB and the insurer plan is 1 CPU / 2 GB
  (`docs/MEMORY.md`).
- **F-46 (P2).** The blueprint used Render's default region (Oregon) and a deprecated database plan.
  It is now Frankfurt (closest to South Africa) and PostgreSQL 17 on a current plan.
- **F-47 (P1).** Home and Needs your OK took 6.4 s to draw a 7,000-claim book, with the browser frozen
  for 4.6 s; Home repeated the freeze every 30 s. Clocks are now 40× faster with identical answers,
  and Needs your OK draws 50 claims at a time.
- **F-48 (P1).** Route lights took 2.1 s on every page load, 5.4 s once bank accounts were on the book,
  and grew with the square of the book. The policy book is now indexed once. The whole routing state
  (assessments, reviews, audit, ids) is byte-identical before and after.

**Screen times (claims manager, 7,000 claims, real browser; `qa/load/screen-times.mjs`).**

| Screen | Before (ms drawn / longest freeze) | After |
|---|---|---|
| Home | 6,361 / 4,599 | 387 / 0 |
| Needs your OK | 6,277 / 4,465 | 257 / 0 |
| Claims | 2,210 / 0 * | 393 / 0 |
| Before payout | 2,061 | 384 / 0 |
| Risk radar | 2,819 | 1,257 / 0 |
| Executive | 2,284 / 0 * | 1,033 / 51 |

\* Measured after F-47 and before F-48. Every other screen draws in under 510 ms. Risk radar and
Executive also wait on the regulatory feed, which cannot reach the internet from staging.

**Sizing (Render pricing, 17 Dec 2026):** web `1c-2g` $25, database `0.5c-1g` PostgreSQL 17 about $22,
10 GB disk $2.50, all in Frankfurt: **about $50 a month** per insurer. The public sample site stays free.

**Security scan (Wapiti 3, signed out and signed in; `qa/security/scan.sh`).** No SQL or command
injection, XSS, CRLF, file disclosure or CSRF findings. Two findings are artefacts of plain HTTP on
staging: "no HTTPS redirect" (Render terminates TLS) and "cookie without Secure" (set behind TLS,
`server/workspaceIsolation.ts`). **Not covered:** Nuclei is not installable in this sandbox. Wapiti's
SSRF and XXE modules need an outside callback server. Both must be run from a normal machine.

**Keyboard (`qa/a11y/keyboard-walk.mjs`, build `a5db210`).** Signed in with the keyboard only. Tab stops:
sign-in page 6, main screen 40, claim screen 60. 0 unnamed controls, 0 missing focus rings, no traps.

**Full test suite at `a5db210`:** 2,781 tests, 2,774 pass, 0 fail, 7 skipped. Release gates 472 of 472.

**Re-score: 88 / 100**

| Area | Addendum 6 | Now | Why |
|---|---|---|---|
| Functional | 14 | 14 | |
| Data integrity | 15 | 15 | |
| Usability and accessibility | 8 | 9 | Keyboard pass done; a first-time user session is still not done |
| Performance and reliability | 5 | 8 | 100 users with 0 errors; 7,000-claim book under 1.3 s per screen; not yet measured on Render |
| Authentication | 14 | 14 | |
| Isolation | 17 | 17 | |
| Deployment, recovery and monitoring | 6 | 6 | Still not on the real host |
| Documentation | 5 | 5 | |

**Recommendation: unchanged. DO NOT SHIP to paying clients until items 1 to 3 of Addendum 6 are done**
(Render service created, post-deploy check passed on the real address, one export restored). Then
**SHIP WITH CONDITIONS** as a one-insurer pilot. Also before the pilot: Nuclei plus Wapiti's SSRF and
XXE modules from a normal machine, and the pilot insurer sending `X-Webhook-Id` and
`X-Webhook-Timestamp` (F-24).

## Sign-off

| Role | Name | Decision | Date |
|---|---|---|---|
| Release review (this report) | Arena agent | DO NOT SHIP (Addendum 6: 84/100; rehearsal found and fixed F-38 and F-41; first real deploy and restore drill outstanding) | 16 Dec 2026 |
| Product owner (NahaLabs) | — | — | — |
| Insurer risk owner | — | — | — |
