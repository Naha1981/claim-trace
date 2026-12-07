# Forensic Intelligence Desk — delivery and remaining acceptance

## Bottom line

A working, integrated **synthetic-evaluation foundation** is now implemented in ClaimTrace. It is not a separate app, UI mock, automated fraud decision-maker or production release. Existing claims, account/workspace controls, document modules and financial ledger are preserved. Real FOSS source is used; unavailable model inference and unverified historical case sources are not represented as completed.

Read [the operator guide](FORENSIC-DESK-OPERATOR-GUIDE.md) for run instructions, limits, data custody and recovery procedures. The [inspection/implementation plan](FORENSIC-DESK-IMPLEMENTATION-PLAN.md) records the architecture/upstream/security/licence review and phased tool choices made before implementation.

## Implemented

- Integrated `/forensic-desk` route/navigation and named-role, session, workspace, same-origin and synthetic-release-gated `/api/forensic-desk` API. Select an existing claim, record purpose, create linked investigation, preserve originals, collect public leads, add notes, inspect timelines/possible record links, review findings and export a source-labelled JSON report.
- **Actual FindME** at `85a860357f9b6a0df2dfb16ccd495fef93a5dfa1`, unmodified MIT source/catalogue/schema and notice, SHA-pinned. Original `check_username` AST executes through bounded Python IPC; restricted GitHub-only transport replaces broad upstream CLI execution, not the classifier. Returned canonical URLs and actor/query/time/verification records are preserved. No login/private scraping, broad platform activation, biometric matching or covert tracking. A possible profile is an unverified lead, never verified identity.
- **Actual Last30Days utility reuse** at `7b4eb89f74979945734c6c8601ef25f78e5ce476`, MIT and SHA-pinned: real stdlib date-window code plus fixed public technical GitHub commit research. Explicitly **not** the full upstream social-search/cloud-synthesis suite or claimant research. Its credential-discovery/provider functionality is intentionally not enabled.
- UTF-8 and real PDF.js text extraction, exact original preservation/retrieval and SHA-256 verification; PDF process/heap/time/page/concurrency limits. Reuses existing document-forensics rules. Scanned OCR is not falsely marked complete. Existing document/duplicate/graph/ledger modules are not replaced by a new heavyweight stack.
- Encrypted transactional SQLite adjunct, scoped AES-GCM payloads, mode0600 key, durable hash-chained events, bounded records, 30-day access expiry and named compliance purge. This is not canonical production PG, external immutable audit or KMS.
- **Real SDK exact-finding review**: immutable digest, source revision, expiry, independent named reviewer, explicit verification status/reason and durable pre/post-effect audit. Audit failure or concurrent source drift cannot publish a confirmed result. `REVIEW_PENDING_AUDIT` needs reviewed reconciliation. This gate reviews a finding, not a claim rejection/payment or verified savings. The distinct existing claim-run model-narrative hold remains.
- **Encrypted no-signal note capture**: browser IndexedDB, PBKDF2/AES-GCM, memory-only keys, hidden-tab/account-change locking, Web Locks, bounded capture-only queue, uncertain-before-dispatch state, actor/scope/digest-bound receipts and lost-response reconciliation. Opt-in production static shell supports actual offline reload/new-tab unlock. Fixed legacy startup code that previously unregistered all workers; only known legacy workers are removed now.
- Enterprise light-default/dark-aware responsive UI with original ClaimTrace navigation/brand, explicit unverified/possible/extracted labels and innocent explanations. Suspected exposure, authorised held money, established fraud, actual recoveries and verified savings are separate. Unknown outcomes stay null; no savings are inferred or posted.
- Five fictional allegation-pattern exercises with no real personal information; deterministic scenario checks and explicit **pending primary-source verification**, not historical case/court/detection claims.
- Real host doctor: CPU/RAM/runtime observations, truthful blocked exit2 and no fabricated model speed or inference result. No new project dependency, Python package, costly infrastructure, model/runtime download or hosted proprietary fallback was installed.

## Validation

| Check | Result |
|---|---|
| Full unit/integration/fuzz/CI-gate suite | 1,816 total; **1,815 pass, 0 fail, 1 existing model-dependent skip** |
| Focused Desk/crypto/vendor tests (included above) | 32 pass |
| Component helper tests | 259 pass |
| Real production-shell browser workflows | 2 pass |
| TypeScript / build | Pass |
| ESLint | 0 errors; 43 existing warnings |
| Production package licence gate | 724 scanned, pass |
| Provenance completeness | Pass; **32 review items still open**, strict release blocked |
| Existing synthetic acceptance pack | 38 pass; invariants 6/6 |
| Static lock / wording | Pass |
| Actual local-model verification | **Blocked**; no inference claimed |

Final command outcomes and source hashes are recorded in `forensic-desk-validation.json` after the verification run. Coverage includes actual pinned upstream functions, authenticated linked workflows, exact SDK review/expiry/stale/replay/self-review denials, failed durable audit and concurrent source drift, in-flight token expiry, original encryption/tamper/key loss, actual PDF.js extraction and byte-identical original, retention/purge, capture crypto/quota/account isolation/ambiguous upload, real browser IndexedDB/Web Locks/offline/new-tab behavior and two named-user SDK review.

