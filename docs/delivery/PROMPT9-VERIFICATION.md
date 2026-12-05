# Prompt 9 — Canonical schema design and fixture validation evidence

**Bounded design/tooling/test outcome complete for review. Schema/architecture approval, PostgreSQL implementation/integration, full feature/report/court acceptance and shipment: BLOCKED.** Prepared **2026-11-29 UTC**, parent `f197cf27308d03918f1e470f982e7e2f0580a9a9`, branch `arena/d4ca1e25-claim-trace`. Raw host artifact timestamps labelled 2026-12-05 remain metadata, not the trusted session date.

## Scope and changes

Continued with numbered Prompt 9 after completing the earlier Prompt 8 PR description/comment handoff. Preserved the owner's **every-feature, no-MVP, full-stack day-one, all-feature report and court-submission** requirement and the six-month retrospective → six-month live-pilot stages. Architecture/schema review still precedes implementation; no design acceptance fabricated from encouragement or green tests.

| File | Delivered review artifact |
|---|---|
| [CANONICAL_DATA_MODEL.md](CANONICAL_DATA_MODEL.md) | Source/interface/serialization trace, identity/token/ownership/money/history/evidence/report/court design and migration/acceptance/retention/index limits |
| [canonical/schema.json](canonical/schema.json) | **63 proposed tables / 846 columns / 179 scoped FKs / 38 additional unique keys / 180 index candidates / 34 append-only tables / 14 unapproved retention tags**; eight entity traces and twenty legacy-store dispositions, six unexecuted migration stages |
| [canonical/ERD.md](canonical/ERD.md), [canonical/DATA_DICTIONARY.md](canonical/DATA_DICTIONARY.md) | Deterministically generated ownership/reference diagram and every column/type/nullability/meaning/constraint, table retention and index/unique/check candidates |
| [canonical/schema-proposal.sql](canonical/schema-proposal.sql) | Generated PostgreSQL DDL **outside application migrations**, deliberate `DESIGN_ONLY_NOT_APPROVED` exception and final `ROLLBACK`; insurer RLS/constraints/append-only trigger proposals, no runtime-role/grant acceptance |
| [canonical/synthetic-fixtures.json](canonical/synthetic-fixtures.json) | **144 fictional rows**, two insurer scopes, duplicate source references separated by ownership, source/evidence/partial receipt/bank/cost history, unknown amount and draft report records. Explicitly not actual approvals/signatures/customer data |
| `scripts/canonical-schema.mjs` | Design-only deterministic renderer, structural/reference/fixture/limited cross-row/mutation validator; no DB driver/network/server integration/migration/live-data path |
| `tests/ci-gates/canonical-schema.spec.ts` | Twelve positive/negative design/schema fixture tests; default unit glob includes them automatically |
| [prompt9-evidence.json](prompt9-evidence.json) | Final diagnostic capture, focused TAP/RED evidence, source/input/log/protected hashes, fresh acceptance summary, generation determinism and limitations |
| `README.md`, `AUTONOMOUS_RUN.md` | Current programme position, design gate before Prompt 10 and earlier blockers |

No current runtime TS/TSX source, existing schema/SQL/migration, licence, manifest/lock/workflow, source programme, release policy, actual state/customer data or infrastructure changed. No PostgreSQL server/CLI was available; none started/installed. No new dependency/SQL parser/native/model/browser/portal runtime, provider/secret/account/legal/Notion lookup, real claim import, filing/service/message, bank/payment/recovery, deploy/DNS or merge. New generated documents are required design deliverables, not applied DB artifacts. Existing runtime and sample schemas/data are preserved.

## Design validation and explicit remaining gaps

Checks cover scoped keys/FKs, unique canonical economic identity and receipt, multiple findings sharing one loss, integer money beyond JS safe range and decimal strings, unknown/null versus zero, limited aggregate caps, bank/currency consistency, maker-checker and appeal/graph linkage, immutable IDs/events, time/date formats, exact-artifact signature hash and incomplete/unsigned court release rejection. These are **proposed contract/fixture checks**, not current application enforcement or actual bank/legal approval.

