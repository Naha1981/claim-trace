# Lawrence acceptance: implementation, evidence and remaining blockers

## Commercial verdict

**Lawrence would not pay for this yet.**

The user's fifty-scenario pack is stricter than technical correctness. None of the full commercial scenarios can be signed off on this branch: **0 pass, 36 fail, 14 blocked**. These verdicts do not mean every constituent feature is absent or broken; each full scenario requires more than the implemented/tested subset. Feature smoke tests, synthetic candidates, seeded dashboards and AI prose are not Finance-approved savings or bank-reconciled cash.

The exact supplied `SUCCESS FOR LAWRENCE` block is preserved in `docs/acceptance/lawrence-success-definition.txt` and hashed into every scenario result. `tests/lawrence/scenarios.ts` maps the fifty actual titles, routes, known missing capabilities and supporting suites. It does not reuse the differently scoped older 38-test pack on main as if it satisfied this request.

## Built in this change

### Durable six-month synthetic audit

- `server/lawrenceAudit.ts`: tenant-scoped SQLite jobs, 1–5,000-row chunks, 100,000 rows per job, six-whole-calendar-month period validation, sequential chunk ordering, hash-bound replay, duplicate-import rejection, row-count/source-integrity checks, transactional persistence, hash-linked actor events, restart durability and paginated findings.
- `/api/retrospective/jobs`, `/jobs/:id/chunks`, `/jobs/:id/run`, `/jobs/:id`, `/jobs/:id/findings` mounted through existing identity/isolation middleware. No client tenant header is authority. The API accepts synthetic aliases only and has a 25-job evaluation quota per workspace. It is **not** a production PII ingestion route.
- `src/lib/engine/retrospectiveAudit.ts`: global, cross-chunk numerical excess-payment comparison, supplied document-digest reuse and insured/policy alias comparisons. Candidate exposure counts excess over the maximum supplied approval once per claim, avoiding summed overlapping risk amounts. An approval revision or separate valid benefit can explain the difference; original approvals/payment runs/bank records must resolve it.
- `src/components/RetrospectiveAuditPanel.tsx`, in the existing leakage screen: built-in 10,000-row fixture, synthetic JSON upload, confirmation, run/retry, job-ID reload, human-readable candidate explanations, complete paginated JSON export and clearly marked draft PDF. No claim, payment, savings or recovery ledger is mutated.
- Source SHA-256 seals bind canonical accepted row JSON, not an issuer signature or the original file's byte encoding. SQLite/checksums are not WORM.
- All protected/saved/found/recovered/fee amounts remain zero until an authoritative workflow exists. Classes are provisional **candidates**, not confirmed attribution. No unverified record is assigned Tier 1.
- Removed a quadratic row-index lookup from the existing legacy CSV analysis. Its other behavior and limitations remain separate.

### Commercial and safety foundations

- `src/lib/engine/lawrenceCommercial.ts`: exact-cent, non-stacking fee evaluation for Class A 15%, B 7.5%, C/D 0%, protected/flagged/cleared 0%, recovered 20% only with reconciliation, found 10%, future prevention 5%. Missing evidence, human approval, Finance reference, appeal route, verification, existing controls, false positives or reversals close the fee gate. Duplicate economic benefits cannot be counted twice; undefined ROI denominators produce null.
- **Integration boundary:** this is a pure evaluator for authoritative records, **not** a connected Finance approval/billing/statement-freeze service. Accepting arbitrary reference strings in a unit test does not prove those records exist. Existing invoice drafts are not converted into savings sign-off.
- Shared accusation-word guard now also protects inquiry/dispatch bodies and notification wording; specialist output uses the same classifier. This is not a universal proof about all prose/UI/log paths.
- `scripts/lawrence-license-gate.mjs`: rejects declared AGPL/BUSL/SSPL/non-commercial dependency metadata, reports unknowns and optionally fails unknowns with `--strict`. The installed `buffers` dependency has missing licence metadata and `rgbcolor` has a mixed `MIT OR SEE LICENSE` declaration requiring review; strict release review is blocked. Metadata scanning is not legal clearance.
- `scripts/lawrence-log-gate.mjs` and `lawrence-ci-tests.mjs`: detect planted identifier/email/phone/token leakage, buffer unit-test output before printing, and fail without echoing matched PII. This protects the wrapped test-output path, not every production logger.

## What actually ran

Full Node 24.13.0 `npm run check`: TypeScript, ESLint (zero errors; eight existing warnings), dependency audit, automated suites, production build and browser suite. The last gate is rerun after implementation changes; exact final counts/logs accompany the PR and downloadable evidence. Existing large-bundle advisories remain.

New regressions cover cross-chunk matches, canonical-content retries, changed-content conflicts, repeated payment IDs, cross-tenant read/write denials, role denial, invalid input, transactional rejection, restart, source tampering before scoring, exact fee arithmetic, missing commercial authorities, accusation wording and licence/PII gate fixtures.

