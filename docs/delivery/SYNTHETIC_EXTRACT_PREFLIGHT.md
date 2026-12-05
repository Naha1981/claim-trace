# Synthetic extract preflight exercise

## Boundary and use

Open `/finding-reviews`, then **Open synthetic preflight exercise** below the signed-record desk. Choose one of six bundled scenarios and explicitly run it. Changing scenario, resetting or reloading discards the prior result. The exercise accepts no uploaded, pasted, provider or signed-workspace data and does not persist its results. It is a separate client-side exercise, not an importer or an implementation of the held canonical production schema.

The fabricated balanced example contains four transactions, two claim references (including installments) and a partial reversal: gross **18,000**, reversed **2,000**, net **16,000 ZAR minor units**. These figures are neither savings nor recovered cash. The fixed window is 1 May–1 November 2026, end excluded; it is not a contractual evaluation period or insurer rule.

Other scenarios deliberately omit an amount, repeat a transaction reference, mismatch supplied totals, mix synthetic planes or reference an absent reversal target. A matching result means only that this fixture's implemented controls match. It does not authenticate sources, establish completeness, determine fraud, authorise processing or approve production use.

## Implemented controls

- Versioned synthetic fixture envelope, one fixed synthetic scope, ZAR, 1–256 rows and canonical UTC half-open time bounds.
- Required fields, unsupported fields, synthetic reference syntax, unique transaction references and positive safe-integer minor-unit amounts. Repeated claim references are allowed for installments. Sparse row arrays are materialised and rejected rather than silently skipped.
- Same-claim payment target for each reversal, payment not later than reversal, no reversal-to-reversal link and no cumulative over-reversal. Targets must be present in this closed fixture; cross-period carry-in is not supported.
- BigInt accumulation before checked numeric output. Exact supplied row count, unique claim count, gross, reversed and net controls; no inferred or silently repaired totals.
- No computed totals after malformed/scope/reference errors. Independently computed fixture totals may accompany a control-total mismatch. At most 64 value-minimal issues displayed, with a separate total issue count.
- Explicit false flags for production import authorisation, source verification and fraud determination. SYN markers are not proof of anonymisation.

## Evidence and limitations

Machine-readable local execution evidence is in `synthetic-extract-preflight-verification.json`. The final focused suite covers 26 tests. The browser exercise runs alongside the 19 existing finding-workspace/worksheet cases; responsive checks exercise 390px and 1440px, both themes, result-status contrast and horizontal bounds. These are automated checks, not a human accessibility audit, source authentication or insurer acceptance.

Earlier failed runs are retained in the evidence: initial missing-module RED test; TypeScript narrowing error corrected; browser selector errors corrected; then an HMR socket collision corrected by stopping the older preview before rerunning. No assertion was disabled. A final review also added sparse-array validation and regression coverage.

The full synthetic diagnostic intentionally retains the standing strict-provenance BLOCKED status and one existing media-model skip. Neither successful focused checks nor green publication CI changes legal, processing-authority, independent-plane, data-design, production persistence, source-rights, release or maps-last holds. This increment contains no server/API/auth/release-policy, production schema/migration, dependencies, infrastructure or workflow changes. No real insurer data was accessed.

## Rollback

Revert this increment's helper, exercise component, host inclusion, tests, additive source-inventory review and evidence/run-log entries. There is no data migration, imported record, stored exercise result or infrastructure change to reverse. Existing signed-record workflows remain separate.

## Next held work

Real extracts, arbitrary input, insurer mappings, carry-in balances, source authentication and durable preflight runs require their own reviewed designs and exact insurer/environment/purpose/processing authority. This exercise cannot clear those gates. All 34 programme features and the final maps hardening remain in scope; this bounded increment is not full shipment readiness.
