# NahaLabs Intelligence SDK / offline AI migration

> **Implementation update:** the first actual SDK-backed local text-draft adapter is now wired, with cloud transports retired and claim-run model narratives held for exact-result review. See [local draft integration](NAHALABS-LOCAL-DRAFT-INTEGRATION.md) for configuration, tests and remaining holds. The numbered inventory below records the **pre-migration baseline**, not the current transport count. Original machine inventory is retained at `sdk-history/pre-wiring-ai-call-inventory.json`; current inventory remains `ai-call-inventory.json`. Full human-approval/offline-field-capture/runtime acceptance is not complete.


Prepared 2026-11-29. **Step 1 completed as a source inventory; SDK replacement and offline capture are not implemented.** This is an implementing-agent review, not privacy/security/legal/Finance/insurer or release approval.

## Current status and precise dependency

**Access restored; SDK source reviewed.** Current owner-specified hardened baseline: `8c8e136a17f61279322f545273cbb61659690d47`, compiled and verified with **35 upstream tests PASS**. Actual MIT licence and ClaimTrace `building`/local-only/mandatory-audit-sink profile are confirmed; earlier UNLICENSED/frozen findings are resolved, with no repeat licence/source-paste request. The real APIs and16synthetic conformance probes are recorded in `NAHALABS-SDK-ASSESSMENT.md` and `nahalabs-sdk-assessment.json`:9controls pass,7remain ClaimTrace-side review/queue/runtime integration work. No application runtime replacement is claimed yet. The previous384b713 source pin and12-probe report are preserved under `sdk-history/384b713e40c06a4590871c43e2073f3ca06bb73e/`.

### Historical access request — resolved

Earlier **SDK_SOURCE_REQUIRED**: reading `Naha1981/nahalabs-intelligence` through the current GitHub connection returned `Resource not accessible by integration (repository)`. The product repository works; the connection does not currently grant access to the SDK repository. No credentials or SDK package were requested, guessed, installed or fabricated.

The following requested files are now available in the pinned source review (the earlier paste request is resolved):

- README/usage examples; `package.json` or `pyproject.toml`/requirements and lockfile; licence/NOTICE and version/commit identifier.
- Provider-router entry point/types and local provider implementation/configuration, with a working text-generation example showing returned metadata/errors.
- Human-approval API and audit/persistence implementation, including approval, denial, expiry and transaction/failure examples.
- Any offline/outbox implementation and tests; local model loading, artifact licence/digest, hardware/runtime and installation instructions.

Do not include API keys, passwords, private signing/encryption keys or claimant data. The SDK may be JavaScript, Python or another language; the product adapter boundary will depend on its real API. A proposed adapter here is not a substitute SDK.

## 1. Every current model-call path found

`ai-call-inventory.json` is the machine-readable inventory, with source lines, invocation anchors and all scanned owned-source hashes. `node scripts/ai-call-inventory.mjs` prints it without making network/model calls. Scope includes application-owned TypeScript/JavaScript/Python, browser components, development scripts and staging code, excluding tests/vendor/generated files. Static scanning plus source review cannot see inside external services, dependencies or dynamically injected implementations; those are identified separately below.

### A. Cloud text-generation transport sites (six code sites, seven configured destinations)

