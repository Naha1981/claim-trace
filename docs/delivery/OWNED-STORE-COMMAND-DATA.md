# Owned legacy core command data

## Reproduced integrity defect

After [detached read models](DETACHED-STORE-READS.md), commands still exposed live records and retained caller-owned objects. Editing an evidence/approval/audit/agent result could silently alter live state; changing submitted imports, metadata, nested audit details or proposal data could be persisted by a later legitimate command.

Initial24regressions/controls: **3 PASS / 21 FAIL**. Sixteen of18command-result cases failed; tamper/restore verification results were already detached controls. All five retained-input cases failed; the public command inventory itself passed. No failing case was a fabricated live PostgreSQL/provider acceptance test.

## Bounded runtime contract

- **15 public object-input commands** copy their parameter graph with `cloneCommandData` immediately after the availability guard, before argument use, mutation, IO or the first await. This includes full recovery imports, uploaded claim/ledger objects, evidence metadata/original bytes, audit details, approvals, decisions, consent, notes and agent run/proposal commands. Primitive-only arguments retain their declared typed contracts.
- **18 public result-returning commands** detach their complete result graph before returning. `addUploadedClaims` remains void; init/health are not mutation-result exports. Callers can edit their copies, not live state through these supported command boundaries.
- `cloneCommandData` uses structured cloning, then inspects the copy with cycle detection. It rejects `SharedArrayBuffer`, shared-backed typed arrays/DataViews, shared WebAssembly memory, and shared memory nested in records, Map keys/values or Set members. Native structured cloning alone preserves shared backing, so it is insufficient here.
- Inspection accepts plain records/arrays, Map/Set, Date/RegExp and ordinary buffers/views. Other cloned native objects are rejected because hidden mutable slots (for example Error.cause) cannot be proved owned by enumerating properties. Ordinary binary buffers/views are not inspected byte-by-byte. Input Buffer cloning produces independent Uint8Array-compatible bytes, which the existing evidence-original writer accepts. Download reads still return a fresh verified **Buffer** as before.
- Noncloneable/shared/unsupported-native input fails **before state mutation or IO**, without latching an otherwise healthy instance. No fallback to shallow copies. Availability guards remain first: an already failed instance still returns STORE_UNAVAILABLE before inspecting input.

`structuredClone` preserves present undefined properties and internal graph relationships, while detaching external ownership. Map/Set/Date/cycle helper controls concern JS data ownership, **not persistent schema acceptance**. Cyclic/BigInt/otherwise invalid persistent data can still fail the JSON writer and latch the instance. This change does not validate arbitrary values, authenticate commands or make malformed data valid. Inputs are expected to be supported plain typed data; this is not an in-process hostile-code/getter/reflection security sandbox.

Copying and graph inspection cost synchronous time/memory proportional to supplied/returned data. No representative-volume/load/latency qualification was performed; no invented performance or production-readiness claim.

## Verification

**38 new tests**:32command/inventory/ownership cases plus6helper cases. Broad focused suite including prior read/latch AST/all-public-runtime/HTTP/local atomic/load/startup/workspace/WORM/originals/transport/inventory/readiness: **163 PASS / 0 FAIL / 0 SKIP**.

