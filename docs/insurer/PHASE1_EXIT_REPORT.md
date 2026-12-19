# Phase 1 exit report: CT-UX-006 (evidence bound to the wrong claim) and NF-1 (tamper and restore open to every role)

Date: 19 Dec 2026
Branch: `arena/2023e6a5-claim-trace` (PR #101). This fix is one self-contained commit on top of `9274d01`, so it can be cherry-picked into its own PR.
Base for "before": `main` at `4feeebf`.
Release status: **DO NOT SHIP. Unchanged.** This report does not change the release decision.
Live build gate: **OPEN.** Production was not checked. The live site and `/api/health` cannot be reached from the sandbox, and the footer commit has not been matched to `build_id`.

## 1. Files and functions changed

| File | What changed |
|---|---|
| `server/vaultClaimBinding.ts` (new) | `bindEvidenceToClaim(book, ref)`: an exact claim id in the caller's own claims book, or a refusal with a code: `CLAIM_REQUIRED`, `CLAIM_NOT_IN_BOOK`, `POLICY_NOT_CLAIM` or `CLAIM_AMBIGUOUS`.<br>`requestKeyHash`: stores the Idempotency-Key as SHA-256 only.<br>`requestFingerprint`: an order-independent digest of the request.<br>`demoVaultControl`: the mode and role gate for the tamper demonstration.<br>`previewTamper`: runs the demonstration on a disposable copy. |
| `server.ts` | `POST /api/vault/evidence` and `POST /api/vault/ingest` bind the claim **before** any processing or write. The claims book comes from the session's workspace. There is no `SYN-RC-004` fallback, and the OCR `suggested_case_ref` is never used as the seal target. A repeat returns `200 {replayed:true}`; a conflict or duplicate returns 409 and writes nothing.<br>`POST /api/vault/simulate-tamper` and `POST /api/vault/restore` call `demoVaultControl` before they touch the store. The tamper route now uses `previewTamper` and writes the audit row `VAULT_TAMPER_DEMONSTRATED`. |
| `server/store.ts` | `appendEvidence` takes an optional `request` and runs the repeat checks inside the existing evidence lock, through a new private `evidenceReplayFor`. The write path moved unchanged into a private `sealEvidenceLocked`, so the public command still has one cloned return.<br>`custody_log[0]` now records `claim_binding {claim_id, policy_ref, workspace_id, method}`, `request_key` (a hash), `request_fingerprint` and `content_key`. |
| `src/lib/engine/types.ts` | Adds the new optional `custody_log` fields. |
| `src/components/EvidenceVaultView.tsx` | One "Claim this evidence belongs to" picker (`#vault-claim`). It lists only the organisation's own claims and has **no default**; it is preset only from `?claim=` when that claim is in the book. The manual form refuses to submit without a claim and sends an Idempotency-Key.<br>The tamper and restore buttons are not rendered when the data mode is `insurer`. The demonstration result shows that the stored vault did not change. |
| `src/components/EvidenceIngestion.tsx` | New props `claimId`, `claimIds`, `onChooseClaim`. The form shows the claim it will seal to. A reference read from the document appears as a suggestion; a button applies it only when it is a claim in the book. One request key covers each staged document plus its claim and labels, sent as `Idempotency-Key`. The confirmation shows the claim the **server** sealed to. |
| `src/App.tsx`, `src/lib/reconClient.ts`, `src/components/CaseWorkspaceView.tsx` | Pass the claims book to the vault. The Case Workspace link opens `/vault?claim=<id>`. |
| Tests (new) | `server/vaultClaimBinding.test.ts` (7), `server/vaultClaimBindingE2E.test.ts` (1 end-to-end run with about 60 assertions), `src/components/EvidenceVaultClaim.test.ts` (3). |
| Delivery hashes | `docs/delivery/persistence-readiness.json`, `shipment-readiness.json` and `ai-call-inventory.json`, refreshed in the AGENTS.md order after review. No new browser storage, network call or dependency. |

## 2. Root causes

- **CT-UX-006, server:** the vault routes took `case_ref` from the request body as given. Nothing checked it against the caller's claims book. A missing value fell back to the hardcoded sample reference `SYN-RC-004`. The Idempotency-Key header was read by nothing on these routes.
- **CT-UX-006, screen:** the vault page started with `SYN-RC-004` in its case field. On upload, the ingestion form replaced the person's typed claim with the reference that OCR read from the document (`suggested_case_ref`). The Case Workspace link to the vault carried no claim.
- **NF-1:** the tamper and restore routes needed only a signed-in session. There was no check of role or data mode, and the tamper route really changed a stored record, which broke the organisation's chain until someone restored it.

## 3. Reproductions, before and after

The same probe (`p1-before-after.tmp.mjs`, not committed) spawned `server.ts` from each checkout, signed up two fictional organisations through the real API, and ran each case. "Records added" is counted on the server.

| Case | main `4feeebf` | This fix |
|---|---|---|
| Valid claim QA-A-001 | 201, sealed to QA-A-001, +1 | 201, sealed to QA-A-001, +1 |
| Claim that does not exist | **201, sealed to CLM-DOES-NOT-EXIST, +1** | 422 `CLAIM_NOT_IN_BOOK`, +0 |
| Other organisation's claim QA-B-001 | **201, sealed to QA-B-001, +1** | 422 `CLAIM_NOT_IN_BOOK` (same wording as "does not exist"), +0 |
| Claim reference missing | **201, sealed to SYN-RC-004, +1** | 422 `CLAIM_REQUIRED`, +0 |
| Policy number instead of a claim | **201, sealed to POL-SYN-1, +1** | 422, +0 |
| Same key, same document (retry) | **201, +1 (duplicate)** | 200 replayed, same record, +0 |
| Same key, different document | **201, +1** | 409 `IDEMPOTENCY_CONFLICT`, +0 |
| New key, same document, same claim | **201, +1 (duplicate)** | 409 `DUPLICATE_EVIDENCE`, +0 |
| Double-click burst: 5 parallel, one key | **201×5, +5** | 201 then 200×4, +1 |
| Tamper as sample policyholder | **200** | 403 `ROLE_NOT_ALLOWED` |
| Restore as sample policyholder | **200** | 403 `ROLE_NOT_ALLOWED` |
| Tamper as an organisation's claims manager | **200** | 403 `ROLE_NOT_ALLOWED` |
| Organisation A's chain valid at the end | **false** (the claims manager's tamper broke it) | true |

