# First application wiring: local SDK drafts

**Synthetic evaluation only. Not full migration, production approval or an installed model.**

The earlier inventory preceded this implementation. Its original 334-source/12-site snapshot (six product cloud-generation transport sites) is retained at `sdk-history/pre-wiring-ai-call-inventory.json`. The current reproducible inventory is `ai-call-inventory.json`.

## Subsequent Desk addition

The [Forensic Desk operator guide](FORENSIC-DESK-OPERATOR-GUIDE.md) records the later implemented exact-finding SDK review and encrypted capture-only outbox/static shell. The unfinished-offline statements below describe this earlier draft-only revision, not the later Desk. The existing claim-run narrative hold and unverified real-model/hardware/egress status still apply; whole-product migration is not complete.

## Implemented

- Actual, unmodified NahaLabs Intelligence SDK source at **8c8e136a17f61279322f545273cbb61659690d47**, not a replacement lookalike, is vendored under `vendor/nahalabs-intelligence/`. Full MIT notice and upstream metadata retained. `UPSTREAM.json`, the reviewed source pin and CI byte-hash/file-set checks cover the import. No upstream install hooks, dependencies, generated outputs or model bytes were installed.
- `server/freeModelChain.ts` preserves `FreeModelChainReply { text, provider, model, attempts }` and its call signature, but no longer has a cloud failover chain. Compatibility cloud helpers deny without emitting requests. Old `synthetic_external` and `approved_endpoint` modes are refused even with former acknowledgments, API keys and approval references.
- `rules_only` remains the default. Explicit `local_sdk` invokes the real SDK `createIntelligence({ product: 'claimtrace', ... })`, mandatory audit sink and local-only router. Only one local provider is supplied; `requireLocal: true`, `dataClass: 'evidence'` applies to **all** input, including unknown/free-form content. No regex or fictional-data checkbox can permit cloud routing.
- Only HTTP to literal loopback `127.0.0.1` or `[::1]`, an explicit port, and `/v1/chat/completions` is accepted. Credentials, query/hash, hostnames, remote IPs, redirects and HTTPS are refused. No client can choose the endpoint/model/approval reference. This is a server adapter: it never tells a browser to call localhost.
- Actual completion attempt, 20-second model signal, disconnect cancellation, 64,000-character prompt bound, 700-token request, 128-KiB response stream bound, UTF-8/JSON/output/model checks and 20,000-character result bound. Empty/malformed/missing/wrong-model responses are unavailable, not mock success. A process-local single-completion limit refuses overlap, with no queue/retry/fallback. Audit storage operations are awaited and may outlast the model deadline; this is not a distributed lease or complete resource-isolation solution.
- Authoritative workspace/actor context is captured after existing authentication, session and workspace middleware. It is checked before inference/audit/result release, with session revalidation and connection cancellation. SDK request/router/completion records are persisted through the selected workspace's **actual** `store.logAudit`; the pre-request write must succeed before inference and the completed-result digest must be acknowledged before returning text. Records retain the complete SDK metadata hash-chain entries, random per-request ID and SHA-256 of the result, not raw prompts or results. The SDK audit chain starts anew for each draft; it is not a restored global chain or an approval receipt.
- Insurance-team chat, regulatory research summaries, cosmetic investigation layouts and forensic drafts use the shared adapter, without changing response envelopes. Existing labelled deterministic sample chat stub remains test-only behaviour and does not claim SDK/model inference. Forensic text includes a host-owned unapproved-draft label.
- The former Gemini regulatory-feed generator is removed. The existing public RSS retrieval/cache path remains: actual fetched sources, real `source_mode`, no fabricated Google grounding or live-search citations from a local LLM. Retrieval still needs network. The legacy Gemini health slot is explicitly offline/disabled, not an external key/metadata request or a local-readiness claim.

## Important hold: claim-affecting model prose

`/api/claims/:claimId/agent-analyze` previously saved generated prose into the case brief. Its production wiring now injects `holdClaimAffectingModelReply`, so it retains the deterministic brief and existing pending/human-gated proposals instead of accepting an unreviewed local narrative. **No result is considered reviewed just because it passed through the SDK.** The adapter registers no action tools, refuses approvals and does not run agents or capture queue handlers. It cannot approve, reject, send, pay, record a fraud verdict or authorise a claim effect.

Existing host financial engines, amounts, proposal calculations and human-decision code were not delegated to a model. Free-form text is an unapproved draft, not verified evidence, legal advice or a financial source. Prompt instructions are not proof against hallucination. Exact-result/source-revision/reviewer/expiry binding and structured monetary-output rejection remain required before model output can acquire claim/Finance authority.

## Configuration (not enabled by this change)

Keep `CLAIMTRACE_MODEL_MODE=rules_only` until an operator has separately reviewed a FOSS model/runtime and its deployment. Synthetic test configuration shape:

