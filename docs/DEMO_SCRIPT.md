# Walkthrough script - 10 minutes for the pilot contact (Pride Life pilot)

Two sample claims carry the whole story. Everything on screen is sample data;
say so once at the start, then let the product talk.

- **Case 1 - CLM-2026-00421, R25,000.** A valid funeral claim. Nothing flagged. Paid quickly.
- **Case 2 - CLM-2026-00887, R75,000.** High-risk indicators. Payment held, investigated, declined with an appeal route. Protected R75,000, saved R75,000, recovered R0.

The point to land: ClaimTrace speeds up the good claims and holds the risky
ones - and only people make decisions.

## Minute 0-1 - Set the scene

Open the Executive Board (`/`).
Say: "Everything you'll see is sample data - fictional people, fictional claims. This is the money view: what came in, what was protected, what was saved."
Point at the savings waterfall and the rand figures. One line each:
*protected* = a risky payment stopped before it left; *saved* = confirmed after human review; *recovered* = money clawed back after the fact (R0 here - the win was stopping it, not chasing it).

## Minute 1-3 - Case 1: a clean claim moves fast

Open the worked example for **CLM-2026-00421** (Example screen, `/see-worked-case-example`).
Say: "A spouse claims R25,000 on a funeral policy. Watch what the system does with a *good* claim."
Walk the timeline:
1. Claim received with consent on record.
2. Automated checks run - identity, death, beneficiary, duplicates, telecom, agent, provider. All clean.
3. The PPR clock runs on SA business days and only once the documents are complete - weekends and public holidays don't burn the claimant's time.
4. A claims manager approves in one decision. R25,000 paid quickly.
Land it: "No friction for honest families. The fast lane is the default."

## Minute 3-6 - Case 2: a risky claim gets held

Open **CLM-2026-00887** (R75,000, claimant is a cousin, not immediate family).
Walk the timeline:
1. Claim received.
2. Automated checks raise multiple high-risk indicators - show the indicators panel. Say: "These are leads, never verdicts. Every indicator carries an innocent explanation and a next human step. We never call anyone a fraudster."
3. A claims assessor holds payment **before** payout. That hold is the R75,000 protected.
4. An investigator opens the evidence pack: cross-claim duplicates, document findings, provider patterns - each finding hashed into the evidence vault with its evidence class.
5. A senior claims manager declines after review, with written reasons and an appeal route.
Show the decision record: the decline was proposed by one person and approved by a *different* one. The proposer can never approve their own decline.
Land it: "R75,000 protected, R75,000 saved, R0 recovered - because it never had to leave the account."

## Minute 6-8 - The controls an insurer asks about

- **Needs Your OK** (`/needs-ok`): every AI recommendation waits here for a named human. Nothing pays, sends, or books by itself.
- **Savings Ledger** (`/savings-ledger`): each rand has a lifecycle state and a Finance-confirmed receipt hash; statements freeze with a tamper-evident hash.
- **Audit** (`/compliance`): every action, every decision, every approval, attributable and exportable.
- **POPIA view**: consent coverage per claim, retention by record category, data-subject rights requests, PII masked by role. A claim without consent shows as a data gap, never a pass.

## Minute 8-9 - What is simulated today (say it straight)

From the integration matrix on the AI team screen (mirrors `docs/LIMITATIONS.md`):
- Maps/address checks, SIM-swap/RICA telco checks: simulated adapters, clearly labelled, swap-ready for live connectors.
- CIPC and HPCSA register lookups: labelled placeholder walkthroughs until register access is arranged - they stop before submit and never invent a result.
- Voice runs fully on-device (Vosk); audio never leaves the tab.
Say: "I'd rather show you a labelled simulated check than a fake green tick."

## Minute 9-10 - The ask

"The pilot runs on your real claims data, in your region (af-south-1 / Azure SA North residency is the production design), with your claims managers as the approvers. ClaimTrace never decides - your people do, faster and with the evidence in front of them."

## Do's and don'ts for the presenter

- Do say "sample data". Don't say "demo".
- Do show the simulated labels. Don't let anything read as a live register or bank check.
- Do show the appeal route on a declined claim. Don't let an indicator sound like an accusation.
- Don't promise a timeline on CIPC/HPCSA access; it is a placeholder pending real access.
