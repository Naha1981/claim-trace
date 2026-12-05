# Existing worked-example seed — preserve records, scope the batch

Prepared **2026-11-29 UTC**, fixed branch `arena/d4ca1e25-claim-trace`, parent `ea7bcc7be21f9c193cdb0ff718934227242eb8e3`. **Bounded synthetic regression outcome PASS; full-product shipment BLOCKED.** Existing sample-route maintenance, not canonical architecture/schema implementation or complete insurer-plane isolation.

## Defect and bounded implementation

`server/workedExample.ts` previously deleted every claim with one of three sample policy names, regardless of tenant, deleted signals by claim-reference prefix, and overwrote three globally fixed claim IDs. Loading/reloading an example could destroy another tenant's example or unrelated claim with the same policy label, erase edits, reset resolved signals and orphan dependent records. The signal map key differed from the signal's declared ID; no associated duplicate-check record was saved. Its module-local child counter could restart and reuse identifiers.

The seeder now:

- **Never deletes or resets existing claims/signals.** Creates one built-in three-claim batch per `(account|sample, tenant)` scope. Same-tenant authorised colleagues share that seed. The current signed identity wins over caller tenant/demo headers; when a host supplies trusted `sampleTenant`, it wins over unsigned tenant headers.
- Retains the three familiar claim references for the **default unsigned `ten_demo` walkthrough only**. Other scopes use deterministic SHA-256-suffixed IDs, including account `ten_demo` and unsigned labels matching an account tenant. Child document/note/indicator/signal IDs are namespaced too. Hashes are identifiers, not secret capabilities or a claim of authenticated storage.
- Requires a bounded idempotency key (1–1,024 characters), a bounded nonblank tenant without control characters, and an empty built-in request only. Reset/custom fixture/tenant payloads and arrays are rejected400. The seed operation is fixed, so fresh keys do not create a second batch. No TTL/eviction or business/economic identity inference is introduced.
- Requires signed callers to have full existing `escalate_claim` capability. A read-only role cannot load examples or retrieve its seed receipt through this handler, even using a forged demo-role header. Unsigned sample demonstrations remain available; this is not real two-person or delegated insurer authority.
- Calls unchanged `assertEvaluationRelease` and refuses non-synthetic modes403. No request can enable live mode. All paid/held figures, labels, documents and source hashes remain **fictional sample fixtures**, not financial verification, actual originals or newly processed payments.
- Computes the real duplicate-matching engine result on the built-in fictional rows **before publishing** the batch; registers its check and signals with consistent key/ID/claim/tenant references. All target collection keys are preflighted before insertion. Fixture claim defaults now satisfy the existing TypeScript `Claim` structure without double-casts; arrays are cloned per claim so editing one cannot alter another. Clock defaults are synthetic/waiting, not evidence of actual SLA handling.
- Adds internal `worked_example_seed` version1/scope metadata to the three existing claim objects. The target claim also holds a JSON copy of the original response, its SHA-256 and signal references. Existing workspace JSON serialization retains these additive fields **without a new snapshot format/table/migration**. No separate global seed cache can lose its association on a simulated reload.
- Returns201 for first creation. A later request verifies the recorded scope, all three members, receipt digest/claim IDs and check/signal links, then returns200 with the **original sample-check response**. It does not rerun the engine, reset claim status/notes/owner/evidence, reopen resolved signals or refresh timestamps. Use existing claim/check APIs for current state/new checks.
- Returns **409 `SAMPLE_SEED_REVIEW_REQUIRED`** on partial, unmarked legacy, scope/version/receipt/check/signal or target-key conflicts. It does not infer ownership from a policy/reference, auto-adopt old rows, recreate missing members, disclose foreign records or silently delete history. A retained arbitrary claim with a sample policy label but no target-key collision is left untouched while the new batch is added.

The landing page keeps the same route/button flow, displays the returned actual scoped claim ID, distinguishes previously loaded examples, and labels the result as a **stored original sample assessment**, not a fresh assessment of edited claims. The button no longer calls it a “live” workspace load. Long scoped references can wrap. Static source/type/build checks only; no new rendered-browser acceptance is claimed.

