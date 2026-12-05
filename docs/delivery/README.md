# Controlled insurer delivery

The owner-supplied [Build Programme](BUILD_PROGRAMME.md) is the delivery sequence. Preserve existing working functionality; this is not a greenfield rewrite. Its source document labels itself version 2.0, prepared 5 December 2026. That supplied label is not independent evidence of deployment, authorisation or current runtime state.

## Working agreement

- Prompt 0's standing engineering rules apply throughout this programme.
- Work on one numbered outcome at a time; run its focused and regression checks and record exact results. The owner's later explicit instruction authorises autonomous continuation and review PRs without waiting between completed prompts; it supersedes the per-prompt conversational pause, **not** the test gates, unresolved-blocker stop or deployment approvals. A failed, skipped, blocked or unexecuted check is not a pass.
- Keep live-data release guards intact. No real claimant documents, identities or payment data without the insurer's explicit authority for the exact environment, purpose and users, plus completed release controls.
- UMA and Liberty require independently isolated data planes and separately recorded acceptance. Reuse code/templates, never customer data, keys, credentials, queues or backups.
- Findings, entity matches, graphs and AI/media scores are leads for human review. No automatic adverse decision, claimant message, portal submission or payment/recovery action.
- Keep candidate exposure, verified error, approved recovery, demand and bank-reconciled cash distinct. No demographic/proxy scoring or cross-insurer training/matching by default.
- Preserve licences and provenance. Do not add n8n under the current licence decision.
- Do not deploy, promote, repoint the public domain or alter customer data without explicit approval naming the exact build and target. A GitHub merge is not insurer acceptance or proof of deployment.
- Record evidence, unresolved risks and rollback for every step. Do not promise security certification, payment or commercial acceptance from software tests.

## Delivery log

