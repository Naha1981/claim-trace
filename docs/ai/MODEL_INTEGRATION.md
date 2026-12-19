# Local Hugging Face models in ClaimTrace

This guide covers which models are integrated, how they are installed, how to switch them on and off, what they cost in memory and time, and what is still missing. The audit behind it is in [HF_INTEGRATION_AUDIT.md](HF_INTEGRATION_AUDIT.md).

**Rules that apply to every model here:**
- Inference runs only on the ClaimTrace server, on CPU. Browsers never fetch from Hugging Face.
- Weights are pinned to a commit and checked against a SHA-256 before use.
- A model never pays, declines, approves or sends anything, and never changes a claim, a decision or the ledger.
- Output is a lead for a person, with its innocent explanations and the next human check.
- Any failure answers "unavailable" and the normal workflow continues.

## Status

A model counts as **integrated** only when it has verified weights, real inference, a validated output, tests and fits the memory budget.

| Model | Status | Why |
|---|---|---|
| all-MiniLM-L6-v2 (Apache-2.0) | **Integrated as an off-by-default service** | Weights verified byte-for-byte against the pinned revision. Real inference matches the reference: same token ids, cosine 1.0000000. Tests pass. +105 MB RSS. Not yet exposed through a route (owner decision, see ADR-001). |
| CommunityForensics-DeepfakeDet-ViT FP32 (MIT) | **Hardened, not verified on real weights here** | Pinned revision and SHA-256, atomic install, digest and I/O checks, timeout, one inference at a time, run records. The Hugging Face file host was unreachable from this sandbox, so the 87 MB weights could not be downloaded and real-model inference did not run. The adapter was tested with generated ONNX graphs of the same shape. |
| DeepfakeDet INT8 (MIT) | Pinned for comparison only | Never loaded by the server. `bench-models.ts` compares it with FP32 once both are installed. |
| PP-OCRv5 mobile det + en_PP-OCRv5 mobile rec (Apache-2.0) | **Not integrated** | Official ONNX exports pinned (`PaddlePaddle/*_onnx`), but the weights were unreachable from this sandbox. The only reachable copies were third-party conversions with different digests, and they were not used. Tesseract stays the engine. |
| Table Transformer structure recognition (MIT, `f4d4bdc8…`) | **Not integrated** | Weights unreachable here (safetensors, 115 MB, no official ONNX). The current heuristics stay. |
| GOT-OCR 2.0 (Apache-2.0, `979938bf…`) | **Not integrated, not benchmarked** | 716M parameters, 1.43 GB BF16, needs `trust_remote_code` (runs repository Python). It does not fit a 512 MB or 2 GB host or the main process. A separate benchmark host is required. |
| LayoutLMv3 | **Excluded** | CC-BY-NC-SA-4.0 (non-commercial). Listed under `excluded` in the manifest, and the installer refuses it. `scripts/check-licenses.cjs` is unchanged. |

## Settings

| Setting | Default | Effect |
|---|---|---|
| `CLAIMTRACE_MEDIA_MODEL_INSTALL` | unset | `true`: `npm run build` installs the pinned DeepfakeDet FP32 file |
| `CLAIMTRACE_RETRIEVAL_MODEL_INSTALL` | unset | `true`: build installs MiniLM |
| `CLAIMTRACE_RETRIEVAL_ENABLED` | unset | `true`: `semanticIndex()` returns the tenant-scoped index; otherwise `null` |
| `CLAIMTRACE_PPOCR_INSTALL`, `CLAIMTRACE_MEDIA_MODEL_INT8_INSTALL` | unset | Evaluation installs only; the server never loads these |
| `CLAIMTRACE_MODELS_REQUIRED` | unset | `true`: a failed model install fails the build (otherwise the build continues and the feature says "unavailable") |
| `CLAIMTRACE_MODEL_BASE_URL` | `https://huggingface.co` | HTTPS mirror for air-gapped installs; digests are still enforced |
| `MEDIA_CHECK_MODEL_PATH` | `models/deepfakedet-vit-fp32.onnx` | Alternative location; the file must still match the pinned digest |
| `CLAIMTRACE_OCR_ENGINE`, `CLAIMTRACE_PPOCR_ENABLED`, `CLAIMTRACE_GOT_OCR_ENABLED` | not read | Reserved names; Tesseract is the only engine and nothing reads these yet |

`/api/health` now includes `local_models`, for example `{"deepfakedet-vit-fp32":"installed","minilm-l6-v2":"not_installed",…}`. The values are:
- `not_installed`
- `installed`: present; the digest is checked on first use
- `verified`
- `mismatch`

## Install

```bash
node scripts/fetch-models.mjs --only deepfakedet-vit-fp32     # pinned download, size + SHA-256, atomic rename
node scripts/fetch-models.mjs --only minilm-l6-v2
node scripts/fetch-models.mjs --check                         # verify what is installed; exit 1 on a mismatch
node scripts/fetch-models.mjs --only minilm-l6-v2 --from DIR  # offline copy from DIR/<id>/<path>, same checks
```

**On Render:** add `CLAIMTRACE_MEDIA_MODEL_INSTALL=true` to the service environment and deploy. The build log shows `[models] deepfakedet-vit-fp32: models/deepfakedet-vit-fp32.onnx installed and verified (87442080 bytes)`. Nothing in the `render*.yaml` files was changed, because the blueprint gate specs and the held autoDeploy patch both depend on them.

