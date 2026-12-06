# Prompt 10 — Persistence readiness (inventory only)

**BLOCKED_AWAITING_DESIGN_REVIEW. Prompt 10 implementation is NOT complete or started.** Prepared 2026-11-29 UTC against `18f0e0632a0b85ebc8115b771e5a3ce9d3d776f4`, fixed branch `arena/d4ca1e25-claim-trace`.

The owner asked to continue. This bounded follow-up traces current read/write/lifecycle paths and validates the inventory plus existing synthetic persistence tests. It does **not** treat “Continue” as architecture/data-design approval. [Prompt 8 architecture](TARGET_ARCHITECTURE.md)/ADRs and [Prompt 9 schema](CANONICAL_DATA_MODEL.md) remain proposed. No production repository, migration, database connection, synthetic-reset command or real-data import was implemented/executed. Full-product/every-feature, manager/investigator/court-report and six-month retrospective → six-month live-pilot requirements survive unchanged. No MVP or silent exclusion.

**Subsequent bounded change:** [ledger replay remediation](LEDGER-REPLAY-REMEDIATION.md) makes the two earlier failing examples normal passing regressions and adds explicit receipt-reference/held-record UI. It does not close canonical P5-G01 or change this PostgreSQL implementation gate. The structured inventory records the changed ManagerWorkspace source hash with old/new provenance; its original readiness verification/evidence remains a historical snapshot.

**Later recovery follow-up:** [recovery-payment remediation](RECOVERY-PAYMENT-REMEDIATION.md) narrows replay/receipt/reconciliation defects in the existing memory-only API, with an appended old/new recovery source hash review. It does not make the store durable, verify bank funds or accept any DB01–DB12 gate. Older counts/observations below remain the original readiness review.

**Later workspace follow-up:** [scoped replay/local-history remediation](WORKSPACE-REPLAY-REMEDIATION.md) appends an explicit workspace old/new source review and updates its existing finish-hook risk line. Successful scoped immutable receipts have additive JSON metadata; legacy collisions and capacity fail closed. No crash/multi-writer guarantee, complete workspace object isolation, migration or PostgreSQL acceptance is implied. Earlier observations/counts below stay historical; all DB01–DB12 requirements remain unaccepted.

**Later review-integrity follow-up:** [adverse-action/appeal remediation](WORKSPACE-REVIEW-REMEDIATION.md) appends another workspace old/new source hash review for existing linked-record and finality guards. No persisted shape/schema change, crash-safety guarantee or PostgreSQL acceptance; all earlier DB gates remain unaccepted. Broader shared-store sample/account isolation is still open.

**Later sample-writer follow-up:** [worked-example seed remediation](WORKED-EXAMPLE-SEED-REMEDIATION.md) removes destructive shared-map reseeding. Existing JSON claim objects carry additive seed metadata/receipt; configured snapshot write is attempted before seed success. No crash/multi-process or full object-realm guarantee. The current structured review adds the previously omitted seeder writer and landing caller (64 source hashes, versus the original62 below) with parent old/new hashes. No schema migration/DB requirement accepted; earlier captures and unresolved finish-hook risk remain historical/open.

**Later claim payment-record follow-up:** [amount/instruction remediation](CLAIM-PAYMENT-REMEDIATION.md) appends another workspace old/new source hash review and adjusts its existing finish-hook anchor. Versioned instruction context/receipt metadata is additive inside existing JSON claim objects; no new schema/table/migration, fsync/transaction or production DB acceptance. Existing legacy records are retained/held; first-instruction/object scope and Finance authority remain open.

**Later evidence-reference follow-up:** [evidence remediation](WORKSPACE-EVIDENCE-REMEDIATION.md) appends parent old/new workspace hashes and relocates the existing finish-hook risk anchor. Appeal decisions retain additive evidence IDs in the current JSON shape; no schema migration, original verification, crash-safety or DB acceptance. All DB01–DB12 requirements remain unaccepted.

**Later document-binding follow-up:** [evidence/document metadata binding](WORKSPACE-DOCUMENT-BINDING.md) appends another parent old/new workspace hash review and relocates the existing finish-hook anchor. Existing optional document IDs must resolve uniquely on the evidence claim with matching claimed digest; audit retains the ID. No new schema/table/migration, original-content verification or DB acceptance; DB01–DB12 remain NOT_ACCEPTED.

