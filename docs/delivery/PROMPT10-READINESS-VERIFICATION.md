# Prompt 10 — Pre-implementation persistence inventory verification

**Inventory/test follow-up complete; Prompt 10 production persistence implementation NOT STARTED, design approval and shipment BLOCKED.** Prepared 2026-11-29 UTC; parent `18f0e0632a0b85ebc8115b771e5a3ce9d3d776f4`, fixed branch `arena/d4ca1e25-claim-trace`. No new migration, repository, dependency or runtime change.

## Bounded outcome

- [Read/write/lifecycle inventory](PERSISTENCE_READINESS.md) and [structured record](persistence-readiness.json): 24 surfaces, all 20 earlier legacy boundaries, 29 browser-storage source-signal files, 62 reviewed-source hashes, 11 unresolved source observations with anchors, 12 unaccepted PostgreSQL implementation gates. No actual credentials/environment values/data directories/browser storage/external queues/databases inspected. This is a static review, not a complete dynamic deployed-store discovery.
- `tests/ci-gates/persistence-readiness.spec.ts`: six inventory/source-drift/gate checks in the existing default unit glob; these do not enforce production database behavior. Pinning current unsafe source observations is not endorsing them: a future fix requires re-review/update of the inventory, not restoration of unsafe code.
- [Evidence](prompt10-readiness-evidence.json): unchanged safe-runner diagnostic capture, final focused TAP, first authoring failure, acceptance summary and evidence/source/protected hashes. P3–P9 historical evidence preserved.
- Delivery README/run-position updated to **Prompt 10 readiness only / implementation blocked**. No Prompt 10 completion or later-prompt progress claimed.

## Commands and results

Supported Node **24.13.0** via `npm exec --yes --package=node-linux-x64@24.13.0 -- …`; existing diagnostic dependencies, not a clean/native install.

1. `npm exec --yes --package=node-linux-x64@24.13.0 -- npx tsx --test tests/ci-gates/persistence-readiness.spec.ts` — first authoring **exit 1**, **5 pass / 1 fail**. The structured DB10 required-evidence prose omitted explicit court-report wording (the title included it). Expanded required evidence to include manager/investigator/court, case/forum release and actual signatures; no application vulnerability fixed by this wording change.
2. Final safe focused wrapper below — **exit 0**, **27 pass / 0 fail/skip/TODO**: six new inventory checks, twelve P9 design fixtures, three existing workspace JSON snapshot-reload checks, two existing fake-queryable file-mirror checks and four existing synthetic historical SQLite upload/worker/export checks. Raw final TAP persisted in evidence.
3. `npm exec --yes --package=node-linux-x64@24.13.0 -- node scripts/run-test-baseline.mjs` — **exit 2 / BLOCKED**, transient `.cache/test-baseline-gjUOji`. Twelve checks, details below. Unchanged Prompt 4 runner's embedded original metadata/report schema kept unaltered in the Prompt 10 readiness wrapper.
4. `git restore -- docs/acceptance/TEST_MAP.md docs/acceptance/report` — **exit 0**, restored only generated software-acceptance churn after capturing fresh acceptance summary. Build/cache outputs remain ignored.

```sh
npm exec --yes --package=node-linux-x64@24.13.0 -- node --input-type=module - <<'JS'
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { baselineEnvironment } from './scripts/run-test-baseline.mjs';
const scratch = fs.mkdtempSync('.cache/prompt10-readiness-');
const args = ['node_modules/tsx/dist/cli.mjs', '--test', '--test-reporter=tap',
  'tests/ci-gates/persistence-readiness.spec.ts',
  'tests/ci-gates/canonical-schema.spec.ts',
  'server/workspacePersistence.test.ts', 'server/durableMirror.test.ts',
  'server/historicalAuditJobs.test.ts'];
const r = spawnSync(process.execPath, args, {
  env: baselineEnvironment(scratch), encoding: 'utf8',
});
process.stdout.write(r.stdout ?? ''); process.stderr.write(r.stderr ?? '');
process.exitCode = r.status ?? 1;
JS
```

