# Hugging Face model integration: audit (stage 1)

Date: 18 December 2026. Starting point: `main` at `4feeebfd10692e9a52a0202f8df2b96f6505b380` (PR #100, live on `claimtrace-test`, build `B8dt5OLl`). All work used synthetic data only. No insurer data was read and nothing was sent to an outside model.

## Baseline on the starting commit

The baseline ran on a clean worktree of `4feeebf`. It used Node 24.13.0 and `npm ci --ignore-scripts`, then ran each install script by hand. The canvas native build could not run here, because nodejs.org and GitHub release downloads are blocked in this sandbox. The external-research workspace was installed with `npm ci --prefix external-research`, the same as in CI.

| Check | Result |
|---|---|
| `npm test` | 2,789 tests: 2,782 pass, 0 fail, 7 skipped (330 s). The skips are opt-in tools, the PostgreSQL-only tests and the model-present media test. |
| `npm run lint` (tsc) | pass |
| CI gates `tests/ci-gates/*.spec.ts` | 479 / 479 pass |

A first run without the external-research install had 2 file-level failures (`robots-parser` was missing). That was an environment issue, not a code issue. CI installs this workspace.

## Findings that change what ships

1. **The deployed media check could never run.** Nothing in the Render build fetched the DeepfakeDet weights. `scripts/fetch-media-model.mjs` said "Used by the Docker build", but the repo has no Dockerfile. No `render*.yaml` file or `package.json` script called the script, and `models/` is gitignored. Every deployed media check therefore answered "unavailable". **Fixed:** `npm run build` now ends with `node scripts/fetch-models.mjs --build`, which installs a pinned model only when the service sets its install setting (see MODEL_INTEGRATION.md).
2. **The downloader followed `main`, did not check the file and wrote it non-atomically.** It downloaded `resolve/main/onnx/model.onnx` with no checksum, using a single `writeFileSync`, and skipped the download whenever a file already existed, so a cut-off download would have been kept. **Fixed:** the revision is pinned, size and SHA-256 are checked, the file is written to a temporary name and renamed into place, and an existing file is checked again.
3. **The server loaded any file at the model path.** There was no digest check and no input/output check, so a withdrawn two-class export (`onnx_legacy/`) would have produced plausible-looking numbers. **Fixed:** the server checks the digest and the ONNX inputs and outputs before first use.
4. **Provenance hold PROV-05 stays open.** The register asked for "pin immutable weights revision and digest with reviewed licence/provenance". The revision and digest are now pinned and recorded. The rights review of the training data and the FP32/INT8 comparison on reviewed media remain owner work, so the component stays `blocked`. For that reason the model is not installed by default. Installation is a per-service decision.
5. **`src/lib/engine/timers.ts` was edited despite the do-not-edit rule.** AGENTS.md has listed it as do-not-edit since `e354608` (11 Dec). Commit `4dc5bb4` (17 Dec, "Home and 'Needs your OK' froze the browser…") changed it anyway: a performance rewrite of the business-day clocks, checked against the original day-by-day method in `timers.speed.test.ts`. This branch does not touch it. The owner should either confirm that change or restore the file.

## 1. AI capability inventory (what exists today)

| Capability | Where | Runtime | Default |
|---|---|---|---|
| Rules engine: risk, leakage, duplicate payment, document intelligence | `src/lib/engine/*`, `src/lib/document-intelligence/rules.ts`, `server/leakageJob.ts`, `server/lookbackLab*.ts` | Deterministic TypeScript; worker threads for large files | On |
| Text drafts through the NahaLabs SDK | `server/localIntelligence.ts`, `server/modelPolicy.ts` | Loopback LLM (`CLAIMTRACE_MODEL_MODE=local_sdk`) | Off (`rules_only`) |
| Operator-key text drafts | `server/cloudIntelligence.ts` | OpenAI-compatible API (`cloud_api`), synthetic hosts only, redaction first | Off |
| Synthetic-media lead | `server/mediaCheck.ts` (called from `server.ts` evidence ingest) | DeepfakeDet-ViT ONNX, onnxruntime-node, in-process | Code on; weights were never installed (finding 1) |
| OCR of scanned claim tables | `server/documentClaimsParse.ts` (`ocrImageToText`) via `insurerIntake.ts`, `uploadStore.ts` | tesseract.js, lazy | On |
| PDF text and table reading | `pdfToText`, `tableTextToRows`, `tsvToColumnText` | pdfjs-dist plus heuristics | On |
| Document forensics | `src/lib/engine/docForensics.ts`, `server/forensicDesk.ts` | Rules; PDF text in a forked child with fetch off (`forensicDocumentWorker.mjs`) | On |
| Claim intelligence and OSINT | `server/claimIntelligence.ts`, `osint-worker/` | Separate processes (Maigret, Social Analyzer, SpiderFoot) | Gated by referral |
| Claims-agents bridge | `server/claimsAgentsBackend.ts` | HTTP bridge, two settings | Off |
| Voice | `src/lib/voice/voskTranscriber.ts`, browser speech | Vosk WASM in the browser | User-started |
| Document lab | `document-lab/` (Docling, Python) | Experiment, outside the server | Not deployed |
| Developer QA agent | `scripts/qa-gate/runner.py` | OpenHands, development only | Not deployed |

## 2. Model weights inventory

| Model | Files | Tracked in Git | Pinned before | Pinned now |
|---|---|---|---|---|
| CommunityForensics-DeepfakeDet-ViT (MIT) | `models/deepfakedet-vit-fp32.onnx` | No (gitignored) | No (`main`) | Revision `ac6ee45…`, SHA-256 `a42c7d74…` |
| Tesseract English | `eng.traineddata` | Yes (hashed in provenance) | Hash only | Unchanged |
| Vosk small English | `public/voice-models/…` | Yes (hashed) | Hash only | Unchanged |
| all-MiniLM-L6-v2 (Apache-2.0) | `models/minilm-l6-v2/{model.onnx,tokenizer.json}` | No | n/a (new) | Revision `1110a24…`, SHA-256 / git blob |
| PP-OCRv5 mobile det and en rec (Apache-2.0) | `models/pp-ocrv5/*` | No | n/a | Pinned for evaluation; not installed |

## 3. Pipeline map (where model output can enter)

```
upload ─► insurerIntake / uploadStore ─► documentToRows ─► (pdfjs text | tesseract OCR ─► tsvToColumnText) ─► tableTextToRows ─► claimsFileIngest.mapHeaders ─► queue
evidence upload ─► server.ts ingest ─► hash + store ─► mediaCheckEvidence ─► processed.meta.media_check (lead only)
evidence PDF ─► forensicDesk ─► forked worker (pdfToText) ─► docForensics findings (leads)
workspace text ─► [new, off] semanticRetrieval (tenant-scoped, read-only, in memory)
```

No model output writes to a claim, a decision, a payment or the ledger. The media check writes only `processed.meta.media_check` on the evidence record. Retrieval writes nothing outside its own index.

## 4. Compatible interfaces

- **Media:** `mediaCheckEvidence({bytes, mimeType}) → MediaCheckResult` keeps its contract. It gained three optional fields: `model_revision`, `duration_ms` and `reason`.
- **OCR:** an alternative engine must return the same `tsv`-like word boxes, or column text that `tableTextToRows` accepts, plus page, confidence and box provenance. The natural seam is `ocrImageToText(buffer) → string` with an engine switch.
- **Table structure:** a layout adapter would supply cell boxes that are turned into the `cells.join('   ')` column text that `tableTextToRows` already reads. OCR keeps doing the reading.
- **Retrieval:** a new service, `createSemanticIndex({embedder})`, with `index`, `search`, `remove`, `stats` and `drop`, all taking a tenant id.

## 5. Workers and memory

| Process | Isolation | Cap |
|---|---|---|
| Express server | Main | `--max-old-space-size=320 --max-semi-space-size=16` (V8 heap only; ONNX native memory is outside it) |
| Leakage and look-back jobs | `worker_threads` | `resourceLimits` per job |
| Forensic PDF text | `child_process.fork`, fetch disabled | `--max-old-space-size` ≤ 384 |
| Media check | In-process, one inference at a time, 30 s cap, video skipped below 400 MB free | ONNX FP32 ≈ 87 MB file; RSS not measured here (weights not reachable) |
| MiniLM embedder | In-process, one at a time, 15 s cap, off by default | +105 MB RSS measured on load |

`claimtrace-test` is a free 512 MB instance, so the media model and the retrieval model should not both be enabled there.

## 6. Tests and gates

The default suite globs are `server/*.test.ts`, `src/lib/<folder>/*.test.ts`, `tests/*` and the CI gates. The new tests are in `server/` and therefore run in `npm test`:

- `server/modelRuntime.test.ts`
- `server/fetchModels.test.ts`
- `server/mediaCheck.test.ts`
- `server/semanticRetrieval.test.ts`

Real-model tests skip when weights are absent, as the existing media test does. The CI gates touched are the AI call inventory (which gained a new kind, `local_text_embedding`), the provenance register (with a new `retrieval-model` component) and the source-review hashes. All were refreshed in the AGENTS.md order.

## 7. Files added or changed

| File | Change |
|---|---|
| `server/modelManifest.json` | New: pinned revision, licence, files, sizes, digests, I/O, timeout, memory and failure behaviour per model; LayoutLMv3 excluded |
| `scripts/fetch-models.mjs` | New: pinned, digest-checked, atomic installer with `--build`, `--check` and `--from` |
| `scripts/fetch-media-model.mjs` | Now a thin wrapper around the above |
| `server/modelRuntime.ts` | New: manifest, digest verification with a cache, I/O check, timeout, one-at-a-time queue, run records, health status |
| `server/mediaCheck.ts` | Uses the above; factory `createMediaChecker`; public API unchanged |
| `src/lib/engine/mediaCheckTypes.ts` | Three optional result fields |
| `server/textEmbedder.ts` | New: MiniLM WordPiece tokenizer plus ONNX plus mean pooling |
| `server/semanticRetrieval.ts` | New: tenant-scoped, read-only, idempotent index; off by default |
| `server/onnxTestModels.ts` | New: tiny ONNX graphs generated in code for tests (no binary in Git) |
| `server.ts` | `/api/health` gains `local_models` (a short status per model, no paths) |
| `package.json` | `build` ends with `node scripts/fetch-models.mjs --build` |
| `scripts/ai-call-inventory.mjs`, `tests/ci-gates/ai-call-inventory.spec.ts` | Inventory the embedding call |
| `scripts/model-eval/*` | Synthetic benchmark, synthetic corpus, PGlite/pgvector evaluation |
| `docs/ai/*` | This audit, the integration guide and ADR-001 |
