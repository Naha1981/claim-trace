# ClaimTrace Assistant: Phase E report (register lookups, live view, scheduled tasks)

SYNTHETIC DATA, no real people. Every test in this report used made-up claims (SYN-CLM-…) and
local stand-in register pages. Leads, not findings. A person decides.

- **Date:** 13 Dec 2026 (sandbox clock)
- **Branch:** `arena/d4ca1e25-claim-trace`. Draft pull request #82, marked do not merge. The live
  demo site was not touched.
- **Terms (owner, 13 Dec):** no new accounts, no spend, every claim backed by a test that can fail,
  real AI answers off until decision D1, made-up data only. The security gate passed before this
  phase started (`docs/security/SECURITY_GATE_2026-12-13.md`).
- **Plan row:** `docs/agents/OPENMAUSBOT_PHASE_A.md:128`. Required tests: a site not on the list is
  refused; a login page stops the run; a schedule cannot create an external action. All three exist
  and pass (section 4).

## 1. What changed for the person using it

**Activity → Register lookups (`/ai-agents/lookups`).** Pick one of the six approved registers,
optionally type one search word, press **Look it up**. ClaimTrace opens the register in a locked-down
browser in your organisation's own Assistant copy. The **live view** shows a screenshot of each page
as it is reached (it refreshes every second) and a list of every page with the time. A **Stop**
button ends the run. The run stops by itself at any sign-in, captcha or payment page, and says so
in plain words. Recent lookups are listed and can be opened again.

**Assistant screen:** check cards ("Verify doctor", "Verify parlour") now have a second button,
**Look it up for me**, which opens the lookup screen on that card's register. Cards made by a
scheduled task say "from a scheduled task".

**My agents → Scheduled tasks (`/ai-agents/schedules`).** Pick a task button, a sample case and daily
or weekly. **Drafts only:** the cards it makes wait in Needs your OK like any other card. Buttons:
Run now, Pause / Resume, Delete. A schedule never sends, pays, holds, approves or opens a website.

**Assistant log:** every page a lookup visited is a row (address, time, HTTP status, screenshot file
and its sha256 fingerprint), plus a row for the result, who started it and who pressed stop. The
download (spreadsheet) has the same rows. While testing this, the log's own address
`/ai-agents/assistant-log` was found to open "Pick a task" instead; fixed (one-word alias) and now
covered by the live-view browser test.

Screenshots (sample data, local stand-in register pages): `docs/agents/openmausbot-phase-e/`
`01-lookup-live-view-hpcsa.png` (finished lookup, 2 pages), `02-lookup-stops-at-login.png`,
`03-lookup-refuses-offlist-redirect.png` (the site tried to send the browser elsewhere; blocked),
`04-lookup-stops-at-captcha.png`, `05-lookup-390.png` (phone width),
`06-scheduled-task-drafts-only.png`, `07-cards-scheduled-and-look-it-up.png`,
`08-assistant-log-pages.png`.

## 2. How a lookup is locked down