## Persistence, compatibility and unresolved limits

With local JSON configured, both initial and replay success call `persistWorkspaceState()` **before replying**. On disk error the endpoint returns **503 `SAMPLE_PERSISTENCE_UNAVAILABLE`**, retaining any new in-memory batch/receipt so a corrected retry can save it rather than reset it. A503 therefore does **not** mean no records exist. No automatic rollback/deletion is performed. With persistence disabled, success remains memory-only. The tests verify a file exists after successful configured response and a synthetic rename/directory failure can retry without duplicate rows.

This is not fsync, crash-atomic or multi-process persistence. Maps are published synchronously in one Node process; a crash, process loss after503, competing writer or future awaited handler can invalidate that limited safety. The global store's temp-file/rename, incomplete whole-snapshot validation/quarantine, other routes' after-response finish hook and lack of lock/transaction remain. The receipt hash detects tested accidental corruption, not a writer who can recompute/remove it. Missing all historical state is not detectable as a prior seed. No source originals/WORM/canonical command log or externally anchored proof exists.

**Compatibility changes are intentional:** repeats are200 rather than destructive201 resets; nondefault claim IDs are scoped; privileged signed capability and empty payload/key bounds are enforced; old fixed-ID collisions hold instead of being overwritten. Existing old examples/history are not migrated, deleted or automatically promoted. Merely loading the new code does not rewrite a file. Do not “fix” a hold by clearing records, changing keys, fabricating ownership markers or stripping receipt metadata. A separately reviewed forward reconciliation is required where old samples conflict.

**Broader sample/account object isolation remains OPEN.** Plain claim tenant labels are unchanged, and legacy list/read/agent/privacy/scheduler paths still share maps and may trust unsigned labels. Distinct seed identities prevent this writer's overwrite, not unauthorised reads through other consumers. Main application wiring does not yet supply trusted `sampleTenant` universally; the context precedence test is a supplied-host-context test, not production cookie isolation acceptance. There is no blanket resolution of threat records, revocation/purpose/portfolio/claimant identity, seeded-example reset/migration policy, storage quotas, direct financial lifecycle or actual UMA/Liberty independent planes.

## Exact tests and evidence

Supported **Node24.13.0**, existing diagnostic dependencies. All RED/focused/full children use unchanged `baselineEnvironment`: allowlisted synthetic/rules-only/stub configuration, scratch data, scheduler off, unavailable held model/native paths. Local ephemeral loopback HTTP, fictional signed users and temporary JSON only. Not OS-level network containment, real insurer data, remote services or PostgreSQL integration.

Initial RED used the wrapper below with only `server/workedExampleSafety.test.ts` and scratch prefix `.cache/worked-seed-red-`: **exit1; 12 tests / 0 pass / 12 fail / 0 skip/TODO**. First implementation passed12/12. Added trusted-context precedence, before-reply configured JSON, disk error/retry, corrupted/missing receipt links, invalid token and nonshared arrays: **18 new tests**. No existing assertion was removed/demoted.

Final focused command:

```sh
npm exec --yes --package=node-linux-x64@24.13.0 -- node --input-type=module - <<'JS'
import fs from 'node:fs';
import {spawnSync} from 'node:child_process';
import {baselineEnvironment} from './scripts/run-test-baseline.mjs';
const r=spawnSync(process.execPath,['node_modules/tsx/dist/cli.mjs','--test','--test-reporter=tap','server/workedExampleSafety.test.ts','server/workspaceReviewSafety.test.ts','server/workspaceReplaySafety.test.ts','server/workspaceApi.test.ts','server/workspacePersistence.test.ts','server/productStateContract.test.ts','server/signedInScope.test.ts','server/v1bEndpoints.test.ts','server/threatModel.test.ts','tests/ci-gates/persistence-readiness.spec.ts','src/lib/demo/workedExample.test.ts'],{env:baselineEnvironment(fs.mkdtempSync('.cache/worked-seed-focused-')),encoding:'utf8'});
process.stdout.write(r.stdout??'');process.stderr.write(r.stderr??'');process.exitCode=r.status??1;
JS
```