- Actual successful calls exercise all18result methods; recursively edit every returned graph, then compare private memory fingerprint and disk bytes. AST inventory fails if public command-result coverage drifts.
- Retained input edits for audit details, recovery imports, uploads, evidence metadata and agent brief/proposals cannot alter memory or hitchhike on a later legitimate threshold publication.
- AST inspects all15object-input boundaries, requires copy immediately after guard; all method-owned return expressions must use the owned-data helper (nested callbacks excluded).
- Runtime submits noncloneable inputs to all15object-input commands, verifies no memory/disk changes and continued healthy use. Nested shared-memory graph forms reject before audit storage. A bounded premerge review caught that Node can also clone shared WebAssembly.Memory while preserving its hidden backing; the expanded case returned30PASS1FAIL before adding its explicit rejection. Other cloned native objects with hidden slots are refused rather than assuming enumeration suffices; Error.cause/shared-memory controls cover that fail-closed data-only rule. Earlier local/CI results do not substitute for rechecking the corrected head.
- A deliberately suspended **query-shaped fake** demonstrates recovery data is captured before an await; caller edits cannot change the later in-memory record. No actual PostgreSQL behavior/transaction/connection is proved by that fake.
- Retained original binary bytes remain valid; caller edits to submitted bytes/metadata/result cannot alter state or a subsequent verified read. Prior command inputs/results cannot edit latched memory after an injected write fault.
- Helper controls: ordinary nested records/undefined/internal identity, cycles terminate, Map/Set/Date/RegExp detachment, independent binary bytes, noncloneable rejection and unsupported native-object refusal.

Temporary synthetic state/original directories removed. Full `.cache/test-baseline-qcIM2Y/summary.json`: **exit2/BLOCKED**, **1166 unit PASS / 1 existing media SKIP / 0 FAIL**, **57 component PASS**, **38 synthetic acceptance PASS / 6 invariants**. Typecheck/ESLint/licence/non-strict provenance/wording/build/static-lock/E2E collection PASS; strict provenance retains **28 open reviews**. Commands/source/log/protected hashes: [execution evidence](owned-store-command-data-evidence.json). Exact-head configured CI/synthetic Playwright and bounded implementing-agent review required before merge; not independent design/security/Finance/legal/insurer acceptance.

## Still not supplied

No rollback of prior memory changes or publications, no domain/audit transaction/receipt/outbox/idempotency/concurrent-command serialization, no historical immutable approved snapshot or trusted report/court release. Copying a command result after an await does not pin it to an immutable revision against other concurrently executing commands. It only detaches the graph at that boundary. No stale-writer lock/CAS, durable quarantine/reviewed recovery authorizer, independent insurer-plane or real PG/provider proof.

Private state/other modules/global mutable exports, public metadata fields, reflection/`any`, malformed values outside declared primitive contracts, in-flight external effects and references issued by older code are not revoked or made safe. No retroactive fencing. [Instance-latch](STORE-PERSISTENCE-FAILURE-LATCH.md), [atomic-file](ATOMIC-LOCAL-SNAPSHOTS.md), [load-validation](LOCAL-CORE-STATE-PRESERVATION.md) and runtime PG/other-store/restart/eviction limits remain. Current supported read and command data paths now detach ownership; that is not canonical production persistence or authority enforcement.

Inventory appends core/helper hashes and ownership description, with existing risk-anchor relocations only. All risks unresolved and all12DBgatesNOT_ACCEPTED. Shipment snapshot source-inventory hash only: no acceptance counters/status/design/null-percentages changed. No schema/SQL/ADR/auth/RBAC/releasePolicy/PGtransport/atomicwriter/workspaceisolation/dependency/workflow/deployed-config change. Architecture/data-design review still precedes canonical production implementation. All34features/allstages/prevention/recovery/manager-investigator/court/independentplanes/history-then-live-pilot/maps-last and design/rights/processing/Finance/legal/release obligations remain. No live-data/contact/payment/filing/deployment action or ship/payment ETA inferred.

Rollback is runtime/test/docs revert, not migration; it reopens reproduced command-reference bypasses. Prefer forward fix. Prepared2026-11-29; host timestamps are execution metadata only.


## Follow-on: same-instance proposal-review reservation

[Proposal review concurrency guard](PROPOSAL-REVIEW-CONCURRENCY.md) now prevents overlapping reviews of the same pending agent proposal in one store object from applying its action twice or overwriting competing review metadata. Earlier statements above about missing general concurrency controls remain: this is not another-object/process/claim-wide lock, other-command serialisation, transaction, immutable approval, failed-outcome retry safety or durable recovery.