**Later document-registration follow-up:** [registration safety](WORKSPACE-DOCUMENT-REGISTRATION.md) appends old/new workspace hashes and relocates the existing finish-hook anchor. Initial/appended document metadata is bounded/projected, IDs server-issued, registration actor session-bound; invalid append cannot refresh clock. Existing JSON fields only, no new schema/migration/original verification or database acceptance; all DB01–DB12 remain NOT_ACCEPTED.

**Later required-document follow-up:** [template integrity](WORKSPACE-REQUIRED-DOCUMENTS.md) appends parent old/new reviews for workspace API and the previously omitted clock-requirement helper, now65current source hashes. Claim-owned requirement arrays and bounded additive lists change existing values only; no new schema/field/migration or legal/insurer policy approval. Existing finish-hook risk anchor unchanged; all DB01–DB12 remain NOT_ACCEPTED.

**Later document-findings follow-up:** [input/claim-fact integrity](WORKSPACE-DOCUMENT-FINDINGS.md) appends parent old/new workspace hashes. Findings/registry use existing JSON fields with stricter input/parent guards and inference labels; no new schema/migration, original authentication or completed review workflow. Existing finish-hook anchor unchanged; all DB01–DB12 stay NOT_ACCEPTED.

**Later signed finding-review/UI follow-up:** [review path](WORKSPACE-FINDING-REVIEW.md) adds an optional snapshot/reason/citation review array inside existing JSON claims, not a production table or migration. Inventory appends API/investigator parent hashes, adds the panel (66current sources), and relocates the finish-hook risk anchor. Local receipt hashes are not external authenticity/custody; all DB01–DB12 remain NOT_ACCEPTED and actual design review is still required. Engineering merge permission does not change these gates.

## Inventory and source confidence

[persistence-readiness.json](persistence-readiness.json) records **24 surfaces**, mapping **all 20 earlier legacy-store boundaries**, with locations expressed as source configuration—not actual deployment paths/identifiers—read paths, write paths, restart behavior, multi-process limitations and proposed tables. It includes **29 source files with browser-storage lexical signals**, **11 unresolved observations** with exact source anchors/line numbers, **12 unaccepted database acceptance requirements**, and **62 reviewed-source SHA-256 hashes**.

Static source inspection only: no configured environment values, user files, local data directories, credentials, private queue, browser storage, database or connected app was read. Existence of a function/helper is not proof startup calls it. A storage name or hash is not proof of production authority, encryption, durability or completeness. Source scans identify the specified patterns, not all possible persistence APIs/dynamic paths or deployed behavior.

