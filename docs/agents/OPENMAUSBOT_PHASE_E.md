# ClaimTrace Assistant: Phase E report (register checks by a person, scheduled tasks)

SYNTHETIC DATA, no real people. Every test in this report used made-up claims (SYN-CLM-…). In the
browser tests the register tab is answered locally, so nothing left the machine. Leads, not
findings. A person decides.

- **Date:** 13 Dec 2026 (sandbox clock)
- **Branch:** `arena/d4ca1e25-claim-trace`. Draft pull request #82, marked do not merge. The live
  demo site was not touched.
- **Terms (owner, 13 Dec):** no new accounts, no spend, every claim backed by a test that can fail,
  real AI answers off until decision D1, made-up data only.
- **Owner decision (13 Dec, latest):** nothing automated touches a register. The robot browser
  (register lookups, live view, stand-in sites, `playwright-core` as a product dependency), the
  six-register confirmation list and `REGISTER_NOT_CONFIRMED` are REMOVED. Kept: the person's own
  check, the approval gate, the Assistant log and page-changed handling.

## 1. What the person does

**Assistant screen, check card ("Verify doctor", "Verify parlour").** **Open register** opens the
official register page in the person's own browser tab (logged as `opened_register` with the
time). The person searches it themselves, then the card asks for the page they searched (optional)
and a screenshot of it (PNG or JPEG, under 3 MB). Buttons: **Found**, **Not found**, **Can't
tell**, **Page looks different**, **Open the register yourself**. Found and Not found stay greyed
out until a screenshot is attached, and the server refuses them without one (`SCREENSHOT_REQUIRED`).
A page address that is not on that register's own site is refused (`PAGE_NOT_ON_REGISTER`).

**Activity → Register checks (`/ai-agents/register-checks`).** Recent checks: when, case, register,
result, page searched, and a **View** button for the screenshot. Paused registers show a banner
with a switch-back-on button for Forensics or Compliance. The old `/ai-agents/lookups` address
opens this screen.

**My agents → Scheduled tasks (`/ai-agents/schedules`).** Unchanged: drafts only. A schedule never
sends, pays, holds, approves or opens a website.

**Assistant log:** every check is a row (register, result, page address, time, screenshot file and
its sha256 fingerprint, who recorded it). Screenshots are stored on that insurer's own disk
(`register-checks/`, file mode 600) and are never shown to another insurer or to Finance.

Screenshots (sample data): `docs/agents/openmausbot-phase-e/`
`01-check-card-record-with-screenshot.png`, `02-page-looks-different-not-found-off.png`,
`03-register-checks-paused-and-log.png`, `04-register-checks-390.png` (phone width),
`06-scheduled-task-drafts-only.png`.

## 2. How a check is locked down

| Rule | How | Where |
|---|---|---|
| Nothing automated opens a register | No browser automation in the product; no lookup door on the gateway or the insurer copy (both answer 404) | unit "nothing automated touches a register" |
| Who may record | Forensics, Legal, Underwriting, Compliance. Finance and schedules are refused | `gateway.ts` decision door |
| Evidence | Found / Not found need a real PNG/JPEG (checked by its first bytes, under 3 MB); page address must be HTTPS on that register's own site, no user name or password in it | `registerCheck.ts` |
| Page looks different | Greys out Not found on that card (also after a resume) and pauses the register for everyone; only Forensics or Compliance can switch it back on | `gateway.ts` `notFoundOff`, resume door |
| Logs | Page address, time, sha256 of the screenshot. Never claim text. | `gateway.ts` ledger |

## 3. How a scheduled task is held to drafts only

- Only four fields are accepted when a schedule is made (task, cases, how often, bot). Anything
  else (`auto_approve`, `action`, `lookup`, `execute`, a URL…) is refused, not ignored. Only the six
  task buttons; never free text.
- The stored schedule is checked again each time it runs (in case the file was edited). A schedule
  with extra fields, a different output or another task is refused and logged; nothing is made.
- It talks only to the insurer's own Assistant copy (bot list and ask). It cannot open a register.
- Every card it makes is forced to "awaiting approval", not executed, marked as from a schedule
  (`gateway.ts:477`). A backend answer that claims it already acted is refused.
- A schedule identity can never decide a card (`gateway.ts:322`).
- A timer checks for due schedules every 5 minutes (`CLAIMTRACE_ASSISTANT_SCHEDULES=off` stops it).

