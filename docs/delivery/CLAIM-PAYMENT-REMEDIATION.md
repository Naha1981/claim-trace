# Existing claims — integer amounts and retained payment instructions

Prepared **2026-11-29 UTC**, fixed branch `arena/d4ca1e25-claim-trace`, parent `9637fb37c8cbdbc2e1a85fc2ecccece1b0857664`. **Bounded synthetic regression outcome PASS; full-product shipment BLOCKED.** Existing-route maintenance, not actual bank processing, complete Finance authority or canonical architecture/schema implementation.

## Reproduced defects and implemented scope

The workspace accepted fractional/unsafe claim amounts, coerced approval amounts from strings and allowed approval above the claimed amount. Payment instructions accepted zero, negative and fractional amounts. A fresh HTTP key overwrote an earlier instruction with a new ID, beneficiary/amount/actor/time and another audit event. Claim decisions and pending adverse reductions could then change the approval underneath the recorded instruction. Legacy amounts and the instruction's supplied bank token were not consistently checked/bound.

`server/workspaceApi.ts` now:

| Boundary | Bounded rule |
|---|---|
| Claim creation | `amount_claimed_cents` must be a **positive safe integer** in minor units; invalid input400 before claim creation. No currency conversion or verified source amount is implied. |
| Direct approval/reduction proposal | Explicit amount must be a **nonnegative safe integer**, without string/null coercion. Omitted amount defaults to claimed amount for ordinary approval only. Claimed principal must be valid and paid amount 0; requested approval cannot exceed claimed amount (422). Zero approval/reduction is representable, not authority to pay. |
| Instruction input | Positive safe integer amount; bounded nonblank beneficiary and method; supplied bank token must also be a bounded nonblank string. References are at most 256 characters with no control characters. Default method is `eft` only when omitted, not when null/empty. Fields are compared exactly (no case/whitespace/alias normalisation). |
| Existing money state | Claim must currently be `approved`; approved amount must be a nonnegative safe integer within positive claimed amount; paid amount must be0. Inconsistent/already-paid state returns **409 `MONEY_STATE_REVIEW_REQUIRED`**. Requested amount above approval422. This is recorded-state validation, not independently verified principal or bank evidence. |
| First instruction | Records one `instructed_not_dispatched` instruction,201. Beneficiary, amount, method, optional opaque bank token and session-derived actor are bound. It does not increase `amount_paid_cents`, dispatch, contact a beneficiary or recognise recovered cash. |
| Fresh-key exact retry | Existing version1 instruction can return200 only for matching account/sample realm + tenant, actor/intent, recorded approval amount/principal/time context, supported status and original response digest. Original ID/actor/time are preserved and no second audit event is appended, including after same-process JSON reload. Omitted/default `eft` are the same intent. |
| Conflict/legacy | Changed intent/actor/approval context, corrupted receipt, unknown legacy instruction or mismatched realm returns **409 `PAYMENT_INSTRUCTION_REVIEW_REQUIRED`**, without replacing the record or disclosing its payment ID. No legacy ownership/backfill, TTL/eviction or inferred payment identity. Invalid input/state can return400/422 before conflict checking. |
| Decision/instruction consistency | Once any instruction exists, a fresh-key direct claim decision is held409. Applying a pending adverse decline/reduction is also held if an instruction exists or principal/paid state needs review. Rejections and already-completed exact adverse-review retries do not reapply a decision. No automatic instruction cancellation, state rewind or monetary adjustment is invented. |

New instruction metadata (`version`, realm/tenant scope, intent/approval/response SHA-256) stays inside the existing `payment_instruction` object in local JSON. The instruction endpoint returns only its public record fields, not internal hashes/scope/version. The bank token is now retained in that public record when supplied; it is an opaque caller reference, **not a verified bank account, encrypted secret or permission to store raw bank credentials**. Other unexpected request fields still do not become supported financial intent fields. Body `approved_by` remains ignored in favour of the existing session-derived actor.