| Surface / medium | Read → write location | Restart / multi-process limitation |
|---|---|---|
| core / `mixed_pg_json_memory` | `dataPath()/nahashield-state.json; dataPath()/workspaces/<opaque workspace>.json; DATABASE_URL only for original` — init seeds memory then queries seven PG tables or loads local JSON; getSnapshot reads memory. → Some methods query PG then update memory; persistLocal returns immediately when pool exists. addUploadedClaims explicitly refuses PG. | PG failures fall back locally; corrupt local JSON is ignored/reseeded. Agent proposals/runs, notes, thresholds/workflows have partial or no PG persistence. Per-process snapshots; no canonical transaction across maps/files/SQL; direct file overwrite, no observed lock or compare-and-swap. |
| workspace-api / `json_maps` | `NAHASHIELD_WORKSPACE_DATA or dataPath(workspace-api.json)` — Boot rehydrate maps; routers read maps. → Response finish hook snapshots collections/idempotency with temp+rename. | Can reload completed snapshots, but finish-hook acknowledgment/write window exists; corrupt snapshot quarantined; not a true full process/crash proof. Maps loaded per process; atomic rename is not transaction, fsync or interprocess lost-update prevention. |
| identity / `json_maps` | `NAHASHIELD_IDENTITY_DATA or dataPath(identity.json)` — Boot IdentitySnapshot users/tenants/sessions/audit; authenticated identity checked in routes. → Whole snapshot temp+rename; audit capped to last 5000. | Invalid snapshot refuses startup; retained file required; secret/password/MFA material needs separate governance. Per-process user/session maps; snapshot replacement not multi-writer coordination. |
| historical / `sqlite_worker` | `dataPath(historical-audits.sqlite)` — SQLite jobs/chunks/events/exports, read-only worker source-chunk reads. → Scoped resumable upload and job/result/export statements in SQLite. | Existing tests reopen SQLite/router and verify source/results; worker in-flight recovery/lease/concurrency needs separate acceptance. SQLite file locking is not separate-host shared storage or production PG job leasing. |
| enterprise / `sqlite_snapshots` | `dataPath(enterprise-operations.sqlite)` — BEGIN IMMEDIATE reloads namespace snapshot into maps for synchronous route. → Successful synchronous mutation res.json snapshots maps + request receipt and COMMIT; error restores previous state. | Checksum checked on load; file/WAL required. Does not cover arbitrary async handlers or remote effects. BEGIN IMMEDIATE serialises this SQLite file; not every domain and not a PostgreSQL canonical model. |
| originals / `filesystem` | `dataPath(evidence-originals)/opaque org/hash` — Checks hash when reading retained binary original referenced by metadata. → Exclusive file create, fsync; metadata separately persisted by core store. | Bytes may persist with volume; metadata/object cross-store crash atomicity, encrypted independent backup/custody not proven. File existence/hash is not cross-store transaction, provenance truth, WORM or case legal authority. |
| agents / `json_maps` | `NAHASHIELD_AGENTS_DATA or dataPath(agents-api.json)` — Boot snapshot to in-process chats/browser tasks/agent tasks/audit. → Whole-file temp+rename snapshots. | Persisted snapshot can rehydrate; corruption quarantine; not remotely durable or complete immutable history. Independent process maps; atomic rename alone does not prevent concurrent lost updates. |
| maps / `json_maps` | `NAHASHIELD_MAPS_DATA or dataPath(maps-api.json)` — Boot snapshot to in-process verification/evidence/draft/audit/idempotency. → Whole-file temp+rename snapshots. | Persisted snapshot can rehydrate; corruption quarantine; not remotely durable or complete immutable history. Independent process maps; atomic rename alone does not prevent concurrent lost updates. |
| telco / `json_maps` | `NAHASHIELD_TELCO_DATA or dataPath(telco-api.json)` — Boot snapshot to in-process sample reports/evidence/audit/idempotency. → Whole-file temp+rename snapshots. | Persisted snapshot can rehydrate; corruption quarantine; not remotely durable or complete immutable history. Independent process maps; atomic rename alone does not prevent concurrent lost updates. |
| observability / `json_maps` | `NAHASHIELD_OBSERVABILITY_DATA or dataPath(observability.json)` — Boot snapshot to in-process errors/bugs/analytics (analytics tail capped). → Whole-file temp+rename snapshots. | Persisted snapshot can rehydrate; corruption quarantine; not remotely durable or complete immutable history. Independent process maps; atomic rename alone does not prevent concurrent lost updates. |
| recovery / `process_memory` | `Module-local state` — Routes/functions read cases/idempotency. → Mutates cases/idempotency in this process. | No durable backing observed in these modules; restart discards current records. Other replicas cannot observe these records; no cross-process canonical event/lease. |
| privacy / `process_memory` | `Module-local state` — Routes/functions read DSR requests/breach alerts. → Mutates DSR requests/breach alerts in this process. | No durable backing observed in these modules; restart discards current records. Other replicas cannot observe these records; no cross-process canonical event/lease. |
| scheduler / `process_memory` | `Module-local state` — Routes/functions read job run array and sequence. → Mutates job run array and sequence in this process. | No durable backing observed in these modules; restart discards current records. Other replicas cannot observe these records; no cross-process canonical event/lease. |
| voice / `process_memory` | `Module-local state` — Routes/functions read redacted text draft replies. → Mutates redacted text draft replies in this process. | No durable backing observed in these modules; restart discards current records. Other replicas cannot observe these records; no cross-process canonical event/lease. |
| savings / `optional_json_maps` | `Default .data/savings-ledger.json only when initSavingsPersistence is invoked` — Entries/statements maps read by workspace API. → Optional snapshot helper exists; no initSavingsPersistence call in server.ts. | Normal server boot does not initialise this helper; treat as memory-backed on inspected wiring, not durably stored because helper exists. Independent maps and optional snapshots, no canonical economic-identity transaction. |
| browser / `browser_state` | `React memory + per-origin localStorage/sessionStorage in enumerated source files` — UI drafts/review decisions/costs/queues/auth/preferences rehydrate browser data. → Client storage setItem/removeItem; some reviewed states never become server canonical events. | Memory lost on reload, session state limited to browser session, local storage clearable/device/origin-specific. No trusted server ownership, independent reviewer authority, multi-device consistency or reliable retention. |
| portal / `filesystem` | `Runner-configured staging/audit paths (no runner executed)` — Read staged captures/audit for approved seal. → Runner artifacts and audit/seal path, not inspected live account data. | Only retained files survive; deployment/runtime/root/retention unverified. Not transactional with claim/evidence/approvals; no authorised portal action demonstrated. |
| media / `filesystem_temp` | `dataPath(video-summaries); os.tmpdir; model path outside data root` — Bounded temporary decode/model pipeline and derived-video reads. → Temporary media files and derived MP4; not durable relational state. | Temp files disposable; retained summaries require volume/metadata and approved retention/backup; model source separately verified. No canonical transaction tying bytes/method/custody/report; native/model runtime held. |
| mirror / `pg_file_mirror` | `CLAIMTRACE_DURABLE_DB_URL; ct_files by namespace; dataPath root` — Boot SELECT then writes files; stored sha256 is used as sync memo, not verified against restored bytes. → Recursive files including WAL/secret-bearing files; skip .tmp; periodic 3s upserts/deletes, errors logged. | Boot failure logged and startup continues; not a consistent transactional snapshot; interval/shutdown crash windows. No whole-directory atomicity, independent-insurer keying/restore guarantee; namespace sanitisation and TLS require review. |
| backup / `offline_copy` | `Explicit OFFLINE synthetic source/destination roots; no execution this turn` — Verify manifest byte counts/hashes before restore. → Offline copy only, refuses existing restore destination. | Requires quiescent consistent source and original manifest/files; not encrypted remote DR or production SLA. Does not coordinate live writes/WAL across processes; no authorised real backup/restore performed. |
| held / `not_connected` | `No connected runtime established by referenced provenance inventory` — No established live datastore for held feature. → No migration candidate until lawfully installed and traced. | Unknown/unverified; not exempted from full feature delivery. Unknown; not passed. |
| graph / `sqlite_fixture` | `path.resolve(.data)/sample-relationship-graph.sqlite (not dataPath override)` — SQLite node/edge seeded fictional graph snapshot/read-only routes. → Seed tables on new/empty database. | File required, but sample is reseedable and not a real insurer record. Root bypasses NAHASHIELD_DATA_DIR. SQLite local file, no independent-insurer live graph acceptance. |
| workforce / `remote_and_memory` | `Configured private sample workforce URL; module sessions/attempts/seal lock` — Remote synthetic queue/status/artifact calls; not called in this review. → Local session/rate-limit/seal state; remote job actions and core audit are not atomic. | Process sessions and attempts lost; remote persistence/DR cannot be verified from this repository. Per-process seal lock does not coordinate other hosts or remote commits. |
| legacy-auth / `env_and_keyfile` | `Environment seed users/authSecret and dataPath signing key for isolation` — Read env configuration and local isolation signing key, no env values accessed by this review. → Seed users in memory; exclusive key file creation on missing key. | Configuration/key continuity required; different replica secrets break continuity or security assumptions. No shared IdP/grant authority acceptance; key files in mirror root need secrets handling review. |