A measured local 100,000-row run went through **20 real HTTP chunk uploads into SQLite**, then scoring and row-count checks. One recorded run ingested in **1.765 seconds**, scored over HTTP in **0.536 seconds** (engine **232 ms**). These are single-machine synthetic measurements, not production guarantees. Exact fresh rerun timings are in `benchmark.json`.

The numerical fixture planted 20 single-payment excesses plus one cross-chunk excess: **21/21 surfaced at Tier 2**, no other claim in Tier 2, no Tier 1 assigned. Candidate exposure was **R300**; saved/found/recovered/fees stayed **R0**. This is **not** 90% general planted-risk recall, and declining to assign Tier 1 is not proof of a useful calibrated Tier 1 detector. No 100% mutation-catch claim is made.

## Fifty-scenario evidence: scope matters

For every scenario, `tests/browser/lawrence-acceptance.spec.ts` starts a fresh visitor browser workspace, opens the actual route, records its screenshot and runs a supporting six-month synthetic audit fixture. It captures actual API requests/responses, a real specialist-chat attempt (blocked without model/quota), deterministic trace, SQL checks of that audit job, evidence references, hashes, audit IDs, innocent explanations and explicit missing evidence.

**It does not execute missing feature lifecycles.** The supporting fixture's database checks are not claim-specific Finance/appeal/provider/onboarding state. Its repeated R10 exposure must not be summed across fifty tests. CLM-2026-00887 is absent on this branch; the report never silently treats a SYN alias as that requested case. Fresh visitor isolation is not successful signup/MFA/tenant provisioning.

The full pack requires configured, authorised runtime integrations and implemented executors. No OAuth credentials, external accounts, real claimant data, external messages or live bank outcomes were used. The fifty-scenario verdicts remain failed/blocked even when the evidence-collection tests pass.

## Reproduction and artifacts

- `npm run check`: technical regression gate, including licence metadata check, PII-gated automated-test output and browser evidence collection.
- `npm run report:lawrence`: validate fresh complete artifacts and create `REPORT.md`, `results.json`, per-file SHA-256 manifest and ZIP.
- `npm run test:lawrence`: checks plus **strict commercial acceptance**. It deliberately exits non-zero while scenarios remain failed/blocked. A green technical gate does not hide that result.
- `npm run check:licenses:strict`: also rejects unknown dependency metadata.
- `npm run check:operational-logs -- /path/to/actual.log`: checks the supplied log, reports categories/counts only.

Generated evidence lives in ignored `.data/lawrence-acceptance/`; ZIP at `.data/lawrence-evidence.zip`. It contains all fifty scenario JSONs, screenshots, exact synthetic API payloads, actual blocked chat traces, SQL checks, benchmark chunk bodies, same-job benchmark screenshot and integrity manifest. It excludes provider credentials and runtime databases. Large generated artifacts are not added to Git.

## Release blockers and newer main

`origin/main` was fetched and inspected at **a477359**. It contains substantial newer onboarding/MFA, PPR, document intelligence, specialist, savings, observability and test work that is **not integrated into this branch**. The branch/main comparison changed 220 files. PR #1 remains genuinely conflicting. No main work was overwritten and no claim is made that this branch's results certify main or the public deployment.

Priority next work:

1. Reconcile branch/main conflicts preserving both implementations, then rerun this exact fifty-scenario pack on the integrated revision. Treat inspected main code as unverified until that run.
2. Complete/test self-service onboarding, roles, MFA/reset, retention and rights; required-document-based funeral clock, capped pause and timely approved neutral notices. This branch's legacy 14-day dispute behavior is not accepted as meeting the requested two-day pause criterion. Neither a code test nor a blog is legal certification.
3. Complete remaining queue/case panels, requested case fixture and full six-month risk families. Address imagery, RICA, SIM changes, shared attributes and missing documents must not determine adverse outcomes.
4. Implement authorised claim-evidence retrieval/executors. The current Composio router is connection setup, not Gmail/Drive/WhatsApp/Teams/CRM evidence search. CIPC/HPCSA tasks need permitted sources and an authorised executor; no bypass is attempted.
5. Bind verified outcomes to independent decision/appeal, Finance sign-off/reversals/freeze and approved bank reconciliation. Keep flagged/protected/saved/found/recovered/cleared money separate and non-overlapping.
6. Independently establish broad recall, innocents, mutation coverage, valid-claim speed, complaints, appeals and ROI. No observed bank return or real commercial result exists in this synthetic run.
7. Enable and verify executable CI. The tracked executable workflow still specifies Node 22; proposed Node 24/gates live under `docs/ci`. Prior GitHub workflow-write permission restrictions are not bypassed. Local checks and proposed YAML do not prove GitHub CI ran.
8. Resolve dependency licence unknowns, retention policy/cleanup and production approval/deployment requirements.

No production deployment, merge, real-world provider verification, claim decision, payment, recovery instruction or external message occurred.
