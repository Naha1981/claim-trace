# Actual NahaLabs SDK assessment for ClaimTrace

Prepared 2026-11-29. Source access restored by the owner. This supersedes the earlier request to paste SDK code; **no further source paste is needed for the reviewed revision**.

## What was executed

- Repository: `https://github.com/Naha1981/nahalabs-intelligence`.
- Exact source: `384b713e40c06a4590871c43e2073f3ca06bb73e`, package `@nahalabs/intelligence` version `0.1.0`.
- Downloaded commit-pinned GitHub archive to excluded `.cache`, reviewed source and tests; pinned archive/source digests in `nahalabs-sdk-source-pin.json`.
- Compiled using ClaimTrace's existing TypeScript, without running install hooks, installing SDK dependencies, changing either repository's secrets or downloading model weights.
- **20 actual upstream SDK tests PASS**, no skips/failures. Providers/native runtimes are test doubles in those tests.
- Executed **12 ClaimTrace-specific synthetic conformance probes** against classes compiled from that actual, hash-checked SDK source. **2 controls PASS; 10 remain BLOCKED for ClaimTrace activation.** BLOCKED is an integration-readiness result, not a count of ten SDK bugs. Some are deliberately generic SDK behaviour requiring product-specific controls.
- No live provider, model/GGUF, personal/medical/bank data, real approval, payment, claim effect or external service used in the probes. The archive download is a source-retrieval action, not model egress; `network_requests:0` in the probe report refers to its execution, not the prior GitHub fetch.

The SDK is a useful small routing/governance foundation, **not yet an installed offline inference engine or an insurer-grade capture system**. Its own documentation correctly says the native local runtime has only been tested with a fake llama.rn-shaped implementation. ClaimTrace is a web/Node application, not React Native; no actual local runtime/device integration is supplied by adding this TypeScript package alone.

## Reproduced control results

| Control | Observation from actual SDK APIs | Required integration/hardening |
| --- | --- | --- |
| Sensitive routing | **PASS:** with internal/personal/special/evidence configured local-only, all four use only the injected local provider. Cloud availability is not probed and completion is not called. | Preserve server-owned classifications; unknown → local-only. Verify the deployed provider/network boundary independently; a `locality:'local'` label is not proof. |
| No sensitive cloud failover | **PASS:** unavailable local provider returns `LOCAL_REQUIRED` without probing/calling cloud. | Keep unavailable/queued, never change sensitivity or fall through to an old direct cloud call. |
| FOSS licence | Package says **UNLICENSED**, `private:true`; no licence file in the reviewed tree. | Owner must select/publish an explicit open-source licence before representing this SDK as FOSS. Recommend Apache-2.0 for consistency with permissive commercial integration, but do not silently choose a licence or alter the separate repository. Public visibility does not satisfy the user's free/open-source requirement. |
| Product activation | `createIntelligence({product:'claimtrace',…})` throws `PRODUCT_FROZEN`; source explicitly configures ClaimTrace frozen/no agents/no permissions. | The owner's current instruction authorises integration development, not a false claim that the source profile is already enabled. Activate through an explicit reviewed SDK/product configuration change, not another product ID or a hidden lower-level workaround. No permission to deploy/migrate/waive insurer controls is inferred. |
| Approval of claim-affecting results | Plain `runAgent` final text returns without calling `approve`; approval is hooked to tools that opt in. | Bind each decision-affecting result to a durable pending-review record and the SDK human-approval step, with application authorisation, source revision, exact output digest, reviewer/expiry/maker-checker and audit. No model final answer is automatically a claim decision. |
| Audit durability | `AuditLog.record` starts an async sink with `void`; a synthetic approved tool effect runs while its audit sink is still unacknowledged. In-memory chain still verifies. | Await/fail-close durable audit barriers before authorising effects. Reconcile uncertainty after effects; do not turn an in-memory hash chain into a durable receipt. `createIntelligence` currently creates an in-memory `AuditLog` without a sink option, so production persistence needs an explicit integration API. |
| Exact review binding | Approval callback summary includes `result_digest` argument name, not its value. Denial does block the tool. | Show/store the exact reviewed result/source binding and revalidate it before the effect. A generic boolean callback is not a complete claim review workflow. |
| Corrupt queue | Malformed persisted JSON becomes an empty task array; a later enqueue overwrites the corrupt bytes. | Quarantine/hold and retain original bytes, not silent reset/evidence loss. Validate schema/scope/IDs/limits, not just JSON syntax. |
| Concurrent queue processing | Two simultaneous `process` calls invoke a single pending task twice. | Transactional cross-tab/device-safe leases plus server idempotency receipts; a process-local boolean alone is insufficient. |
| Ambiguous queue acknowledgement | Synthetic handler succeeds, subsequent queue save fails; reconstructing from the prior store replays the task, producing two synthetic effects. | Capture-only server receipts, exact idempotency/digest checks and held reconciliation for ambiguous writes; never queue automatic decisions/payments/approvals. |
| Queue confidentiality | Default serialization writes the payload as plaintext to the supplied key/value store. | Encrypted, scoped storage adapter/device-key lifecycle, retention/quota/logout/shared-device policy and reviewed app-shell/offline provisioning. The SDK does not claim to provide encryption itself. Do not follow generic localStorage examples for real claim data. |
| Local readiness/cancellation | `isAvailable()` defaults true without a model-existence check; an already-aborted request still starts an injected completion. | Explicit verified installed-model/runtime readiness, abort-before-load/complete checks, bounded timeout/output/concurrency and device tests. No cloud fallback when these checks fail. |