## Confirmed source-level blockers

| ID | Observed behavior | Required resolution, not performed here |
|---|---|---|
| P10-R01 | Core PostgreSQL init catches errors, logs downgrade and continues with local file-backed state. | Approved production mode must fail closed without local-memory/file downgrade. Separate synthetic mode explicitly. |
| P10-R02 | `DATABASE_URL` branch applies only to `original` workspace. | Every production-critical workspace/domain must use approved scoped repositories; dedicated insurer services do not eliminate scoped FKs/access checks. |
| P10-R03 | `persistLocal()` returns when pool exists; state contains workflows/agent runs/proposals/notes absent from the seven-table reload. Uploaded-claim helper explicitly refuses PostgreSQL. | Trace each method and event, persist canonical domain+audit+approval/outbox atomically, reconcile source completeness. Do not equate `dbMode: postgres` with canonical coverage. |
| P10-R04 | Corrupt core local JSON falls through reseeding. | Preserve/quarantine originals and refuse success for production corruption; no invented replacement claims/balances/signatures. |
| P10-R05 | Workspace API snapshots on response `finish`; JSON temp+rename in other modules does not coordinate replicas. | Acknowledgment only after durable transaction; verify crash windows/concurrent writers, not merely normal reload. |
| P10-R06 | `initSavingsPersistence` exists but `server.ts` never calls it. | Treat inspected normal startup savings state as process-local. Resolve canonical financial ownership/dedupe; merely wiring a JSON helper is not the approved production solution. |
| P10-R07 | Restore now verifies bytes/digests and paths before writes; periodic copying still includes a changing directory and SQLite companion/secret-bearing files, with no group/crash atomicity. | Consistent encrypted separate-plane backup/restore with byte verification, retention/secret allowlist and independent restore tests. No “restart loses nothing” guarantee from comments. |
| P10-R08 | Mirror and production core options disable TLS peer certificate verification. | Reviewed authenticated transport/CA/endpoint and negative connection tests; no secret/provider configuration changed. |
| P10-R09 | Synthetic graph uses `path.resolve('.data')`, bypassing configurable `dataPath`. | Account for root-specific sample file in test/backup/isolation design; no live graph inferred. |
| P10-R10 | DurableApiState explicitly supports synchronous handlers only. | Do not reuse it for arbitrary async work or call it canonical PostgreSQL. Approved repository transactions/leases/outbox need separate implementation/tests. |
| P10-R11 | Browser Slack helper can save a webhook URL in localStorage. | Treat as secret-bearing browser persistence, not a preference. Review approved managed-secret replacement and safe transition; no value was read, relay called or inherited functionality removed. |

