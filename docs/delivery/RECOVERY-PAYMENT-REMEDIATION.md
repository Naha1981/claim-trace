# Bounded recovery API payment and replay safety remediation

**Bounded synthetic regressions PASS; recovery/Finance production acceptance and shipment BLOCKED.** Prepared **2026-11-29 UTC**, parent `8669d63778ffcaaa92fd3f29ce4567647fd5eb45`, fixed branch `arena/d4ca1e25-claim-trace`.

Owner requested continued building. This changes the **existing in-memory recovery API**, not the proposed architecture, canonical data model, production repositories or database migrations. All-feature/no-MVP, separate insurer planes, six-month historical evaluation → six-month live pilot, complete manager/investigator reporting and court submission remain required. Encouragement is not design approval, lawful bank/evidence/Finance authority or a release decision.

## Reproduced source-level failures

Fourteen new synthetic signed-token/local HTTP tests exercise narrow current recovery boundaries. The first eleven tests ran RED before implementation: **0 pass / 11 fail**. Examples included cross-tenant success-response replay from a shared URL/key cache, role/body/actor-insensitive replay, negative/fractional/unsafe principal and receipts, repeated source receipt references, over-allocation, self-reconciliation, ignored matched amounts, overwritten matcher/clearing time and bank-line reuse. This was a **synthetic reproduction**, not evidence that real claimant/bank data existed or was exposed.

Additional tests cover receipt retry after later bank proof, maximum-safe-integer cap arithmetic and unsigned walkthrough headers attempting to select an account case/cache. Last of these identified the need for a private sample/account realm distinction, not only a tenant filter in the replay key.

## Runtime changes

| Boundary | Implemented guard | Important limit |
|---|---|---|
| HTTP replay | Reuse unchanged `safeIdempotency` from `apiSafety.ts`, keyed by private realm/tenant, actor, role, method/path/key and payload digest; changed payload returns 409; key bounded to 1024; cache snapshots successful responses only. | Process-local TTL/size-bound cache, not durable idempotency, DB uniqueness, canonical alias resolution or execution-time grant revalidation. JSON property ordering can conservatively cause payload conflict. Other routers' old replay middleware is not fixed here. |
| Actor | Reuse existing `bindActorIdentity`; signed caller cannot supply another `matched_by`/approval actor. Server assigns receipt `recorded_by` and reconciliation matcher from resolved subject. | This does not establish delegation limits, actual Finance appointment, custody or complete authenticated two-person approval across all routes. Sample headers remain untrusted walkthrough labels. |
| Realm/object access | Internal `scope_key` distinguishes account versus sample **and** tenant; object/list/ref/line/cache matching uses it, so raw matching tenant/demo headers cannot select an account record. Not returned in public case metadata. Raw public tenant IDs remain unchanged. | In-memory scope guard, not independent deployed planes, database RLS, portfolio/subject/purpose policy or isolation proof for other APIs. Unsigned sample walkthrough remains sample behavior, not production identity. |
| Principal and receipt validation | Case principal and receipts require positive safe integer minor units; nonempty bounded string references, no control characters; receipt timestamp requires timezone, valid calendar date/time. Optional original bank statement reference validated. | Existing API has no explicit currency field. This is its current single-currency sample contract, not multi-currency/FX/decimal-rate accounting. No amount/date alone verifies a receipt. |
| Receipt identity | In this process/realm/tenant, exact trimmed source-specific `payment_reference` is reserved once. Identical same-case receipt returns original payment ID (200), even with a fresh HTTP key; differing amount/time/original statement or another case returns generic 409, without other case/payment IDs. | Caller-supplied case-sensitive reference, not a trusted source namespace/alias resolver. Reused refs from different sources can conservatively conflict; aliases/new refs can evade the guard. Do not fabricate suffixes to bypass it. |
| Principal cap | Pending **and** cleared receipts plus recorded write-off cannot exceed recorded paid principal. BigInt sums/checks of individually safe integers prevent summation rounding at MAX_SAFE_INTEGER. Write-off must be nonnegative safe integer and fit remaining principal. | Current paid principal itself is supplied, not independently reconciled incorrect-loss allocation. No full claim/case lifecycle, cost/interest/fee/net, refund/reversal, split allocation, multi-node transaction or database concurrency implementation. |
| Reconciliation | Different authorised subject from recorder, exact positive matched amount, statement and line references required. Body matcher cannot impersonate another signed user. Reused `(statement,line)` cannot clear another receipt within scope. | References are **not verified bank originals**, signatures or approved mandates. Full receipt only; partial/split bank allocation needs separately reviewed implementation. Policy/role matrix remains as before (Finance/head-of-recoveries), not new real-world approval authority. |
| Clearing retry | Same recorded proof returns original checker/time; different proof conflicts; no second clearing audit/event. Original receipt statement identity stays separate from `matched_bank_statement_id`, so later proof does not mutate receipt retry identity. | Existing local `ledger_status: recovered` label is legacy sample-state output, not independently verified real cash, a fee entitlement or a legal finding. Query GET for current state; replaying the original HTTP key returns its original successful response snapshot. |
| Audit/effects | Existing chain/event mechanism retained; selected conflict/self-approval/cap/reused-line rejections logged on authorised current case without foreign details; successful clearing emitted once. All events remain `dispatched:false`. | Local mutable memory/hash chain, not externally immutable retention or complete denial/privileged-access audit. Not every validation/middleware denial produces a case audit event. No external delivery, bank action, claimant contact or automatic pursuit added. |