Separate **live authenticated browser FindME** smoke used the public nonclaimant GitHub `octocat` account through a linked synthetic investigation. Actual engine returned `POSSIBLE_PROFILE / UNVERIFIED`; no identity or claimant-data assertion. Separate actual Last30Days date-window/public GitHub retrieval for FindME, 2026-10-30 through 2026-11-29, returned zero commits; no updates or citations were fabricated. System CA trust was used; TLS verification was never disabled.

Production build and dedicated browser tests use the real application/server, not an API mock. Controlled HTTP fixture tests are identified as such and do not count as live inference. Browser acceptance covers offline cold page/new tab within one browser context, **not** device reboot, power cut, all browsers or independent insurer acceptance. The optional local synthetic browser runner never reuses customer data, runtime secrets, a remote target or an existing deployment.

## Important unfinished work — full request not declared complete

1. **Real local model/hardware/egress acceptance blocked.** This host has 2 logical CPUs, 4,131,278,848 bytes RAM and no reviewed `llama-server`/`ollama` on PATH. No reviewed weights, actual inference, model hash, tokens/second, cold-start, cancellation benchmark or denied-egress proof. Provision reviewed FOSS runtime/weights on target hardware, enforce egress/telemetry denial, then test the actual authenticated SDK/audit path. Existing rules-only defaults and claim-run narrative hold remain safe.
2. **Historical documented-source scenarios pending.** The five owner-supplied allegations need reviewed primary documents/news/court references. Current network restrictions did not allow independent retrieval. The exercises are fictional and explicitly not verified history or evidence of detection capability.
3. **Production privacy/security/operations acceptance pending.** Portfolio-level authorisation/RLS, insurer design review, KMS/separate key custody, OS parser sandbox/egress restrictions, externally anchored durable audit, backup/restore/legal hold/deletion, automatic retention operation, capacity/archival design, distributed limits and independent operator/Finance/legal signoff are not supplied by a local adjunct. The current app refuses live-data mode.
4. **Full toolkit/ML not installed blindly.** OCRmyPDF/Tika/ExifTool/OpenCV/qpdf, specialised entity matching, advanced spatial/network analysis, supervised explainable ML/fairness/drift tooling require a measured requirement and individual licence/deployment review. Current matching is exact permitted references, not a trained identity/fraud model. Supporting those future tools must preserve source/decision/money separation.
5. **Scope of upstream integration is limited.** Only reviewed GitHub FindME searches and restricted Last30Days technical utility/retrieval are enabled. Other FindME catalogue platforms and upstream social/provider/cloud workflows remain unreviewed/disabled; this is disclosed rather than silently substituted. Expand only after purpose/source/security review.
6. **Review reconciliation and whole-product AI migration remain.** A post-audit-failed finding is held pending reconciliation, not automatically retried. No reconciliation endpoint or automatic adoption of model prose into the original claim-run case brief is supplied. The existing claim-affecting narrative hold remains; all full-product migration/production acceptance flags remain false.

## Main changed files

- `server/forensicDesk.ts`, `forensicStore.ts`, `findmeAdapter.ts`, `recentResearch.ts`, `forensicDocumentWorker.mjs`; `server.ts` mounts the adjunct after existing workspace isolation.
- `src/components/ForensicIntelligenceDesk.tsx`, `forensic-desk.css`; existing App/routes/layout/bootstrap wiring.
- `src/lib/engine/fieldCapture.ts`, `public/field-sw.js`, `vite.config.ts`, `index.html`; `src/lib/demo/forensicScenarios.ts`.
- `vendor/findme/*`, `vendor/last30days/*`, Python IPC scripts, runtime doctor and isolated browser runner.
- API/crypto/vendor/browser tests; operator/delivery/provenance/AI inventory/persistence/readiness documentation. Existing source-risk anchors and blocked shipment status are retained; refreshed hashes are not runtime/design approval. Vendored original FindME whitespace is deliberately unchanged to preserve upstream bytes.

## Quick start

Use existing Node24/Python3 setup and named synthetic accounts. Keep `CLAIMTRACE_DATA_MODE=synthetic`, `CLAIMTRACE_MODEL_MODE=rules_only`. `npm run build`, then `NODE_ENV=production npm start`; open `/forensic-desk`. Public FindME stays disabled without the non-secret reviewed `CLAIMTRACE_FINDME_PUBLIC_APPROVAL_REF` setting and each search's purpose authorisation. See the operator guide rather than enabling live/customer processing.

Repeat the isolated production-shell tests with `node scripts/run-forensic-e2e.mjs` after building (approved Playwright browser required; `CT_CHROME` may point to an existing binary). Run `node scripts/local-model-doctor.mjs` for actual host observations; current expected exit2 is a blocker, not a pass.