Recovery cases/idempotency, privacy DSR/breach state, scheduler runs, voice drafts and workforce sessions/attempts are independent in-process state. Core recovery snapshots are not the same records as the recovery API maps. Browser ManagerWorkspace/SixMonthReviewPanel review decisions and costs are not trusted server approvals. The structured inventory keeps these boundaries separate.

No existing P7 risk, financial TODO, privacy/subject-scope gap, licence/rights/native/held component or maps-last gate is closed by this source review.

## Subsequent runtime integrity hardening

[Legacy file-mirror restore integrity](DURABLE-RESTORE-INTEGRITY.md) now preflights every selected byte digest and path before local writes, replaces individual files through exclusive staging/rename, and publishes connected/sync state only on success. Validation rejection preserves local files and cannot enable a flush. This partially remediates P10-R07; the remaining consistent snapshot/encryption/secret-WAL/retention/independent restore contract and P10-R08 TLS remain open. It does not make startup production fail-closed, group restore atomic or canonical PostgreSQL approved. Updated inventory source hashes/anchors record the change; all twelve gates below remain NOT_ACCEPTED.

## Subsequent verified-transport and configured-startup hardening

[Verified legacy PostgreSQL transport](POSTGRES-TRANSPORT-HARDENING.md) removes both disabled-certificate-verification paths, prevents URL overrides from replacing TLS/host settings, and aborts configured core/mirror startup failure rather than downgrading locally. Local actual-pg TLS and true server-subprocess tests exercise the negative paths; this is not actual PostgreSQL/provider, schema/roles, full lifecycle or production acceptance. Missing-DB synthetic preview remains local. R01/R08 are partially remediated, not closed; all twelve gates remain NOT_ACCEPTED. The structured inventory is the current source review; earlier tables above record the original findings.

## Subsequent local-core corruption preservation

[Local core state preservation](LOCAL-CORE-STATE-PRESERVATION.md) now refuses invalid/read-failed/wrong-owner snapshots without seed overwrite and permits exclusive first-run seeding only on missing file. This partially remediates R04; top-level shape is not deep row/evidence/financial validation, reviewed recovery, atomic normal writes or canonical persistence. All twelve gates remain NOT_ACCEPTED; earlier findings above are historical, structured inventory records current source review.

## Subsequent atomic single-file core publication

[Atomic local snapshots](ATOMIC-LOCAL-SNAPSHOTS.md) now serialize before IO, stage/sync complete bytes, publish by rename (exclusive initial link), and sync the immediate parent. Publication-attempt errors are uncertain, not blindly rolled back. This is not domain/audit/memory rollback, stale-writer protection, physical power-loss or canonical PostgreSQL acceptance. R04 remains partially remediated/unresolved; twelve DB gates unchanged.

## Subsequent per-instance write-failure latch

[Store failure latch](STORE-PERSISTENCE-FAILURE-LATCH.md) now blocks all public methods and later persistence on a store instance after local snapshot or init failure; cached workspace ingress and original health return unavailable instead of serving dirty state. It is not memory rollback, durable quarantine across reload/eviction, all-store runtime outage handling or command/audit transactions. R04 remains partial/unresolved and all twelve DB gates NOT_ACCEPTED.

