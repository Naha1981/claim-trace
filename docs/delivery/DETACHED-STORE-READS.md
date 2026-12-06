# Detached legacy core read models

## Defect and bounded fix

`NahaShieldStore.getSnapshot()` returned a top-level spread with nested arrays/records still pointing into live state. `getClaimAgentContext()` filtered arrays but retained their record identities, and `readEvidenceOriginal()` returned the live evidence item. Snapshot users/guardrails and agent adapter metadata could also expose module-shared references.

A read consumer could change a claim/evidence/audit record without an authorised command, and a later legitimate write could save that edit. Holding such a read result also bypassed the intent of the per-instance failure latch: new calls were refused, but earlier read references could still edit failed memory.

**Initial eight regression cases: 0 PASS / 8 FAIL.** The fix is limited to these three existing public read methods:

- `getSnapshot`: structured-clone the entire read result, including nested state, users, guardrails and verification metadata.
- `getClaimAgentContext`: structured-clone the complete result, including nested claim/evidence/policy/recovery/run/proposal/audit data and adapters. Cloning occurs after the existing derivation/guard logic; timer policy and synthetic-only declaration are unchanged.
- `readEvidenceOriginal`: structured-clone item metadata. Bytes already come from a fresh, hash-verified filesystem read; keep them a `Buffer` rather than structured-cloning the whole wrapper into a `Uint8Array`.

Each method still begins with the failure guard. Returned data remains mutable **for the caller**, but its edits do not affect the store through these read paths. Separate calls do not share nested identities. Earlier views remain ordinary historical values after later commands; they are not live subscriptions or retained approved records. No freeze or caller-side exception is required.

Use `structuredClone`, not JSON stringify/parse: preserve present-but-undefined optional properties and existing value types. This is a synchronous O(result-graph-size) allocation on each read, not a performance optimisation. No large-volume/load/latency qualification was performed. Unsupported noncloneable values would reject the read, not silently return live objects or fall back to a shallow copy. Expected current read models are plain cloneable data. No change to wire JSON, auth, routing, schema, persistence writer or command semantics is intended.

## Regression coverage

**10 new tests** use fresh temporary roots for snapshots and original bytes:

1. Recursively alter nested records/collections of a snapshot; live-state fingerprint unchanged.
2. Mutate returned users/guardrails; a separate store still sees original shared metadata. Red-run cleanup restores shared arrays to avoid contaminating later cases.
3. Edit a returned claim; run a legitimate threshold command; persisted claim remains unchanged.
4. Alter agent-context graph with nonempty run/proposal/nested audit details; no live-state change. Present optional `duration_ms: undefined` preserved.
5. Mutate returned adapter inventory; a later context is unchanged.
6. Read a retained original; mutate metadata/custody and bytes; live state and a later verified read remain unchanged; bytes retain Buffer API.
7. Retain snapshot/context before injected write failure; edits through old views cannot change latched memory. New read still refuses STORE_UNAVAILABLE.
8. Separate snapshot/context calls have distinct nested collection/record identities, with equivalent content.
9. Reads neither persist projections nor need a writable snapshot file; they do not trip the latch.
10. Old views remain unchanged across a later ordinary command.

Focused suite includes failure-latch AST/all-public-method/runtime/HTTP checks, atomic helper/core/local-load/startup/workspace/WORM/originals/PG transport/inventory/readiness: **125 PASS / 0 FAIL / 0 SKIP**. Full `.cache/test-baseline-AZ7XpZ/summary.json`: **exit2/BLOCKED**, **1128 unit PASS / 1 existing media SKIP / 0 FAIL**, **57 component PASS**, **38 synthetic acceptance PASS / 6 invariants**. Typecheck/ESLint/licence/non-strict provenance/wording/build/static-lock/E2E collection PASS; strict provenance retains **28 open reviews**. Source/log/protected hashes: [execution evidence](detached-store-reads-evidence.json). Exact-head configured CI/synthetic Playwright plus bounded implementing-agent review required before merge; no full local browser, real PG/provider/load/deployment or insurer acceptance claim.

## Remaining ownership and production limits

This is **not** a complete store ownership boundary. Public mutator inputs and return values can still alias state (for example recovery imports, audit details, evidence append metadata/results, agent brief/proposal inputs/results). Those need separate inspection and tests. Private state access, reflection/`any`, in-flight work and references obtained outside these three read methods are not fenced. Old references issued by old code cannot be revoked by this patch. Cloning is not an access-control/redaction mechanism: authorised fields exposed by each API are unchanged.

No immutable historical approval snapshot, authenticated report/court release, full money lifecycle, command/audit transaction, rollback, receipt/outbox, interprocess lock/CAS, durable quarantine, reviewed recovery authorizer or independent insurer-plane proof is supplied. Existing local [atomic-file](ATOMIC-LOCAL-SNAPSHOTS.md), [load validation](LOCAL-CORE-STATE-PRESERVATION.md) and [instance-latch](STORE-PERSISTENCE-FAILURE-LATCH.md) bounds remain, including PostgreSQL/other-store gaps and reload/eviction/restart limits. Constructor-before-init behavior remains. No production canonical implementation/migration is started.

The persistence inventory appends old/new core source hash and read-path description. Existing risk anchors are unchanged; all risks remain unresolved and all12DBgatesNOT_ACCEPTED. Shipment snapshot changes only the source inventory hash. No feature/stage/report/court/independent-plane/history-then-live-pilot/maps-last scope cut or manufactured design/rights/processing/Finance/legal/insurer acceptance, percentage, ship or payment date. No deployment or live data action.

Rollback is runtime/test/docs revert only, not a database migration; it reopens the reproduced read-alias bypass. Prefer a forward fix. Prepared2026-11-29; host timestamps in evidence are execution metadata only.


## Follow-on: command data ownership

[Owned command data](OWNED-STORE-COMMAND-DATA.md) now detaches supported object-input/result graphs for the legacy core public commands, including audit/import/evidence/agent/approval data. The remaining mutator-alias statements above describe this earlier read-only increment. Other modules/private references/malformed values outside typed contracts, prior-code references, in-flight effects, command concurrency/transactions, immutable approval history and production architecture/recovery acceptance remain outside the follow-on ownership boundary.
