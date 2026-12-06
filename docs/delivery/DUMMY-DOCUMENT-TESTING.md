# Test with dummy documents now

Yes: this revision supports hands-on **fictional-data development evaluation**, not a production pilot, completed product acceptance or permission to process real insurer data.

## Safety first

- Use invented people, claims and documents only. Do not upload real identity documents, death certificates, bank statements, signatures, contact details, claimant files or merely redacted real documents.
- The supplied pack has conspicuous SYNTHETIC/SYN identifiers and deliberately non-bank account strings. It contains no real identity numbers, credentials or connections.
- The Arena preview is a temporary development service, not a private production insurer plane. The prepared instance uses separate scratch storage, rules-only model policy, no inherited external-model/database credentials, disabled scheduler and **no sign-in**. Do not treat possession of the preview link as authentication.
- Rules-only does not mean every app feature is offline: maps, connectors and other integrations are outside this walkthrough. Do not connect insurer services, submit credentials, run external lookups or send messages. Stay with the file screens described here.
- Quick file analysis does not itself register a core claim or attach evidence to an existing claim. Other screens may save synthetic records. Resumable historical audit explicitly retains source bytes/results on the server. Evidence attachment, local browser drafts and downloaded reports have different retention; do not assume every upload is discarded everywhere.
- Output is a lead/draft for a person to check, not verified fraud, recovered money, bank verification, payment authority, legal advice or a court-ready package. Seeded totals/worked examples are not results from your file.

## 1. Open the preview

Use the live preview named **Dummy-document testing — synthetic only**. Start at `/intake` (same origin as that preview). If a welcome panel appears, dismiss it to reach the screen. Do not use an old preview tab from a previous run. The reported Arena gateway error “Sandbox not found” remains unresolved: local server checks do not prove public reachability. Changing the port does not replace a missing sandbox. Arena hosting/support must restore the preview connection before browser testing can proceed. No working public URL is claimed here. Once reachable, `/dummy-testing.html` provides direct fixture downloads.

## 2. Try the supplied files

Unzip `claimtrace-dummy-documents.zip` on your device. In **Upload a file**, choose one file at a time:

| File | What to check |
| --- | --- |
| `SYNTHETIC-claims.csv` | Six source rows with five distinct claim references. SYN-TEST-003 appears twice deliberately. Inspect the file check, duplicate lead, evidence rows and innocent explanation. Duplicate rows do not prove duplicate bank payment. |
| `SYNTHETIC-claims.xlsx` | Same six rows and column names as CSV. Compare row mapping and amounts to the CSV result. |
| `SYNTHETIC-claims-table.pdf` | Digital PDF with readable text, a simple claims table and two records. Confirm the extracted references and amounts: SYN-TEST-001 / R25,000 and SYN-TEST-002 / R18,000. This is not arbitrary-form extraction or death-certificate verification. |
| `SYNTHETIC-missing-amount.csv` | Two rows, second amount deliberately blank. Inspect missing-value reporting. A blank is not a verified zero or permission to pay. |
| `SYNTHETIC-no-claim-column.csv` | Deliberately unrecognisable headers. Expect rejection or explicit no-usable-claims/file-mapping feedback, not fabricated claim data. |

The first two rows are paid in the source file; SYN-TEST-004 says pending and SYN-TEST-005 says unknown. Check whether the screen distinguishes these rather than assuming every amount is paid/recoverable. New quick and worker analyses share a conservative status classifier: only paid/settled source labels count as paid; unknown is not pending either. This is not bank verification. Retained old results/exports are not migrated or requalified; record misleading status/amount treatment as a defect. Rule leads can overlap: **do not add their amounts together as confirmed savings**. No promised exact finding count: several rules may flag the same rows.

### Observed checks on this revision