```dotenv
CLAIMTRACE_DATA_MODE=synthetic
CLAIMTRACE_MODEL_MODE=local_sdk
CLAIMTRACE_LOCAL_MODEL_URL=http://127.0.0.1:8081/v1/chat/completions
CLAIMTRACE_LOCAL_MODEL_NAME=reviewed-model-id
CLAIMTRACE_LOCAL_MODEL_APPROVAL_REF=reviewed-runtime-record
```

The approval reference is a required non-secret operational record, **not a certificate or a bypass of release controls**. Nothing here downloads, installs, starts or certifies llama.cpp, a GGUF, a native binding or a particular model. A configured provider's `isAvailable()` permits an attempt; only an accepted HTTP completion establishes success for that request. No local service gives an honest unavailable result. The application still refuses non-synthetic data modes.

## Limitations and remaining work

- Literal loopback prevents this application transport from calling a cloud host, but **does not prove the local service cannot proxy cloud or emit telemetry**. Enforce deployment-level egress denial; review runtime/model FOSS rights, bytes/hashes, native libraries, hardware, memory limits, prompt logging and offline provisioning. No real model was run for these tests.
- The existing core workspace audit snapshot retains only the most recent **150 audit rows** (its optional database path differs). Its actual write acknowledgment is used; it is **not** a new production immutable/retention-complete audit journal, cross-process recovery mechanism or legal evidence store. No durable retry spool for failed SDK audit entries is supplied. Failed/ambiguous writes withhold the draft; they do not mean the original request never ran and must not be blindly replayed.
- Model prose can be wrong or contain invented monetary/legal assertions. Draft endpoints cannot be used as approved claim/financial inputs. Exact-result human approval is not integrated yet; the relevant case-writing model route stays held.
- Local media ONNX, OCR assets, browser Vosk and browser-selected TTS have **not** been relabelled as migrated to this text SDK. The QA model/remote specialist service is outside this product text transport and is not certified safe for personal data. Original inventory details remain applicable to those boundaries.
- **Offline encrypted field capture, app-shell availability, serialized receipt-bound upload, corruption/ambiguous-replay hold and airplane-mode/restart acceptance are still unfinished.** The SDK queue is deliberately not enabled as a substitute.
- `.env.example` now documents only the safe default and optional local configuration. Actual environment, running preview, deployment, manifests/lockfiles, secrets and database migrations were not changed. Historical delivery evidence describes its recorded revisions; changes here do not retroactively certify it.

## Verification

`server/localIntelligence.test.ts` exercises the actual SDK with synthetic provider responses, including real loopback HTTP cancellation and actual workspace audit reload. Facade/policy tests cover unchanged reply keys, zero cloud fallback even with legacy keys, missing scope, disabled legacy modes and the explicit claim-narrative hold. `tests/ci-gates/nahalabs-sdk-vendor.spec.ts` verifies the complete imported file set/MIT bytes against the reviewed upstream pin. The source inventory is regenerated without provider calls.

These are synthetic implementation checks, not real-model/hardware/offline/privacy/insurer acceptance. The earlier standalone SDK assessment remains a source-only baseline with its seven product controls pending; it is not silently rewritten into a product approval by this first wiring step.

### Recorded checks for this increment

| Check | Result | Scope/limit |
| --- | --- | --- |
| Full default unit/contract/CI-gate set, Node 24, sanitized synthetic environment | **1,783 PASS; 0 FAIL; 1 SKIP** (1,784 total) | Existing optional media-model test remains skipped; no installed real model assumed. Includes the 28 adapter tests, five facade tests and three policy tests. |
| Component suites, same safe environment | **259 PASS; 0 FAIL/SKIP** | No browser/hardware acceptance implied. |
| TypeScript | **PASS** | `tsc --noEmit`, project stack setting. |
| Whole-tree ESLint | **0 errors, 43 warnings** | Existing lint warnings remain; not a zero-warning claim. |
| Production npm licence scan | **PASS, 724 packages** | Vendored SDK additionally checked by pin/MIT CI tests and provenance register. Not clearance of every model/artifact. |
| Provenance completeness / strict legal clearance | **PASS / still BLOCKED** | 30 open review items; no production or legal approval inferred. |
| Wording / frontend build | **PASS / PASS** | Existing build-size/dynamic-import warnings remain. |
| Real stalled loopback stream deadline | **PASS, about 20 seconds** | Initially exposed a response-reader cancellation failure; explicit reader cancellation fixes it. This is an HTTP fixture, not native-model interruption/hardware proof. |

The unit/contract run uses `baselineEnvironment` and `unitFiles` from `scripts/run-test-baseline.mjs` to strip configured keys/services, force synthetic/rules-only defaults and isolate test data before invoking the standard test file set. No cloud generation, real claim import, deployment or migration was executed. The optional local fixture overrides are confined to tests. The existing preview processes were not restarted or represented as running this new opt-in model configuration.
