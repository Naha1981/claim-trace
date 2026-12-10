# Early claims: pilot plan

Claims made in the first 12 months of a policy get their own band in the six-month look-back.

**Rule.** PPR Rule 2A.6 allows a funeral waiting period of at most 6 months for natural death and none for accidental death.

- **Months 1–6** normally pay accidental death only. A natural death here falls outside the cover, unless a waiver applies or a date is wrong.
- **Months 7–12** are payable, but the premium history is short.

**No estimate.** ClaimTrace does not estimate how many first-year claims are fraudulent, and does not put a rand figure on the band. Both numbers come from the insurer's own book in the look-back.

## In the pilot now

| # | Check | Fields | Where |
|---|---|---|---|
| 1 | Policy age at claim, scored on every claim. Months 1–6 and months 7–12 are separate report lines with paid and pending rands. | `policy_inception_date`, `claim_date` (date of death), `amount_zar`, `status` | `policyAge.ts`, rule "Claim soon after policy start", `early_claims` in the review |
| – | Waiting period: natural death in months 1–6 on funeral cover is a strong lead (High). Accidental death is never flagged by this rule; rows marked plain life cover are left out. | `cause_of_death` (optional; headers such as "Cause of death", "Manner of death", "Natural/Unnatural") | rule "Natural death inside the waiting period" |

Scoring: months 1–6 weigh 4, months 7–12 weigh 3 (Medium), a natural death inside the waiting period weighs 5 (High). See `docs/LOOKBACK_SPEC.md`.

## Next screening set

These eight checks are planned, not built. Each needs fields an insurer export does not always carry. They will be added once a pilot insurer confirms the fields exist in its book.

| # | Check | Fields needed | Builds on |
|---|---|---|---|
| 2 | Reinstatement history. A revived policy restarts the waiting period, so policy age is measured from the latest reinstatement. | `lapse_date`, `reinstatement_date`, `reinstatement_count` | Check 1 |
| 3 | Premium behaviour: returned debits, grace periods used, cash or third-party payments. | `first_premium_date`, `premiums_paid_count`, `returned_debits_12m`, `grace_periods_used_12m`, `payment_method`, `premium_payer_id` | – |
| 4 | Beneficiary added or changed inside the first year. | `beneficiary_changed_date`, `previous_beneficiary_name` | "Beneficiary across unrelated lives" |
| 5 | Cover increased close to the claim. | `cover_increase_date`, `sum_assured_before_zar`, `sum_assured_at_claim_zar` | – |
| 6 | One life insured under more than one policy, including policies not yet claimed on. | `insured_id` across the policy register (not only the claims file) | "Same insured identity paid more than once" |
| 7 | Shared cell number, ID, bank account or address across claims. | `phone`, `claimant_id`, `bank_account`, `address` | "Shared bank account across unrelated claims" |
| 8 | Early claims clustering on one writing agent, compared with that agent's whole book. | `agent`, plus `agent_policies_in_force` from the policy register | "Elevated early-claim rate against peers" |
| 9 | Late notification together with a push for same-day payment. | `report_date`, `payment_requested_date`, `urgent_payment_requested`, `payment_date` | "Claim reported long after the event" |
| 10 | One doctor, clinic or mortuary far above its share of deaths. | `doctor`, `clinic`, `mortuary` | "Certifying doctor across many claims", "Funeral parlour across many claims" |

Every check stays a lead for a person to decide. None of them triggers an automatic decline, hold or payment stop.