No new table, snapshot version, migration, dependency or DB repository was introduced. The current [persistence inventory](persistence-readiness.json) explicitly appends the workspace parent old/new source hash and updates the existing finish-hook line anchor. Earlier evidence is not rewritten; none of DB01–DB12 is accepted.

## Compatibility and limits — do not treat this as Finance completion

- Exact old HTTP-key replay still returns its historical successful snapshot through the earlier middleware; it does **not** repeat the action. Fresh-key checks above inspect current state. Use GET for current claim state; the existing claim response does not expose the full instruction collection as a new workflow.
- **One record per claim** is a conservative current contract, not a completed instalment/split/allocation/reversal/cancellation/reissue workflow. A second instruction, even for an amount that might fit remaining approval, is held for reconciliation. Full required payment lifecycle remains unfinished, not silently descoped.
- Old instructions without known versioned context are retained/held, not automatically promoted. New records are additive within existing JSON; merely reading old state does not migrate it. A compatible writer/retained backup is necessary before any reviewed rollout or rollback.
- SHA-256 detects tested accidental inconsistency, not an attacker who can rewrite/recompute all record metadata. Stored claim amounts, beneficiary/token labels and approval time are supplied/local state, not authentic bank originals, signed mandates, actual economic identity or WORM custody. Copying aliases across claims remains unresolved; no automatic execution exists to justify treating this as paid cash.
- **Actual Finance two-person/delegated authority is NOT complete.** This patch does not prove a different real human approved the claim, verify beneficiary/account ownership, implement original approval attestations, impose complete purpose/portfolio/role mandates or supply insurer signoff. RBAC/auth files are unchanged. `P5-G01` stays **PARTIAL**, not closed.
- Existing-instruction realm checks prevent the tested unsigned matching-label retry from replaying/overwriting a signed receipt. **First-instruction authority and broader claim/sample-account object access remain OPEN.** Legacy list/read/other mutation paths still use shared maps/unsigned labels; this is not whole-object or independent-plane isolation. No threat record is closed.
- The ordinary workspace response-finish snapshot hook remains. Acknowledgment can precede durable write; JSON rename is not fsync, crash atomicity, independent-worker locking or multi-process transaction. Tests exercise synchronous mutation guards in one Node process and same-process reset/rehydrate, not separate-process concurrency, restart recovery or a database. All-state loss/deletion is not recoverable from hashes.
- Direct decisions before an instruction, competing distinct adverse actions, complete claims-state transitions, evidence authenticity/case links, claimant/portfolio/purpose access and the earlier decline/reduction appeal-restoration holds remain unfinished. All required functionality must work before shipment.

## Exact tests and evidence

Supported **Node24.13.0**, existing diagnostic dependencies. All RED/focused/full children use unchanged `baselineEnvironment`: allowlisted synthetic/rules-only/stub configuration, scratch data, scheduler off and unavailable held model/native paths. Fictional signed users, ephemeral loopback HTTP and disposable JSON only. No bank, real insurer/claimant data, configured secret inspection or Notion access. Not an OS-level network sandbox.

Initial RED used the wrapper below with only `server/claimPaymentSafety.test.ts` and scratch prefix `.cache/claim-payment-red-`: **exit1; 14 tests / 0 pass / 14 fail / 0 skip/TODO**. First implementation passed 14/14. Added MAX_SAFE_INTEGER, zero approval, damaged/stale persisted receipt, unsigned matching labels and already-paid adverse-reduction checks: **19 new tests**. No existing assertion was removed or demoted.

Final focused command:

