# ClaimTrace Assistant: Phase D report (ready-made bots, bot builder with review, stop switches)

SYNTHETIC DATA, no real people. Every test in this report used made-up claims (SYN-CLM-…).
Leads, not findings. A person decides.

- **Date:** 13 Dec 2026 (sandbox clock)
- **Branch:** `arena/d4ca1e25-claim-trace`. Draft pull request, marked do not merge. The live demo
  site was not touched.
- **Terms (owner, 13 Dec):** no new accounts, no spend, every claim backed by a test that can fail,
  real AI answers off until decision D1. Free until revenue stands: no paid staging service.

## 1. What changed for the person using it

**Assistant screen (`/ai-agents`):** a new **bot picker** next to the case picker. Each bot has its
own chat; switching bots switches chats. Task buttons a bot cannot do are greyed out. **Team** still
asks the group room. If an administrator has stopped all bots, the screen says so and every button
is greyed out.

**Admin → My agents → Assistant bots (`/ai-agents/assistant-bots`):**

1. **Stop all bots:** one red button. Every bot refuses at once, including the ClaimTrace Assistant
   and the group room. Legal, Underwriting, Forensics and Compliance can press stop; only Forensics
   or Compliance can start them again. Finance cannot do either.
2. **Waiting for review:** a new bot is published only by a **different person**. The person who built
   it sees "Another person must review this." A bot that may suggest a payment hold
   (Needs approval) must be published by **Compliance**. A reviewer can send a bot back with a note.
3. **Bots:** the 12 ready-made bots plus the organisation's own, each with its permission level, its
   state, answers used today against its daily limit, and whether it sits in the group room.
   Buttons: Stop / Start, Join room / Leave room, and for your own bots Change (back to draft, needs
   review again) and Retire (kept in the log).
4. **New bot:** pick one of 19 templates (8 life and funeral starting points ClaimTrace already
   had, plus a copy of each ready-made bot). Then set the name, what it is for, the permission level,
   the task buttons, answers per hour and per day, and instructions. It is saved as a **draft**.

Screenshots (sample data): `docs/agents/openmausbot-phase-d/`
`1-bots.png` (the list and the red stop button), `2-builder.png` (new bot from a template),
`3-waiting-for-review.png` (the builder cannot publish their own bot), `4-own-chat.png` (a published
bot answering in its own chat), `5-all-stopped.png` (Assistant screen while all bots are stopped),
`6-phone.png` (phone width). The browser loaded **nothing** from outside.

## 2. The 12 ready-made bots

One bot for each specialist ClaimTrace already had (`server/insuranceTeam.json`); a test fails if any
specialist is missing or doubled.

| Bot | Permission | Answers from |
|---|---|---|
| ClaimTrace Assistant | Needs approval | Its own rule set (investigator lead) |
| Investigator Lead & Evidence Pack | Draft only | Own rule set |
| Claims SLA & Completeness | Draft only | Own rule set |
| Document Evidence | Read only | Own rule set |
| Entity & Geospatial | Read only | Own rule set |
| Network, Timeline & Payout Pattern | Read only | Own rule set |
| Tool & Integration Auditor | Read only | Own rule set |
| Consent & Insurable Interest | Read only | General rules, narrowed to bank-holder and early-claim indicators |
| Estate & Benefit Authority | Read only | General rules, narrowed to bank-holder and living-person indicators |
| Agent Remuneration Auditor | Read only | General rules, narrowed to early-claim indicators |
| Authorised Public-Source Research | Draft only | Prepares register checks on the six approved sites for a person |
| Privacy Assurance | Read only | Says what case data an answer used; confirms nothing left ClaimTrace |