- No PostgreSQL connection, DDL application, independent SQL syntax/PL/pgSQL parser, real RLS/role/pool-context, FK/constraint/trigger/index execution, transaction/restart/rollback/concurrency/restore test was performed. Generated SQL is compared to its renderer, not independently proven executable or safe as a migration. It deliberately refuses execution. SQL/index/ERD counts are design inventory, not acceptance.
- Schema columns/unique keys cannot prove economic identity resolution across arbitrary source aliases, complete financial reversal/state correctness, concurrent sum caps or independent authority. Model `cross_row_requirements` explicitly requires deterministic locks, command-level validation and database transaction tests. **Existing two P5 economic duplicate TODOs still fail**; this design does not patch them.
- Generic target IDs/references need typed same-object/case/purpose/portfolio/version/limit validation; insurer FK equality/RLS alone is not subject authority. Actual actor/IdP/key lifecycle, source mappings, canonical money/rounding, policy/state/reversal rules and all-field minimisation remain unapproved.
- Tokens/hashes remain sensitive, purpose-scoped data; no sensitive primary key or cross-insurer linking/training. Actual token service/KMS/rotation/collision/merge/hold/deletion/privacy decisions not implemented or accepted.
- Retention tags have null periods/triggers/legal sources. Separable encrypted immutable-event payloads and authorised restriction/hold/deletion/restore processes must be designed/accepted, not inferred from a timestamp or append-only trigger.
- Fixtures have synthetic references/hash-shaped fields and draft signature-shaped rows, not actual sealed originals, custodians, witnessed statements, counsel/Finance signoff or forum-specific law. Limited court validator checks necessary failure cases only; it is **not a complete release authoriser, signature verifier, evidence authenticity test or admissibility opinion**. All 34 required feature/report implementations and actual court-readiness process remain unaccepted.

## Exact authoring and focused checks

Supported **Node 24.13.0**, not the default Node 22. Final focused and full runner children use unchanged allowlisted synthetic/rules-only/stub environment, scratch storage, scheduler off and deliberately absent FFmpeg/model; no inherited provider credentials. Existing diagnostic node_modules used, **not clean/native installation**.

1. Initial design generation refused an undefined `RT-METHOD` retention tag. Added the explicit unapproved tag before final document generation; no DB/source data touched. No claim that that authoring attempt passed.
2. `npm exec --yes --package=node-linux-x64@24.13.0 -- npx tsx --test tests/ci-gates/canonical-schema.spec.ts` — authoring **exit 1**, **10 pass / 2 fail**: proposed validator initially missed bank currency and impossible timestamp date. Added currency/appeal-review independence and calendar-date checks; same command **exit 0**, **12 pass**, no failures/skip/TODO.
3. `npm exec --yes --package=node-linux-x64@24.13.0 -- node --check scripts/canonical-schema.mjs` — **exit 0** (JS syntax only, not PostgreSQL SQL syntax).
4. `npm exec --yes --package=node-linux-x64@24.13.0 -- node scripts/canonical-schema.mjs --check` — **exit 0**, generated SQL/dictionary/ERD match model. Explicit `--write-docs` generation repeated with hashes before/after: **exit 0, byte-identical** for all three docs. It writes only those design docs, never database state.
5. Final wrapper below — **exit 0**, **18 pass / 0 fail/skip/TODO**: 12 new design tests plus six earlier architecture/court/full-product contracts. Exact final TAP/hash persisted.

```sh
npm exec --yes --package=node-linux-x64@24.13.0 -- node --input-type=module - <<'JS'
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { baselineEnvironment } from './scripts/run-test-baseline.mjs';
const scratch = fs.mkdtempSync('.cache/prompt9-focused-');
const r = spawnSync(process.execPath, [
  'node_modules/tsx/dist/cli.mjs', '--test', '--test-reporter=tap',
  'tests/ci-gates/canonical-schema.spec.ts', 'tests/ci-gates/architecture.spec.ts',
], { env: baselineEnvironment(scratch), encoding: 'utf8' });
process.stdout.write(r.stdout ?? ''); process.stderr.write(r.stderr ?? '');
process.exitCode = r.status ?? 1;
JS
```

## Fresh safe diagnostic regression