## Detached legacy core read results

[Detached reads](DETACHED-STORE-READS.md) prevent returned snapshot/context/original-metadata graphs from editing live state or shared metadata and hitchhiking on a later legitimate write. Mutator input/result aliases, durable reviewed recovery, command transactions and canonical persistence remain open. All twelve DB gates remain NOT_ACCEPTED; no immutable historical approval/report release or architecture acceptance implied.

## Owned legacy core command data

[Owned command data](OWNED-STORE-COMMAND-DATA.md) detaches all15object-input/all18result-returning legacy core commands, rejecting shared-memory-backed data. This closes supported command reference-edit paths, not malformed data/schema validation, concurrency, canonical immutable approvals, command/audit transactions, authority or durable recovery. All twelve DB gates remain NOT_ACCEPTED.

## Same-instance agent proposal reviews

[Proposal-review reservation](PROPOSAL-REVIEW-CONCURRENCY.md) refuses overlapping review calls for the same pending proposal while its action/audit is underway in one store object. No cross-object/process/other-command lock, immutable approval, transaction, idempotency or failed-outcome retry safety is supplied. All twelve DB gates remain NOT_ACCEPTED.

## Failed agent-review outcomes

[Failed proposal outcomes](FAILED-PROPOSAL-OUTCOMES.md) now latch the whole affected legacy instance when review errors follow action dispatch/review-state mutation; later reads/writes/init refuse instead of exposing or retrying a partial outcome. Known preflight refusals remain available. No rollback, all-command PG failure handling, durable cross-instance quarantine/recovery authorizer or command transaction is supplied; all twelve DB gates remain NOT_ACCEPTED.

## Proposal-review HTTP response boundary

[Proposal-review HTTP boundary](PROPOSAL-REVIEW-HTTP-BOUNDARY.md) extracts the same production handler for direct HTTP tests and replaces raw400errors with fixed503/no-retry for unavailable/incomplete responses,409conflicts,500unknowns and bounded domain refusals. Same outer auth/identity/workspace/actor selection and success shape; no persistence/transaction/recovery approval. All twelve DB gates remain NOT_ACCEPTED.

## Database implementation acceptance, not yet executed

| Gate | Required independent evidence |
|---|---|
| DB01 — Approved architecture/schema | Actual named recorded review of ADR003/004/005 and Prompt9 model; remediate open decisions before production implementation. |
| DB02 — Inventory closure and source mapping | Map every reviewed source/domain/source alias/unknown status/currency/retention and byte/row/amount/hash exceptions; retain originals and sample state. |
| DB03 — Scoped runtime DB roles and fail closed | Disposable PostgreSQL: missing DB/unavailable/timeout/pool exhaustion/TLS/invalid scope must fail safely; no JSON/memory downgrade. Verify role cannot choose unrelated insurer context. |
| DB04 — Versioned migration control | Disposable PostgreSQL: advisory locking/checksums/version ordering/idempotent failure handling and forward recovery or safe reviewed rollback; preserve legacy schemas/sample files. |
| DB05 — Repository domain coverage | Every production-critical read/write/job/export/report path uses approved scoped repositories, no independent live money/approval writers. |
| DB06 — Transactions and outbox | Rollback domain+audit+idempotency/outbox on injected failures; no success without durable commit; external effects never replayed by DB rollback. |
| DB07 — Restart and cross-process | True child process/independent connections and restart with durable source; evidence/approval/source/report survive; no in-memory masquerade. |
| DB08 — Economic identity/concurrency | Two financial TODOs fixed; independent connection concurrent settlement/receipt/alias/reversal and sum caps preserve unique principal, actual bank reconciliation and currency. |
| DB09 — Object/purpose/portfolio isolation | Negative RLS/least privilege/context-pool/revocation/expiry/subject/claim tests across both independent planes including worker/export/backup. |
| DB10 — Evidence/report/court pipeline | Bytes and canonical metadata reconcile; all feature contributions, sealed manifests and actual review/signature/disclosure/financial authority for manager/investigator/court reports; case/forum-specific court release requirements and actual signatures independently accepted, no admissibility promise. |
| DB11 — Backup/restore and privacy | Consistent encrypted separate-plane backup/restore with custody/hash and approved holds/restrictions/deletion/restore suppression; no secret mirroring. |
| DB12 — Synthetic reset guard | Separately reviewed reset command only in explicit synthetic environment/database/schema with identity sentinel and confirmation; refuse insurer/live/unknown even if caller labels synthetic. |

