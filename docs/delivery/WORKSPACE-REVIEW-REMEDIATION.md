# Existing workspace — linked appeals and completed-review integrity

Prepared **2026-11-29 UTC**, fixed branch `arena/d4ca1e25-claim-trace`, parent `a645d0272c38123542f59c8986387ae3b5888e24`. **Bounded synthetic regression outcome PASS; full-product shipment BLOCKED.** Existing-route maintenance only, not approved canonical architecture/schema implementation, completed insurer security or legal acceptance.

## Observed defects and implemented scope

The workspace previously accepted an appeal's `claim_id` independently of its adverse action's claim. A review could be audited against one claim while reversing an action on another. A fresh HTTP retry key also bypassed completed-review finality: it could overwrite approver/reviewer, reason and timestamp, append duplicate audit events, reactivate a reversed action or change an appeal's outcome. Any truthy approval decision other than `approve` was recorded as rejection. Reversing one hold released `on_hold` even if another active action remained. Decline/reduction appeals could report successful reversal without implementing the necessary claim/monetary restoration.

`server/workspaceApi.ts` now applies these bounded guards:

| Area | Behaviour |
|---|---|
| Appeal lodging | Requires an existing claim in the caller's tenant and the exact claim referenced by the adverse action. Missing/foreign claim gets 404/403; same-tenant mismatched pair gets **422 `APPEAL_CLAIM_MISMATCH`**. No foreign record content is returned. |
| Review parent checks | Approval requires a present same-tenant linked claim. Appeal decision requires a consistent appeal → action → claim chain within that tenant. Invalid/missing legacy links return **409 `LINKED_RECORD_REVIEW_REQUIRED`**, retaining the records rather than repairing/inventing links. |
| Approval validation | Only `approve` or `reject`; invalid enum422. Optional reason must be text (400 otherwise). Unknown action type, absent proposer, unsafe/negative/out-of-claim reduction gets **409 `ACTION_REVIEW_REQUIRED`** at decision time. Creation is not fully validated by this patch; malformed proposals may still be lodged but cannot be applied through this approval handler. |
| Approval finality | Only an undecided `proposed` action can acquire a first approval/rejection. An exact same actor/decision/reason retry under a fresh key returns the recorded result without changing time, notes, claim or audit. Changed proof, attempted change of a rejected decision, reactivation of a reversed action or inconsistent record returns **409 `REVIEW_ALREADY_DECIDED`**. A reversed action cannot reactivate through this endpoint. |
| Appeal finality | Exact same reviewer/outcome/reason returns its existing decision. A completed decision cannot be overwritten with a different actor/outcome/reason, even under a fresh key or after JSON reload. Optional reason must be text. Corrective/reopened reviews require a separately reviewed, history-preserving workflow, not overwriting the old record. |
| Original review | Appeal lodging remains possible before approval or after rejection, but deciding it requires an active action with recorded independent approval. Otherwise **409 `ADVERSE_REVIEW_REQUIRED`**, leaving the appeal `received`. Existing original-approver reviewer denial remains422; subject IDs still come from the session, not body labels. |
| Hold reversal | Supported automatic local transition remains `on_hold` → `under_review`, never payment. Another active action on that claim prevents release. Exact completed-appeal retry does not perform a second reversal. A newer non-held claim state is not overwritten by a stale hold appeal. |
| Decline/reduction reversal | **Explicitly incomplete.** Returns **409 `ACTION_REVIEW_REQUIRED`** before changing appeal/action/claim, instead of falsely returning a completed reversal while leaving declined/approved monetary state inconsistent. The lodged appeal remains available for manual state review. This is a fail-closed compatibility change, not completion or silent removal of required appeal functionality. |

