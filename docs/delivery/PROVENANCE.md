# Prompt 2 — agent/computer-use and software provenance audit

**Audit/register implementation: complete and tested. Prompt 2 release/provenance decision: BLOCKED pending the material source-rights and distribution reviews below.** This is not a legal opinion, commercial licence clearance, security certification, model validation or production approval. The owner's latest instruction defers map fixes to final hardening; no map failure has been relabelled a pass.

## Scope and reproducibility

Source working tree: `01cbecb8c0365f12a26bd10e43b616505bf466f0` on `arena/d4ca1e25-claim-trace`. At entry, local Git metadata pointed to the session base while every one of the 706 files in the previously pushed branch matched the workspace exactly. After checking hashes and confirming no staged edits, local metadata was aligned to that existing pushed branch with `git reset --mixed origin/arena/d4ca1e25-claim-trace`. No file contents were discarded or overwritten by that alignment.

The [machine-readable register](provenance.json) contains:

- **21 component records**, each with purpose, paths, source URLs, revision or explicit unknown, licence/notice requirements, modifications, use/data access, security risk, evidence, review status and remediation.
- **53 direct dependency declarations** across all three tracked npm manifests (root, portal runner, synthetic staging), with exact resolved versions, requested ranges, licence metadata, integrity and registry URL.
- **1,247 lockfile package records** across those three scopes, including development/optional entries and duplicates between scopes; this is not a count of unique or deployed production packages. Every lock is hashed and its unknown/custom/copyleft metadata is separately listed for review.
- **Nine tracked speech/OCR/worker artifacts and notice files**, SHA-256 pinned and tied to components. Static graphics and captures are separately flagged for rights review; the artifact hash check does not claim to cover every image or model downloaded at runtime.

`provenance_status` means `verified` (specific identity reproduced/compared), `declared` (comments/package metadata/local history only), or `unknown`. It is distinct from licence approval. `review_status` is `documented`, `manual_review`, or `blocked`. There are currently **28 open review entries**: 20 component reviews and eight lock-metadata review entries (some duplicate dependencies across scopes). These are not 28 proven licence violations.

Git history was deepened by a bounded 150 generations, yielding 242 reachable commits; **history remains shallow**. No branch was created, switched, renamed, merged or force-pushed. Earlier inaccessible history/source archives are not inferred from current names.

## Findings and evidence

### Computer use, OpenManus and agents