`npm exec --yes --package=node-linux-x64@24.13.0 -- node scripts/run-test-baseline.mjs` — final **exit 2 / BLOCKED**, 12 captured checks, transient raw `.cache/test-baseline-tuqz5r`. An earlier capture `.cache/test-baseline-g4VzN4` had the same totals; after clarifying generated PL/pgSQL block terminators the full capture/focused checks were rerun, and only final evidence is used below. Unchanged runner is Prompt 4 tooling; its original `prompt: 4` report remains unaltered under `diagnostic_capture` in the Prompt 9 wrapper. Previous P3–P8 snapshots are not overwritten/relabelled.

| Check | Exit | Final fresh result / boundary |
|---|---:|---|
| Typecheck | 0 | PASS |
| ESLint | 0 | 0 errors / 37 existing warnings |
| Licence-pattern scanner | 0 | 724 packages clean under existing rule, not rights/legal clearance |
| Provenance completeness | 0 | PASS / 28 open reviews |
| Strict provenance | 2 | **BLOCKED** |
| Scoped wording scan | 0 | 103 files clean, not legal/SQL/court/whole-product wording approval |
| Default unit expanded invocation | 0 | **670 = 667 pass / 1 skip / 2 TODO / 0 ordinary failures**, 124 files; PARTIAL |
| Component helpers | 0 | 6 pass / 2 files, not browser rendering |
| Software acceptance | 0 | 38 pass / 6 invariants; overlaps unit, not insurer/court/legal or original 50-item human signoff |
| Build | 0 | PASS with existing Vite chunk/mixed-import/config-loader warnings |
| Static lock presence | 0 | 44 unique IDs, not all runtime gates |
| Default Playwright collection | 0 | 119 collected / **0 executed**; no device/flakiness/render or live-map proof |

Two actually failing financial TODOs and one existing media-model/runtime skip remain; no gate/skip/CI policy weakened. No fresh audit/native/browser/enterprise/penetration/ASR/held component execution; **17 prior advisory records**, 28 rights reviews and P7's **14 P0 / 7 P1** risks remain unresolved. Maps remain final hardening before shipment, not omitted. Fresh acceptance summary captured; only generated `docs/acceptance/TEST_MAP.md` and report churn restored. Cache/build outputs stay ignored.

One new unit test file brings discovered root files to **142**. It is a schema/design association across the listed domains, not full runtime database/all-feature/report/court coverage. Old P4 feature map stays historical.

### Final evidence/patch validation

`python3 /tmp/ct-p9-validate.py` — **exit 0**: checked all model/fixture/key/index/retention counts, exact focused/unit totals, **84 local document links**, 142 root files and **134 diagnostic + 11 outcome + 44 unchanged reviewed-source hashes**. Verified generated-document determinism, embedded TAP/RED/log hashes, preserved protected existing schemas/programme/release policy/root lock against the parent commit, exact twelve-file design/tool/test patch and restored acceptance churn. `git diff --check` **exit 0**. Temporary local evidence validator, not an additional shipped runtime or PostgreSQL test.

## Review gate, rollback and next work

Actual architecture/data/claims/Finance/legal/Information Officer/security/operations reviewers must accept exact schema, independent planes/roles, source/ID/token mapping, money/state/alias/reversal/concurrent allocation and report/court/retention/restore requirements before production repository/migration implementation. All six P9 migration stages remain unexecuted, approver null. No silent source/fixture/schema deletion or insurer data import permitted.

Rollback: reviewed revert of this additive proposal/document-tool/tests/log commit on the fixed branch; no live schema/data/config/state or external effects need reversal. Do not delete inherited schemas/sample records, reset history or weaken release controls. Later actual migration needs its own reviewed versioned forward recovery or rollback, verified backups and in-flight money/decision/approval/outbox reconciliation; this design is not that implementation.

**Prompt 10 is next but requires the approved architecture/data design.** Do not infer approval or mark PostgreSQL authoritative from these proposal tests. Record the actual review/remediation decision before implementing the production data-access layer/migrations. Work remains separately committed in owner-review PR #7, not merged; no unattended execution, ship-ready, fraud detection/cash/fee/payment or court-admissibility promise.