No new fields, schema, migration, dependency or persistence format were introduced. Existing successful HTTP-key replay still returns the historical response snapshot, including its original status; it does **not** reapply the decision. Use GET for current state. Fresh-key endpoint-level exact retries preserve the decision proof, not necessarily every historical response field. Reason comparison is exact, not semantic/trimmed. Denied requests may still trigger the existing snapshot finish hook; no guarantee of byte-for-byte unchanged file content on HTTP rejection is made.

These checks preserve the existing role matrix and session-derived actor mechanism; they are not actual delegated authority, claimant ownership, purpose/portfolio checks or insurer acceptance. A different synthetic user ID is not proof of two real authorised humans. No new requirement that a reason be supplied was invented; missing reasons remain accepted where previously optional. Not all denial/lodging events are audited; no signed/immutable review log, approved legal procedure, new notification or external effect exists.

## Scope investigation deliberately left open

Initial inspection of sample/account access identified a wider legacy boundary: `workspaceApi.ts` still resolves unsigned tenant/demo headers; `workspaceStore` is directly read by `agentsApi.ts`, `popiaApi.ts` and `scheduler.ts`, and directly written by `workedExample.ts`. Its seeder uses fixed example IDs and policy-name-based deletion across the shared map. Request-bound `sampleTenant` is currently set inside the enterprise router's middleware, not as a universal workspace boundary. A filter in one claim route would not safely close these paths or establish ownership of old JSON records.

**No complete sample/account object isolation fix is claimed or implemented here.** These are static source observations, not a fresh production exploit test or approval to rewrite legacy identities. Coordinated reader/writer/seeder isolation, legacy preservation, restore and revocation tests are still required. The previous [replay-only realm fix](WORKSPACE-REPLAY-REMEDIATION.md) remains intact; all earlier security/threat holds stay open. This follow-up also does not solve stale *new* proposals, competing *different* actions, direct claim-decision/payment lifecycle, source evidence authenticity/case linkage, claimant-body identity, multiple appeal procedure or all malformed persisted records.

## Exact validation and evidence

Supported **Node24.13.0**, existing diagnostic dependencies only. Signed fictional identities, ephemeral loopback HTTP servers and disposable temporary JSON; no browser-facing server, bank, insurer data, Notion content or configured secret inspection. Both RED and final focused/full checks use unchanged `baselineEnvironment`: allowlisted synthetic/rules-only/stub children, scratch data, scheduler disabled and unavailable held native/model paths. Not OS-level network containment or independent-process database testing.

Initial RED wrapper below ran with only `server/workspaceReviewSafety.test.ts`: **exit1, 14 tests: 1 pass / 13 fail / 0 skip/TODO**. First implementation passed14/14. Added reduction reversal, retained rejection, malformed legacy parent, superseding claim state, unsafe action, synchronous competing review and upheld-retry coverage: **21 new tests**. No assertion was demoted to TODO/skip.

Final focused command:

```sh
npm exec --yes --package=node-linux-x64@24.13.0 -- node --input-type=module - <<'JS'
import fs from 'node:fs';
import {spawnSync} from 'node:child_process';
import {baselineEnvironment} from './scripts/run-test-baseline.mjs';
const r=spawnSync(process.execPath,['node_modules/tsx/dist/cli.mjs','--test','--test-reporter=tap','server/workspaceReviewSafety.test.ts','server/workspaceReplaySafety.test.ts','server/workspaceApi.test.ts','server/workspacePersistence.test.ts','server/productStateContract.test.ts','server/signedInScope.test.ts','server/v1bEndpoints.test.ts','server/threatModel.test.ts','tests/ci-gates/persistence-readiness.spec.ts'],{env:baselineEnvironment(fs.mkdtempSync('.cache/workspace-review-focused-')),encoding:'utf8'});
process.stdout.write(r.stdout??'');process.stderr.write(r.stderr??'');process.exitCode=r.status??1;
JS
```

**Exit0, 76 pass / 0 fail/skip/TODO**. RED uses the same wrapper with just the first test path and scratch prefix `.cache/workspace-review-red-`.