**Exit0; 95 pass / 0 fail/skip/TODO**. Includes cross-tenant preservation, arbitrary same-policy/prefix records, edited/reviewed examples, account/sample seed namespaces, colleague reuse, roles/header forgery, legacy/partial conflicts, reload, record references, empty-payload/key limits, release guard and simultaneous same-process requests.

`npm exec --yes --package=node-linux-x64@24.13.0 -- node scripts/run-test-baseline.mjs` — final `.cache/test-baseline-axyKtP`, **exit2/BLOCKED**:

| Check | Final result |
|---|---|
| Unit | **755 total: 754 pass / 1 existing media-model skip / 0 fail/cancelled/TODO** |
| Component helpers | **6 pass**, not browser rendering |
| Synthetic acceptance runner | **38 pass**, six runner invariants; labels not complete security/Finance acceptance |
| TypeScript / ESLint / Vite build | Exit0 each; ESLint0errors/37warnings and build warnings retained |
| Licence / provenance completeness / wording / lock source | Exit0 each; completeness not rights clearance |
| Strict provenance | **Exit2/BLOCKED**, 28 outstanding reviews |
| Browser | **119 collected, zero executed** |
| Maps | Still deferred to final hardening before shipment, not passed or dropped |

[Durable evidence](worked-example-seed-evidence.json) embeds RED/final focused output and final baseline raw logs/summary, source/test hashes and protected unchanged-source hashes. The current [persistence inventory](persistence-readiness.json) adds the previously omitted seeder writer/caller to review (**64 current source hashes; originally 62**) and records parent old/new hashes. No DB01–DB12 requirement or existing risk was accepted/closed. Earlier captures remain unchanged. Generated acceptance-map/report churn is restored, not promoted to historical evidence. Host dates report 5 December 2026; narrative uses session date 29 November 2026, preserving raw host timestamps without treating them as independent calendar proof.

Final artifact checks passed: exact nine-file patch, 140 diagnostic input hashes, eight outcome hashes, 64 inventory hashes, 37 unchanged protected hashes, all 12 embedded diagnostic logs, RED/focused log hashes, explicit added-source parent old/new hashes, risk anchors, all 12 still-unaccepted DB gates and 108 local links. `git diff --check` exited0; Node24 `node scripts/check-wording.cjs` exited0 (103 sources). Hash maps support independent reproduction checks, not authentication/certification.

## Manual actions, remaining gates and rollback

No live/customer data, configured credentials, Notion content, external banks/accounts, portal submission, claimant message, adverse payment/recovery action, migration, deployment, human/manual/browser acceptance or insurer/Finance/counsel signoff was used/performed. **P5-G01 remains PARTIAL.** Broader workspace access and the last follow-up's decline/reduction reversal holds are not solved by seeding. All 34 features/full product (not MVP), all claims stages/prevention/recovery, manager/investigator reporting and case-specific court-ready submission remain required; no admissibility guarantee or automatic processing authority. Architecture/data-design review, transactional DB/restart/restore/concurrency, 14 P0 / 7 P1 threats, privacy/legal/Finance/rights/native/report/court/insurer/release holds remain. Seventeen earlier advisory package records are not a fresh audit. Six-month retrospective/live processing is not authorised.

Rollback requires a stopped, reviewed build and retained backup/reconciliation of already loaded samples and receipts. **Do not roll back to the destructive old seeder while requests can reach it.** Prefer a forward fix retaining all edits/IDs/links; do not restore stale snapshots, strip seed/scoped-replay metadata, delete colliding examples, reuse unknown ownership or relabel sample paid figures as verified cash. An older writer may omit new fields or reintroduce destructive behaviour. No actual customer/runtime data changed in this work; no database rollback applies.