The new end-to-end test also fails on main, at its first binding assertion: the sealed record has no `claim_binding`.

**Screen check:** Chromium against a local production build on :3200, synthetic data, signed in as an organisation claims manager. Screenshots are in `.phase0/after/`, which is not committed.

- **D1.** Before: `/vault` opened with `SYN-RC-004` filled in. After: no claim chosen, and the manual form says "Choose a claim above".
- **D2.** Case Workspace for SYN-2007 → "open the evidence vault for SYN-2007". Before: the vault showed `SYN-RC-004`. After: `/vault?claim=SYN-2007`, with the picker on SYN-2007.
- **B.** SYN-2001 chosen, then a document that mentions `POL-SYN-2002` was staged. Before: the field changed to `POL-SYN-2002` and the record was sealed to it as `EVD-0013`. After: the form stays on SYN-2001 and shows "This document mentions POL-SYN-2002. It will still be sealed to SYN-2001 unless you change the claim. POL-SYN-2002 is not a claim in your claims book." It was sealed to SYN-2001.
- **Double click** on "Process & Seal": one request and one record (`EVD-0015`).
- **Switch mid-upload:** a document was staged with SYN-2001 chosen, then the picker was changed to SYN-2007 before sealing. The form followed the change, and the record was sealed to SYN-2007 (`EVD-0016`). The confirmation shows the claim the server returned.
- **Tamper button** as a claims manager on the synthetic service: "Your role (claims manager) cannot run the tamper demonstration. Only the insurer administrator can." The chain was still valid after it.

## 4. Claim binding and tenant isolation

- The claims book is the workspace store chosen by the session (`workspaceIsolation`). The request body cannot name another workspace.
- A claim that exists in another organisation gets the same 422 as a claim that exists nowhere, so the answer does not reveal whether another organisation has that claim.
- In the end-to-end test, nothing reached organisation B's vault, and organisation B gets 404 when it fetches organisation A's original document.
- The seal target is always the claim from the server-side binding: `custody_log[0].claim_binding.method = server_resolved_from_own_claims_book`.
- Matching is exact. `syn-clm-001` does not bind to `SYN-CLM-001`, and a duplicated claim id in a book is refused as `CLAIM_AMBIGUOUS`.

## 5. Tamper and restore authorisation

| Service and caller | simulate-tamper | restore |
|---|---|---|
| Insurer data mode (any role, or an invalid mode) | 404 | 404 |
| Synthetic, signed out | 401 | 401 |
| Synthetic, each of the 13 non-admin sample roles (policyholder, beneficiary, agent, assessor, claims manager, investigator, senior investigator, head of recoveries, finance, compliance, legal, executive, support) | 403 | 403 |
| Synthetic, organisation claims manager (checked in the browser and by API) | 403 | 403 |
| Synthetic, an administrator (`insurer_admin`): the sample admin, or an organisation's own admin on a synthetic service | 200, run on a copy of its own vault | 200. Restores from the saved backup only; nothing to restore when no stored record was changed |

- A refused call leaves the stored records, the tamper flag, the backup and the audit log byte-identical (end-to-end snapshot comparison).
- On :3200, an organisation admin ran the demonstration. `/api/vault/verify` afterwards was still `valid:true` (16 of 16) with the same Merkle root.
- An allowed demonstration reports `valid:false` on its copy and `stored_vault_changed:false`. The stored records are byte-identical afterwards, and `/api/vault/verify` stays valid.
- **Insurer-mode limitation:** an insurer-mode server will not start without PostgreSQL and a production build. Neither is available in the sandbox, so insurer mode was tested at unit level instead:
  - the routes call `syntheticData()` on the live environment (source check);
  - `insurer`, `INSURER`, `production` and `demo` all return 404 for every role;
  - the component test shows both buttons absent in insurer mode.

  An HTTP run against a real insurer-mode staging service is still owed.

