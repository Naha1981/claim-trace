# ClaimTrace Assistant: Phase B report (staging service on ClaimTrace sign-in)

SYNTHETIC DATA, no real people. Every test in this report used made-up claims (SYN-CLM-…).
Leads, not findings. A person decides.

- **Date:** 13 Dec 2026 (sandbox clock)
- **Branch:** `arena/d4ca1e25-claim-trace`. Not merged. The live demo site was not touched.
- **Data:** made-up sample claims only. The real-data release gate stays BLOCKED.

## 1. How it fits together (plain English)

1. A person signs in to ClaimTrace as usual. There is no second sign-in.
2. They open **AI agents → New task → Assistant**, pick a sample case and type a question.
3. ClaimTrace checks who they are and which insurer they belong to. The insurer always comes from
   their sign-in, never from anything the page sends.
4. ClaimTrace passes the question to **that insurer's own private copy** of the Assistant, using a
   secret only that insurer's copy knows. One insurer's copy cannot be reached with another
   insurer's sign-in or secret.
5. The Assistant answers and may suggest steps (hold a payment, send a letter, record a note).
   Every suggestion becomes a **"Needs your OK" card**. Nothing is done.
6. A person with approval rights clicks **Approve** or **Not now**. ClaimTrace records the decision
   and who made it. In this phase, approving still does not carry anything out ("executed: false").
7. Everything is written to that insurer's **audit log**, which can be downloaded as a spreadsheet.

Today the Assistant's "brain" is a **stand-in made of ClaimTrace's existing rules** (no AI model,
no internet). The `claims-agents` engine plugs in at the same point once this build can read that
repository. No AI provider is switched on until you decide (D1).

## 2. The five non-negotiables

| # | Rule | Status | Evidence |
|---|---|---|---|
| 1 | No bot sends, pays, holds or contacts anyone. It only proposes; nothing happens until a person approves. | **BUILT AND TESTED** | Tests: "a result claiming it sent, paid, held or contacted anyone is refused outright", "every send, pay, hold, contact or claim change becomes a proposal awaiting approval, never executed", "a new bot cannot take an external action without a person approving it". Browser trial: 2 cards, decisions recorded, `executed=false` on all. A finance sign-in trying to approve was refused (403). |
| 2 | Nothing reaches outside except the six approved lookup sites. A test fails the build otherwise. | **BUILT AND TESTED** | The Assistant copy blocks every outside connection at the network layer except HPCSA, LPC, FSCA, CIPC/BizPortal, SAFLII and the municipal sites (HTTPS only). Build check `tests/ci-gates/assistant-boundaries.spec.ts` runs a full ask, approve and audit round trip and fails on any outside connection. It was shown to catch the problem by adding a hidden call to an analytics site. The browser trial loaded nothing from outside (0 outside addresses). |
| 3 | Chat text never lands in the logs Render shows. | **BUILT AND TESTED** | Test "chat text never reaches stdout or stderr" runs both parts with their real logging, asks two questions carrying a marker (one answered, one failing) and checks the marker never appears. It was shown to catch the problem by adding one debug line that prints the question. Log lines say only: answered, which insurer, how long. |
| 4 | Each insurer gets its own separate copy and storage. | **BUILT AND TESTED** (code); **staging setup written, not yet deployed** | Tests: wrong secret refused, another insurer refused, one insurer's storage cannot be reused by another, proposals and audit never cross between two insurers, an insurer with no copy gets nothing. Staging file `render.staging.yaml`: one private service and disk per insurer. |
| 5 | Keep the Apache and third-party notices; no MausBot name or mascot. Ours is ClaimTrace Assistant. | **BUILT AND TESTED** | `THIRD_PARTY.md` carries the OpenMausBot NOTICE word for word (refreshed to commit `c2c027d`). The 11 team instructions that named OpenMausBot now say "ClaimTrace's approval flow". A build check fails if the name appears anywhere in the product's visible code or file names, or if the notices go missing. |

## 3. Your 10 security rules: where Phase B stands