| ID | Source site | Provider route today | Inputs / output contract to preserve | Required migration |
| --- | --- | --- | --- | --- |
| C1 | `server/freeModelChain.ts`, `geminiFreeSummary` → `ai.models.generateContent` | Gemini SDK, model literal `gemini-3.5-flash-lite` | Prompt string; returns model text string to the shared chain. | Replace SDK transport behind common provider-router adapter; no cloud fallback for sensitive/unknown input. |
| C2 | `server/freeModelChain.ts`, `runFreeModelChain` → `fetcher(option.url, …)` | One loop with Groq `openai/gpt-oss-20b` and OpenRouter `google/gemma-4-31b-it:free`; then C1 fallback | Prompt/system messages; returns `FreeModelChainReply {text, provider, model, attempts}`. Provider literals are source configuration, not claims that those models are available/licensed/approved. | Route through actual NahaLabs router, retain reply shape/errors/timeouts, enforce local-only independently of configured keys and failover. Free-tier flags do not satisfy open-source policy. |
| C3 | `server/modelPolicy.ts`, `approvedEndpointReply` → `fetcher(url.toString(), …)` | Operator-allowlisted OpenAI-compatible endpoint; HTTPS can still be remote | Prompt plus configured system/model; returns shared reply with optional `approval_reference`. | Preserve shape but bind data classification to local/cloud policy. An endpoint approval reference is **not human approval of a generated claim result** and is not proof of local inference. |
| C4 | `server/insuranceTeam.ts`, `teamModel` → `fetch(…/chat/completions)` | Direct Gemini-compatible HTTP call; then C2/C1, or C3 when configured | Specialist instructions, selected sample case including amount/alias, user question/history, teaching notes, handoffs; `{text,provider,model,attempts}`. Test-only deterministic stub is separate. | Remove this direct-provider bypass as part of SDK migration, preserve chat output while marking any claim-affecting draft pending SDK human approval. |
| C5 | `server.ts`, `GET /api/ai/regulatory-feed` → `ai.models.generateContent` | Direct Gemini `gemini-4-hydrogen` with Google Search grounding | Topic/date prompt; response text plus candidates/grounding metadata → parsed items, source URLs and search queries. RSS fallback exists. | Router needs equivalent provenance capability or retain independent official/RSS retrieval plus local summarisation. **Do not fake Google grounding fields or silently replace cited retrieval with uncited completion.** The external source feed itself cannot be fresh offline. |
| C6 | `server.ts`, `POST /api/ai/forensic-brief` → `ai.models.generateContent` | Direct Gemini `gemini-4-carbon` / high-thinking option | Complete selected recovery record, deterministic triage and evidence JSON; returns `{ok, model, draft_disclaimer, text}` after audit. | Treat as sensitive regardless of sample labels: local-only. Preserve deterministic triage outside the model. SDK human approval and bound audit required before any decision-affecting use; the existing counsel-review disclaimer alone is insufficient. |

### B. Product entry points using those transports (do not miss these when replacing the shared chain)

| Entry point | Current invocation / data | Result/effect boundary |
| --- | --- | --- |
| `POST /api/claims/:claimId/agent-analyze` | `server/claimAgentAnalysisHttp.ts` invokes injected `runFreeModelChain` with `buildClaimAgentModelPrompt`; wired in `server.ts`. Used by `ClaimsAgentSidebar` and `AgentAnalyticsDashboard`. | Deterministic brief/proposals computed first; optional narrative replaces narrative text. Records run plus pending human-gated proposals/audit. Existing human proposal review is **not** the requested SDK approval integration. Narrative must not feed unreviewed decision facts or model monetary figures. |
| `POST /api/claims/:claimId/investigation-surface` | `server/sourceInvestigationHttp.ts` invokes injected `runModel`, wired to shared chain. Only category tokens and source counts go to model. | Model selects allowlisted panel enums only; host owns facts and money; no store commands/audit append here. This cosmetic layout is not a claim-decision capability and must remain so. Rules-only/no-call/fallback explicitly labelled. |
| `POST /api/ai/regulatory-search` | `server.ts` calls shared chain after fixed official-source retrieval and local PDF text extraction. `safeResearchQuestion` reduces raw query to public statutory topics/section. | Returns source-cited research text/model/provider plus audit event. Public template/retrieval may qualify for cloud only after FOSS/provider clearance; applying advice to a claim still needs human review. Not a current-law guarantee. |
| `POST /api/insurance-team/chat` | `server/insuranceTeam.ts`, injected/default `teamModel` as C4. `BotGroupChat` and group-room turns use it. | Ordinary chat, notes/history/handoffs and fictional cases; not a durable SDK review/audit workflow. Regex/fictional checkbox do not reliably exclude personal names or medical narratives. |
| `GET /api/ai/regulatory-feed` | C5 directly. | Parsed feed/cache/audit; network source retrieval has separate offline freshness limits. |
| `POST /api/ai/forensic-brief` | C6 directly. | Draft response/audit, no SDK result-approval binding today. |

### C. Local model inference and voice output (also inside migration scope)

