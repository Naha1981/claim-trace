# Demo day runbook: the six-month check (synthetic data)

**One line to remember:** synthetic data shows the logic works; a pilot on your own six months shows the numbers.

Everything on screen is **SYNTHETIC DATA, no real people**. Real insurer files stay blocked until the
release checklist, the data-sharing agreement and POPIA sign-off are done.

## Before the meeting (30 minutes ahead)

| Step | What to do | Check |
|---|---|---|
| 1 | Open **https://claimtrace.nahalabs.co.za** and sign in as the sample **Claims manager** (Sign in → "Sign in as a sample role" → Claims manager → Sign in with email). The free hosting sleeps after 15 minutes, so open it 5 minutes early. | The home page loads and the top bar says SYNTHETIC DATA. |
| 2 | Menu → **Look-back** → **Six-month check**. | A yellow strip says "SYNTHETIC DATA, no real people · Pilot on real claims starts after the data-sharing agreement and POPIA sign-off." |
| 3 | Do one practice run of the 5 minutes below, then refresh the page. A refresh clears every result. | Every step works. |
| 4 | Open the fallback folder `docs/fraud-network/demo-fallback/` in a second window. Have the screen recording ready to play. | You can see 11 pictures and the recording. |
| 5 | Close e-mail, chat and other tabs. Turn off notifications. | Nothing pops up. |

## The 5 minutes, click by click

### Minute 1: the problem (talk, no clicks)

Say:
- "Each claim on its own can look perfectly normal. Patterns only show when you look across many claims: one bank account paid for four unrelated families, one doctor with far too many early deaths."
- "Today checking that across six months by hand isn't practical. This screen does it in seconds, and every result is a **lead** for a person to check, never a decision."

### Minutes 2–3: the blind test

| Time | Click | Say |
|---|---|---|
| 1:00 | Tab **Blind test** → **Run blind test**. | "This builds 20,000 made-up claims from a random number. It hides a random set of patterns, and it adds innocent look-alikes: a busy hospital doctor, a large funeral parlour, a big family, a burial society. Not even I know what is hidden." |
| 1:20 | Wait for the scorecard (about 3 seconds). | "It found every hidden pattern, flagged none of the innocent look-alikes, and scanned 20,000 claims in about a second." Read the actual numbers off the screen. |
| 1:40 | **Reveal the planted list**. | "Now the answer key: what was hidden, and which rule found each one." |
| 2:10 | Optional: **Run 5 seeds in a row**. | "Five different random books, same result each time." |
| 2:40 | Tab **Fairness**. If you see **Build a test book with a held lead**, click it. | "The busy doctor was not flagged. His early-death rate is 7%, the same as his peers. The rule only fires when a rate is clearly above twice the peer rate, even after allowing for chance." |

### Minute 4: the live challenge

| Time | Click | Say |
|---|---|---|
| 3:00 | Tab **Plant a pattern**. Let the guest choose from the list, for example "Shared bank account across unrelated households". | "Pick any pattern you worry about." |
| 3:15 | **Plant it and scan**. | "It hid that pattern in a fresh book, then scanned the whole book again." |
| 3:30 | Point at the lead card. | "Here is the lead: what matched, the most likely innocent explanation, and the next check for the investigator." |
| 3:45 | Tab **4-hour lane**. | "Nearly every claim goes straight through. Only the hold patterns stop a payment; everything else is a lead while the payment carries on." |

### Minute 5: the story case and the pilot

| Time | Click | Say |
|---|---|---|
| 4:00 | Tab **Story case** → **Before: one claim at a time**. | "Four claims. Each one passes every check on its own." |
| 4:15 | **After: claims checked together**. | "Checked together, the same doctor, the same parlour and the same bank account link them, across four households that are not one family." |
| 4:30 | Tab **What this proves**. | "This shows the logic finds what it was built for, explains each lead, and leaves look-alikes alone, at six-month scale. It does **not** show real-world detection rates. For that we propose a pilot on your own six months, after the data-sharing agreement and POPIA sign-off." |
| 4:50 | Hand over the one-page request (`INSURER_DATA_REQUEST.md`). | "To start, we only need your column headings, no data." |

If there is time, show **1. Upload and map**: download a synthetic file, upload it, and show the column list and
"Rule d skipped: no bank account column found". Then show **2. Results** → **Export PDF**.

## What to say and what not to say

| Say | Do not say |
|---|---|
| "lead", "indicator", "pattern" | "fraud proven", "fraudster", "proof", "caught" |
| "On synthetic data it found every hidden pattern." | "It detects 100% of fraud." Never quote a synthetic percentage as real-world accuracy. |
| "Thresholds are illustrative, not calibrated." | "These thresholds are tuned for your book." |
| "Your numbers, your assumptions" (savings calculator, if asked; leave the boxes empty for them to fill in) | Any rand saving or detection rate we did not calculate in front of them. |
| "A person decides every claim." | "The system stops fraudulent payments." |
| "Pilot after the data-sharing agreement and POPIA sign-off." | "Send us your file today." Real files are blocked until sign-off. |

Every screen carries "SYNTHETIC DATA" in the top bar and "SYNTHETIC DATA, no real people · Leads, not findings ·
A person decides." in the footer. Older screens and the pitch documents use the same "lead, not a finding" wording.
Even so, stay on the six-month check tabs: the older screens were not part of this rehearsal.

## Known limits (say them if asked, do not hide them)

- A policy that looks genuine from end to end (a real person, a real death, correct papers) shows no pattern.
- A corrupt insider who changes records or payments is outside these rules.
- A false cause of death is outside these rules. It needs a doctor or forensic review.
- No other insurers' data is included, so cross-insurer patterns are not checked.

## Fallback if anything breaks

1. Say: "Let me show you the same run from this morning." Do not troubleshoot live.
2. Play the screen recording, or step through the pictures in `docs/fraud-network/demo-fallback/`:
   `01-upload` → `02-mapping` → `03-results` → `04-blind` → `05-plant` → `06-story-before` →
   `07-story-after` → `08-fairness` → `09-lane` → `10-savings` → `11-proves`.
3. If only one tab fails, refresh the page and go to the next tab. Each tab works on its own.

## Rehearsal record

Three runs in a row on 12 December, each from a clean start (server restarted, new browser, fresh sign-in). Each run
did the full flow: upload a 20,000-claim insurer-style file with odd headings and no bank column, fix one column, run,
export PDF and CSV, then the blind test, plant a pattern, story case, fairness (explain and release a hold), lane, savings and summary.
Every screen was checked for the synthetic label, the pilot banner and the banned words.

| Run | Steps working | Time | Page errors | Blind test result | Notes |
|---|---|---|---|---|---|
| 1 | 13 of 13 | 13.9 s | 0 | 8 of 8 found, 0 of 6 look-alikes flagged | |
| 2 | 13 of 13 | 45.5 s | 0 | 8 of 8 found, 0 of 6 look-alikes flagged | Slowed down with pauses to make the screen recording |
| 3 | 13 of 13 | 14.3 s | 0 | 8 of 8 found, 0 of 6 look-alikes flagged | Fallback pictures taken from this run |

The times are machine clicks. Spoken aloud, the flow takes the 5 minutes above.

## The AI agents switch

The demo site hides the AI agents group (AI agents, Agent operations hub, Scheduled checks, Agent connections),
so insurers never see screens that look half-connected. Nothing is deleted.

To bring it back: Render dashboard → **claimtrace-test** → **Environment** → set `CLAIMTRACE_AI_AGENTS_MENU`
to `on` → **Save changes**. Render restarts the site in about a minute. Set it to `off` to hide the group again.