1. `8e4bed448c2e4ca655ea1e9732484e48fdd22aa3` introduces the in-browser portal adapter and practice portal; its message describes an OpenMausBot hosted slot. `src/lib/agent/portalAgent.ts` currently distinguishes an embedded practice connector from a hosted insurer slot awaiting configuration. A slot/name is not an imported runtime or proof of original clone lineage.
2. `2c5d02e994f23e1dbb91bdb4d80142d191358424` imports `portal-runner/` from a recorded `review/execution-27nov` build. README/header refer to an earlier `claims-worker-step1` source and base `2607629`; that base did not resolve in inspected history. The exact source/rights chain to that earlier build remains unknown.
3. `portal-runner/computer-mcp.mjs` is byte-identical to its imported version at `2c5d02e`: SHA-256 `9fcead66c7ee8421b4a11e3742f18259e69d15dae573253751b3f30b2c2455e5`. It implements newline-delimited JSON-RPC (`initialize`, `tools/list`, `tools/call`) itself over Playwright; no separate MCP SDK package is declared in its lock. It is **not** thereby proven to derive from OpenManus. Locked `playwright-core/browsers.json` declares Chromium/headless-shell revision 1255 (159.0.8154.6) and its separate FFmpeg helper revision 1013. These are expected download builds, not installed/deployed binary verification; the helper needs a separate binary/source/notice review from `ffmpeg-static`.
4. Source inspection identifies loopback portal guarding, request-write denial, assigned synthetic cases, allowlisted draft fields/buttons, checkpoint hashes and human-approval tokens. Read-only capture mode has separately configured remote origins. These are inspected controls, not a current browser isolation/penetration-test result. A comment references `src/lib/engine/captureExecutor.ts`, which is absent; no shared-module implementation is inferred from that stale comment.
5. GitHub metadata for candidate [FoundationAgents/OpenManus](https://github.com/FoundationAgents/OpenManus) reports MIT. Neither that fact nor a search result named OpenManusBot establishes that this code was copied from that repository. Do not assign that MIT licence to ClaimTrace or remove functionality based on an unproved lineage.
6. `server/freeModelChain.ts` records adaptation from `naha-shield-claims`; provider endpoints, specialist chat, in-tab tools and hosted-worker boundaries were inspected. No provider, portal, insurer account or credential was exercised. Model/free-tier service terms are separate from SDK copyright licences.

**Material hold PROV-01:** obtain the actual original clone/source archive and exact upstream commits, preserved notices and modification record. Local import commits are known; earlier rights are not. The application has no general root LICENSE; `private:true` and a third-party NOTICE do not grant rights to every copied source file. This is an unresolved rights question, not an assertion that private commercial code must be open-sourced.

#### Subsequent implementation note — 20 December 2026

- The current ClaimTrace branch `feature/lawrence-openmausbot-runtime` adds `server/openmausbotMcp.ts` and `src/components/agentOps/OpenMausBotWorkspace.tsx`. This is an official OpenMausBot stdio-MCP client and insurer-facing control screen; it does **not** vendor, clone or redistribute the OpenMausBot application source.
- The bridge calls the documented `get_system_health`, `list_bots`, `create_bot`, `get_bot_messages`, `create_task`, `switch_task`, `send_bot_message` and `wait_for_conversation` tools. Pairing credentials are server-side and bound to one insurer tenant/deployment. Conversation reads, task dispatch and status reads write ClaimTrace audit metadata; raw chat text and credentials are not put in those ClaimTrace audit events.
- The upstream MCP interface does not provision a cloud computer or administer browser/app grants. Those controls remain in the insurer's separately provisioned OpenMausBot workspace, which ClaimTrace opens at the configured workspace origin. The integration is not connected to a live insurer runtime until that workspace, CLI, paired token, computer, browser, model and approvals are configured and verified.
- The public OpenMausBot repository's current core licence is Apache-2.0. Its `LICENSING.md` separately states that `enterprise/` components carry different production and third-party hosting/white-label terms, and the project's product names are trademarks. This implementation calls the public MCP interface only; it has not copied `enterprise/` code or claimed an OpenMausBot commercial licence. Obtain any needed hosting/partner permission before bundling or offering upstream product services to third parties.
- The pre-existing portal runner remains a separate synthetic/loopback component. The new runtime bridge does not resolve PROV-01's unknown ancestry for that runner and must not be used to infer it.

This implementation note is source inspection only. No insurer endpoint, paired token, provider, computer, browser session, live portal, deployment, or real claim data was used to validate the bridge.

### Python agents and document processing

- `scripts/qa-gate/runner.py` imports OpenHands SDK terminal/file-editor tools and can call an external model and write event logs. Its README installs **unpinned `openhands-ai`** and `agent-client-protocol<1`; there is no reproducible Python dependency/model lock here. The source contains a historical credential-file fallback, which was not read or used. A no-edit prompt is not an execution sandbox. Introduction: `2a1dad2890789032eb725a7f9a2c3ba0efced04d`.
- Current PyPI metadata identifies the OpenHands repositories and reports MIT for current `openhands-ai`; this does **not** establish the package/version/licence of a historical installed `openhands.sdk` environment. `openhands-sdk` is a distinct distribution. No Python agent was installed or executed.
- `document-lab/parse.py` imports Docling and saves page/bbox/text-block outputs from fictional documents. Introduction: `fa6f8087af082c8cb40c43af075de27b2f48394d`. No requirements/pyproject lock pins that experiment's package/model environment. Current Docling PyPI metadata reports MIT but cannot retroactively identify the experimental runtime or model weights. The experiment is not evidence of a completed production integration.
- Whisper is not present as a locked package in the inspected manifests. Do not call the current Vosk workflow Whisper or claim an approved-but-unverified integration is built.

**PROV-02:** lock and inventory the actual Python agent/Docling distributions, tool dependencies and model revisions; separately review terminal/file/secret access and prompt/log egress before insurer use.

### Exact browser-asset identity checks

- **Vosk:** fetched npm metadata and archive for `vosk-browser@0.0.8`; verified downloaded archive SHA-512 against registry integrity. `package/dist/vosk.js` exactly equals the tracked bundle, SHA-256 `29504515526e974f4cb053cf08811c4de5fb2a74007c0a5a957db50eaa8d5d0c`. Existing Apache COPYING and extensive Kaldi/CLAPACK/libarchive/etc. NOTICE remain unchanged. No speech/model accuracy claim follows.
- **PDF.js:** rebuilding locked `pdfjs-dist@6.5.438`'s `legacy/build/pdf.worker.mjs` with `esbuild@0.28.0`, `bundle:false`, `minify:true`, `format:'esm'`, `legalComments:'eof'`, produced exact tracked bytes, SHA-256 `cb04499ed44bf1296c5ef5918a7a32cc31908e2507734988f5a78023efdd4504`. This confirms generated-source identity, not a complete bundled-notice distribution review.
- **MapLibre:** tracked `public/maplibre-worker.mjs` exactly equals locked `maplibre-gl@6.19.0/dist/maplibre-gl-worker.mjs`, retaining its BSD header. Only identity was audited; maps were not fixed, exercised or cleared.
- **Speech model/OCR:** local `vosk-model-small-en-us-0.15.tar.gz` and `eng.traineddata` are hashed, but their exact upstream artifact identities/rights were not independently verified. A filename, local copyright statement and local hash are not upstream provenance proof.

**PROV-03:** finish model/data-specific licence and source identity verification and package all applicable parser/font/bundled-library notices. Root font summaries do not replace full OFL/Bitstream/Arev terms. Root and nested dependency metadata with `UNKNOWN` or `SEE LICENSE` are explicit review items, not silently cleared. Installed `parse-cache-control` has a licence file despite absent lock metadata; `buffers` lacks a licence field and needs source-rights review. JSZip's dual expression is not a blanket GPL conflict; record a qualified licence election/review.

### Video, fake-media model and other redistributed content

- `ffmpeg-static@5.3.0` declares **GPL-3.0-or-later**; its package config names binary release `b6.1.1`. Actual installed/deployed FFmpeg binary, build configuration, codec libraries, digest, corresponding source and distribution arrangement are not established by the diagnostic installation. Existing NOTICE acknowledges a GPL build, but neither that sentence nor subprocess separation proves compliance. **GPL is not a blanket ban on commercial use**, and this audit makes no determination that a particular combined work must have a particular licence.
- `canvas@3.2.3` has MIT wrapper metadata, but actual native Cairo/Pango/etc. builds require their own binary/source/notice inventory; clean native installation remains unverified.
- **Media model (updated 18 Dec 2026, docs/ai/MODEL_INTEGRATION.md):** `scripts/fetch-models.mjs` (with `fetch-media-model.mjs` as a wrapper) now requests `buildborderless/CommunityForensics-DeepfakeDet-ViT` at immutable revision `ac6ee457bea904a373065754107451793b56db00` (the corrected July 2026 single-logit export, not `onnx_legacy/`), checks size 87,442,080 bytes and SHA-256 `a42c7d740fbb345ba9a26d469b22f301d73089ce3c6da993877ed2b6965a8ba1` before an atomic rename, and the server re-checks the digest and ONNX inputs/outputs before first use. The pinned model card states MIT (© 2025 Jeongsoo Park; Borderless/Ethix). Training-data rights, the FP32/INT8 comparison and real-weight inference were **not** established: the weight host was unreachable from the integration sandbox, so no weights were downloaded or executed. Installation is opt-in per service (`CLAIMTRACE_MEDIA_MODEL_INSTALL=true`); the hold below stays open. Prior multi-generator detection limitations remain leads-for-review limitations, not fraud verdicts.
- **Retrieval model:** `sentence-transformers/all-MiniLM-L6-v2` (Apache-2.0) pinned at `1110a243fdf4706b3f48f1d95db1a4f5529b4d41`; `onnx/model.onnx` SHA-256 `6fd5d72fe4589f189f8ebc006442dbb529bb7ce38f8082112682524616046452` and `tokenizer.json` git blob `cb202bfe2e3c98645018a6d12f182a434c9d3e02` verified byte-for-byte. Not tracked in Git; installed only with `CLAIMTRACE_RETRIEVAL_MODEL_INSTALL=true`; service off by default. Registered as component `retrieval-model` (`manual_review`).
- D3/Fabric npm versions/licence metadata are recorded; installed packages do not prove every approved evidence-workspace feature is implemented. Static logos/pasted reference assets have unresolved authorship/rights. Existing map landmark capture provenance is preserved and is not live claimant-address evidence.
- Existing design-guidance MIT notice remains verbatim. No licence was assigned to book content or unknown artwork. n8n was neither installed nor added.

**Material holds PROV-04/05:** establish actual FFmpeg binary/build/source-obligation compliance and pin/review exact media-model weights and terms. Do not silently remove these features, loosen model thresholds or assume a free download/child process resolves licensing.

## Guardrails added

`node scripts/check-provenance.mjs` validates register completeness, all tracked npm workspace manifests and exact lock/direct-package snapshots, required component fields/source URLs/notice paths, and every tracked high-risk speech/OCR/worker artifact hash. It rejects missing entries, drift, duplicate IDs, unsafe file paths and banned licence metadata. New tracked high-risk artifacts must be registered. It requires no network, provider key, Python runtime or native model.

**Important:** ordinary mode can exit 0 when a complete register honestly lists unresolved issues. Its output explicitly says **NOT legal clearance or release approval** and `releaseCleared` is always false. `--strict` exits **2** while any review is open. The CI step checks completeness, not human approval. Neither mode changes or bypasses `server/releasePolicy.ts` or the promotion locks. Unknown upstream rights must not be "fixed" by inventing licence metadata or deleting the review entry.

## Tests and exact commands

All commands ran at repository root. Node execution uses the existing project-compatible 24.13.0 wrapper. A fresh `npm ci --ignore-scripts` installed dependencies for diagnostic source/unit checks; **native install hooks were intentionally not run**, so no clean/native/media-runtime success is claimed. Exact totals are not carried over from prior turns.

| Exact command | Exit | Actual result |
|---|---:|---|
| `npm exec --yes --package=node-linux-x64@24.13.0 -- npm ci --ignore-scripts` | 0 | Diagnostic installation only; npm reported dependency advisories; no remediation or clean-native claim |
| `npm exec --yes --package=node-linux-x64@24.13.0 -- npx tsx --test tests/ci-gates/provenance.spec.ts` (before implementation) | 1 | Expected red: missing checker module |
| Same focused command, first implementation | 1 | Checker caught a stale `captureExecutor.ts` path; corrected the register to existing executor paths, preserving the missing-module finding above |
| Same focused command, final | 0 | **5 passed**, no skips; includes mutation tests and strict-review refusal |
| `npm exec --yes --package=node-linux-x64@24.13.0 -- npm run lint` | 0 | Typecheck passes |
| `npm exec --yes --package=node-linux-x64@24.13.0 -- npm run lint:eslint` | 0 | 0 errors, 37 warnings |
| `CLAIMTRACE_DATA_MODE=synthetic CLAIMTRACE_MODEL_MODE=rules_only npm exec --yes --package=node-linux-x64@24.13.0 -- npm test` | 0 | **608 total: 607 passed, 0 failed, 1 skipped** (existing media/model-runtime skip) |
| `npm exec --yes --package=node-linux-x64@24.13.0 -- npm run build` | 0 | Build passes; large-chunk/mixed-import warnings remain |
| `CLAIMTRACE_DATA_MODE=synthetic CLAIMTRACE_MODEL_MODE=rules_only npm exec --yes --package=node-linux-x64@24.13.0 -- npm run test:acceptance` | 0 | 38 passed, 6/6 software invariants; not insurer/Finance acceptance |
| `npm exec --yes --package=node-linux-x64@24.13.0 -- npm run check:licenses` | 0 | Existing scanner: 724 production packages, no banned-pattern matches; not a binary/model/source-ownership audit |
| `npm exec --yes --package=node-linux-x64@24.13.0 -- npm run check:wording` | 0 | 103 files checked |
| `npm exec --yes --package=node-linux-x64@24.13.0 -- node --test portal-runner/tests/*.test.mjs` | 0 | 6 approval/security unit tests passed; not browser end-to-end proof |
| `node scripts/check-provenance.mjs` | 0 | Completeness PASS, 28 open review items, no clearance |
| `npm exec --yes --package=node-linux-x64@24.13.0 -- node scripts/check-provenance.mjs --strict` | 2 | Intentionally BLOCKED by unresolved reviews |

Browser E2E, `test:all`, `gate:lock`, `gate:promote`, OpenHands external-agent execution, model downloads/inference, real microphone, provider/portal accounts and customer acceptance were **not run in this audit**. Maps are explicitly deferred by the owner, not passed. Previous browser/release-gate failures remain historical evidence in Remediation 02; those counts are not presented as new-run results. No human or legal signoff is claimed.

## Changes, review and rollback

Changed files are limited to the provenance register/report, checker/tests, CI completeness step and delivery ledger/owner-instruction updates. No application/agent implementation, vendor payload, NOTICE, dependency/lockfile, release policy, model threshold or customer-data path was changed. Generated acceptance reports are restored rather than committed. No credentials or original private source were uploaded to an external service for this audit.

Manual actions: owner supplies the original agent source/rights chain; a qualified reviewer resolves exact distribution/model obligations; engineering locks actual Python/model/native build environments and assembles required notices/SBOM. The material unknown-source/FFmpeg/media-model holds are separate from the deferred maps and prevent claiming Prompt 2/release clearance. Do not start Prompt 3 as if these reviews passed.

Rollback after review: revert this bounded provenance-audit commit (new files, its CI step and ledger updates). There is no database migration, infrastructure change, production deploy, DNS change, customer import, portal submission, claimant contact, payment or recovery demand to reverse. Keep the earlier source/guard/test baseline intact.