The five "general rules" bots say so in every answer: *"I use ClaimTrace's general claim rules for my
area; my own rule set is not built yet."* That is honest: ClaimTrace has no dedicated rule set for
those five yet. **Update 14 Dec:** `claims-agents` is now reachable and wired in through the bridge
(PR #90) with 11 playbooks; these five bots keep the general rules, and keep saying so, until a
playbook is mapped to each of them.

**Permission levels, now enforced per bot:**
- **Read only:** answers questions, raises no cards.
- **Draft only:** can also write drafts and register checks for a person. Never a hold, payment,
  contact or claim change.
- **Needs approval:** can also suggest a payment hold or a claim note; a person approves each one.

There is no level that acts on its own. Approve still only records the decision (`executed: false`).

## 3. Feature status

| Feature | Status | Evidence (each test fails if the rule breaks) |
|---|---|---|
| 12 ready-made bots from the existing specialists | **BUILT AND TESTED** | `assistantBots.test.ts` "ready-made bots: one for each…" and "every ready-made bot answers its own task…" |
| Permission levels enforced per bot (Read only / Draft only / Needs approval) | **BUILT AND TESTED** | "permission levels…" and "a Draft only insurer bot… can never raise a hold, even if its brain tries" |
| Bot builder with templates | **BUILT AND TESTED** | "builder checks…" (all 19 templates pass); browser test "build a bot from a template…" |
| Builder refuses: acting alone, accusing words, copying a ready-made name, tasks the base cannot do, bad limits, unknown settings | **BUILT AND TESTED** | "builder checks…" (12 refusal cases) |
| Draft until a **different** person publishes; Compliance for hold-capable bots; changes go back through review | **BUILT AND TESTED** | "a new bot is a draft until a different person publishes it…", "…must be published by Compliance"; browser test |
| Per-bot limits: answers per hour, per day, which roles may use it, room membership (8 at most) | **BUILT AND TESTED** | "per-bot limits…" (with a test clock) and "per-bot roles and the group room membership…" |
| Stop one bot; stop all bots | **BUILT AND TESTED** | "stop one bot…", "stop all…"; browser test "stop all bots: one button…" |
| One chat per bot | **BUILT AND TESTED** | Browser test: switching back to the Assistant shows its own (empty) chat; the bot's conversation is separate |
| Each insurer's bots, switches and usage kept on that insurer's own copy | **BUILT AND TESTED** | "each insurer has its own bots and switches…"; free private-service check below |
| Every bot change in the audit log and spreadsheet, refused attempts included; no bot text in Render logs | **BUILT AND TESTED** | "every bot change is in the audit log…" |
| **Free private-service check** (instead of $7/month staging) | **BUILT AND TESTED** | `tests/ci-gates/assistant-private-service.spec.ts`, see section 4 |
| Bot instructions change the answer | **NOT BUILT**, waits for D1 | Instructions are saved for when an AI model is switched on. Today every answer comes from ClaimTrace's rules, and the screen says so |
| Phone layout of the bots table | **PARTIAL** | Works, but the table scrolls sideways at phone width (`6-phone.png`) |
| `claims-agents` engine wired in | **NOT BUILT**, no access | Slot kept empty for Thabiso to grant access |

**Old builder, honestly:** the earlier "Bot builder" tab (`/ai-agents/bots`, Agent Ops hub) is still
there unchanged. The new Assistant bots page reuses its safety check (the "acts on its own" filter)
and its 8 templates. Merging the two pages is a later clean-up, not done in this phase.

## 4. The free private-service check (instead of paid staging)

You declined $7/month for staging until the first client signs. To prove the same setup at no cost,
a new check now runs on **every** GitHub build:

- It starts **two real Assistant copies** as separate programs, one per fictional insurer, using the
  same start file and the same setting names as `render.staging.yaml`. Each has its own folder and
  secret.
- ClaimTrace's front door reaches each copy over the network with that insurer's secret.
- It checks: each insurer is answered by its own copy; a bot built at insurer A exists only in A's
  folder and B cannot see it; the wrong secret is refused (401); the right secret for the wrong
  insurer is refused (403); when A's copy goes down A gets a plain refusal and B carries on; neither
  copy's log holds any chat text or bot name.
- Everything runs on the build machine's own loopback. Nothing has a public address. No account,
  no cost.

To show the check is real, the per-insurer lock was switched off on purpose: the check failed
(got 200 instead of 403), then passed again once the lock was back.

`render.staging.yaml` stays ready and unmerged; this check also fails if that file stops matching
the start command and settings used here.

## 5. Tests that were broken on purpose

Each rule was switched off on purpose to confirm a test catches it, then restored:

| Rule switched off | Tests that failed |
|---|---|
| Builder may publish their own bot | 2 |
| Stop all ignored | 2 |
| Draft only may suggest a hold | 2 |
| A copy accepts another insurer's requests | the private-service check |

## 6. Non-negotiables, re-checked after Phase D

| # | Rule | Status |
|---|---|---|
| 1 | Bots only propose; a person approves | **GREEN.** No bot or permission level acts. Insurer-built bots are held to their level even when their answer tries more. |
| 2 | Nothing outside except the six sites | **GREEN.** Build check passes; browser runs saw 0 outside addresses; no new outside service. |
| 3 | No chat text in Render logs | **GREEN.** Bot-admin log lines carry only the action name and insurer. Tested in-process and across real separate programs. |
| 4 | Each insurer separate | **GREEN in tests, AMBER in hosting.** Proven with two real separate copies on every build; not on a hosted server, by your choice (free until revenue). |
| 5 | Notices kept; no MausBot name | **GREEN.** Build check passes. Bots cannot be named "ClaimTrace Assistant" or after a ready-made bot. |

## 7. Checks run

- Type check: clean. Code style (eslint): 0 errors, no warnings in the new or changed files. Wording check: clean.
- Assistant tests: 40/40 (26 earlier + 13 new + the private-service check).
- Full unit suite: 2,320 pass, 5 skipped. The one failure before refreshing was the AI-call
  inventory fingerprint for the changed files; refreshed, no new AI call sites.
- Browser tests: Assistant (6, two new), tenant and Agent Ops hub: 48 pass, 1 skipped (as before).
- One existing test changed: the "bot that was not asked" test's fake copy now also answers the
  bot-list question (the front door asks the copy which bots exist before asking). The check is as strict.
