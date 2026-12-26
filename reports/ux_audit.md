# UX audit

## How it was run

- **Tool:** `qa/phase2/ui.mjs` (Playwright with Chromium). Each role signed in through the real insurer sign-in form; no token was injected.
- **Coverage:**
  - All 67 non-login routes in `src/routes.ts` at 1440x900, for all 5 fixture roles.
  - 10 key routes at 1366x768, 768x1024 and 390x844 for claims_handler and read_only: `/`, `/claims`, `/before-payout`, `/case-workspace`, `/investigator`, `/needs-ok`, `/reports`, `/savings-ledger`, `/settings`, `/vault`.
  - **400 page visits** in total.
- **Recorded per page:**
  - load time and the "not for your role" panel;
  - a bounce to sign-in, and horizontal overflow;
  - console errors and failed API calls;
  - JavaScript dialogs (XSS canaries) and raw `<img src=x onerror` text visible;
  - axe-core violations (see accessibility_results.md).
- **Evidence:** `qa/phase2/evidence/ui.json`. Twelve screenshots are in `qa/phase2/evidence/shots/`; the full set of 400 was kept outside the repo, in `/tmp/p2ui/shots`.
- **Not covered:**
  - 1024x768 is listed in TC-026 but was **NOT TESTED**; 1366x768 was used instead, as the brief's screenshot list asks.
  - Keyboard-only traversal (TC-027) was **NOT TESTED**.

## Results

| Check | Result |
|---|---|
| Sign-in through the form, 5 roles | 5 of 5 OK, about 1.9 s each |
| Page errors (navigation failed) | 0 of 400 |
| Horizontal scrolling at any viewport (TC-026) | 0 of 400 |
| Near-empty pages (<40 words) | 0 |
| JavaScript dialogs from stored XSS canaries | 0. Payloads in stored claim names showed as plain text on `/claims` and `/ai-chat` (11 visits), so they were escaped (INP-XSS-02 PASS). |
| "Not for your role" | Every role: `/tenant`, `/acceptance`, `/see-worked-case-example` (the 3 practice-only screens; this is correct and is a panel, not a 404). read_only also: `/intake-snapshot`, `/reconcile`, `/ops`. |
| Sign-in bounce | 1 flag (tenant_admin `/settings`). The page heading was "Settings"; the flag came from its change-password field, so it is not a real bounce. |
| Session cleared, then `/claims` | Sign-in form shown (PASS) |
| Failed API calls seen by the browser | `502 /api/ai/regulatory-feed` ×10 (needs internet); `503 /api/assistant/bots` ×5 (no AI connection set: correct "off" state) |
| Console errors | `ERR_CONNECTION_CLOSED` ×25 and Firestore "Please check your Firebase configuration" ×10 (F-19: the browser tries to reach Google Firestore); 403 ×16 (role refusals, expected); 429 ×2 |
| Median page load (domcontentloaded plus settle) | 2.24 s; slowest 2.86 s (`/investigator`) |

## Findings

| ID | Sev | Screen | What a user sees | Why it matters | Evidence |
|---|---|---|---|---|---|
| UX-01 (F-30) | P3 | Home, all viewports | Welcome card: "Your workspace is ready. It is empty…"; "Load your claims" unticked, while the queue holds 14 claims ("Needs you 13 waiting") | Contradicts itself on the first screen; erodes trust | `shots/390x844_claims_handler_home.jpg`, `shots/1440x900_tenant_admin_home.jpg` |
| UX-04 (F-20) | P2 | Savings ledger | R0 in all six states, including "Human-confirmed protected", after two savings were confirmed through the API. The card says "awaiting dual sign-off", but one person confirmed (F-06). | Wrong money on the money screen | `shots/1440x900_read_only_savings-ledger.jpg` |
| UX-02 (F-31) | P3 | AI agents (`/ai-chat`) | "Your fictional question to the room" on insurer data; a "View as: Head of Forensics" switcher for a signed-in investigator | Sample-mode wording on real data; the switcher looks like role escalation (server permissions still come from the token, SEC-TT-03) | `shots/1440x900_investigator_ai-chat.jpg` |
| UX-05 | P3 | Home | "Loading claim routes…" and "LOADING ROUTE" chips still visible after 2.2 s; "book today" tiles show R0 | Looks unfinished; R0 tiles beside a R3.8m queue | `shots/1440x900_tenant_admin_home.jpg` |
| UX-06 | P3 | Claims queue (390) | Tile "Selected claim R 10" with no claim selected; all 14 claims "Not fully assessed" with no hint of which columns are missing | Unclear; the fix (which columns to add) is not offered | `shots/390x844_claims_handler_claims.jpg` |
| UX-07 | P3 | Scheduled checks (`/ops`) as executive | Two red refusals on one page ("Your role cannot view the scheduler", "admin roles only") under a menu item the role can open | Shows menu items a role cannot use | `shots/1440x900_read_only_ops.jpg` |
| UX-03 (F-33) | P4 | Not-for-your-role panel | The side menu highlights "Home" while on `/tenant` | Minor orientation slip | `shots/1440x900_read_only_tenant.jpg` |

## What worked well

- **No overflow:** at 390x844 every key screen fits, with a bottom tab bar (Home, Claims, Rooms, AI Agents, Settings) and no horizontal scroll.
- **Plain refusals:** the 3 practice-only screens show "Not for your role" with a plain reason and a "Go to Home" button, never a 404.
- **Honest labels:**
  - "Leads, not findings · A person decides" on every page.
  - "AI drafts for human review; no bot decides a claim".
  - "Not fully assessed… information incomplete" instead of green.

---

# Phase-3 retest — 2026-12-25 (Playwright sweep on the 24,520-claim book)

