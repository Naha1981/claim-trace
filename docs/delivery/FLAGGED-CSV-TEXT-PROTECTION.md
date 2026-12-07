# Flagged-claim CSV text protection

## Defect and bounded change

The scan and manager flagged-claim CSV builders only quoted commas, double quotes and line feeds. Formula-looking source text (claim/policy reference, product, rule or decision rationale) could therefore reach a spreadsheet as an executable-looking cell. A bare carriage return was also not quoted, potentially splitting the exported record on import. These are synthetic serialization reproductions, not a reported insurer incident or executed external spreadsheet formula.

Both existing builders now share `reviewCsv.ts`:

- String cells starting with `=`, `+`, `-` or `@` (also their full-width counterparts), including after leading whitespace/control characters, receive an apostrophe before CSV quoting. Leading tab/CR/LF text is conservatively prefixed too.
- Commas, double quotes, CR and LF trigger CSV quoting; embedded double quotes are doubled. Protection happens before quoting, so commas/quotes/newlines remain inside the same exported cell.
- Numeric values remain numeric wire text, including negative numeric values. A negative-looking **string** is treated as supplied text and prefixed. Normal exact identifiers and already-apostrophe-prefixed text remain unchanged.
- Existing scan/manager headers, column order, filenames, row selection and result labels are retained. The scan's exported helper import remains compatible. No new fields or report calculations.
- Both screens explain that some exported text gains an apostrophe, source records are unchanged, and the CSV is a presentation copy, **not canonical evidence**. Import as text and do not enable formulas.

The protection is serialization/presentation only: raw source claim references, decisions, browser storage and JSON snapshot contents are not rewritten or re-keyed. An exported apostrophe is deliberate presentation escaping, not a new canonical identity. Consumers needing original source IDs must use/reconcile the source records, not silently treat escaped CSV text as an identity migration.

## Executed verification

- Initial scan controls against the previous implementation: **1 pass / 16 fail**. Fifteen spreadsheet-sensitive text variants were not prefixed and the bare-CR record test failed. The normal identifier/numeric/header control passed. No import/tool error counted.
- **35 new component controls** cover both builders with the same 15 text variants, source-object immutability, comma/quote/CR/LF roundtrips, numeric versus string semantics, normal/already-prefixed identifiers, empty headers and exact existing column order. Combined CSV/cost/handoff/decision/ledger/form controls: **111 pass**.
- Broad cross-layer selection: **667 pass / 0 fail / 0 skip**, including the existing payment-status export compatibility controls.
- Baseline: **1,373 unit pass / 1 existing media skip / 0 fail; 211 component pass**. Synthetic acceptance, typecheck, ESLint, licences, non-strict provenance, wording, build, static lock and browser collection pass. Strict provenance remains BLOCKED; expected overall exit 2, not release approval.
- Two new configured browser cases exercise the actual scan and manager export buttons with harmless synthetic formula-looking fields and a bare-CR claim reference. They wait for a download event, read and parse the generated file, check protected text/numeric columns/record shape/filename, and assert the retained decision bytes are unchanged. Combined diagnostic selection also retains the 27 preceding storage/form cases; exact outcome is pinned in structured evidence.
- Browser diagnostics use existing scratch Chromium/libraries, fresh baselineEnvironment and production mode only on the local diagnostic server serving the built bundle, avoiding the occupied dev HMR port. No new browser binary install/download, external model/provider/portal or deployed target. Download events/files inside the test browser are **not proof the owner can access or save files from the public preview**. Existing preview untouched; not browser provenance clearance.
- Persistence source-risk inventory records the two call sites and new pure formatter. No storage signals/keys/schema changes; source hashes and expected-BLOCKED shipment inventory hash refreshed. Structured evidence pins changed/protected/server-tree/log identities and full baseline results; exact-head CI and implementing-agent review are recorded on the PR before engineering merge.

## Limits and unchanged holds

No Excel/LibreOffice engine was executed, and spreadsheet import settings, cell conversion and later re-save can change how text is interpreted. This is a tested literal-text serialization mitigation, **not a universal spreadsheet security guarantee**. Other CSV exporters, trusted original-source export, immutable snapshot/report finalisation, download-success copy, asynchronous snapshot correctness and user download access remain separate concerns. No comprehensive export/security/authority acceptance follows.

No financial engine, server, browser-save hook, decision/replay predicate, release guard, dependency/workflow, Render configuration, storage backend or sign-in secret changes. Architecture/data-design, all 12 DB gates, rights/legal/Finance/authority/immutable snapshots/court/independent insurer planes/live-data release holds remain. Full product scope, all stages, historical then live pilots and maps-last remain required.