| Layer | What it does | Where |
|---|---|---|
| Who may start | Only Forensics, Legal, Underwriting, Compliance. A schedule never (refused at the gateway and again at the insurer copy). One run at a time per insurer; 40 a day; 6 pages; 60 seconds. | `gateway.ts` `lookupDoor`; `service.ts:272`; `lookupPolicy.ts` `LOOKUP_LIMITS` |
| Which site | Register id must be one of the six (`allowlist.ts`). Start page re-checked before a browser starts. | `service.ts` `/v1/lookups`; `lookupRunner.ts` |
| Every request, in the browser | Every page, image and script URL must be HTTPS, port 443, exact approved host. Others are aborted and listed as "blocked". | `lookupRunner.ts:145` |
| Every connection, outside the browser | The browser's only route out is a local proxy that refuses any host not on the list **before** connecting. This catches redirects, which the in-browser check cannot see. Direct name lookups are switched off in the browser; QUIC, sync, updates, pings and WebRTC leaks are off. | `lookupProxy.ts:53`; `lookupRunner.ts:58` `SANDBOX_ARGS` |
| Third check | The proxy's onward connection uses Node sockets, so the Phase B outbound guard checks it again in the insurer copy. | `egressGuard.ts`; `serviceMain.ts` |
| Stop pages | Password field, sign-in address or heading, HTTP 401 → stop (login). Captcha frames or challenge pages → stop (captcha). Card-number / CVV fields, payment gateways, checkout address, HTTP 402 → stop (payment). | `lookupPolicy.ts:58`, used at `lookupRunner.ts:162` |
| Only reads | Types at most one search word (letters, digits, spaces, . - ') into the site's own search box. Never touches any other field. Pop-ups closed, downloads cancelled, dialogs dismissed, service workers blocked, nothing kept after the run. | `lookupRunner.ts` |
| Logs | Per page: address, time, HTTP status, screenshot fingerprint. Never page text, form contents or cookies. Render log gets one line per run: register, result, page count. No addresses, no search word. | `lookupRunner.ts`; `service.ts`; `gateway.ts` `logLookup` |
| Storage | Screenshots stay on that insurer's own Assistant disk, files readable by the service only (0600). | `lookupRunner.ts` |
| Test mode | The local stand-in pages are used only in tests; switching them on with `NODE_ENV=production` throws. Lookups are **off** unless `ASSISTANT_LOOKUPS=on`. | `lookupProxy.ts:37`; `serviceMain.ts` |

## 3. How a scheduled task is held to drafts only

- Only four fields are accepted when a schedule is made (task, cases, how often, bot). Anything
  else (`auto_approve`, `action`, `lookup`, `execute`, a URL…) is refused, not ignored. Only the six
  task buttons; never free text.
- The stored schedule is checked again each time it runs (in case the file was edited). A schedule
  with extra fields, a different output or another task is refused and logged; nothing is made.
- It talks only to the insurer's own Assistant copy (bot list and ask). It cannot start a lookup.
- Every card it makes is forced to "awaiting approval", not executed, marked as from a schedule
  (`gateway.ts:477`). A backend answer that claims it already acted is refused.
- A schedule identity can never decide a card (`gateway.ts:322`).
- A timer checks for due schedules every 5 minutes (`CLAIMTRACE_ASSISTANT_SCHEDULES=off` stops it).

## 4. Feature status with evidence

| # | Feature | Status | Evidence (tests that fail if it breaks) |
|---|---|---|---|
| 1 | **Site not on the list is refused** | BUILT AND TESTED | `assistantLookups.test.ts:101` (URL rule, 9 tricks incl. look-alike hosts and wrong port), `:153` (proxy refuses before connecting), `:192` (gateway and copy refuse; no browser starts); e2e `assistant-lookups.spec.ts:27` (no browser), `:52` (redirect to other site refused at proxy), `:59` (tracker image blocked) |
| 2 | **Login page stops the run** | BUILT AND TESTED | `assistantLookups.test.ts:118` (stop rule); e2e `assistant-lookups.spec.ts:35` (real Chromium: one screenshot of the sign-in page, search word not typed, nothing submitted), `:82` (live view says "Stopped at sign-in page") |
| 3 | Captcha and payment pages stop the run | BUILT AND TESTED | `assistantLookups.test.ts:118`; e2e `:44` |
| 4 | **Schedule cannot create an external action** | BUILT AND TESTED | `assistantLookups.test.ts:255` (fields refused), `:272` (pushy backend: pay/send "approved" cards come out waiting; only `/v1/bots` and `/v1/ask` called; no browser; schedule cannot decide), `:313` (hand-edited schedule refused), `:334` (backend claiming it acted: no card), `:206` (copy refuses a schedule as lookup actor); e2e `:117` |
| 5 | Every page and screenshot logged | BUILT AND TESTED | `assistantLookups.test.ts:223` (each page once, sha256, start/stop rows, spreadsheet rows); e2e `:65` (fingerprint matches the file; files 0600), `:82` (log screen lists the pages) |
| 6 | Live view | BUILT AND TESTED | e2e `:82`. It is a screenshot per page, refreshed every second, not a video stream. |
| 7 | One search word into the site's search box | BUILT AND TESTED (on stand-ins) | `assistantLookups.test.ts:133`; e2e `:65` |
| 8 | Check card → Look it up for me | BUILT AND TESTED | e2e `:107` |
| 9 | Scheduled tasks screen (Run now, pause, delete) | BUILT AND TESTED | e2e `:117`; `assistantLookups.test.ts:345` (pause) |
| 10 | Schedules run by themselves on time | PARTIAL | `assistantLookups.test.ts:345` proves the timer runs due schedules, drafts only, and sets the next run. Timed runs read the shared sample book; **Run now** reads the signed-in person's own workspace. Per-insurer workspace for timed runs is planned with real hosting (D2). |
| 11 | Lookups on the real six register sites | NOT BUILT (not tested) | The sandbox cannot reach the real sites, so every run used local stand-ins. Each real site's search form, sign-in and captcha pages must be checked by a person before switching on (`ASSISTANT_LOOKUPS=on`). |
| 12 | Lookups in a hosted staging copy | PLANNED | Needs Chromium installed on the insurer's Assistant service (`npx playwright install chromium`). No paid staging until the first client signs. |
| 13 | Reading results from the page automatically | NOT BUILT (on purpose) | The lookup only shows pages. A person reads them and records Found / Not found / Can't tell on the card. |

Mutation check (each change made on purpose, then undone): proxy allows every host; password field
ignored; copy accepts a schedule as lookup actor; extra schedule fields allowed; scheduled cards saved
as approved; pages logged twice. Each one made at least one Phase E unit test fail.

## 5. Ratings (RED / AMBER / GREEN)

| Area | Rating | Why |
|---|---|---|
| Nothing outside except the 6 sites | GREEN | Three separate checks (browser, proxy, outbound guard); tests for redirects, sub-requests, look-alike hosts and wrong ports |
| Stop at sign-in / captcha / payment | GREEN on stand-ins, AMBER for real sites | Works in a real browser on stand-in pages. Real register pages not seen yet (item 11) |
| Bots only propose; scheduled tasks give drafts only | GREEN | Item 4 tests, including hand-edited schedules and a backend that claims it acted |
| Page and screenshot log, no claim text in Render logs | GREEN | Item 5; one content-free line per run |
| Insurer separation | AMBER (unchanged) | Screenshots and runs live on each insurer's own copy; separate hosting per insurer waits on D2 |
| Timed schedules per insurer workspace | AMBER | Item 10 |
| Bot instructions / real AI | RED (unchanged, held) | D1 |
| claims-agents | RED (unchanged) | Still not readable from this build (403) |

## 6. Files

- New: `server/assistant/lookupPolicy.ts`, `lookupProxy.ts`, `lookupRunner.ts`, `schedules.ts`,
  `assistantLookups.test.ts`; `src/components/agentOps/AssistantLookups.tsx`;
  `tests/e2e/assistant-lookups.spec.ts`, `tests/e2e/fixtures/register-sites.mjs`.
- Changed: `server/assistant/gateway.ts` (lookup and schedule doors, log rows), `service.ts` (lookup
  doors), `serviceMain.ts` (lookups switch), `egressGuard.ts` (one test port), `policy.ts` (card
  source), `server.ts` (5-minute timer), `AssistantPanel.tsx`, `AIAgentsView.tsx`, `agentOps.css`,
  `playwright.config.ts` (stand-in sites; lookups on in tests), `THIRD_PARTY.md`.
- Dependency: `playwright-core` 1.65.1 (Apache-2.0, published 13 Nov 2026, so older than 14 days)
  moved from test-only to a named production dependency. It was already in the lock file through
  `@playwright/test`; no new package was downloaded.

## 7. When a register changes its page (owner decisions, 13 Dec)

The owner read the one-page explanation and decided: grey out "Not found" and pause after ONE
"Page looks different". A daily start-page check was built, then REMOVED on the owner's instruction
(13 Dec): no register page is ever opened except during a lookup a person started. SYNTHETIC DATA, no real people.

| Feature | Status | Evidence |
|---|---|---|
| A run that cannot find the search box, or gets no new page after Enter, says "Page looks different", never "Finished" | BUILT AND TESTED | commit `a677cb9c`; e2e "no search box…", "search pressed but no new page loads…" |
| Each register has an exact search page and signs; a real register with no hand-checked page is refused (`REGISTER_NOT_CONFIRMED`) | BUILT AND TESTED. All six real registers are unconfirmed, so no real lookup can run | `registerPages.ts`; unit "a real register whose exact page has not been checked by hand is refused" |
| Start page must show EVERY start sign; results page must show AT LEAST ONE result sign, else "Page looks different". The log keeps our own sign label only, never page text | BUILT AND TESTED on stand-ins | `lookupRunner.ts`; e2e "register signs: …" (3 tests) |
| The search page must be on that register's own hosts | BUILT AND TESTED | e2e "a start page that is off the register's own hosts is refused…" |
| ONE "Page looks different" pauses that register for everyone. Banner: "<Register> lookups paused: page changed. Re-check before switching back on." Only Forensics or Compliance can switch it back on | BUILT AND TESTED | `service.ts` pause and resume doors, `gateway.ts` resume door; unit "ONE … pauses that register…"; e2e "page looks different: the register pauses…" |
| "Not found" greyed out on a check card whose lookup page looked different, and on every check card of a paused register. Found, Can't tell and "Open the register yourself" stay. The server refuses it too (`NOT_FOUND_OFF_PAGE_CHANGED`) | BUILT AND TESTED | `gateway.ts` `notFoundOff`; `AssistantPanel.tsx`; two unit tests and the e2e test above |
| No register page is opened except during a lookup a person started. No background check and no timer in the insurer copy; page-changed detection runs only on that live lookup | BUILT AND TESTED | daily start-page check and its timer removed; unit "no register page is opened unless a person starts a lookup…" (also fails if a timer or a start-up run is added back) |

Mutation check (each guard broken on purpose, then undone): service/gateway guards, browser guards,
and two attempts to bring back a background run (a timer; a run at start-up). Every one made at least one test fail.

Waiting on the owner: the exact search page and the signs for each of the six registers. Until then
real lookups stay refused.
