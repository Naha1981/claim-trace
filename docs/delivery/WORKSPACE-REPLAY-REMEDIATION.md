# Existing workspace API — scoped replay and retained local history

Prepared **2026-11-29 UTC** on fixed branch `arena/d4ca1e25-claim-trace`, parent `84de556016d14a0360bede3f02689b0fe0bc0d9b`. **Bounded synthetic regression outcome PASS; full-product shipment BLOCKED.** This is existing-route maintenance, not approval or implementation of the proposed architecture/schema, Prompt 10 PostgreSQL work, or completed insurer isolation.

## Defect and bounded change

The original workspace middleware cached every JSON response by method/path/key alone, before route authorisation. Another tenant, actor or role could receive that response; changed payloads could silently replay a different action. Cached bodies could also change when later routes mutated their underlying objects. Persisted legacy entries have neither trusted subject scope nor request digest, so their owner/payload cannot safely be reconstructed.

`server/workspaceApi.ts` now:

- Separates successful replay by **account/sample realm, tenant, user, role, method, path and idempotency key**, deriving signed scope from the existing authentication middleware. Keys and scope fields are bounded to 1,024 characters. Query parameters currently affect only the workspace list GET, not these mutation handlers.
- Requires the same SHA-256 of the parsed JSON body for a retry in that scope; conflicting bodies return **409 `IDEMPOTENCY_CONFLICT`**. JSON property order is significant: equivalent reordered objects can conservatively conflict. The digest is not a semantic business-action identity or authentication proof.
- Saves an immutable JSON copy of each successful 2xx response. A retry returns the original status/body, not current claim state; use GET for current state. Failed validation/denial is not cached, so a corrected request may retry under that key.
- Retains the original overall snapshot `version:1` and legacy `idem` array, adding `scoped_idem_version:1` and `scoped_idem` records with payload/response hashes. Existing claim, audit and other collections are not migrated or deliberately discarded.
- Holds any method/path/key collision with **legacy unscoped history** at **409 `LEGACY_REPLAY_REVIEW_REQUIRED`**, regardless of the current caller. It neither supplies that old body nor runs the action again. Operators must review the original records before deciding what to do; do not invent a new key merely to bypass a hold.
- Retains all receipts without TTL/eviction. At 10,000 combined legacy/scoped entries, new actions return **503 `REPLAY_CAPACITY_REVIEW_REQUIRED`** before handler execution; valid existing scoped replay still works. This is a global, conservative availability limit, not an approved operational retention/quota strategy.
- Validates present scoped metadata version, canonical scope encoding/shape, duplicate keys, success status, digest shape and response-body digest before replacing live collections. Invalid replay metadata throws without rewriting that file or clearing live state. A failed initialisation does not redirect the active persistence target to the rejected file. Legacy snapshots without either additive field remain readable without automatic on-read rewriting.

Hashes detect the tested accidental inconsistencies only. Anyone able to rewrite the file can also recompute hashes, change scope/body or remove both new fields. This is **not authenticated/tamper-proof storage**, original provenance or complete snapshot validation.

## Compatibility and remaining risks

These are deliberate fail-closed changes: no unscoped legacy success/error is replayed, payload reuse conflicts, bounded keys are required, and capacity exhaustion blocks fresh actions. Old bytes are retained as legacy receipt content on subsequent normal snapshots; reading a valid file alone does not rewrite it. **Do not run an older binary against a file containing the new scoped receipts:** an older writer would omit them and could repeat work.

The existing response `finish` hook and temp-file/rename mechanism remain. Acknowledgment can precede durable storage; disk failure/crash can leave an action without a durable receipt, and separate processes can overwrite one another. Current mutation handlers are synchronous within one Node process; the concurrent-request regression does not prove safety for future awaited handlers, multiple workers, or independent OS/database processes. No fsync, transaction, lock, authenticated receipt log, database or migration was added. The pre-existing malformed-whole-JSON/version quarantine path remains; other malformed collections/records are not comprehensively validated. No crash-atomic guarantee is claimed.

**Realm separation here protects the replay cache only.** It does not fix all underlying workspace object access, unsigned walkthrough labels, body-supplied actor identities, purpose/portfolio rules, revocation semantics or actual insurer plane isolation. Legacy collision/capacity holds can affect other tenants' availability. These are unresolved review items, not closed threats. Existing auth/RBAC/release-policy files are unchanged. This work neither verifies money nor closes **P5-G01 (PARTIAL)**.

No live claimant/insurer data, configured credentials, external banks, customer stores, Notion content or production services were accessed. No dependency, migration, model, native installation, portal action, message, payment or deployment was added/executed. UMA/Liberty independent planes and all 34 features, manager/investigator reports and case-specific court-ready submission remain required; no MVP or admissibility guarantee.

## Reproduction and exact outcomes

Use supported **Node24.13.0**, existing diagnostic dependencies. Tests use signed synthetic identities, local ephemeral HTTP ports and disposable JSON files, not live data. Final focused/full captures use the unchanged `baselineEnvironment` allowlist, synthetic/rules-only configuration, fresh scratch data, scheduler disabled and unavailable held model/native paths. This is not OS-level network containment.

