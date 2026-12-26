# Current disposable-local authentication, RBAC and abuse results

**Verdict: FAIL / NOT CLEARED.** Findings and source lines are authoritative in `security_findings.md`; all remain OPEN. Fixture roles are approximations, not new privileges or an exact read_only role.

## Sessions and account state

|Check|Result|Evidence / qualifications|
|---|---|---|
|Logout old bearer + refresh|PASS|401 for both; another independently signed-in device remains valid by design|
|Refresh rotation/replay|PASS|Refresh rotates; old refresh and its bound bearer rejected 401|
|Disabled profile bearer + refresh|PASS|Both 401 after admin disables the throwaway control account|
|Role change all tested devices|PASS|Both prior devices' bearers and refresh credentials reject 401|
|Expired genuine access token|PASS functional expiry|Normal application signer, two-second lifetime: 200 before expiry, same bearer 401 after expiry; no signature/algorithm attack performed|
|Revoked refresh|PASS|Logout/rotation cases reject 401|
|Erased profile lifecycle|BLOCKED|Insurer-mode erasure returns 409 LEGAL_REVIEW_REQUIRED; a previously erased account was not fabricated and no legal switch weakened|
|MFA setup/enable|PASS functional control|Throwaway account configured using app RFC6238 helper; secrets never copied into evidence|
|JWT Tool / algorithm-signature attacks|BLOCKED / NOT EXECUTED|Tool unavailable; attack work not performed. Not a PASS|

`auth-tests.json` contains 49 check records. One initial assertion expected exactly 403 for unauthenticated foreign-origin mutation; actual 401 correctly denied access before origin checking. That is an over-narrow harness expectation, not an authorization failure. Authenticated foreign-origin mutation returns 403. Original evidence retained; no production tests were modified.

## Read-only and privilege escalation

The source-derived route inventory contains **389 candidates**, of which **237 are mutating candidates**. Nine personal/auth endpoints were excluded from the generic role sweep and exercised separately where relevant. The **228 HTTP requests** yielded 131x403, 10x401, 43x400, 32x404, 7x200, 1x201, 1x502 and 3x503. Regex inventory is not AST-complete (computed/array/dynamic/multiline mounts can be missed); validation/absent-object/config failures cannot establish authorization. **TC-006 is FAIL, and exhaustive every-route valid-payload coverage remains PARTIAL.**

Eight 2xx responses were triaged, not all called vulnerabilities:

- Vault simulation + restoration: real unauthorized stored-content mutations, CT-LOCAL-01.
- Verification settings `{}`: no substantive field change by itself. A valid fee payload later proved a persistent unauthorized write, CT-LOCAL-02. Targeted valid claim creation/user administration by read_only returned 403.
- Audit view/export and vault verify: allowed observation/export with server-generated audit writes; not edits of old audit events.
- Connection test: invalid address initially returns 200/ok=false; a valid loopback canary later proves SSRF, CT-LOCAL-04.
- Analytics CSV export: generated read/export, not demonstrated financial or claim mutation.

Handler self-role elevation returns 403. PATCH with paid amount/status is rejected 400; unknown tenant/role/is_admin fields cannot change the signed-in identity. Exact valid handler PATCH may change its allowed channel/owner fields, not financial outcomes. Same-tenant ownership control failed for a beneficiary (CT-LOCAL-03); do not conflate tenant equality with owner authorization.

## Audit immutability

- Prior audit event PATCH/DELETE paths are absent (404).
- identity_audit: both DB UPDATE and DELETE fail with 42501 / AUDIT_APPEND_ONLY; counts 40 before and after rollback.
- audit_log was empty; its first zero-row UPDATE/DELETE tests were inconclusive. A temporary real audit row was then inserted **inside each rollback-only transaction**; UPDATE/DELETE both fail with 42501. No immutable row or trigger was removed.
- The real tenant store writes audit history into workspace_state.state.audit_log. A scoped ct_security_app DB UPDATE reduced 130 to zero inside a rollback transaction. Exact digest restoration verified. **FAIL CT-LOCAL-05**, requiring DB-write access; no HTTP audit overwrite or SQLi exploit proven.

## Inputs, browser and request boundaries

|Control|Result|
|---|---|
|Harmless SQLi filter probes|PASS limited inputs, not broad SQLi clearance; no SQL error or cross-tenant disclosure|
|Stored XSS|PARTIAL: /vault title displayed literal img/onerror string, window flag never set; note-render sink not reached|
|Formula helper|PASS nine supplied values; whole generated-report path PARTIAL|
|CSRF/CORS|PASS tested protected mutation denials; foreign preflight did not grant origin access. No auth cookies present, no cookie-flag PASS|
|SSRF|FAIL CT-LOCAL-04; local canary reached. Metadata/private attempts blocked by harness, not application|
|Traversal|PASS selected paths, 404; stored upload filename basename-normalized; no exhaustive encoding/zip-slip claim|
|Uploads|FAIL CT-LOCAL-07 active PDF markers/double extension; spoofed HTML/MZ rejected, oversize 413, bounded XLSX expansion rejected|
|Browser storage|FAIL hardening CT-LOCAL-06: source stores access+refresh in localStorage; harness recorded key names/lengths only|
|Network/log/errors|PARTIAL: isolated browser external requests blocked by routing, none observed in successful three-page run; no page errors; startup/sweep egress attempts blocked by process guard. No inherited provider credentials. Not an exhaustive secret/PII-log scan|
|AI retrieval|Foreign context 404; own context 200. Uploaded prompt text stays untrusted Alpha-owned data. Live model/provider payload review BLOCKED (503 NOT_SET_UP)|

## Controlled abuse limits

Serial, bounded probes only, stopped at the first 429:

- Login: eight 401 wrong-password responses then 429; account does not exist, no password guessing against another account.
- MFA: five 401 invalid-code responses then 429 on a throwaway configured account.
- Upload: 59 authorization refusals then 429 in the measured loop (one prior bounded-container probe consumed a slot). Limit is 60/min per person.
- Reset: 30 invalid-token 400 responses then 429; no reset mail or external service invoked.
- Protected list/search: 1169x200 then 429 in the loop; earlier reset traffic shares the 1200/min person budget. Ten-millisecond think time; no concurrency ramp or production load.

## Headers and tools

CSP present with script hashes and object-src none; XFO SAMEORIGIN; nosniff and same-origin Referrer-Policy. API state private/no-store. HSTS appears on forwarded HTTPS (max-age=31536000; includeSubDomains), not on local plain HTTP, as expected. Deployment TLS/proxy validation BLOCKED (local only).

Nuclei, JWT Tool, Schemathesis, Semgrep, Gitleaks and TruffleHog unavailable: **BLOCKED**. Custom regex secret scan is limited to tracked files <=2 MB (34 example/test/doc matches, no confirmed live secret). Offline npm audit returned zero but has no established advisory freshness: **INCONCLUSIVE**, not PASS. Three authenticated browser paths are not full UI role, mobile or accessibility coverage.

Evidence: `.held/security-review/evidence/{auth-tests,readonly-sweep,route-inventory,audit-db-rls,extra-tests,input-tests,targeted-controls,browser,ssrf-canary,csv-formulas,local-secret-scan,npm-audit-offline}.json`. No fixes applied.

---

# Addendum — Parallel Prompt re-run (2026-12-26, merged from origin/main #151)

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