## Deploy and rollback

1. **Deploy:** merge (owner approval), deploy by hand, then post the build id.
   - With no install setting, behaviour equals today: the media check says "unavailable" (`reason: not_installed`) and retrieval is off.
2. **Turn on the media check on one service:** set `CLAIMTRACE_MEDIA_MODEL_INSTALL=true`, then do a manual deploy.
   - Check `/api/health` → `local_models.deepfakedet-vit-fp32` is `installed`.
   - Upload one synthetic photo: the result should show `status: checked` and `model_revision: ac6ee45…`.
   - **Do this on the free 512 MB `claimtrace-test` only after watching memory:** the FP32 model adds RSS outside the 320 MB V8 heap.
3. **Rollback without a code change:** remove the setting and redeploy. The file is not installed, so the media check answers "unavailable" and ingestion is unaffected.
4. **Rollback of code:** revert the merge commit. There are no migrations and no stored data, so nothing needs undoing.

## Benchmarks (this sandbox: 2 vCPU Xeon 2.6 GHz, 4 GB, Node 24.13.0)

The raw numbers are in `docs/ai/benchmarks/2026-12-18-sandbox-models.json` and `…-pgvector.json`. Rerun them with:

```
node node_modules/tsx/dist/cli.mjs scripts/model-eval/bench-models.ts
```

**MiniLM (one intra-op thread)**

| Measure | Value |
|---|---|
| First call including load | 318 ms |
| RSS added | 105 MB |
| One sentence | p50 7 ms, p95 8 ms |
| Batch of 16 notes | p50 85 ms |
| Search over 16 notes | p50 6.9 ms |

**Retrieval quality on 16 invented notes and 16 paraphrased queries**

| Method | Recall@1 | Recall@3 | MRR |
|---|---|---|---|
| MiniLM | 0.875 | 1.0 | 0.938 |
| Keyword baseline | 0.75 | 0.81 | 0.797 |

This is a small synthetic set. It shows the pipeline works and beats keywords; it is not a quality claim on insurer text.

**pgvector (PGlite + pgvector 0.8.7)**
- Results were identical to the in-memory top 3 on 16/16 queries.
- Row-level security returned 0 cross-tenant rows and refused cross-tenant inserts.

**DeepfakeDet:** not measured, because the weights were unreachable. `bench-models.ts` measures FP32 and INT8 load, latency, RSS and score agreement as soon as they are installed.

## Verification of the MiniLM weights

- The `onnx/model.onnx` SHA-256 equals the Hugging Face LFS digest at revision `1110a243fdf4706b3f48f1d95db1a4f5529b4d41`.
- The `tokenizer.json` git blob id equals the Hugging Face file id at that revision.
- The bytes were obtained in this sandbox from an npm package that redistributes them unchanged. Integrity comes from the digests, not the transport.
- In deployment, `fetch-models.mjs` downloads from the pinned Hugging Face URL.

**Parity:**
- `scripts/model-eval/minilm_parity.py` (the reference `tokenizers` library plus Python onnxruntime) gave identical token ids on 16 texts, including accents, CJK, emoji, punctuation, an empty string and a 128-token truncation.
- Embeddings had cosine 1.0000000.
- The unit tests carry three reference id sequences.

## Security notes

- **Weights:** a revision must be a 40-character commit, never a branch. Sizes are capped during download; digests are SHA-256 for LFS files and the git blob id for small text files. Files are installed by temporary name plus rename, and an existing file is checked again. The installer refuses banned licences (the same rule as `check-provenance.mjs`) and excluded repositories. Destinations must sit under `models/`.
- **Runtime:**
  - The digest is checked before the first load (cached by size and modification time).
  - The ONNX inputs and outputs are checked against the manifest. A multi-logit head is refused, not mis-scored.
  - One intra-op thread; one inference at a time with a short queue ("busy" beyond it).
  - The timeout answers "unavailable".
- **Data:**
  - Run records keep model, revision, outcome, reason and duration only, never content.
  - Retrieval has no global search. Each tenant is isolated, the index is in memory and the module imports nothing from the store or the ledger (a test checks the imports).
  - Retrieval results carry `content_sha256`, the source ids, page and the model revision, plus the note that similarity is not a risk score.
- **No external inference.** The only network use is the build-time download, and only when a service opts in.

## Limitations

- **DeepfakeDet:**
  - Real-weight inference, RSS and FP32/INT8 comparison are not yet measured (the weights were unreachable from this sandbox).
  - Rights review of the training data is open (PROV-05).
  - Accuracy on unknown generators, compressed media and screenshots is not established; the result notes already say so.
- **Retrieval:**
  - In memory: lost on restart and per instance.
  - Not exposed in the UI.
  - Persistence waits on ADR-001.
- **OCR:** PP-OCRv5, Table Transformer and GOT-OCR are not integrated (weights unreachable, or the model is too large).
  - The planned design: an `ocrEngine` switch at `ocrImageToText`, PP-OCRv5 run in a bounded child process (like `forensicDocumentWorker.mjs`) returning word boxes, confidence and page, and fed through `tsvToColumnText`.
  - Promote it only if it beats Tesseract on a synthetic scanned-table set.
- **canvas:** not built in this sandbox (blocked downloads). It is only used by `server/videoSummary.ts` through a dynamic import. The CI and Render installs are unaffected.
- **`/api/health` status:** shows `installed` until the first use verifies the file.