1. Initial RED command: `npm exec --yes --package=node-linux-x64@24.13.0 -- npx tsx --test server/workspaceReplaySafety.test.ts` — **exit1; 11 tests, 1 pass / 10 fail / 0 skip/TODO**. The same initial targeted suite after the patch passed 11/11. Two additional tests cover rejected initialisation target and same-process simultaneous retry/reload. Existing assertions were not demoted or removed.
2. Final focused wrapper below — **exit0; 54 pass / 0 fail/skip/TODO**, including 13 new tests. Cases cover signed tenant/header forgery, actor/role/body conflicts, sample/account cache separation, reload and immutable response, retained legacy collision, invalid versions/digests/scopes/duplicates/status, capacity, corrected validation and initialisation/concurrent retry.

```sh
npm exec --yes --package=node-linux-x64@24.13.0 -- node --input-type=module - <<'JS'
import fs from 'node:fs';
import {spawnSync} from 'node:child_process';
import {baselineEnvironment} from './scripts/run-test-baseline.mjs';
const scratch=fs.mkdtempSync('.cache/workspace-replay-focused-');
const r=spawnSync(process.execPath,['node_modules/tsx/dist/cli.mjs','--test','--test-reporter=tap','server/workspaceReplaySafety.test.ts','server/workspaceApi.test.ts','server/workspacePersistence.test.ts','server/productStateContract.test.ts','server/signedInScope.test.ts','server/threatModel.test.ts','tests/ci-gates/persistence-readiness.spec.ts'],{env:baselineEnvironment(scratch),encoding:'utf8'});
process.stdout.write(r.stdout??'');process.stderr.write(r.stderr??'');process.exitCode=r.status??1;
JS
```

3. `npm exec --yes --package=node-linux-x64@24.13.0 -- node scripts/run-test-baseline.mjs` — final **exit2/BLOCKED**, `.cache/test-baseline-jop6gc`. Earlier `.cache/test-baseline-LyTbX4` had the same totals but preceded the canonical-key metadata guard; it is superseded, not the final-source proof.

| Check | Final result |
|---|---|
| Unit | **716 tests: 715 pass, 1 existing media-model skip, 0 fail/cancelled/TODO** |
| Component helpers | **6 pass**, not browser rendering acceptance |
| Synthetic acceptance runner | **38 pass**, six runner invariants; labels are synthetic probe results, not full security/Finance acceptance |
| TypeScript / ESLint / Vite build | Exit0 each; ESLint warnings and build warnings retained in evidence |
| Licence / provenance completeness / wording / lock source | Exit0 each; completeness is not rights clearance |
| Strict provenance | **Exit2/BLOCKED**, 28 outstanding reviews |
| Browser | **119 collected, zero executed**; collection is not a runtime pass |
| Maps | Still deferred to final hardening, not passed or dropped |

[Durable capture](workspace-replay-evidence.json) embeds raw final diagnostic logs/summary, RED and focused output, file hashes, reviewed inventory and protected source hashes. The host clock reports 5 December 2026 in raw captures; this report uses the session date 29 November 2026. Host timestamps remain verbatim and are not independent calendar evidence. Earlier evidence is not rewritten. Source hashes are reproducibility checks, not certification or immutable custody.

The current [persistence inventory](persistence-readiness.json) explicitly appends the old/new workspace source hash and adjusts the existing `finish` risk anchor. It does not resolve that risk, change the 12 unaccepted PostgreSQL requirements, approve ADRs or replace older historical captures. Generated acceptance report churn was restored; it is not silently promoted into historic evidence. Final artifact validation passed: exact eight-file patch, 138 diagnostic input hashes, seven outcome hashes, 62 inventory hashes, 26 unchanged protected hashes, all 12 embedded diagnostic logs, RED/focused log hashes, risk anchors, all 12 still-unaccepted DB gates and 98 local links. `git diff --check` exited0; Node24 `node scripts/check-wording.cjs` exited0 (103 sources).

## Manual actions, next gates and rollback

No human/insurer/Finance/counsel signoff or browser/manual acceptance was performed. Remaining holds include actual architecture/data-design review; canonical transactional persistence/concurrency/restart/restore; broader object/actor/portfolio security; rights/native/dependency review (17 prior advisory package records, not a fresh audit); existing media skip; 14 P0/7 P1 threat records; Finance/legal/privacy/report/court/operations and independent insurer acceptance. No release or real six-month historical/live processing is authorised.

Rollback is a **reviewed code/docs revert with the application stopped and a retained backup**, not deletion of receipt history or use of an older writer on a new file. Inspect whether the build ever wrote additive scoped receipts before reverting; reconcile original actions/audit/receipts and use a separately reviewed compatible reader/forward fix. Do not strip fields, regenerate IDs, clear caches, infer legacy ownership or automatically replay actions to make tests green. No real runtime data was changed in this work and no database rollback is applicable.
