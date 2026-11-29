# Security and integrity remediation — 29 November 2026

Historical status at commit `48574f2`. Subsequent persistence, browser, original-evidence, dependency and database work is recorded in [the release-candidate verification report](2026-11-29-release-candidate.md).

## Scope and release status

This is a targeted remediation of confirmed review findings, not completion of the full product acceptance brief. Existing synthetic/demo workflows are retained; unsafe API requests now intentionally fail validation or authorization. No live claim, external message, production deployment, schema migration or real integration verification was performed. Changes are intended for the working branch, not a direct merge into main.

## Changes

| Area | Files | Change and reason |
| --- | --- | --- |
| API identity | `server/apiIdentity.ts`, `server.ts` | Bridge signed visitor workspaces and named reviewer identity into the versioned APIs. Visitor tenant headers cannot choose a different workspace. Supplied bearer credentials are checked even with login disabled. Original reviewer versioned APIs require reviewer identity. |
| Replay safety | `server/apiSafety.ts`, workspace/recovery routers | Successful responses are cloned and cached by tenant, user, role, method, path and key; changed-body reuse returns 409. Bounded process-local cache (24 hours, 10,000 entries per router cache), not durable distributed idempotency. |
| Claims access | `server/workspaceApi.ts` | Authenticated agents/claimants/investigators are restricted to owned/assigned claims, including duplicate and evidence parent checks. Body actor identities cannot impersonate another authenticated user. Limited evidence responses omit raw descriptions/hashes; full access is required to calculate strength. Duplicate evidence links do not increase corroboration. |
| Google sign-in | `server/googleAuth.ts` | Default tenant namespace is stable per Google subject, not shared by everyone with the same email domain. This does not provision insurer membership. Existing domain-based API data needs an explicit migration before rollout; none is automatically moved. |
| Check truthfulness | `server/workspaceApi.ts` | Unknown check names fail. Unconnected identity/death/beneficiary/fraud checks return not-run/data-gap with human action required, not synthetic passes. Duplicate checks refresh when the tenant comparison population changes. |
| Money/recovery | `server/recoveryApi.ts`, `server/workspaceApi.ts` | Validate safe integer cents and bounded probabilities; expected recovery is probability × proceeds minus upfront costs, without double counting proceeds. Reject unsafe derived cents. Pursuing recovery requires nonnegative valuation and expected value through approval; PATCH cannot set a route or a final state. Require exact statement/line/amount reconciliation, prevent reused receipt references/bank lines, bound receipts/write-offs to paid amounts, and require full reconciliation for recovered closure. These are sample safeguards, not a bank integration or Finance billing implementation. |
| Evidence | workspace/recovery routers | Require SHA-256-shaped evidence references; workspace evidence also requires an allowed evidence class. This validates metadata only: original bytes are not uploaded, recomputed or sealed by these routes. |
| Clock | `server/workspaceApi.ts`, `src/components/CaseWorkspaceView.tsx` | Initial API due date uses the existing SA business-day helper. Workspace UI evaluates the timer using current render time instead of a fixed November 25 date. No new clock/completeness/pause state machine is claimed. |
| Chat | `server/insuranceTeam.ts`, `server.ts` | Scan full supplied history before clipping; block detected PII and empty/accusatory/PII model output; record content-free draft/block audit events. Preserve provider fallback. Fail closed if the input safety audit cannot be saved. Pattern-based screening is not comprehensive semantic moderation or a guarantee against all PII. |
| Audit retention | `server/store.ts` | Stop silently discarding local audit entries after 150 and loading only the newest 120 from PostgreSQL. New audit records use the active store organization. This is not a full tamper-proof/denial audit system; production needs retention policy, pagination and performance validation. |
| Connected tools | `server/toolsConnect.ts`, `src/components/ConnectToolsView.tsx` | Parse hosted redirect URLs and restrict to Composio hostname/subdomains, rejecting lookalikes and credentials. Status metadata reports configuration, unknown scopes/quota and unavailable agent execution. UI explicitly distinguishes connections from an implemented execution runtime. Existing tool catalog and auth-config behavior retained. |

## Validation

Synthetic data only, Node 22 in the sandbox:

- **PASS** `npm run lint` — TypeScript check.
- **PASS** `npm run lint:eslint` — zero errors, ten existing warnings.
- **PASS** `npm test` — **341 tests passed, zero failures**, including the original 330 and eleven new regression tests. Existing evidence/valuation fixtures were updated for the stricter rules, not removed.
- **PASS** `npm run build` — production client bundle generated.
- **PASS** local production-mode server HTTP smoke: health and HTML return 200; two signed visitor workspaces differ; spoofed tenant header does not redirect a created claim; a foreign workspace cannot read it; invalid bearer receives 401 even with login disabled. Server used the local-persistent synthetic store and was stopped after validation.
- **NOT RUN** browser interaction/end-to-end test, public live-domain acceptance, PostgreSQL behavior, external identity/Composio/model/bank checks and deployed GitHub Actions. HTTP smoke does not establish browser functionality.

Build warnings remain for browser-externalized `node:crypto` in the vault, large chunks, Vite config compatibility and an ineffective dynamic import. Dependency installation previously warned that Firebase expects a newer Node runtime than the sandbox/primary CI. These are not resolved or certified compatible by this patch.

## Compatibility notes

- Synthetic visitors retain role-view headers within their own server-issued sample namespace. These headers are not production authority. Standalone router factories retain demo header defaults for tests; they must not be mounted without application authentication/workspace isolation in a production service.
- Authenticated actor labels must match the signed-in user. Fractional cents, evidence without the required metadata, arbitrary checks, negative-value pursuing approvals and empty bank matches now fail deliberately.
- Repeating a successful mutation with the same key and a different JSON payload now returns 409. A fresh explicit request needs a new key. The cache is process-local and cannot provide multi-instance/concurrent transactional guarantees.
- Existing Finance worked examples remain illustrative. The recovery expected-value formula assumes costs are committed upfront and still requires business approval before operational use.
- Historical synthetic claims may now show overdue based on current time instead of the old frozen UI date; this is intentional, not evidence of a live SLA breach.

## Remaining acceptance gaps / rollout blockers

Do not mark these complete from passing tests:

1. Persistent, transactional API/UI store integration, multi-instance idempotency and durable jobs; versioned workspace/recovery APIs remain module-global in-memory synthetic stores.
2. Real tenant invitations/provisioning, full endpoint/child-record authorization review, production identity mapping and migration of existing Google domain-based data.
3. Complete denial/read/write audit coverage, accurate authenticated chat actor attribution, durable retention policy and immutable evidence sealing from original bytes with concurrency controls.
4. Approved Finance A/B/C/D attribution, protected-versus-recovered fee rules, frozen monthly reconciliations and evidence-backed bank feeds. Submitted bank metadata is not independently verified. Recovery lifecycle transitions, partial/write-off closure semantics and broader edge cases still need specification and tests.
5. Completeness-triggered regulatory clocks, supported pauses/resumes, calendar coverage and continuously updating UI timers.
6. Scoped connected-tool execution, consent/approval enforcement, real agents/orchestration, requested additional app integrations, verified maps/footprints and local voice.
7. Browser new-user journey, PostgreSQL tests, dependency runtime alignment, browser crypto compatibility, performance/licence gates and repair/verification of manual hosted-executor workflows referencing the absent `portal-runner/`.

No zero-regression or production-readiness guarantee is made. Review the branch diff and perform staging/browser acceptance before merging or deploying.