Raw model monetary figures must remain outside deterministic financial engines regardless of provider. This assessment does not replace existing payment/prevention/recovery/provenance/canonical migration/report/court/security/privacy/POPIA/insurer acceptance requirements.

## Reproduce without a live model

Use Node 24 and the product's installed dependencies. Obtain the exact pinned archive from GitHub into an excluded workspace directory, extract it, then run:

```sh
node scripts/assess-nahalabs-sdk.mjs .cache/nahalabs-sdk-review/nahalabs-intelligence-384b713e40c06a4590871c43e2073f3ca06bb73e
```

This verifies the reviewed source hashes, compiles the SDK source with the existing compiler into a temporary excluded directory, imports that reviewed build, runs synthetic probes and prints a report. It does not execute the SDK's package scripts. Exit **2** means readiness remains BLOCKED; exit **1** means missing/changed/unbuildable source and no assessment; exit **0**, if reached on a later reviewed revision, would still mean review required, not production approval.

`nahalabs-sdk-assessment.json` is the recorded result, reproduced identically twice. Nine new product contract/source-guard tests pass within104focused checks, alongside TypeScript, targeted ESLint and script syntax checks; these are distinct from the20upstream SDK tests and12actual-source observations. Ordinary CI validates the report/pin/guard contracts without fetching SDK source or running a live model; it does **not** silently turn this external-source diagnostic into an executed production integration test.

## Integration sequence from here

1. Resolve licence and explicit ClaimTrace activation in a reviewed SDK revision. No source paste needed.
2. Implement durable review/audit bindings and capture-outbox safeguards above; re-run these probes against the newly pinned source. Existing core human review remains authoritative, not duplicated by an unbound second approval.
3. Bind the real SDK router behind ClaimTrace's existing response contracts, replacing every direct provider bypass listed in the AI inventory. Retain grounding/source provenance instead of fabricating equivalent metadata for plain completions.
4. Provision and verify a genuinely local FOSS inference runtime/model for Node and/or supported field devices; preserve local OCR/media/speech, typed fallback and deterministic finance. No model assets or paid APIs enabled here.
5. Wire encrypted offline capture, reconnect reauthorisation, server receipt/idempotency and airplane-mode/restart/conflict tests. Do not label the current self-removing service workers or remote workforce jobs as offline capture.

**Changes in this increment are assessment tooling, tests and source-pinned evidence only.** No SDK code is vendored into the application, no production provider is replaced yet, no source profile is bypassed, and no migration/deployment/secret changes are performed. This is a finite technical dependency list based on executed code, not a demand/payment question or a reduction of the requested full product.
