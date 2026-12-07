# Hardened NahaLabs SDK baseline for ClaimTrace

Prepared 2026-11-29. Owner-specified hardened commit fetched and verified. **Licence choice is resolved; no further source paste is needed for this revision.** This supersedes the earlier UNLICENSED/frozen assessment; its pinned observations remain under `sdk-history/384b713e40c06a4590871c43e2073f3ca06bb73e/`.

## Exact baseline and executed validation

- Repository: `https://github.com/Naha1981/nahalabs-intelligence`.
- Exact source: **`8c8e136a17f61279322f545273cbb61659690d47`**, package `@nahalabs/intelligence` version `0.1.0`. The unchanged version number is not the integrity pin; the commit/archive/file digests are.
- Actual `LICENSE` contains the NahaLabs **MIT** notice, matching `package.json`. Package remains `private:true`; that is a publishing setting, not a contradiction of MIT. SDK licence blocker resolved; model/runtime/transitive licence reviews remain separate.
- Built-in ClaimTrace profile is **`building`**, `cloudAllowed:false`, `requireDurableAudit:true`. Construction without a sink returns **`AUDIT_REQUIRED`**; construction with a supplied synthetic sink succeeds using the real `claimtrace` product ID. No lower-level/product-ID bypass.
- **35 actual upstream SDK tests PASS**, no failures/skips. Compiled with the product's existing TypeScript; no dependency installation, SDK lifecycle hooks, model download or live provider call.
- **16 ClaimTrace-specific synthetic source probes:** **9 controls PASS**, **7 remain product integration requirements**. This is not a count of seven generic SDK defects or a release-completion percentage.
- Synthetic probe execution makes no network requests and touches no claimant, medical, bank or insurer data. The prior GitHub source fetch is separate from the probe's `network_requests:0`. No actual decision, money transfer or production audit/storage operation was executed.

This revision is the **new SDK integration baseline**, not proof that ClaimTrace's model calls are already replaced or that a real offline model is installed. SDK source/native tests use test providers; local inference still needs approved real runtime/model/device validation.

## Confirmed improvements

| Control | Executed observation |
| --- | --- |
| SDK licence | MIT package metadata and actual pinned permission/copyright notice match. Previous UNLICENSED finding resolved. |
| ClaimTrace activation | Actual profile starts with supplied sink, refuses a missing sink, stays local-only, and does not use another product ID. Previous frozen-profile finding resolved. |
| Sensitive local routing | All internal/personal/special/evidence classes configured local-only use only the injected local provider, without even probing cloud availability. This tests policy, not whether a deployed provider secretly forwards traffic. |
| No sensitive cloud failover | Local outage yields `LOCAL_REQUIRED`, zero cloud completions and availability probes. |
| Pre-action durable barrier | With `claimDecision:true`, the synthetic tool does **not** run while its approval audit write is waiting for acknowledgment. |
| Strict human gate | Marked decision tools run only for boolean `true`. False, undefined, truthy string and approval-UI errors all deny the action. ClaimTrace must correctly mark every decision-affecting operation. |
| Audit failure before action | Failing sink yields `AUDIT_FAILED`, zero tool effects, no returned result, and a retained pending audit entry. This confirms the owner's before-action protection claim. |
| Audit failure after action | If the outcome audit write fails after the synthetic effect, the result is withheld and the pending entry retained. **The effect already happened: this is not rollback.** Reconcile before retrying; do not tell the user that nothing happened. |
| Corrupt queue copy | A successful quarantine write preserves malformed original bytes under a separate key. Previous silent-loss behaviour is improved. A product hold is still needed when recovery is incomplete or quarantine storage fails. |

SDK `recordDurable`/`flush`, restore verification, `auditSink` construction and marked decision semantics are real new source APIs. Generic best-effort audit records remain distinct from the strict decision barrier.

## Remaining ClaimTrace-side work—not a request to re-prove demand or choose a licence