| Prompt | Outcome | Evidence | Decision |
|---|---|---|---|
| 0 | Working rules recorded and programme preserved byte-for-byte | This file; `BUILD_PROGRAMME.md`; source SHA-256 in baseline record | Applied as standing instructions, not a release approval |
| 1 | Protect repository; inspect current main/history/deployment boundary; establish test baseline | [Baseline report](BASELINE.md), `baseline.json`, `baseline-checks.json` | BLOCKED: see baseline report; no product feature or production change |
| 1 follow-up | Legacy workspace tool links retain query/fragment and Back behavior | [Remediation 01](PROMPT1-REMEDIATION-01.md); original document-link test plus new regression coverage | Bounded fix PASS; overall BLOCKED, including remaining browser/native-install gaps |
| 1 autonomous follow-up | Reconcile seven stale browser assertions against recorded UI/ledger changes; pin all current menu destinations and test consolidated routes | [Remediation 02](PROMPT1-REMEDIATION-02.md); [local RED gate proof](remediation-02-gate-proof.json) | Bounded reconciliation PASS; overall BLOCKED: final E2E 113 pass / 2 fail / 4 skip, native install unavailable |
| Owner exception | Continue non-map work; fix maps at the final step | Latest owner instruction recorded in [execution rules](AUTONOMOUS_RUN.md) | Live-map failures DEFERRED, not passed; no deployment/native-runtime approval |
| 2 | Audit computer-use/agent lineage, dependencies, models, assets and licence obligations; add completeness guard | [Provenance report](PROVENANCE.md), [register](provenance.json), `scripts/check-provenance.mjs`, 5 new tests and CI completeness step | Audit implementation complete; BLOCKED on material source-rights/FFmpeg/media-model review, not maps |
| 3 | Source/branch feature inventory and dependency map; 34 capabilities, 20 store boundaries, 48 base routes | [Feature matrix/map](FEATURE_INVENTORY.md), [structured inventory](feature-inventory.json), [verification](PROMPT3-VERIFICATION.md) | Documentation PASS; no production-connected feature substantiated; licence/release holds unchanged |
| 4 | Repeatable synthetic diagnostic baseline; six new tooling tests; CI helper coverage/independent-gate evidence; complete suite-to-feature index | [Baseline report/tasks](TEST_BASELINE.md), [fresh evidence](test-baseline.json), [test map](TEST_FEATURE_MAP.md), `scripts/run-test-baseline.mjs` | Tooling/capture complete; overall BLOCKED: unit 613 pass / 1 skip, helpers 6 pass, acceptance 38 pass; browser collection only; 17 advisory package records; no clean/native/release pass |
| 5 | Product requirements/domain glossary candidate; separate unmapped UMA/Liberty acceptance contracts; money/state regressions | [Requirements](PRODUCT_REQUIREMENTS.md), [glossary](DOMAIN_GLOSSARY.md), [contract](insurer-requirements.json), [verification/open gaps](PROMPT5-VERIFICATION.md) | Documentation/test outcome complete for review; conformance/release BLOCKED: focused 18 pass / 2 failing TODOs; fresh unit 631 pass / 1 skip / 2 TODOs; no runtime logic changed or insurer signoff |
| 6 | Privacy/insurance engineering-control register; source/applicability questions and per-purpose UMA/Liberty review records | [Control matrix](PRIVACY_CONTROLS.md), [register](privacy-controls.json), [legal/source requests](PRIVACY_LEGAL_QUESTIONS.md), [verification/gaps](PROMPT6-VERIFICATION.md) | Unapproved review candidate complete; legal/control/release BLOCKED: focused 8 pass / 1 failing privacy TODO; fresh unit 639 pass / 1 skip / 3 TODOs; no legal opinion or runtime change |
| 7 | Threat model, blocking risk register, sandbox/egress/support requirements; narrow privacy denial fix and shipment-stage contract | [Threat model](THREAT_MODEL.md), [structured risks](threat-model.json), [six-month stages / day-one shipment](SHIPMENT_ACCEPTANCE.md), [verification](PROMPT7-VERIFICATION.md) | Bounded review/fix complete; shipment BLOCKED: 14 P0 / 7 P1 risks; focused 14 pass; fresh unit 649 pass / 1 skip / 2 financial TODOs; privacy exposure narrowly fixed, full subject scope still open |
| 8 | Full-product modular-monolith/dedicated-plane architecture proposal; all-feature report/court pipeline and migration gates | [Architecture](TARGET_ARCHITECTURE.md), [register](target-architecture.json), ADR-003/004/005, [report/evidence contract](REPORT_EVIDENCE_CONTRACT.md), [verification](PROMPT8-VERIFICATION.md) | Design candidate complete; ADR approval/implementation/shipment BLOCKED: focused 9 pass; fresh unit 655 pass / 1 skip / 2 financial TODOs; 34 required feature contributions, no MVP or silent descoping; no court/runtime/migration acceptance |
| 9–44 | Not started | [Autonomous continuation authorised](AUTONOMOUS_RUN.md); ADR review precedes architecture implementation; prior holds and complete-product/report/court acceptance still apply | NOT RUN |

The active Arena delivery branch is fixed: `arena/d4ca1e25-claim-trace`. Do not create or switch branches to follow the generic branching advice in the supplied programme. This branch was fast-forwarded to fetched `origin/main` before baseline testing; no feature cherry-picks, history rewrite or remote push was performed for this baseline step.

## Deployment boundary

The supplied programme says the public domain is served by `insurance-god-eye-view`. Existing `docs/ops/domain-front-door.md` instead records a historical move to a Cloudflare front door and Railway origin. Neither statement proves the **current** production routing, source repository or served commit. Treat the boundary as unresolved. No DNS, Cloudflare, Railway, Render, customer data or production configuration was queried with credentials or modified during this step.

Do not execute historical deployment/rollback commands merely because they appear in repository documentation. First reconcile the current topology with the owner and obtain an approved change plan.
