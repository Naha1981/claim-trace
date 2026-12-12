# What we need from each insurer (Liberty, UMA and others)

**Step one needs no personal data:** please send only the **column headings** of your paid-claims export
(the first row of the file, with no claims under it). We use them to set up and save your column mapping and to tell you
exactly which checks can run.

**No claims data before sign-off.** A pilot on real claims starts only after (1) a signed data-sharing
agreement, (2) a POPIA operator agreement (section 21: we process only on your instructions, with security
measures in place) and your POPIA sign-off, and (3) our release checklist. Until then the system refuses real files.

## File

| Item | What works |
|---|---|
| Format | CSV (comma, semicolon or tab separated) or Excel `.xlsx`, one claim per row, headings in the first row |
| Period | Six months of paid and rejected funeral claims |
| Expected size | Usually 5,000 to 100,000 rows. Tested on synthetic files: 100,000 claims in about 10 seconds (CSV) or 20 seconds (Excel) |
| Limits | Up to 50 MB and 250,000 claims per file. For anything bigger, split it by month or save it as CSV (CSV files are smaller) |
| Headings | Your own names are fine ("Policy No", "PolNum", "policy_number"). You can correct any match on screen |

## Columns we ask for, and which check each one unlocks

Missing columns never break the scan. The check that needs them is skipped and the report says why, for example
"Rule d (shared bank account, phone or e-mail) skipped: no bank account, phone or e-mail column found."

| Column | Needed for | Notes |
|---|---|---|
| Claim number | **All checks** (required) | One per claim |
| ID number of the deceased | Rule a: same deceased claimed more than once | 13-digit SA ID |
| Policy number | Rule a: tells "two claims on one policy" (payment hold) from "several policies" | |
| Certifying doctor | Rule b: doctor with many early claims · Rule j | Name or practice number |
| Date of death | Rules b, h, j | Any common date format |
| Policy start date | Rules b, h | |
| Funeral parlour | Rule c: parlour as informant or outside its area | |
| Informant (who reported the death) **or** Province | Rule c | Either one is enough |
| Payout bank account **or** Phone **or** E-mail | Rule d: shared across unrelated households (bank account can hold a payment) | Any one is enough; all three is best |
| Household or family reference | Rules d, e: stops one big family looking like many households | Strongly recommended |
| Address | Rule e: many households at one address | |
| Policyholder ID number | Rule f: one person paying cover on many unrelated lives · Rule g | |
| Claimant name or Claimant ID | Rule g: claimant with no visible link to the deceased | |
| Name of the deceased, Relationship, Beneficiary | Rule g | At least one |
| Agent or broker | Rule h: claims bunched just after the waiting period | Code is fine |
| Home Affairs office **and** Death registration date | Rule j: late registrations by office and doctor | Both needed |
| Amount paid, Claim status | Report only | Not used to flag |

## What we will send back after the headings

- Your saved column mapping (headings only, stored per insurer).
- The list of checks that will run and those that will be skipped, with the reason for each.
- Any extra column that would unlock a skipped check.

## What the pilot will and will not show

- **Will show:** how many leads each check raises on your real book, how many your investigators confirm or explain,
  and how many payments would have been held. Thresholds are illustrative, not calibrated, until we tune them on your data.
- **Will not show from synthetic data:** real-world detection rates or savings. Those come only from the pilot.

Contact for questions about this request: the ClaimTrace project lead named in the data-sharing agreement.