## 4. Feature status with evidence

| # | Feature | Status | Evidence (tests that fail if it breaks) |
|---|---|---|---|
| 1 | Open register in the person's own tab, logged with time | BUILT AND TESTED | `assistantTasks.test.ts` (verify card); e2e `assistant.spec.ts` "Verify a doctor" |
| 2 | Record Found / Not found with page and screenshot | BUILT AND TESTED | `assistantRegisterChecks.test.ts` "Found with page and screenshot…"; e2e `assistant-register-checks.spec.ts` "Found with the page searched…" |
| 3 | Screenshot required; bad image or another site refused | BUILT AND TESTED | `assistantRegisterChecks.test.ts` (page rule, screenshot rule, refusals) |
| 4 | Screenshot private to that insurer; hidden from Finance | BUILT AND TESTED | `assistantRegisterChecks.test.ts` |
| 5 | Page looks different: Not found off, register paused, only Forensics/Compliance resume | BUILT AND TESTED | `assistantRegisterChecks.test.ts` (2 tests); e2e "Page looks different…" |
| 6 | Nothing automated touches a register | BUILT AND TESTED | `assistantRegisterChecks.test.ts` "nothing automated…" (no outbound calls, lookup doors 404, no browser package in the code, removed files absent) |
| 7 | Scheduled tasks screen (Run now, pause, delete), drafts only | BUILT AND TESTED | `assistantRegisterChecks.test.ts` (4 schedule tests); e2e "scheduled task: Run now…" |
| 8 | Schedules run by themselves on time | PARTIAL | The timer runs due schedules, drafts only. Timed runs read the shared sample book; per-insurer workspace waits on D2 |
| 9 | Automated register lookups | NOT BUILT (removed on purpose) | None of the six registers permits automated searching |
| 10 | Reading results from the page automatically | NOT BUILT (on purpose) | A person reads the register and records the result |

Mutation check (each rule broken on purpose, then undone): screenshot rule removed; page-site rule
removed; Not found refusal removed; resume role check removed. Each one made at least one test fail.

## 5. Ratings (RED / AMBER / GREEN)

| Area | Rating | Why |
|---|---|---|
| Nothing outside except the approved sites | GREEN | The product opens no register; the person's browser does. Outbound guard unchanged |
| Bots only propose; scheduled tasks give drafts only | GREEN | Items 2, 7 |
| Page, time and screenshot log; no claim text in Render logs | GREEN | Items 2, 4 |
| Insurer separation | AMBER (unchanged) | Screenshots on each insurer's own copy; separate hosting waits on D2 |
| Timed schedules per insurer workspace | AMBER | Item 8 |
| Bot instructions / real AI | RED (unchanged, held) | D1 |

## 6. Files

- New: `server/assistant/registerCheck.ts`, `assistantRegisterChecks.test.ts`,
  `tests/e2e/assistant-register-checks.spec.ts`.
- Renamed: `AssistantLookups.tsx` → `AssistantRegisterChecks.tsx`.
- Removed: `lookupRunner.ts`, `lookupProxy.ts`, `lookupPolicy.ts`, `registerPages.ts`,
  `assistantLookups.test.ts`, `tests/e2e/assistant-lookups.spec.ts`,
  `tests/e2e/fixtures/register-sites.mjs`, old lookup screenshots.
- Restored to before Phase E: `service.ts`, `serviceMain.ts`, `egressGuard.ts`, `allowlist.ts`,
  `playwright.config.ts`, `package.json` and lock files (`playwright-core` is test-only again).
- Changed: `gateway.ts`, `policy.ts`, `AssistantPanel.tsx`, `AIAgentsView.tsx`, `agentOps.css`,
  `assistantTasks.test.ts`, `tests/e2e/assistant.spec.ts`, `THIRD_PARTY.md`.

## 7. Owner decisions on a changed page (13 Dec)

1. Grey out "Not found" on a check where the page looked different; the server refuses it too
   (`NOT_FOUND_OFF_PAGE_CHANGED`). KEPT.
2. Pause the register after ONE "Page looks different"; only Forensics or Compliance can switch it
   back on. KEPT.
3. Daily start-page check: REMOVED. No timer opens a register.
4. Register confirmation list and `REGISTER_NOT_CONFIRMED`: REMOVED. Nothing more is needed from the owner.
