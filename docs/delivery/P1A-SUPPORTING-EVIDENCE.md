# P1a: Supporting Evidence panel for H-01 (shared bank account)

SYNTHETIC DATA, no real people. Measured on this branch, 20 Dec 2026.

## What Lawrence can now do

Daily Triage → **RED 7** → the list of all 7 red claims → a claim (for example SYN-TL-04) →
its evidence report → **Open supporting evidence** on finding H-01 → a side panel with seven sections:

1. **Why it was flagged**: the rule's own sentence, how many policies share the detail, when it was first flagged, the innocent explanation, what clears it, and what to check next. Open by default.
2. **The document itself**: the record the account came from, where it came from, the masked account (`•••• 9201`), and the three-month statement requirement shown as *Not checked*, because no statement file is on record. No page or highlight is made up.
3. **Cross-claim matches**: every other policy sharing the detail, each with its state (*Needs review*, *Passed* when a verified relationship explains it, *Missing* when there is no source record), and same / different / unknown for account holder, deceased, beneficiary and policy. Where the matching policy has a claim in the workspace, the claim is a link to its own evidence report.
4. **Verification results**: source records on both sides, account number format, AVS-R (shown as *Simulated, not verified* while it is simulated) and account holder names. Each row has its source and time.
5. **People and providers**: the parlour on the claim, declared relationships, matches by detail, and the legitimate explanation.
6. **Document forensics**: recorded inconsistencies as *indicators*, never "confirmed".
7. **Status, notes, outcome and audit**: a checklist, reviewer actions and the outcome from the existing review flow (no second decision system), plus the audit trail.

It closes with: *"A repeated account is a lead for a person to review. It is not proof of anything."*

Screenshots: `docs/delivery/p1a/` (desktop and phone): triage, red list, report button, the panel, and the panel with every section open.

## Fixed on the way (it blocked the flow)

**RED 7 on the tile opened a list of 1.** The list kept only claims in the screen's claim book, so the six scenario-book red claims (including every shared-account claim) could not be reached. It now lists every claim the server puts on the light (`rowsOnLight`, `ClaimsByLight.tsx`), with a regression test.

## What did not change

- **Engine:** lights, counts, rules, the `Assessment` type, catalogue defaults and `inputs_sha256` are unchanged. All 22 sample claims were compared with `docs/delivery/p0-baseline/routing-baseline.json` on the live app: same counts (Red 7, Amber 7, Not fully assessed 7, Green 1), same Rand values, same light, fingerprint and check results on every claim. The only engine edit is exporting `sharedMatches` read-only, so the panel lists exactly what H-01 used.
- **Security:** sign-in, roles, tenant isolation and the agent/AI refusal are the same as the claim detail. No locked test, `docs/LOCKED.json`, navigation or migration was touched.

## How it works

- `GET /api/v1/claim-routing/claims/:ref/findings/:ruleId/evidence` (in `server/claimRouting.ts`), built by `server/findingEvidence.ts`, a pure read model.
- A claim from another organisation, an unknown claim, or a rule other than H-01 → 404. An agent or AI caller → 403, recorded in the security audit.
- Each view by a signed-in person writes one `routing.finding_evidence_viewed` audit line (rule, masked: true, assessment id). A signed-out sample visitor's read writes nothing.
- Bank numbers are masked for **every** role. Unmasked view is P1b (owner decision 4).
- UI: `src/components/evidence/FindingEvidencePanel.tsx` (+ `finding-evidence.css`), opened from the evidence report. Labelled dialog, focus on the close button, Esc closes, full width on a phone.

## Tests added

- `server/findingEvidence.test.ts` (8):
  - fixtures: 7-policy shared account with mixed holder names, verified parlour exemption, missing source record → "incomplete";
  - simulated AVS-R never passed;
  - masking;
  - route: 7 linked related claims, masked, one read-audit line, assessment and counts unchanged, no raw bank number in any stored record;
  - tenant / unknown / rule 404;
  - sign-in, role and agent refusals.
- `src/lib/routing/findingEvidence.render.test.ts`: the button appears only on H-01; seven sections with "Why" open; related-claim links; masked; simulated chip; closing line; no accusation words.
- `src/lib/routing/triage.render.test.ts`: the RED-list regression.

## Limits (honest)

- **No bank statement files** are on record for the sample claims, so section 2 shows the account from the claim record and says the page, date and age cannot be shown. Linking Evidence Vault originals is next.
- **Account holder names** have no source yet, so every match shows "unknown". The comparison is built and tested; it needs the insurer's data (PLAN step 4 migration, with P1b).
- In the sample data, the red shared-account claims match **book policies that have no claim**, so their panels show the policy with "No claim on it is in this workspace" instead of a link. Links appear when the matching policy has a claim (tested with the 8-claim fixture). Adding a sample claim that shares an account would change the Red count, so it was not done without approval.
- Related-claim links open the **evidence report** (`/claim-report?claim=`), not `/case-workspace`, because the case workspace only knows claim-book claims and would show a different claim for a scenario claim.
- The panel opens from the evidence report only. Opening it from the Case Workspace is planned for P3, when the case areas are rebuilt.