Each requirement has `NOT_ACCEPTED`, integration-executed false and approver null. Existing core SQL startup is not a versioned migration ledger/lock/forward recovery procedure. Fake `Queryable` file-mirror tests are not PostgreSQL integration. SQLite file locks are not hosted multi-process/multi-node canonical transactions. Client money numbers and process state cannot silently become authorised ledger truth.

## Exact continuation boundary / next review

1. **Architecture/data-design review:** actual named acceptance or requested changes for ADR-003/004/005, Prompt 9 model and its unresolved source mapping/token/purpose/role/financial/reversal/retention/report questions. Engineering encouragement is not that recorded review. Finance, privacy, legal/records and operational acceptance are separate—not invented from owner approval.
2. **After design review, separately implement Prompt 10:** additive versioned migrations/repositories, scoped least-privilege roles, no production fallback, transaction/idempotency/outbox, source reconciliation, bounded pool/health/failure handling and disposable PostgreSQL integration negatives. Preserve existing schemas/sample state/history and protected release policy.
3. **Synthetic reset is deliberately absent:** design must require explicit synthetic database/schema identity and a verified sentinel plus operator acknowledgment; never trust a request/body flag or arbitrary connection string. Refuse live/insurer/unknown. No database reset attempted.
4. **Before any real cutover:** exact insurer/environment/purpose/processing authority, approved independent planes/keys/storage/queues/backups, all feature/report/court/Finance/privacy/restore/insurer checks and earlier holds. No live data authorised now; no migration to real insurer data.

See [verification](PROMPT10-READINESS-VERIFICATION.md) and [evidence](prompt10-readiness-evidence.json). Rollback of this follow-up is a reviewed revert of its added inventory/docs/tests and log updates only; no runtime state/schema/data/external effect needs reversal. Actual future migration rollback/forward recovery must reconcile source IDs, money, approvals and in-flight outbox/exports—not overwrite with a stale snapshot or replay payments.


## Inherited main annotation workspace re-review

CI on PR merge checkout exposed two exact inventory regressions absent on branch-only checks: `src/App.tsx` hash changed and `src/components/EvidenceAnnotator.tsx` missing from browser-storage signals. Main `9a0a75a` includes inherited `e851e6c` `/annotate`; current branch has now reconciled those three files without dropping the route or modifying the inherited runtime. Both failures reproduced locally before updating the review.

Reviewed App import/render, route registration, and all 290 lines of EvidenceAnnotator: `ct-annotate-drafts` stores canvas JSON (including image data), case labels and timestamps, up to ten entries, **per origin without tenant/user scope**. User-supplied draft JSON reloads in browser; PNG export is a copy. Nothing establishes source authentication, Vault custody, approved retention, trusted reviewer identity or server report inclusion. Existing copy/sealed-original wording is not independent proof of a sealed original. These unresolved privacy/source/custody/report gaps remain part of browser migration requirements, not production acceptance or authority for live insurer images. No stored value was accessed.

Current inventory has 68 source hashes and 30 lexical browser-storage signals; prior evidence snapshots retain their historical counts. Old/new hashes and inherited-main provenance are appended in `subsequent_source_reviews`; all existing risk anchors and 12 NOT_ACCEPTED DB gates remain unchanged. No test weakened or hash check disabled. See [CI merge-inventory follow-up](CI-MERGE-INVENTORY.md).


## Read-only finding worksheet follow-up

Current inventory adds the previously omitted `CaseWorkspaceView.tsx` reader plus `FindingReviewWorksheet.tsx` and `WorkspaceFindingReviewDesk.tsx`, and re-reviews existing workspace API/InvestigatorView changes: **71 source hashes, 30 lexical browser signals**. The new desk is mounted in the current CaseWorkspace Documents tab; old InvestigatorView is retained but not used by the main route. Explicit workspace-ID selection does not infer a link between core sample claims and the independent workspace store. Server reads require signed full evidence access, do not refresh clocks/audit or persist a report, and project only same-claim usable current citation hash/class metadata. The browser may download a disposable DRAFT JSON copy; no localStorage write, original authentication, server report freeze, disclosure approval or DB durability is implied.