## 6. Why duplicates cannot happen

- Every check runs inside the store's existing evidence lock, the same lock that serialises chain appends. Concurrent requests are therefore checked one after another against the records already sealed.
- Same key with the same fingerprint returns the existing record. Same key with a different fingerprint is refused with 409. Same content (binary SHA-256, or the summary hash) on the same claim is refused with 409, whatever the key.
- The same document on a **different** claim is allowed on purpose (one bank letter can serve two claims) and gets its own record.
- The checks look at records already sealed, so they hold across restarts: the custody fields are saved with the record in local state, and in the PG `custody_log` JSON column.
- **Evidence:**
  - store test: 6 parallel identical requests produce 1 record;
  - end-to-end test: a 5-way burst gives 201 plus 200×4 and one record;
  - probe table above;
  - screen double click: one request.

## 7. Original bytes intact

- The end-to-end test downloads the original through `/api/vault/evidence/:id/original`.
- The SHA-256 of the download equals the SHA-256 of the bytes uploaded, and equals the `attachment_meta.binary_sha256` recorded on the record.
- The other organisation gets 404.
- The chain verifies after every case.
- As before, a hash shows only that the bytes did not change after upload. It is not proof that the document is authentic.

## 8. Test counts (actual)

| Check | Result |
|---|---|
| New unit tests `server/vaultClaimBinding.test.ts` | 7 / 7 pass |
| New end-to-end test `server/vaultClaimBindingE2E.test.ts` | 1 / 1 pass (fails on main) |
| New component tests `src/components/EvidenceVaultClaim.test.ts` | 3 / 3 pass |
| Related server tests: vault, evidence, store, upload, proposal review, latch and isolation (28 files) | 216 / 216 pass |
| `npm test` | 2846 tests: 2839 pass, 0 fail, 7 skipped (PR #101 base 9274d01: 2838 / 2831 / 0 / 7; +8 new tests) |
| CI gates | 479 / 479 pass |
| Component tests (`src/components/*.test.ts`) | 295 / 295 pass (main: 292; +3 new) |
| `npm run lint` (tsc) | clean |
| ESLint on changed files | 0 errors. 1 warning in `src/App.tsx:30`, an unused disable directive that is already on main. |
| `check:wording` | clean (196 files) |
| `npm run build` | OK |
| Locked checks: `check-lock` plus Playwright `checks`, `features` and `tenant` | 44 locked tests present; 51 passed, 1 skipped (same as main) |
| Delivery hashes | refreshed in the AGENTS.md order; gates confirm |

## 9. Limitations and follow-ups (not fixed in this commit)

1. **Other places that write evidence do not use the binding yet:**
   - `telecomRisk.ts` seals to the fixed `CLM-2026-0008`.
   - `hostedExecutor.ts` seals to `SYN-RC-004`. It is synthetic-only, and `hostedSkills` enforces that.
   - The consent response is sealed to a policy id.
   - `workforce.ts` seals to a remote job's `case_id`.
   - `externalResearch.ts` and approved agent proposals seal to `proposal.claim_id`.

   Logged as **CT-UX-006b (P1)** for the tenant-isolation sweep in Phase 2.
2. **Old records are unchanged.** Records sealed to the wrong claim before this fix keep their reference. The vault is append-only, so the safe remedy is a read-only report of evidence whose claim is not in the book, plus a correction record. Not yet built.
3. **No database foreign key.** The claims book lives in the workspace state, not in a PostgreSQL table that `evidence_items` could reference. The link is the chained `case_ref` plus the custody `claim_binding`. A real FK belongs with the PostgreSQL migration in Phase C. No PostgreSQL server is available in the sandbox to run migrations.
4. **Insurer mode** was proven at unit and component level only (see section 5).
5. **The live build was not verified.** Gate OPEN.
6. **Some PR #101 items need the owner or another session.** This session can only use its own branch, so it cannot open the separate login-fix PR. The owner, or a session on a new branch, can cherry-pick the login-fix part of `9274d01`.
7. **`timers.ts` (`4dc5bb4`, already on main).** Reviewed only, not changed.
   - The commit edited a file that AGENTS.md lists under "Do not edit".
   - Behaviour: the new day-number method was compared with the version before `4dc5bb4` on every day from 1990 to 2060, plus 20,000 random `addSaBusinessDays` and `countSaBusinessDaysBetween` spans. That is 85,933 checks with 0 differences, and the 5 tests in `timers.speed.test.ts` pass.
   - The owner must decide whether to accept the edit with sign-off or revert it. I made no change.

## 10. PR

The commit is on PR #101's branch as one self-contained commit named for CT-UX-006 and NF-1. PR #101 stays open and **must not be merged as a bundle**. Recommended: cherry-pick this commit into its own PR from a fresh branch off main.