`server/recoveryApi.test.ts` keeps its existing amount/recognition assertions; its reconciliation fixture now supplies an **independent sample user** and asserts HTTP200 plus server-bound matcher. It no longer demonstrates a forged body label as the only purported checker identity. New test file `server/recoveryPaymentSafety.test.ts` includes signed-token denials and successful independent synthetic flow. Existing `apiSafety.ts`, RBAC matrix, auth/identity/release policy and all other runtime files remain unchanged.

## Compatibility and retained state

- No storage/data migration or live state was read or rewritten. Recovery maps/cache remain process-local; restart still loses them. These improvements cannot justify live insurer processing or Prompt10 completion.
- New case `scope_key` is private transient data, and receipt recorder/matching references are additive in-memory fields. Objects lacking a known scope or recorder cannot silently become trusted; current guards deny access/reconciliation pending source review, not inventing an actor or upgrading a legacy signature.
- Callers must now supply safe minor-unit values, timezone timestamps, independent authorised checker, exact matched amount and explicit bank statement/line proof references. Original statement may be carried by receipt or supplied with matching proof. These are deliberate fail-closed API compatibility changes; no UI caller invoking this recovery-payment endpoint was found in the inspected client sources, but real integration contract review remains required.
- Negative/fractional/unsafe cases/payments, repeated cross-case refs, over-principal receipts/write-offs, missing or split proof, self-reconciliation, signed actor spoofing and conflicting retry payloads are refused. Rejection is not a new adverse claim decision or automatic write-off/payment.
- The source hash for `server/recoveryApi.ts` in current [persistence inventory](persistence-readiness.json) is explicitly re-reviewed with parent old/new hash, appended after the earlier ManagerWorkspace review. Earlier ledger/Prompt5–10 evidence is **not overwritten**. The recovery persistence boundary stays memory-only and every DB01–DB12 gate remains unaccepted.

## Exact test commands and results

Supported **Node24.13.0**, existing diagnostic dependencies, no clean/native installation. Full/focused final children use the unchanged `baselineEnvironment`: allowlisted synthetic/rules-only/stub configuration, scratch data, scheduler off, provider values excluded, absent native/model paths. Synthetic HTTP servers bind ephemeral loopback ports and terminate after tests; not a browser-facing preview or remote bank call.

1. `npm exec --yes --package=node-linux-x64@24.13.0 -- npx tsx --test server/recoveryPaymentSafety.test.ts` — initial **exit1, 11 fail / 0 pass / 0 skip/TODO**. Preserved full RED log/hash in [evidence](recovery-payment-evidence.json).
2. First implementation same targeted command — **exit0, 11 pass**; existing recovery + new tests then **25 pass**. Added later-proof and MAX_SAFE_INTEGER tests, then sample/account realm negative: final **14 new tests**. No assertion demoted to TODO/skip.
3. Final focused wrapper below — **exit0, 40 pass / 0 fail/skip/TODO**: 14 new signed safety tests + 14 existing recovery endpoint tests + 6 existing threat tests + 6 inventory contracts.
4. Full safe baseline was rerun after final realm guard. Intermediate `.cache/test-baseline-Td32WS` caught **TS2339** in two uses because `getCase` still narrowed the resolved subject without `scope_key`; fixed its return annotation to `NonNullable<ReturnType<typeof authorize>>`. No runtime/test weakening. Standalone `npm run lint` under Node24 passed; reran focused/full baseline on final sources rather than promoting that failed capture. Intermediate typecheck log retained in evidence.
5. `npm exec --yes --package=node-linux-x64@24.13.0 -- node scripts/run-test-baseline.mjs` — final **exit2/BLOCKED**, `.cache/test-baseline-6Bcfdc`, final totals below. Original unchanged Prompt4 runner capture embedded unaltered in new evidence; its metadata is not a new release/insurer approval. Earlier partial captures (`IJnkgq`, `Td32WS`) are superseded, not represented as final passes.
6. Restored generated software-acceptance churn only with `git restore -- docs/acceptance/TEST_MAP.md docs/acceptance/report` after capturing fresh acceptance summary. No test results/CI policy removed; caches/build outputs ignored.