The allowlisted synthetic/rules-only/stub environment removes inherited provider configuration, uses scratch data, disables scheduler and points native decoding/model paths at absent fixtures. Existing tests start ephemeral loopback HTTP test servers and local SQLite/workers; no browser or remote service used. Loopback here is test harness traffic, not browser-facing preview code. No long-lived server started.

| Final diagnostic | Exit | Result / exact boundary |
|---|---:|---|
| Typecheck | 0 | PASS |
| ESLint | 0 | 0 errors / 37 existing warnings |
| Licence scanner | 0 | 724 packages pattern-clean, not rights/legal clearance |
| Provenance | 0 | Completeness PASS; 28 open reviews |
| Strict provenance | 2 | BLOCKED |
| Scoped wording | 0 | 103 files, not full-product/legal/court wording acceptance |
| Default unit | 0 | **676 = 673 pass / 1 skip / 2 TODO / 0 ordinary failures**, 125 files; PARTIAL |
| Component helpers | 0 | 6 pass / 2 files, not rendered browser tests |
| Software acceptance | 0 | 38 pass / 6 invariants, not original human/insurer/Finance/legal/court signoff |
| Build | 0 | PASS, existing Vite chunk/mixed-import/config-loader warnings |
| Static lock | 0 | 44 unique IDs; not runtime gate acceptance |
| Playwright collection | 0 | 119 collected / **0 executed** |

One new CI spec increases discovered root files to **143**. No skip/TODO/policy weakened. Two financial duplicate-posting TODOs remain actually failing; current ledger behavior not changed. One media runtime skip remains. Prior 17 advisory records, 28 rights reviews, 14 P0/7 P1 threats, privacy purpose/subject-scope gaps, unapproved ADRs/schema, native/held-component/report/court/restore/insurer acceptance still block production. Maps remain final hardening, not passed/dropped.

## What these checks do not prove

JSON tests clear/reload module memory against a file; they are not crash injection, fsync/acknowledgment, independent process concurrency or canonical PostgreSQL tests. Mirror tests use an in-memory fake `Queryable`; they do not verify TLS, PostgreSQL transactions, consistent WAL copying, real restore hash verification or encrypted backup. Historical tests exercise synthetic local SQLite and worker outputs, not production leases/RLS/insurer import or court authenticity. P9 fixtures/inventory schema checks are necessary review contracts only.

No PostgreSQL server/SQL parser/DDL/roles/RLS/constraints/trigger/transaction/connection-failure/concurrency/restart/migration/rollback/restore integration test executed. No database reset command exists or was run. No native install, fresh audit, held model, browser/map, portal, real webhook, claimant contact, recovery/payment action, production deploy/DNS/secret use, Notion read/edit or merge. Existing runtime SQL/schema/sample data and `server/releasePolicy.ts` unchanged.

## Final evidence and patch validation

`python3 /tmp/ct-p10-readiness-validate.py` — **exit 0**: exact inventory/focused/unit totals; **135 diagnostic + 6 outcome + 62 unchanged reviewed-source hashes**; embedded TAP/first-authoring/diagnostic log hashes; **84 local links**, 143 discovered root files; all twenty earlier boundaries mapped; runtime/existing schemas/migrations/programme/release policy/package manifest/root lock and acceptance snapshots unchanged; exact seven-file inventory/test/log patch. `git diff --check` **exit 0**. This temporary evidence validator is not a shipped runtime, SQL parser or database test.

## Manual gate / rollback

Resolve actual architecture/data-design review (ADRs003/004/005 and Prompt9), exact mappings and financial/identity/privacy/retention/court decisions before production implementation. All DB01–DB12 requirements remain unaccepted/approver null. No real data permitted without separate exact insurer/environment/purpose and processing authority. Actual review may request changes; no automatic approval from chat encouragement or test output.

Rollback is an owner-reviewed revert of this additive inventory/test/log change on the fixed branch. No production schema/data/config/external effect changed. Later migration needs its own verified consistent backup, forward recovery/rollback, and money/approval/idempotency/outbox reconciliation. Keep inherited functions/licences/history/sample files; no destructive reset or silent MVP cut.