| Source | Invocation | Present behaviour and required work |
| --- | --- | --- |
| `server/mediaCheck.ts` | `ort.InferenceSession.create` then `session.run` over decoded frames | CPU-local ONNX media model. Consumed by `server.ts` evidence ingest (`mediaCheckEvidence`); scores are human-review leads, not fraud verdicts. Preserve `MediaCheckResult` and unavailable path. Artifact/runtime licence, provenance, installation and multimodal SDK support are not established by a text router. Model absence currently yields unavailable/skip, not a fake score. |
| `server/documentClaimsParse.ts` | `createWorker('eng')` then `worker.recognize` | Local Tesseract OCR over image bytes, returns text/TSV-derived columns used by `documentToRows`, intake and upload store. Engine/worker/language assets must be pre-provisioned from reviewed local paths; default asset fetching is not offline readiness. Preserve OCR/table review, not model-authored financial interpretation. PDF text-layer extraction itself is deterministic, not an AI call. |
| `src/lib/voice/voskTranscriber.ts` | `Vosk.createModel`, `KaldiRecognizer`, `recognizer.acceptWaveform` | Browser-local speech recognition used by `VoiceCommandPanel` and `VoiceMic`; same-origin engine/model assets, raw audio stays in the tab in this code path. Initial asset delivery/caching, device capability and rights still need proof. A server-side local model is not usable by a disconnected handset unless its model/runtime is installed on that handset or reachable local network. |
| `src/components/VoiceCommandPanel.tsx` | `window.speechSynthesis.speak(new SpeechSynthesisUtterance(…))` | Browser-selected speech output, not an LLM. The code does not require `voice.localService`, so do not claim local-only TTS. Restrict to an installed local voice or disable spoken output if none; typed/readable output must remain. Current input is a command preview, not a verified safe sink for future claim narratives. |

### D. Adjacent/external paths that cannot be ignored

- **Provider health probe:** `server/healthMonitor.ts` calls Gemini model metadata by HTTP GET. No prompt/generation, but still external traffic and a key dependency; offline health must report local model state, not falsely require Gemini for an offline installation.
- **Development QA model:** `scripts/qa-gate/runner.py` creates an OpenHands `LLM` using `QA_MODEL` (default cloud Gemini), then runs a tool-using conversation. Terminal/file outputs can enter that context. This is not product claim AI but must not be used on real claim-bearing workspaces under the new rule. Source review only; script and legacy credential fallback were **not executed or accessed**.
- **Private hosted specialist runner:** `server/workforce.ts` forwards synthetic jobs/pages to a private remote review service; `staging-synthetic/src/queue.js` stores/leases jobs and accepts external results. The actual Claims-Agents model implementation is outside this checkout, so its provider/SDK/privacy properties are **unknown**, not certified local. Existing server recomputation suppresses raw model amounts; keep it. A server/cloud queue is not a handset's offline capture queue.
- **Hosted browser executor:** `server/hostedExecutor.ts`, `portal-runner/*` run bounded browser tools/CI jobs, not an in-repo model inference transport. Preserve human checkpoints; any off-repository planner connected later needs its own router/privacy/approval review.
- **Deterministic/sample "AI" surfaces:** `server/agentsApi.ts`, `server/synthChat.ts`, `src/lib/agent/groupRoom.ts`, `src/lib/engine/claimsAgents.ts`, local layout planner, document rules and financial engines include deterministic responders/checks. They do not become offline LLM inference just because a UI calls them agents. Do not replace exact arithmetic with model generation or label a stub as SDK execution.

## 2–7. Binding plan once the real SDK source is supplied

These are the user's requirements expressed as implementation acceptance criteria, **not completed controls or a separate replacement SDK**.

### Step 2 — provider router, same contracts

Use a product-owned compatibility facade backed by the **actual** SDK. Keep existing HTTP request/response envelopes and the shared `FreeModelChainReply` callers while migrating every C1–C6 direct-provider path. Preserve source/grounding semantics and honest errors. Specialized OCR/media/voice interfaces need real SDK capability inspection, not passing binary data to a text-only API. No hidden direct provider SDK/HTTP or QA/hosted-runner bypass remains in an approved offline profile. Add a regression gate enumerating all model call sites after replacement.

### Step 3 — privacy route is enforced, not guessed

- **unknown → local-only**. Claim/case/documents/attachments, beneficiary/deceased aliases or names, medical information, IDs, bank/account data, free-form notes, histories, handoffs and transcripts default local-only by trusted server purpose and lineage, including derived summaries/embeddings.
- No cloud fallback when the local provider is missing, busy or offline. Return unavailable/pending locally; never silently send sensitive input elsewhere. A user checkbox, display role, SDK label or key presence cannot override this.
- Public cloud allowance is restricted to trusted non-personal templates or reviewed public-source records, with an explicit allowlisted FOSS provider/model policy and full runtime/transitive egress controls. Regex absence is not a non-personal certificate; even a public document can contain personal data.
- "Local" means inside the approved insurer/device boundary with no model telemetry, prompt logs, remote embeddings, tool calls or model-service upstream fallback that exports personal data. A loopback URL alone cannot prove the service does not proxy cloud. Review local runtime deployment/network configuration.
- New user instruction is stricter than the existing `approved_endpoint` and `synthetic_external` modes. Those paths are **not already compliant**. Do not enable either as a shortcut to offline AI.