```sh
npm exec --yes --package=node-linux-x64@24.13.0 -- node --input-type=module - <<'JS'
import fs from 'node:fs';
import {spawnSync} from 'node:child_process';
import {baselineEnvironment} from './scripts/run-test-baseline.mjs';
const scratch=fs.mkdtempSync('.cache/recovery-safety-focused-');
const r=spawnSync(process.execPath,[
  'node_modules/tsx/dist/cli.mjs','--test','--test-reporter=tap',
  'server/recoveryPaymentSafety.test.ts','server/recoveryApi.test.ts',
  'server/threatModel.test.ts','tests/ci-gates/persistence-readiness.spec.ts',
],{env:baselineEnvironment(scratch),encoding:'utf8'});
process.stdout.write(r.stdout??'');process.stderr.write(r.stderr??'');
process.exitCode=r.status??1;
JS
```

| Final diagnostic | Exit | Result / boundary |
|---|---:|---|
| Typecheck | 0 | PASS |
| ESLint | 0 | 0 errors / 37 existing warnings |
| Licence scanner | 0 | 724 packages pattern-clean, not rights/legal acceptance |
| Provenance completeness | 0 | PASS; 28 open reviews |
| Strict provenance | 2 | BLOCKED |
| Scoped wording | 0 | 103 files, not full-product/legal/court approval |
| Default unit | 0 | **703 = 702 pass / 1 existing media skip / 0 fail/TODO**, 127 files; PARTIAL |
| Component helpers | 0 | 6 pass / 2 files; not browser rendering |
| Software acceptance | 0 | 38 pass / 6 invariants; not insurer/Finance/court/human signoff |
| Build | 0 | PASS with existing Vite warnings |
| Static lock | 0 | 44 unique IDs, not runtime acceptance |
| Default browser collection | 0 | 119 collected / **0 executed** |

One new server test file brings discovered root test files to **145**. The Promise.all receipt tests exercise sequential synchronous handlers within **one process**, not OS/process/DB concurrency or independent insurer infrastructure. Date/reference/money tests use only fabricated values. Raw test clocks remain captured as emitted; narrative date follows trusted session date.

## Final patch and evidence validation

`python3 /tmp/ct-recovery-safety-validate.py` — **exit0**: exact 14-new/40-focused/703-unit totals, 127 default/145 root files, **137 diagnostic + 8 outcome hashes**, 62 current inventory sources (61 unchanged, recovery explicitly re-reviewed with parent old/new hash), **25 protected runtime/schema/programme/release/dependency/historical-evidence hashes unchanged**, **93 local links**, exact nine-file bounded backend/test/doc patch. No DB/schema/dependency/frontend or generated acceptance snapshot changes. Embedded RED/final TAP/superseded-typecheck/diagnostic hashes verified; `git diff --check` **exit0**. Temporary evidence validator, not a PostgreSQL/bank/legal approval or shipped runtime.

## Open gates, manual acceptance and rollback

No PostgreSQL, migration, DB parser/RLS/role/trigger/lock/transaction/restart/backup/restore acceptance; no new dependency, fresh audit/native installation, model/portal/browser/external service/Notion/data import/secret use, production deploy/DNS, actual bank action/payment/demand/claimant contact or merge. Previous 17 advisory records, 28 rights reviews, fourteen P0/seven P1 threat records and privacy/held-native/full-feature/report/court/insurer/release gates remain. Maps still final hardening, not passed or cut.

This narrows portions of P5-G01 and P7 replay/financial/privileged-actor risks; **none is marked fully closed**. The workspace API and other process-local replayers still need scoped review. Actual bank provenance/receipt identity resolution, multiple cases on the same source paid transaction, incorrect-principal allocations, financial two-person mandates, value/route/write-off/close lifecycle, subject/portfolio/purpose access, refunds/reversals, immutable remote audit and all-feature canonical report/court pipeline remain open. Supplied refs and two synthetic identities do not supply actual authority or genuine bank evidence.

Manual follow-up: inspect API consumers for new validation/reconciliation requirements; verify provider-specific reference semantics before accepting real identity; review duplicate/source collisions and pending/write-off reservation policy with Finance. Accept disposable PostgreSQL independence/concurrency/restore and real report/court/source/authority controls **after architecture/data-design review**, never from these memory tests. No real insurer inputs authorised now.

Rollback is an owner-reviewed revert of this bounded commit on the same branch, preserving logs/history and original evidence. No live state/schema/config/external effect changed. Do not restore unsafe replay/cash credit as operational truth; reconcile any future approved downstream exports/recognised totals before rollback. No destructive reset, stale snapshot overwrite or external-effect replay. Production Prompt10 implementation stays NOT STARTED until actual ADR003/004/005 and Prompt9 schema review/remediation.
