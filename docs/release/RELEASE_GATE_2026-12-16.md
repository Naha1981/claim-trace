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

## Sign-off

| Role | Name | Decision | Date |
|---|---|---|---|
| Release review (this report) | Arena agent | DO NOT SHIP | 16 Dec 2026 |
| Product owner (NahaLabs) | — | — | — |
| Insurer risk owner | — | — | — |