Against merge `a1314431f4a5a8a06f07bff9521922539e5b4b8e`, all five files were exercised through the real same-origin HTTP endpoints (not a browser interaction test): CSV/Excel each returned six analysed rows with matching summaries/rule lists and the deliberate duplicate lead; PDF returned two rows / R43,000 source-paid total; missing-amount input reported one missing amount; invalid headers returned400 with column guidance. Image OCR, browser file-picker interaction, evidence attachment and resumable upload were **not** qualified by these checks.

**Historical quick-analysis defect at that merge (before the correction below):** CSV/Excel reported five paid rows / R112,000, although only four input rows explicitly say paid (R103,000, including the deliberate duplicate). The extra R9,000 is the unknown-status row; the pending R12,000 row was excluded. These are source-row sums, not independent payment verification or unique-claim totals. This is a known quick-path payment-status gap, not an accepted financial interpretation. Use it as a test finding; do not present that number as verified paid/recoverable value. The resumable path requires its own checks; this observation does not qualify it by comparison.

### Subsequent payment-status correction

Newly computed results now keep missing/unrecognised/merely approved statuses in an explicit unknown category. For this pack, the expected source-paid total is **four rows / R103,000**, including the deliberate duplicate export; one row / R9,000 is unknown and one row / R12,000 pending. Paid source-row totals are still not unique bank transactions. Unknown does not create paid/recovery or pending/prevention exposure. Timing and duplicate leads remain available for human review. Old retained results/exports and already-open preview processes are **not** requalified by a source-code change; they require reviewed reconciliation, not blind retry or overwriting history. See PAYMENT-STATUS-BOUNDARY.md in the repository for evidence and limits.

## 3. Try a historical review

Open `/leakage` on the same preview. Start with **Load sample file**, or **Load synthetic six-month book** for the larger fictional dataset. You can also upload the CSV/Excel files. Review the mapped columns, gaps, source rows, explanation and proposed next human check.

Use the separate **6–12 month historical audit · resumable upload** section only if you deliberately want the fictional source/result retained in the temporary instance. That workflow is not a live insurer integration, Finance sign-off or recovery receipt. For a first look, the simple upload/sample buttons are sufficient.

## 4. Other document screens and limits

- `/vault` is the separate evidence workflow, not the claims-table intake. Upload/attach only fictional evidence, and read the custody/authority/verification notices. Intake success does not establish an evidence chain or legal admissibility.
- `/document-intelligence` is labelled a fictional retrospective review test copy; it is not proof that a newly uploaded document was independently verified.
- Image OCR is best-effort and may depend on language assets unavailable in this sandbox. It has not been qualified by the supplied CSV/Excel/text-PDF checks. Scanned PDFs are not automatically OCR'd by the table intake: the current parser asks you to export pages as images. Arbitrary claim forms/handwriting/layouts may not yield a claims table. Keep the originals and report a truthful extraction error; never infer missing facts.
- Model drafting is intentionally restricted in this preview. A disabled feature is not something to enable with real API keys for this exercise.
- An unavailable/uncertain analysis or audited-context response is **not permission to retry the same command**. Capture the screen and stop that flow for review; do not reset/restart to infer or erase a recorded outcome.

## 5. Send useful feedback

For each issue provide: screen/path, dummy filename, steps, expected result, actual result/error, screenshot, role selected, and build/commit shown in the footer. Do not include secrets or real personal information. Note whether you used quick upload, resumable audit or evidence attachment: they are different workflows.

The app remains under engineering development. Architecture/data-design, canonical persistence, delegated authority, money/concurrency, report/court release, source rights and independent insurer-plane/Finance/legal/insurer acceptance holds remain. Dummy testing does not waive any of them or reduce the required feature scope.

## Regenerate the pack locally

With the project's Node24 and installed dependencies:

```sh
node scripts/create-dummy-test-pack.mjs
```

Output: `.cache/claimtrace-dummy-documents.zip` (ignored, fictional files only). The generator also refreshes the deliberately fictional copies under `public/samples/dummy-testing/` for the download page. It does not start servers, read runtime data, inspect credentials or contact a provider. Runtime preview state is disposable; do not rely on it as durable evidence or the only copy of your testing notes.