Full baseline: `npm exec --yes --package=node-linux-x64@24.13.0 -- node scripts/run-test-baseline.mjs` — final `.cache/test-baseline-wekt0L`, **exit2/BLOCKED**.

| Check | Final result |
|---|---|
| Unit | **737 total: 736 pass / 1 existing media-model skip / 0 fail/cancelled/TODO** |
| Component helpers | **6 pass**, not rendered-browser acceptance |
| Synthetic acceptance runner | **38 pass**, six synthetic runner invariants; labels not complete Finance/security acceptance |
| TypeScript / ESLint / build | Exit0 each; warnings retained in evidence |
| Licence / provenance completeness / wording / lock source | Exit0 each; completeness is not rights clearance |
| Strict provenance | **Exit2/BLOCKED**, 28 outstanding reviews |
| Browser | **119 collected, zero executed**; no fresh browser pass |
| Maps | Still deferred to final hardening before shipment, not passed/dropped |

The first full capture `.cache/test-baseline-UsBRcW` exited1: TypeScript TS18048 at optional approval/decision properties compared with untyped request values. Added explicit truthy object guards (no non-null assertion/test weakening). Node24 `npm run lint` then exited0, and **both focused and full suites were rerun** on corrected source. The failed typecheck log is retained as intermediate evidence, not final green.

[Durable capture](workspace-review-evidence.json) embeds RED/final focused output, intermediate typecheck, final raw baseline logs/summary, exact source/test/inventory and unchanged protected hashes. Current [persistence inventory](persistence-readiness.json) appends an explicit old/new workspace source review without closing its finish-hook risk or any DB01–DB12 requirement. Earlier captures are untouched. Generated acceptance-map/report churn is restored, not promoted to historical evidence. Host dates report 5 December 2026; this report uses session date 29 November 2026, preserving raw host timestamps verbatim rather than treating them as independent calendar proof.

Final artifact checks passed: exact eight-file patch, 139 diagnostic input hashes, seven outcome hashes, 62 inventory hashes, 32 unchanged protected hashes, all 12 embedded diagnostic logs, RED/focused/intermediate log hashes, risk anchors, all 12 still-unaccepted DB gates and 104 local links. `git diff --check` exited0; Node24 `node scripts/check-wording.cjs` exited0 (103 sources). The evidence's file/log hash maps permit independent checking; they do not authenticate the records.

## Remaining work, manual actions and rollback

No human/browser/manual acceptance, insurer/Finance/counsel signoff, live import, customer-data change, portal submission, message, bank action, migration, production deployment or merge was performed. JSON maps retain their response-acknowledgment/disk-write window, non-fsync rename and multi-process lost-update/crash risks. Synthetic reload/concurrent HTTP tests demonstrate only this synchronous single Node process, not independent processes, transactional storage or future asynchronous handler safety. Existing corrupt-whole-snapshot behaviour remains. Hashes are not authentication, original custody or WORM.

Full product/every feature (not MVP), prevention/recovery across claims stages, manager/investigator reports and court-ready case-specific submission remain required. No admissibility guarantee. **P5-G01 stays PARTIAL**; actual architecture/data-design review, canonical transactional persistence, all 12 DB requirements, 14 P0/7 P1 threat records, privacy/legal/Finance/rights/native/restore/report/court/insurer/release gates remain. Seventeen earlier advisory package records are not a new audit result. Six-month retrospective/live processing is not authorised.

Rollback: reviewed code/docs revert while stopped, with a retained backup and review of decisions already recorded. Do not restore an old state snapshot, clear receipts, change retry keys, overwrite reviewers, auto-reapply adverse actions or automatically reverse money to bypass a hold. An old binary restores the unsafe overwrite behaviour; a history-preserving forward fix is preferable. The additive scoped receipts from the prior commit still require a compatible writer. No actual runtime/customer data changed here; no database rollback applies.