### Step 4 — human approval and audit before claim effects

Require the SDK human approval step for each claim-affecting result, linked to exact tenant/claim/source revision, model/version, result digest, purpose and authorised reviewer. Existing core proposal review and SDK review must integrate, not duplicate approvals that can diverge. Store no automatic fraud verdict, rejection, payment, notice or external release. Bind approval expiry, changed/revoked sessions, stale sources, rejection and maker/checker rules. Audit pending/approved/rejected/expired/failed transitions without raw personal prompts or secrets. Approval/audit failure means no authorised effect; handle ambiguous persistence by reconciliation, not blind retry. SDK calls alone cannot supply application object-level authority.

### Step 5 — deterministic money

Existing integer/decimal-safe financial engines and verified-source arithmetic remain authoritative. Models can explain a supplied calculation as an unapproved draft but cannot write amounts, rates, balances, recoveries, prevention, bank matches, fees or recognised savings. Structured outputs and downstream adapters must reject/suppress monetary fields from model results. Formatting or a model-supplied citation is not verification. Keep existing original payout, suspected/legally recoverable principal, demand, receipt, cash, costs, reversals and prevention categories distinct.

### Step 6 — actual offline field-capture queue

Current `public/sw.js` and `public/service-worker.js` **self-remove and clear caches**; there is no functioning app-shell offline worker or durable claim-capture outbox. Existing browser chat notes and remote workforce queue do not satisfy this requirement.

Build a dedicated capture-only outbox, not automatic replay of decision/payment/approval commands:

- Reviewed app-shell/model provisioning; first-use offline behaviour explicit. Offline capture must work even when local generative inference is unavailable.
- Encrypted local attachment/text storage with reviewed device/user key lifecycle (not persistent raw secrets alongside ciphertext), tenant/user/purpose/claim scope, retention, storage quotas and an explicit device-sharing/logout policy. No blanket authenticated API cache.
- Transactional capture IDs/digests, cross-tab leases, bounded queue/bytes and per-device sequence; explicit pending/sending/acknowledged/conflict/held states, corruption/quota errors and accessible pending counts.
- Reconnect with **fresh authentication and authority checks**; exact server idempotency receipts before deleting local data. Duplicate/offline/restart/out-of-order delivery tests. An ambiguous server write is held for reconciliation, never labelled synced or blindly replayed.
- Human approval is online/current-authority before a decision effect; reconnect does not auto-approve queued AI results or change financial records. A captured file is not automatically authentic/court-ready merely because it has a digest.
- Simulate airplane mode, page reload and device/browser restart in tests, not only `navigator.onLine=false`. Prove no sensitive cloud request occurs with network available or unavailable.

### Step 7 — free and open-source, not merely a free endpoint

Review SDK code plus licence, transitive dependencies, local runtime, model weights/tokenizer, OCR/ASR/TTS assets, redistribution/commercial-use rights, offline installation/update integrity and representative hardware. No paid API dependency or trial quota is an offline/FOSS solution. Existing Gemini/free-tier chains are legacy inventory, **not accepted choices under this request**. Do not automatically download large or previously held model/native assets before rights/security review. The existing provenance hold is not waived by adopting the owner's SDK.

## Validation in this increment

Six new inventory checks pass within 95 focused checks (including the selected-claim source integration and persistence/shipment readiness gates); TypeScript and targeted ESLint pass. The initial inventory covered333tracked owned source files; it now covers334including the offline SDK assessment tool. It identifies 12 inference/adjacent invocation sites: six cloud-text transports, three local inference paths, browser speech output, provider metadata and development QA. The inventory script/tests check reproducibility, invocation sites, local/remote distinctions and explicit incomplete-control flags without running AI, reading credential values, provisioning models or contacting external services. Existing runtime files are unchanged by this inventory increment. PR #54's selected-claim integration has separately passed CI and merged; that merge does not provide SDK or offline acceptance.

**Next executable dependency:** bind this hardened SDK revision into ClaimTrace with exact-result review/audit and encrypted, receipt-bound capture controls, preserving deterministic finance and existing inputs/outputs. Licence and SDK-profile activation are resolved. Source access is no longer a blocker. The remaining product shipment requirements in issue #47 remain in scope; this is not a reduced dummy-only substitute or an unapproved migration.