| Rule | Status | Note |
|---|---|---|
| 1. Presets Read only / Draft only / Needs approval | **PARTIAL** | All three presets exist and are tested. Only the ClaimTrace Assistant (Needs approval) exists today; choosing a preset per bot comes with the bot builder (Phase D). |
| 2. Insurers fully separate | **BUILT AND TESTED** | See non-negotiable 4. |
| 3. Telemetry off; list of outside services | **BUILT AND TESTED** | See section 4. Nothing sends claim data outside South Africa today, because nothing is switched on. |
| 4. Sandboxed browser with the six-site allowlist | **PARTIAL** | The allowlist and network block are built and tested. The browser itself, screenshots and stop-at-login come in Phase E. |
| 5. Scheduled tasks produce drafts and leads only | **PLANNED** | Phase E. |
| 6. Templates, review, per-bot limits, kill switch | **PARTIAL** | Rate limit (30 questions per 10 minutes per person) and two switches that stop everything at once are built and tested. Per-bot limits, review and templates come in Phase D. |
| 7. Exportable audit log | **BUILT AND TESTED** | Who asked, role, bot, case, question, what it saw, what it suggested, decision, who decided, executed. Download as a spreadsheet, with the SYNTHETIC label on line 1 and protection against spreadsheet formula tricks. Only roles that can approve can download it. |
| 8. Secrets in a secrets store; no claim text in logs | **BUILT AND TESTED** | Secrets come from Render's environment settings, generated by Render, never in the page. See non-negotiable 3. |
| 9. Release gate stays BLOCKED; synthetic only | **BUILT AND TESTED** | The Assistant refuses to run on a copy holding insurer data (test "synthetic data only"). No gate or test was weakened. |
| 10. Wording: lead, indicator, pattern | **BUILT AND TESTED** | Every answer and card passes ClaimTrace's wording check before anyone sees it; anything accusatory is refused (test "wording rule"). |

## 4. Outside services: what each sees, and where

| Service | Status | What it would see | Where |
|---|---|---|---|
| Render (hosting) | ON, staging only | Everything stored on the staging copy (sample data only) | Frankfurt, Germany. Real claims need South African hosting (decision D2). |
| HPCSA, LPC, FSCA, CIPC/BizPortal, SAFLII, Johannesburg/Tshwane/Cape Town/eThekwini municipal sites | Allowed, not yet used | A name or registration number being looked up, never claim details | South Africa |
| AI provider | **OFF**, decision D1 | Would see the question and the case summary | Not chosen |
| Composio (app connections) | **OFF**, decision D3 | Would see connected-app data | United States |
| Cloud computer (Boat or similar) | **OFF**, decision D4 | Screens of the tasks it runs | Not chosen |
| Voice | **OFF**, decision D5 | Recorded speech | Not chosen |
| OpenMausBot's own services (analytics, sign-in email, model list, announcements, Google icons) | **Not used** | Nothing: the Assistant does not run OpenMausBot's program or screens | n/a |

## 5. Who may approve

The Assistant follows ClaimTrace's existing approval rules: the investigations, legal, underwriting
and compliance desks. Claims managers and investigators sign in to the investigations desk, so they
can approve, as they already can for the existing agents. Finance and outside roles cannot.

## 6. Staging deployment (for you to do)

`render.staging.yaml` creates **two new services** and does not touch `claimtrace-test`:

- `claimtrace-staging`: the ClaimTrace web app with the Assistant, sign-in on, sample data only.
- `claimtrace-assistant-sample`: the private Assistant copy for the sample organisation, with its
  own 1 GB disk. It has no public web address.

Render generates the secret both services share. The private service needs Render's **Starter**
plan (about US$7 a month plus about US$0.25 a month for the disk), because private services are
not free.

## 7. Feature status for Phase B

| Feature | Status | Evidence |
|---|---|---|
| ClaimTrace Assistant answering about sample cases, behind ClaimTrace sign-in | **BUILT AND TESTED** | Browser trial screenshots in `docs/agents/openmausbot-phase-b/` |
| Needs your OK cards with Approve / Not now | **BUILT AND TESTED** (basic) | Same trial. The final design is Phase C. |
| Private per-insurer service | **BUILT AND TESTED** | 11 tests in `server/assistant/assistant.test.ts` |
| Build checks for outside calls, notices and name | **BUILT AND TESTED** | `tests/ci-gates/assistant-boundaries.spec.ts`, `tests/ci-gates/render-staging.spec.ts` |
| Staging deployment | **PARTIAL** | Blueprint written and checked by a test; you deploy it. |
| `claims-agents` engine wired in | **BUILT** (updated 14 Dec) | Wired in through the claims-agents bridge: 11 playbooks, `server/claimsAgentsBridge.ts`, guide `docs/ops/CLAIMS-AGENTS-BRIDGE.md` (PR #90). It answers live once `CLAIMTRACE_CLAIMS_AGENTS_URL` and `CLAIMTRACE_CLAIMS_AGENTS_KEY` are set in Render; until then the rules answer. |
| AI model | **BUILT** (updated 14 Dec) | Runs on your own key set in Render (`CLAIMTRACE_AI_API_KEY`). Answers are labelled "AI draft for human review" and run on synthetic data only. |
| Six big task buttons, group room, bot builder, browser tasks, schedules | **PLANNED** | Phases C to E. |
