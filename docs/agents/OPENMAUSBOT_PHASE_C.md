# ClaimTrace Assistant: Phase C report (simple screen, group room, approval cards)

SYNTHETIC DATA, no real people. Every test in this report used made-up claims (SYN-CLM-…).
Leads, not findings. A person decides.

- **Date:** 13 Dec 2026 (sandbox clock)
- **Branch:** `arena/d4ca1e25-claim-trace`. Not merged. The live demo site was not touched.
- **Data:** made-up sample claims only. The real-data release gate stays BLOCKED.

## 1. What changed for the person using it

**AI agents** now opens straight on the **Assistant** screen, built to the owner's sketch
(`Assistant (simplified).pdf`):

1. **Needs your OK (n):** one card per suggested step, each with one sentence and two buttons.
   The most urgent cards come first (holding money, then drafts, then register checks).
   - Hold payment → **Approve hold** / **Not now**
   - Draft email or letter → **Review draft** (shows the full draft) → **Approve**, or **Decline**
   - Verify a doctor, lawyer or parlour → **Open register** (the official site opens in a new tab;
     a person checks) → **Found** / **Not found** / **Can't tell**, or **Skip**
2. **Start a task:** six big buttons, one click each, on the case chosen in the box below:
   Check a claim · Find connections · Verify a doctor, lawyer or parlour · Review a document ·
   Draft a letter · Explain a lead.
3. **Ask about a case:** one box with a case picker. **Team** switches on the group room: every bot
   answers the same question, by name, and the ClaimTrace Assistant sums up last.
4. **Admin** (small link, top right) leads to the existing technical areas: the tools, the hub, the
   connections and the new **Assistant log** (audit table and spreadsheet download).

Clicks to approve a letter: **3** (Draft a letter → Review draft → Approve). Tested in the browser.

The sketch's example case numbers SYN-CLM-014 and SYN-CLM-022 do not exist in the sample data;
the real sample cases SYN-CLM-001 to 010 are used instead.

Screenshots (sample data): `docs/agents/openmausbot-phase-c/`
`1-home.png` (empty), `2-cards-and-answer.png` (cards as in the sketch), `3-group-room.png`
(six bots answer), `4-phone.png` (phone width). The browser loaded **nothing** from outside.

## 2. Feature status

| Feature | Status | Evidence |
|---|---|---|
| Screen to the sketch: Needs your OK, six task buttons, one ask box, Admin link | **BUILT AND TESTED** | `tests/e2e/assistant.spec.ts` "the screen follows the sketch"; screenshots above |
| Six task buttons give a useful answer with no typing | **BUILT AND TESTED** | `server/assistant/assistantTasks.test.ts` "each of the six task buttons…" plus one test per task |
| Approval cards: hold, draft email, register check | **BUILT AND TESTED** | Unit tests plus the browser tests "Draft a letter to approval in 3 clicks" and "Verify a doctor…" |
| Register check: link only to the six approved sites; a person records the result; opening is logged with the time | **BUILT AND TESTED** | Tests "Verify makes check cards…" and "a bot cannot invent a register" |
| Parlour email passes ClaimTrace's tipping-off check; nothing is sent | **BUILT AND TESTED** | Test "Draft a letter…" (`lintOutboundMessage`), browser test confirms the "Nothing was sent" note |
| Group room: six bots answer one question; only the Assistant may suggest steps | **BUILT AND TESTED** | Tests "group room: every bot answers…" and "a read-only specialist that tries to propose gets no card" |
| A bot that was not asked cannot slip an answer in | **BUILT AND TESTED** | Test "gateway refuses an answer from a bot it did not ask" (refused and logged; no card) |
| Asking again does not pile up cards | **BUILT AND TESTED** | Test "pressing a task again does not pile up cards" |
| Assistant log page with spreadsheet download | **BUILT AND TESTED** (download and audit columns); page itself **PARTIAL** (no own test yet) | CSV now includes the task and every bot's answer |
| Find connections across the sample book | **BUILT AND TESTED** | Uses only 4 fields per other case (case number, parlour, doctor group, bank-check result) |
| Bots with their own separate chats (one chat per bot) | **PLANNED** | Phase D, with the bot builder |
| Real AI answers | **BUILT** (updated 14 Dec) | Runs on your own key set in Render (`CLAIMTRACE_AI_API_KEY`), labelled "AI draft for human review", synthetic data only. Without a key, ClaimTrace's own rules answer and the screen says so. |
| `claims-agents` engine wired in | **BUILT** (updated 14 Dec) | Access was granted; wired in through the claims-agents bridge (PR #90). See section 4. |

## 3. Non-negotiables, re-checked after Phase C

| # | Rule | Status |
|---|---|---|
| 1 | Bots only propose; nothing happens until a person approves | **GREEN.** All 26 Assistant tests pass. Approve still records only (`executed: false`). Register checks are done by a person. |
| 2 | Nothing reaches outside except the six sites | **GREEN.** The build check still passes; browser runs saw 0 outside addresses. The register link opens in the person's own browser tab and comes only from the approved list. |
| 3 | No chat text in Render's logs | **GREEN.** Test still passes; log lines read "answered, insurer, number of bots, time". |
| 4 | Each insurer separate | **AMBER.** Code tested; staging not deployed yet (needs you in Render). |
| 5 | Notices kept; no MausBot name | **GREEN.** Build check passes. |

## 4. Access to `Naha1981/claims-agents`

**Update 14 Dec:** access was granted and the engine is wired in through the claims-agents bridge (PR #90, `docs/ops/CLAIMS-AGENTS-BRIDGE.md`). The text below is the record from the time of Phase C.

Still "403, not accessible". The connection this session uses can see 122 repositories, all public,
none private. ClaimTrace being public was never the problem; the private one is. Private
repositories usually need adding in GitHub → Settings → Applications → the Arena app → Repository
access, and sometimes a new session.

## 5. Checks run

- Type check: clean. Code style (eslint): 0 errors. Wording check: clean.
- Assistant tests: 26/26. Safety checks (CI gates): all pass after refreshing record fingerprints.
- Unit suite: 2,304 pass. Screen-component tests: 267/267.
- Browser tests: the new Assistant tests plus every existing test that visits AI agents:
  23 + 75 + 51 runs, all pass (skips are the microphone-model tests, skipped before too).
- Browser tests changed: 4 tests pinned the old address `/ai-agents` for the agent tools. Those tools
  moved to `/ai-agents/team`; only the address in those tests changed. Every check stays as strict.