Old/new hashes retained in the appended review; prior evidence remains historical. All risk anchors/12NOT_ACCEPTED DB gates remain unchanged. Complete final insurer/court reporting, larger dossiers/pagination, source binding/custody/signatures, access/export audit and approved retention/disclosure remain required. [Implementation, evidence, limits and rollback](FINDING-REVIEW-WORKSHEET.md).


## Review-time citation metadata follow-up

Existing workspace review JSON rows gain optional ordered `citation_snapshots` only when a **new** signed review is created. Captures same-claim evidence ID/hash/class/optional registered-document ID, not bytes/storage URLs/descriptions or source authentication. Existing absent snapshots remain absent; no history backfill/migration. Snapshots participate in existing local receipt hash and validation, not independent signature/custody assurance. Worksheet reads compare current usable same-claim metadata, keep historical values during current unavailability/foreign replacement and expose legacy-unknown state. No new store, DB schema, canonical report freeze or architectural acceptance.

Re-reviewed three existing sources (`workspaceApi.ts`, review panel, worksheet). Current inventory remains71sources/30browser signals. P10-R05 finish-hook anchor moved195→202 due to definitions/validation additions; observation remains unresolved. All twelve NOT_ACCEPTED database gates and prior source-review history retained. [Commands, compatibility, limits and rollback](REVIEW-CITATION-SNAPSHOTS.md).


## Independent finding second-review follow-up

Existing Claim JSON gains optional `document_finding_second_reviews`, one immutable annotation per original review, separate from the first receipt. A different signed actor and original-receipt binding are required; new recording refuses changed/unavailable/uncaptured cited metadata. An exact retry returns retained proof, not a fresh review. GET history/worksheet exposes retained second review and server-derived write eligibility. Legacy absence stays absent; no new store/production schema/migration. Existing JSON response-finish persistence remains nontransactional, not DB/custody acceptance.

Three existing sources re-reviewed;71source hashes/30browser signals remain. P10-R05 finish-hook anchor202→233, unresolved observation unchanged. All12DBgates remain NOT_ACCEPTED. [Commands, limits, rollback](FINDING-SECOND-REVIEW.md).


Analysis endpoint follow-on: [HTTP response boundary](CLAIM-AGENT-ANALYSIS-HTTP-BOUNDARY.md) extracts the same handler and catches/redacts preflight/recording/response errors. Inventory refreshes server/handler hashes and path only; no DB acceptance. `recordClaimAgentRun` publication-before-audit failure can still leave an available instance with partial state:503 is reconciliation guidance, not quarantine, rollback or retry authority.


Analysis-store follow-on: [failed-analysis outcomes](FAILED-ANALYSIS-OUTCOMES.md) closes same-instance continuation after core run/proposal publication/audit/result failure using the existing monotonic failure flag. The prior available-instance audit control is explicitly superseded; partial state may remain and fresh-object/restart/eviction/multi-process recovery remains unauthorised/unproved. Core hash/review context only; no acceptance or PostgreSQL implementation change.


Context GET follow-on: [HTTP failure boundary](CLAIM-AGENT-CONTEXT-HTTP-BOUNDARY.md) preserves the scoped two-read/optional-audit flow while catching/redacting actor/read/audit/response failures. Inventory appends server/handler hashes/path only, no DB acceptance. Audit dispatch may persist before failure; no global audit latch, transaction, receipt or recovery authority added.


Payment-status follow-on: [source-status boundary](PAYMENT-STATUS-BOUNDARY.md) removes historical worker unknown→pending coercion, shares conservative source classification, and includes unknown count/value/status in new derived reports. Source bytes/job lifecycle unchanged; retained results/exports not migrated/requalified, no trusted money authority or bank proof. Inventory hashes/path additions only, all12 DB gates remain NOT_ACCEPTED.


Legacy mirror diagnostic follow-on: [startup stages](../ops/MIRROR-STARTUP-DIAGNOSTICS.md) adds explicit owned-pool acquisition/one startup query lease plus private phase annotation and fixed terminal formatting. Existing config/TLS/SQL/path/digest/restore/publication/fail-closed rules retained; all12 DB gates NOT_ACCEPTED. Inventory adds diagnostic source/hash and updates server/mirror hashes plus unchanged-risk line anchor only. Per-file IO can partially restore; no rollback/restart/retry authority or real mirror recovery is inferred.