```sh
npm exec --yes --package=node-linux-x64@24.13.0 -- node --input-type=module - <<'JS'
import fs from 'node:fs';
import {spawnSync} from 'node:child_process';
import {baselineEnvironment} from './scripts/run-test-baseline.mjs';
const r=spawnSync(process.execPath,['node_modules/tsx/dist/cli.mjs','--test','--test-reporter=tap','server/claimPaymentSafety.test.ts','server/workedExampleSafety.test.ts','server/workspaceReviewSafety.test.ts','server/workspaceReplaySafety.test.ts','server/workspaceApi.test.ts','server/workspacePersistence.test.ts','server/productStateContract.test.ts','server/signedInScope.test.ts','server/v1bEndpoints.test.ts','server/threatModel.test.ts','tests/ci-gates/persistence-readiness.spec.ts'],{env:baselineEnvironment(fs.mkdtempSync('.cache/claim-payment-focused-')),encoding:'utf8'});
process.stdout.write(r.stdout??'');process.stderr.write(r.stderr??'');process.exitCode=r.status??1;
JS
```

**Exit0; 113 pass / 0 fail/skip/TODO.** Covers both old compatible paths and the new signed/legacy/amount/instruction/lifecycle conflicts. Concurrent requests prove only the current synchronous single-process behaviour.

`npm exec --yes --package=node-linux-x64@24.13.0 -- node scripts/run-test-baseline.mjs` — final `.cache/test-baseline-aIpiC8`, **exit2/BLOCKED**:

| Check | Final result |
|---|---|
| Unit | **774 total: 773 pass / 1 existing media-model skip / 0 fail/cancelled/TODO** |
| Component helpers | **6 pass**, not rendered-browser acceptance |
| Synthetic acceptance runner | **38 pass**, six runner invariants; labels are bounded probes, not complete security/Finance acceptance |
| TypeScript / ESLint / Vite build | Exit0 each; ESLint0errors/37warnings and build warnings retained |
| Licence / provenance completeness / wording / lock source | Exit0 each; completeness not rights clearance |
| Strict provenance | **Exit2/BLOCKED**, 28 outstanding reviews |
| Browser | **119 collected, zero executed** |
| Maps | Still deferred to final hardening before shipment, not passed or dropped |

[Durable capture](claim-payment-evidence.json) embeds RED/final focused and all final raw diagnostic logs/summary, reviewed source/test/inventory hashes and unchanged protected-source hashes. Generated acceptance-map/report churn is restored rather than promoted to historical evidence. Narrative date is the session's 29 November 2026; host timestamps reporting 5 December 2026 are preserved verbatim, not independent calendar proof. Hash maps are reproducibility checks, not certification or original custody.

Final artifact checks passed: exact eight-file patch, 141 diagnostic input hashes, seven outcome hashes, 64 inventory hashes, 40 unchanged protected hashes, all 12 embedded diagnostic logs, RED/focused log hashes, explicit old/new source review, risk anchors, all 12 still-unaccepted DB gates and 113 local links. `git diff --check` exited0; Node24 `node scripts/check-wording.cjs` exited0 (103 sources). Hash checks do not authenticate financial authority or originals.

## Manual actions, remaining gates and rollback

No human/manual/browser/Finance/counsel/insurer acceptance, real-data import, live payment, portal action, claimant message, bank dispatch, migration, production deployment or merge was performed. Full product/all 34 features (not MVP), all claims stages/prevention/recovery, manager/investigator reports and court-ready case-specific submission remain required; no admissibility guarantee. Architecture/data-design review and all 12 DB requirements, 14 P0 / 7 P1 threats, 28 rights reviews, privacy/legal/Finance/native/restore/report/court/insurer/release holds remain. Seventeen earlier advisory package records are not a fresh audit. Six-month retrospective/live processing is not authorised.

Rollback requires a stopped/reviewed build, retained backup and reconciliation of any recorded instructions, approval context and original IDs/audit. Prefer a compatible history-preserving forward fix. Do not restore stale snapshots, strip receipt metadata, overwrite instructions, change retry keys or regenerate IDs to bypass a hold, or assume an old instruction was dispatched/paid. An old binary reintroduces unsafe amount/overwrite behaviour; older persistence writers may omit new metadata. No actual customer/runtime money or database changed here; no database/payment rollback applies.
