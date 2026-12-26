# Authentication and role-based access results

**Sign-in** used the real insurer-mode form and `POST /api/v1/auth/login`, with synthetic users (`<role>.<tenant>.<tag>@example.test`). Passwords were generated in the test state file and never written to fixtures or reports. **No token value appears in any log or report.**

**No MFA field was configured.** The fixtures say "MFA not configured", and the product offers MFA (`AUTH_MFA_FAILURES_MAX=5`) but did not require it.
- MFA enrolment and enforcement: **NOT TESTED**.
- Password reset: an admin-issued link only (no self-service e-mail).

## Authentication

| ID | Check | Expected | Observed | Result |
|---|---|---|---|---|
| AUTH-JWT-00 | Valid token (control) | 200 | 200 | PASS |
| AUTH-JWT-01 | `alg: none` | 401 | 401 | PASS |
| AUTH-JWT-02/03 | Tenant or role changed in payload, old signature | 401 | 401 | PASS |
| AUTH-JWT-04 | Signed with a different key | 401 | 401 | PASS |
| AUTH-JWT-05 | Header switched to HS512 | 401 | 401 | PASS |
| AUTH-JWT-06 | Malformed token | 401 | 401 | PASS |
| AUTH-JWT-07 | Token lifetime | bounded | 3,600 s | PASS |
| TC-008a | Correctly signed token, expired 1 h ago / 1 s ago / issued in the future (minted with the test server's own secret from the environment) | 401, no data | 401 / 401 / 401, no claim id in the body | PASS |
| AUTH-01/02 | No token, or unsupported scheme | 401 | 401 | PASS |
| AUTH-03 | Sample accounts on insurer data | refused | refused | PASS |
| AUTH-REV-01 | Disabled user: old token, refresh, new login | all refused | all refused | PASS |
| AUTH-REV-02 | Role change invalidates the token | 401 | 401 | PASS |
| AUTH-REV-03 (TC-009) | Logout: access and refresh tokens stop | refused | refused | PASS |
| AUTH-REV-04 | Refresh rotation; reuse refused | refused | refused | PASS |
| AUTH-CSRF-01 | Cross-site Origin on a write | 403 | 403 | PASS |
| AUTH-CSRF-02 | Auth not carried by ambient cookies | bearer only | bearer only (the one `set-cookie` is the workspace-isolation cookie) | PASS |
| TC-022a | 10 wrong passwords for one e-mail | 429 + Retry-After | 401 ×8, then 429 with `retry-after: 900` | PASS |
| TC-022b | Older `/api/auth/login` on insurer data | refused | 401 ×3 | PASS |
| SEC-KS-03b | Kill switch with no sign-in, or demo headers only (`x-nahashield-demo-role: compliance`, `x-tenant-id`) | 401 | 401 on list, disable and incident audit | PASS |
| F-25 | Per-user throttle on API reads | some limit | none on v1 reads and `/api/state` (~680 req/s for one user) | FAIL (P3) |
| F-26 | `NAHASHIELD_ACCESS_CODE` static fallback | no admin bypass on insurer data | **NOT TESTED** live (not set); code grants insurer_admin | Code review finding |

Evidence: `qa/phase2/evidence/proofs-auth.json`, `auth2.json`, `ks3.json`, `perf-nothink.json`.

## Role mapping (fixture → product)

| Fixture role | Product role | Fit |
|---|---|---|
| tenant_admin | insurer_admin | exact |
| claims_handler | assessor | exact |
| investigator | investigator | exact |
| finance_auditor | finance | **partial**: product finance can also confirm savings, which is a write |
| read_only | executive | **partial**: the product has no pure read-only role, and executive was found writing in 3 places (F-10, F-11, F-12) |

## Privilege escalation

| ID | Check | Expected | Observed | Result |
|---|---|---|---|---|
| RBAC-ESC-01 (TC-007) | Claims manager promotes self to insurer_admin | 403 | 403 | PASS |
| RBAC-ESC-02 | Insurer admin creates a `nahalabs_support` account | 400 | 201. The account stays in the admin's tenant with no claim-book access, but is labelled vendor staff and is an observability admin. | **FAIL F-17 (P2)** |
| RBAC-ESC-03 | Alpha admin changes a Beta user's role | 404 | 404 | PASS |
| RBAC-ESC-04 | Alpha admin requests a reset link for a Beta user | 404, no token | 404, no token | PASS |
| RBAC-ESC-05 | Insurer admin opens the NahaLabs owner console | 403 | 403 | PASS |

## Read-only and finance limits (TC-006)

| ID | Check | Expected (product RBAC matrix, `server/rbacMatrix.ts`) | Observed | Result |
|---|---|---|---|---|
| RBAC-RO-01 | Executive downloads an evidence original | 403 | 403 | PASS |
| RBAC-RO-02 | Executive reads a claim audit log | 403 (no `view_audit_log`) | 200 | **FAIL F-10** |
| RBAC-RO-03 | Executive reads the routing audit | 403 | 403 | PASS |
| RBAC-FIN-01 | Finance downloads an evidence original | 403 | 403 | PASS |
| RBAC-MUT (executive) | 16 state-changing calls | all refused | vault ingest 201 (F-11); claim checks 200 with a write (F-12); others refused | **FAIL** |
| RBAC-MUT (finance) | 16 state-changing calls | only finance actions | vault ingest 201 (F-11) | **FAIL** |
| RBAC-MUT (investigator / assessor) | 16 state-changing calls | per matrix | investigator 8 of 16 allowed, assessor 5 of 16 allowed. All allowed calls match a "yes" cell in the matrix except vault ingest, which has no capability check. | RECORDED |
| Savings maker-checker | Proposer confirms own saving | refused | 200 | **FAIL F-06 (P1)** |

## UI role checks

- 400 authenticated page visits across the 5 roles (see ux_audit.md).
- Practice-only screens (`/tenant`, `/acceptance`, `/see-worked-case-example`) showed "Not for your role" to every role on insurer data, never a 404, as required.
- read_only (executive) additionally got "Not for your role" or a role message on `/intake-snapshot`, `/reconcile` and `/ops`. On `/ops`: "Your role cannot view the scheduler", "admin roles only".
- **A hidden button was never counted as a pass.** Every refusal above was proven at the API.
- **Session cleared:** after the browser storage was cleared, opening `/claims` showed the sign-in form (PASS).

---

## Addendum — Prompt 3, 2026-12-26 (TC-008, TC-009, JWT battery, identity journeys)

Executed live against `identityRoutes()` + `enforceIdentitySession()` with synthetic users (evidence: `reports/p3_probe_results.json`).

- **Signup/roles**: organiser signup creates tenant + `insurer_admin` (201). A `claims_manager` created by that admin starts `disabled` (login 403) because money-capable roles need approval (`server/identity.ts` `grantNeedsApproval`). Self-approval is refused (409 `SECOND_ADMIN_REQUIRED` path); a **second** admin's approval activates the account (200) and login then succeeds — ID-J-01…04, ID-J-02b PASS. `investigator` activates immediately; `assessor` resolves role correctly on `/me`.
- **Logout revocation (TC-009)**: after `POST /logout`, replaying the still-unexpired access token returns 401, and the refresh token returns 401 `REFRESH_INVALID`. PASS — revocation is server-side (session deleted), not client-only.
- **Expiry/replay (TC-008)**: refresh tokens are one-use rotating — replaying a rotated-away refresh token returns 401 `REFRESH_INVALID`. PASS.
- **JWT tamper battery**: expired token, `alg:none`, wrong-secret signature, role-escalated payload (assessor bytes re-labelled `insurer_admin`), and future-`iat` tokens all return 401 with no tenant data. PASS — `verifyToken` (`server/auth.ts`) is signature-first, pins HS256, and validates exp/iat.

No new auth findings in this pass.