| Integration requirement | Current actual observation | Product work |
| --- | --- | --- |
| Claim-affecting result review | A plain `runAgent` final text is still a draft and does not automatically invoke a human approval callback. | Bind decision-affecting uses of drafts to the existing named-review workflow and SDK marked-tool gate. No model answer alone becomes a decision, rejection, fraud verdict or payment. |
| Exact review binding | Generic approval summary lists argument names, not result/source digest values. Denial does block the tool. | Provide trusted reviewer UI/context with tenant/claim/revision/exact-output digest, reviewer/expiry/maker-checker binding; verify again before effect. No detached boolean approval. |
| Corrupt queue hold | Queue can quarantine malformed JSON, then proceed with recovered/empty data and overwrite the primary. | Reviewed recovery/hold and retained diagnostic bytes; schema/scope/identity/size validation. Successful quarantine alone is not permission to ignore missing captures. |
| Concurrent processing | Two simultaneous processors still invoke one pending task twice. | Serialize/lease processing, including cross-tab/process concerns, and require server idempotency receipts. |
| Ambiguous acknowledgment/restart | Save failure now reports `stopped` and halts processing—a verified improvement. Restart from the prior persisted task can still replay the successful synthetic handler, giving two effects without server deduplication. | Receipt-bound capture-only sync; hold uncertain outcomes for reconciliation. No blind replay of claim decisions, approvals, messages or money. |
| Local queue confidentiality | Default SDK payload persistence remains plaintext in the injected key/value store. | Encrypted scoped store/device-key lifecycle, quota/retention/logout/shared-device controls. Generic localStorage examples are not suitable for personal evidence. |
| Real runtime/readiness/abort | Default `isAvailable()` is true unless the application supplies `modelExists`; an already-aborted injected completion still starts. | Supply verified installed-model checks and pre-abort/time/output/concurrency guards, then test real local FOSS models on representative hardware. No cloud fallback if these fail. |

The SDK queue's backup, quarantine and stop-on-save-failure are useful safeguards. They do not claim to replace encryption, server idempotency or domain reconciliation; those are product responsibilities. ClaimTrace's current service workers still self-remove and do not provide an offline capture app shell.

Financial figures continue to come from deterministic code and verified source arithmetic, never model-supplied amounts. MIT and SDK hardening do not waive canonical persistence/migration approvals, source/model rights, privacy/security/POPIA, report/court/Finance or insurer acceptance requirements.

## Reproduce the actual-source checks

Using Node 24 and the product's existing dependencies, obtain/extract the exact GitHub archive into an excluded workspace directory, then run:

```sh
node scripts/assess-nahalabs-sdk.mjs .cache/nahalabs-sdk-hardened/nahalabs-intelligence-8c8e136a17f61279322f545273cbb61659690d47
```

The tool checks pinned archive-source file hashes, compiles using the existing compiler into an excluded directory, imports that reviewed build and runs synthetic probes. Source is read directly from the pinned extraction, not copied from a hand-built substitute SDK. No SDK package scripts execute. The report is `nahalabs-sdk-assessment.json`; the same report was reproduced twice. Product validation:107focused checks PASS, including12assessment contract/guard tests; TypeScript and targeted ESLint PASS. The queue test store now correctly separates primary, backup and quarantine keys.

Exit **2** means product controls still pending; exit **1** means changed/missing/unbuildable source and no accepted assessment. Exit **0**, if reached on a future reviewed baseline, still means review required—not production activation. Ordinary CI checks the recorded report, source-pin and guard contracts; it does **not** silently claim to re-run external source or real model/device tests.

## Next engineering sequence

1. Use this hardened MIT/local-only/building SDK revision—not the old frozen one—for the application adapter.
2. Bind actual provider routing, exact-result human review and acknowledged audit persistence to ClaimTrace's current scoped APIs, preserving response contracts and source/grounding semantics. No remaining old direct-provider bypass may handle personal/unknown data.
3. Provision genuinely local model/runtime paths without changing storage/sign-in secrets; preserve OCR/media/speech, deterministic financial engines and honest unavailable/typed fallbacks.
4. Add encrypted capture-only outbox storage, serialized processing and server receipt/idempotency/reconciliation. Prove airplane mode, reload/restart, duplicate delivery, corruption and account/scope transitions.

**This pull/update changes source-pinned assessment tooling, tests and evidence only.** No application model endpoint, SDK dependency, secret, schema, migration or deployment is changed yet, and no real-data or insurer-release acceptance is asserted. The owner's licence choice and SDK activation update are recognised; there is no repeat request to choose a licence or unlock the SDK.
