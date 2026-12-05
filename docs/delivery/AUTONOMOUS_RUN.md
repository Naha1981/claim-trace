# Autonomous delivery authorisation and limits

The owner explicitly authorised continuing through the numbered programme one prompt at a time without conversational approval after each completed step, creating review PRs and leaving merging to the owner. This updates the original per-prompt pause rule; it does not alter the preserved source programme or its provenance hash.

## Execution rules

1. Finish the active prompt and its gates before starting the next. The owner's later explicit instruction, "Continue building we will fix the maps as the last step", authorises deferring live-map fixes while advancing non-map engineering work; it does not mark the baseline, map checks or release gates passed. Native-install limitations remain recorded and diagnostic checks cannot certify native runtime readiness. Other material blockers still require resolution; do not silently skip them or label later features finished.
2. Keep changes small and reversible, with exact commands, exits, failure/skip totals, evidence, unresolved risks, manual steps and rollback. Distinguish feature implementation from insurer acceptance.
3. Use synthetic data and preserve `server/releasePolicy.ts`. General build authorisation is not exact insurer/environment/data-processing permission.
4. Do not merge PRs for the owner. No production deployment, customer import, DNS change, destructive infrastructure action or secrets use is authorised by the instruction to work autonomously.
5. Keep UMA and Liberty isolated. No automatic repudiation/payment, portal submission, claimant contact or recovery demand. Preserve Finance maker-checker requirements and money-state distinctions.
6. This Arena session is fixed to `arena/d4ca1e25-claim-trace`. GitHub permits only one open PR for the same head/base pair. While PR #7 remains open, completed bounded changes must be separately documented/committed in that PR. Do not create another branch, close the owner's PR or pretend there are independent PRs for every prompt. Once a PR is merged, a subsequent PR can be opened from this same active branch for later changes.
7. A chat session is not a guaranteed persistent overnight worker. Do not claim the whole programme is running indefinitely or promise a completion time. Leave an honest continuation record when execution stops.

## Run position

- Current numbered outcome: **5 — product requirements/domain definitions and regression contracts**, following the owner's further “Continue building”. Bounded documentation/tests are complete as a review candidate; no runtime functionality or live configuration changed. See [requirements](PRODUCT_REQUIREMENTS.md), [glossary](DOMAIN_GLOSSARY.md), [independent unmapped insurer contracts](insurer-requirements.json) and [verification/open gaps](PROMPT5-VERIFICATION.md). Focused tests: 18 pass / **2 failing desired-contract TODOs**. Fresh diagnostic unit: 631 pass / 1 skip / 2 TODOs; helpers 6 pass; acceptance 38 pass / 6 invariants; 119 browser tests collected, none executed. Overall gate remains **BLOCKED**, including transaction deduplication, fees/authority and incomplete state-machine acceptance (P5-G01–G06); no owner/insurer approval fabricated.
- Prompt 4 tooling/capture/test map remain complete historical snapshots: [TEST_BASELINE.md](TEST_BASELINE.md), [test-baseline.json](test-baseline.json), [test-to-feature map](TEST_FEATURE_MAP.md). No clean/native/runtime or insurer baseline pass. Seventeen npm advisory package records still require review; no fresh audit or native installation was attempted in Prompt 5.
- Prompt 3 inventory/map remains completed documentation-only. See [FEATURE_INVENTORY.md](FEATURE_INVENTORY.md), [feature-inventory.json](feature-inventory.json) and [verification](PROMPT3-VERIFICATION.md). Continuation did not authorise execution or replacement of held assets.
- Prompt 2 audit implementation/tests are complete; material source-rights/model/FFmpeg reviews remain **BLOCKED**, with 28 open review items. See [PROVENANCE.md](PROVENANCE.md) and [provenance.json](provenance.json). Inventory progress does not clear these holds.
- Prompt 1's live-map failures: **explicitly deferred to final hardening by owner**, not fixed/passed. Other native/runtime/production-readiness limitations remain visible.
- Prompt 6 and later: **not started**. The latest owner continuation supported the explicitly bounded Prompt 5 documentation/tests only; it did not waive the baseline/remediation decision for held runtime or live feature work. Prompt 4 tasks P4-NATIVE/RIGHTS/BROWSER/ADVISORIES/HUMAN and deferred P4-MAPS remain visible, alongside all six open P5 gaps. No held runtime, native media/model or portal execution was performed. Fabric's recorded main-only implementation is still absent from this branch and needs controlled reconciliation, not a silent rebuild/import.
- Review PR: [#7](https://github.com/Naha1981/claim-trace/pull/7), initially the legacy workspace deep-link fix; later Prompt 1 follow-ups are recorded separately.
- Original evidence: [BASELINE.md](BASELINE.md).
- Deep-link fix: [PROMPT1-REMEDIATION-01.md](PROMPT1-REMEDIATION-01.md).
- Current follow-up: [PROMPT1-REMEDIATION-02.md](PROMPT1-REMEDIATION-02.md).

No human review, insurer signoff, Finance approval, live-data authorisation or production acceptance is implied by the autonomous build instruction.