**Tool:** `.arena/security-review/ux2.mjs` (Playwright + local Chromium, egress blocked to same origin). Roles signed in by session-token injection into `localStorage` (the same harness pattern as Phase-2; not through the live form this time). 4 routes (`/`, `/claims`, `/intake`, `/vault`) × 4 viewports (1440×900, 1366×768, 768×1024, 390×844), a click-through of up to 8 visible buttons per route on `/claims`, `/vault`, `/savings-ledger`, and a sequential keyboard-focus walk — per role for all 5 roles (admin, claims_handler, investigator, finance_auditor, read_only). **48 page loads, all clean (0 navigation errors).** Evidence: `.held/security-review/evidence/ux-sweep.json` (48 load records + per-role click-through + focus walks + API-failure list).

**Harness workarounds (no app code was touched):**
- `GET /api/v1/claim-routing/**` was aborted at the browser network layer in every context. Reason: CT-PERF-01 (performance_baseline.md §4) — one server-side hit wedges the app for 8+ minutes. Consequence, honestly: **the routing screens' own behaviour under a working endpoint is UNTESTED this phase (BLOCKED)**; every other screen ran for real.
- The environment blocks outbound internet, so `/api/ai/regulatory-feed` returns 502 — that failure is environmental, not an app defect, but its console-error spam is reported below.

## Results (48/48 clean loads)

| Check | Result |
|---|---|
| Page loads with navigation errors | **0 of 48** |
| Horizontal overflow at any viewport (incl. 390×844) | **0 of 48** |
| Screens with exactly one descriptive `<h1>` | **48 of 48** (“Daily Triage”, “Claims queue”, “Intake”, “Evidence vault”) |
| Buttons found | 2,332 — **0 without an accessible name** |
| Inputs without labels | **0** |
| Images without `alt` | 1 per page = the decorative logo tile with `alt=""` inside an `aria-label`led link (`LayoutShell.tsx:230–231`) — correct practice, **not** a violation |
| Visible focus on sequential keyboard walk | **100% of stops across all 5 roles**, first stop always “Skip to content” |
| Contrast failures (custom WCAG walk) | **34 measurements, one component** — the `⌘K /` shortcut hint, **2.53:1** (details in accessibility_results.md → CT-A11Y-01) |
| Text below 12px | 647 nodes across 48 loads (~13/screen) — flagged for manual review; no element text was captured by the checker, so no defect filed yet |
| Client-observed settle time | p50 2.1s, **p95 6.8s** on localhost — driven by the 18.5MB `/api/state` fetch + render behind every navigation |
| Loading / empty states seen | 61 honest markers: “Loading your workspace…”, “Loading the open red and amber totals from…”, “No feed or connector deliveries yet…”, “No paid-out amount is supplied by this claim” — the app never shows a fake zero as data (the Phase-2 UX-05/R0-tile finding was **not** reproduced this phase) |
| Click-through (24 clicks × 5 roles) | every click produced a state change or an honest refusal; **no dead buttons found**; console errors during clicks were the two environmental/harness sources below |
| Console errors | 494 across 40 loads — sources: `/api/ai/regulatory-feed` 502 ×18 (egress-blocked sandbox; the client keeps retrying and spams the console each time → CT-UX-02) and the harness's own claim-routing aborts (expected, not an app defect) |
| API failures the browser saw | only `502 /api/ai/regulatory-feed` ×18 |

## Findings

| ID | Sev | Where | What a user sees | Why it matters |
|---|---|---|---|---|
| CT-UX-01 | P3 | Every navigation, every viewport | “Loading your workspace…” splash for ~1–2s (p95 6.8s to settle) because each page load pulls the whole 18.5MB book via `/api/state` | On a real pilot book this feels broken-slow; the fix is the same pagination as CT-PERF-02, not cosmetic |
| CT-UX-02 | P4 | Console, all screens | `regulatory-feed` retries emit repeated 502 console errors when the network is unavailable | No visible breakage (the feed panel shows honest empty copy), but the console spam masks real errors during support triage; degrade quietly after first failure |
| CT-A11Y-01 | P3 | Command bar hint (all screens) | `⌘K /` hint at **2.53:1** contrast | WCAG 1.4.3 AA fail for sighted low-vision users (the element is `aria-hidden`, so screen readers skip it — axe-style scans will miss it; see accessibility_results.md) |

## Not covered this phase (honest)

- The claim-routing screens themselves (harness abort per CT-PERF-01) — **BLOCKED**.
- Double-submit behaviour was not re-exercised (Phase-2 TC-011 idempotency suite covers the API; the UI path was not retested).
- 1024×768 (per Phase-2 note, 1366×768 was used instead, matching the brief's screenshot list).
- Screen-reader reading order (no screen reader in the sandbox).
- Prior Phase-2 findings CT-BL-01 (savings screen vs API contradiction) and the wording/cosmetic items remain open and were not re-verified here beyond what the sweep observed; cosmetics stay deferred until Pilot #1 signoff per the standing boundary.

---

# Addendum — Parallel Prompt re-run (2026-12-26, merged from origin/main #151)

## Addendum — Prompt 3, 2026-12-26 (TC-026 mobile/tablet)

**Static evidence (executed):** viewport meta present (`index.html`); 19 of 21 CSS files declare `@media` breakpoints; document-intelligence components stack to a single column at ≤767 px with 44 px minimum touch targets; 766 buttons across 205 TSX files. **Runtime evidence: BLOCKED** — no Chromium in the sandbox, so rendering at 375 px / 768 px / 1024 px viewports and tap-target measurement on a real device-width browser were **not executed**. TC-026 verdict: PARTIAL (static PASS, runtime NOT EXECUTED). Re-run on staging with Playwright device emulation before any pilot claim.
