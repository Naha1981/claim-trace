# Walkthrough script: 10 minutes for the pilot contact

Two sample claims and one sample look-back file carry the story. Everything on
screen is sample data. Say so once at the start, then let the product talk.
Every page ends with the same footer: *SYNTHETIC DATA, no real people · Leads, not findings · A person decides.*

- **Case 1: CLM-2026-00421, R 25 000.** A valid funeral claim. Nothing flagged. Paid quickly.
- **Case 2: CLM-2026-00887, R 75 000.** Several risk signals. Payment held, investigated, declined with an appeal route. Protected R 75 000, saved R 75 000, recovered R 0.
- **Look-back file:** the built-in six-month synthetic book (about 2 000 fictional claims with planted patterns).

The point to land: ClaimTrace finds money already lost, speeds up the good
claims, holds the risky ones, and only people make decisions.

The menu has eight items: Home, Claims, Look-back, Investigate, Recovery,
Value & Reports, AI agents, Compliance. Settings and Help sit at the bottom.
Each page has one title, one sentence and one main button. Background detail
sits behind the **Info** button at the top right.

## Minute 0 to 1: set the scene

Open **Home** (`/`).
Say: "Everything you'll see is sample data: fictional people, fictional claims. This is what needs you today and the money protected so far."
One line for each money type, each with its own colour and label:
*protected* = a risky payment stopped before it left; *saved* = confirmed after human review and Finance sign-off; *found* = already paid wrongly, found in a look-back; *recovered* = cash back in the bank, matched to a bank line.

## Minute 1 to 3: look-back finds what was missed

Open **Look-back** (`/leakage`) and press **Load synthetic six-month book**.
Say: "Drop in an export of paid claims, messy headers and all. This is the six-month sample."
Point at:
1. The ingest summary: rows read, rows analysed, rows rejected with a reason. Duplicate export rows are kept and flagged as possible duplicate payments, never deleted.
2. The ranked leads (High, Medium, Low), each with why it was flagged, an innocent explanation, the Rand at risk and the next human step.
3. **Verify a death**: free checks first; Home Affairs confirms the death notice (form DHA-1663) through the insurer's channel.

Large books (12 months, 100 000+ rows) upload as a raw file; the default limit is 50 MB, about 200 000 rows. Say: "These are leads, never verdicts."

## Minute 3 to 4: a clean claim moves fast

Open **Help → Example** (`/see-worked-case-example`) for **CLM-2026-00421**.
1. Claim received with consent on record.
2. Checks run on identity, death, beneficiary, duplicates and agent. All clean.
3. The decision clock counts SA business days from the last document. Weekends and public holidays are skipped.
4. A claims manager approves in one decision.
Land it: "No friction for honest families. The fast track is the default."

## Minute 4 to 6: a risky claim gets held

Open **Claims** (`/claims`) and pick **CLM-2026-00887** (R 75 000, claimant is a cousin).
Use the tabs on the claim: **Summary**, **Sources**, **Agent**, **Delay notice**.
1. Show the signals. Each carries an innocent explanation and a next human step. Nobody is called a fraudster.
2. Payment is held **before** payout. That hold is the R 75 000 protected.
3. **Investigate → Case workspace** shows the evidence, each item sealed in the evidence vault.
4. A senior claims manager declines with written reasons and an appeal route. The person who proposed the decline cannot approve it.
Land it: "R 75 000 protected, R 75 000 saved, R 0 recovered, because it never left the account."

## Minute 6 to 8: the controls an insurer asks about

- **Home → Needs your OK** (`/needs-ok`): every AI recommendation waits for a named person. Nothing pays, sends or books by itself.
- **Value & Reports → Savings ledger** (`/savings-ledger`): tabs for **Position**, **Reconciliation** and **Transactions**. Each Rand has a state and a receipt.
- **Value & Reports → Finance sign-off** (`/value-board`): tabs for **Summary**, **Ledger**, **Board pack** and **Deadline clock**. Two different people must sign; the board PDF is made by the server.
- **Compliance** (`/compliance`): every action and approval, attributable and exportable. Consent gaps show as gaps, never as a pass.
- **AI agents** (`/ai-agents`): describe a task or pick one; it opens in a side panel and nothing runs until a person approves. The agents never submit a form.

## Minute 8 to 9: what is live and what is sample (say it straight)

- Address checks use open data (OpenStreetMap search and public street photos from Panoramax, or Mapillary when a key is set). Google is never called.
- SIM-swap and RICA checks are sample adapters, clearly labelled.
- CIPC and HPCSA lookups are labelled walkthroughs until register access is arranged. They stop before submit and never invent a result.
- Default model mode is rules only: no claim text is sent to an outside model.
Say: "I'd rather show you a labelled sample check than a fake green tick."

## Minute 9 to 10: the ask

"The pilot runs on your claims data, hosted in South Africa, with your claims managers as the approvers. ClaimTrace never decides. Your people do, faster and with the evidence in front of them."

## Do's and don'ts for the presenter

- Do say "sample data". Don't say "demo".
- Do show the sample labels. Don't let anything read as a live register or bank check.
- Do show the appeal route on a declined claim. Don't let a signal sound like an accusation.
- Don't promise a timeline on CIPC or HPCSA access.
