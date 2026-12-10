# Look-back review: risk tiers (F-4)

A tier sets **review order only**. It is a lead, not a finding of fraud, and it never triggers an automatic decision.

Code: `src/lib/engine/riskTiering.ts`. Every flagged claim carries a "why this tier" line (`tier_basis`).

## How a claim is scored

| Step | Rule |
|---|---|
| Base | Sum of rule weights (table below). |
| Early claim | "Claim soon after policy start" fires in the first 12 completed months. It weighs **4** in months 1–6 (inside the waiting period) and **3** in months 7–12, so every first-year claim is at least Medium. |
| Waiting period | "Natural death inside the waiting period" weighs **5** (High on its own). It needs a cause-of-death column that says natural; accidental death is covered from the first premium and is never flagged by it. Funeral cover only: rows whose product is plainly life cover are left out. |
| Stacking | +1 when two independent rule families hit the same claim (payment, life, money, people, document, timing, amount). Weak concentration rules (weight 1) do not count. |
| Ring | One bank account, document, beneficiary, policyholder or insured life linking **4 or more** claims or lives is High on its own. |
| Same life, many policies | One insured life on **3 or more** policies held by different people is High on its own (the murder-for-money signature). |
| Family check | If every linked name shares one surname, the group is smaller than 8, and no second strong rule family hits, the ring is held at Medium with the reason shown ("may be one family; confirm the household"). The flag is never removed. |

Tiers: **High** is 5 or more, **Medium** is 3 to 4, **Low** is below 3.

## Weights

| Rule | Weight |
|---|---|
| Possible duplicate payment | 3 |
| Same insured, date and amount on different references | 3 |
| Shared bank account across unrelated claims | 3 |
| Reused document across claims | 3 |
| Beneficiary across unrelated lives | 3 |
| Same insured identity paid more than once | 3 |
| Cover held over another person's life | 3 |
| Elevated early-claim rate against peers | 4 |
| Natural death inside the waiting period | 5 |
| Claim soon after policy start | 4 in months 1–6, 3 in months 7–12 |
| Amount far above typical claim | 2 |
| Claim reported long after the event | 2 |
| Originator, funeral parlour, certifying doctor concentration | 1 |

All thresholds are illustrative defaults in `DEFAULT_TIERING`. An insurer can set its own (`TieringConfig`).

## Proof: the stress books

Run `npx tsx scripts/stress/run.mts 15000 30000`. CI runs a 4,000-claim version in `src/lib/engine/stressBook.test.ts`.

The books plant every Part 7 pattern and four innocent control groups: large families sharing an account, a matriarch as beneficiary for a clan, big honest parlours, and long-standing policies claimed late. Each book runs with full columns, with no household column, and as a thin file.

Results on 8 Dec 2026, 15,000-claim book (18,518 rows):

| Test | Target | Before F-4 | After F-4 |
|---|---|---|---|
| S2 planted fraud in High or Medium (full columns) | 95% | 76.5% | **100%** |
| S2 ring claims in High (full columns) | 70% | 75.2% | **89.0%** |
| S3 controls in High (no household column) | 2% or less | 9.9% | **0%** |
| S6 thin file: planted in High or Medium | 95% | 52.7% | **100%** |
| S6 thin file: rings in High | 70% | 47.7% | **100%** |

The 30,000-claim book gives the same picture (100% / 87.2% / 0%).

A thin file has no policyholder, document, agent or parlour column, so those patterns are scored on the other two books.

## Known limits

- The waiting period is taken as 6 months, the PPR Rule 2A.6 maximum. A product with a shorter waiting period, or a waiver, explains a natural death in months 1–6; the lead says so.
- Without a cause-of-death column, months 1–6 claims are Medium and the natural-death count shows "Not in file".
- A reused document on 3 claims is Medium. It becomes High at 4 claims, or with a second rule family.
- A ring disguised as one family (one surname, fewer than 8 claims, nothing else unusual) is held at Medium. Check the household before raising it.

## Early claims (policy age at claim)

Code: `src/lib/engine/policyAge.ts`. Plan and next screening set: `docs/EARLY_CLAIMS_PLAN.md`.

| Band | Completed months from inception to claim date |
|---|---|
| Months 1–6 (inside waiting period) | 0 to 5 |
| Months 7–12 | 6 to 11 |
| Over 12 months | 12 or more |
| Unknown | inception or claim date missing, or claim dated before inception |

Every flagged claim carries `policy_age_days` and `policy_age_band`, also in the flagged-claims CSV. The review has its own early-claims line (`early_claims`) under Financial position: claims, paid and pending rands, and natural deaths for months 1–6 and months 7–12. The bands add up to the portfolio overview.

The review never estimates how many early claims are fraudulent and never projects a rand figure for the band. The figures are the insurer's own file.
