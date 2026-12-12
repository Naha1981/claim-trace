# OpenMausBot for ClaimTrace: Phase A report

SYNTHETIC DATA, no real people. Every test in this report used made-up claims (SYN-CLM-…).

- **Date:** 12 Dec 2026 (sandbox clock)
- **Branch:** `arena/d4ca1e25-claim-trace`. Not merged. The live demo site was not touched.
- **What was checked:** OpenMausBot source at commit `c2c027d` (13 Dec 2026, release 0.1.205). The installed package was release **0.1.186** (27 Nov 2026), because our rule is that packages must be at least 14 days old. 0.1.205 is one day old.

## 1. Overall rating

| Area | Rating | One line |
|---|---|---|
| Licence | GREEN | Apache 2.0 for the main code. We must remove the paid `enterprise/` folder, ship its NOTICE file ourselves and not use the MausBot name or mascot. |
| Runs on our kind of server | GREEN | Installed and started on a small Linux box. It used about 0.5 GB of memory with no browser open. |
| Chat, cards, bots, schedules, memory, skills | GREEN | All present in the open-source edition. Chat and question cards were shown working here. |
| Your 10 security rules out of the box | RED | It is built for one person on their own computer. New bots start at "full access", Google icons load even with "off the grid" on, the browser can reach the whole internet and nothing separates insurers. Every gap has a fix in the plan below, but the fixes are our work, not settings we simply flip. |
| Full computer control (a desktop the bot drives) | AMBER | Needs a virtual machine, not Render. A browser-only version can run on Render. |
| AI engine | AMBER | It needs a real AI model. ClaimTrace has no approved outside AI provider today. That decision is yours (section 8). |

## 2. How it really works (plain English)

- **Two parts.** A server program keeps the bots, chats, schedules, memory and approvals. A web screen talks to it. Everything is stored in one data folder (`/data/.openmausbot` in Docker).
- **A bot is a set of instructions plus an "engine".** The engine is the AI that does the thinking. It can be the Claude Code or Codex programs signed in with a person's own subscription, or any "OpenAI-compatible" web address with a key. The engine decides what to do. OpenMausBot gives it a list of actions it may use and shows the results in the chat.
- **Actions a brand-new bot is offered.** Measured here: 24 in total. They include reading data, posting in rooms, coordinating other bots, saving memory, *messaging a person*, *filling in a saved login*, *publishing a page to a public link*, *sharing itself to GitHub* and *using any connected app*. With the Claude or Codex engines it can also run commands on the server.
- **Approvals.** Each bot has a level: "full access", "auto-accept edits", "ask" or "custom". At "ask", risky steps stop and show an Allow/Deny card in the chat. **New bots start at "full access"** (its own docs say so, and the test server showed `approvalMode: "full"`).
- **Group rooms.** Several bots can sit in one room and answer the same question, with rules for who answers.
- **Scheduled tasks ("routines").** Plain-language schedules ("every Monday at 8") turned into timed jobs, with pause and undo.
- **Memory and skills.** Plain text files per bot, with a history of changes and undo.
- **Browser and computer.** A built-in Chrome the bot can drive, which sends all its traffic through a gate run by the server. Full desktop control needs a separate computer: Boat (a paid outside service), a local virtual machine, or the bot's host machine.
- **Sign-in.** Pairing codes or emailed codes. By default the code emails are sent through `accounts.openmausbot.com`, unless you give it your own mail server. Company single sign-on is only in the paid enterprise folder, and is "planned" there.
- **Many customers on one server.** The `openmausbot fleet` command runs one workspace per customer as a separate Linux user, with its own folder and its own firewall rule. That needs a full Linux machine with administrator rights, not Render.

## 3. What I actually ran here

| Step | Result | Evidence |
|---|---|---|
| Install release 0.1.186 from the official package | Done: 9 packages, 176 MB | install log in the session |
| Delete the paid `enterprise/` folders (two copies inside the package) | Done; the server then said "open-source edition" | start-up log |
| Start with all analytics off (`OMB_OFF_THE_GRID=1`, `OMB_TELEMETRY=0`, `DO_NOT_TRACK=1`) | Started, listening on this machine only | `/api/health` returned `"box":"off"` |
| Lock the engine list to one engine | Done: only "Synthetic stub (local)" was listed | `/api/instances` |
| Ask a question about SYN-CLM-001 | Answer shown in the chat | `openmausbot-phase-a/chat-answer-synthetic.png` |
| Bot asks a person to approve a hold on SYN-CLM-001 | Card shown with "Approve hold" / "Not now" | `openmausbot-phase-a/question-card-synthetic.png` |
| Bot tries "publish a page to a public link" | Refused: "Publishing pages isn't available on self-hosted servers yet." | fake-engine log |
| Check outside connections from the web screen | **3 requests to `www.google.com`** (app icons) even with "off the grid" on | browser request log |
| Check outside connections from the server | It tried to download a model list, announcements and release notes (blocked here; no claim data in them) | server log |
| Check what goes into its log file | **The text of every chat message is written into the plain server log** (`[omb-turn] … text="…"`) | server log |
| Memory use, no browser open | About 520 MB across 4 processes | `ps` |

The "engine" was a fake I wrote (`openmausbot-phase-a/fake-engine.mjs`). It runs only on this machine and gives fixed answers, so no claim text went to any AI company. This tests the plumbing, not the quality of the answers.

I did not test these, because they need accounts or a different machine: Claude Code or Codex engines, the browser (Chrome was not installed into it), full desktop control, connected apps (Composio) and group rooms with several real AI bots.

## 4. How it is installed and run

- **On a server:** `npx openmausbot serve --data-dir /data` (Node 24), or the official Docker image `ghcr.io/milind-soni/openmausbot`. The Docker image includes Chrome, Caddy and cloudflared.
- **On Render:** a container service with a disk mounted at `/data`. Its docs list Render as supported.
- **For us:** it runs as a **private service** with no public web address. Only the ClaimTrace server can reach it (section 7).

## 5. What it needs

| Need | For staging | For a pilot |
|---|---|---|
| Server | 1 service, 2 GB memory, 1 CPU, 5 GB disk | 1 service **per insurer** (rule 2); 2–4 GB each, 4 GB if bots use the browser |
| AI engine | None needed for Phase B plumbing (local stand-in). A real model is needed for useful answers. | An approved provider, ideally hosted in South Africa (decision D1) |
| Accounts | None | AI provider account; optionally Composio (D3) and a virtual machine for desktop control (D4) |
| Desktop control | Not on Render | A virtual machine (e.g. a Cape Town or Johannesburg cloud region) |

## 6. Monthly cost (approximate, your numbers, your assumptions)

These are list prices as I last knew them. Check them before you buy anything.

- **Staging on Render:** about **US$25** for a 2 GB service, plus about **US$1–2** for a 5 GB disk.
- **Per insurer at pilot:** about **US$25–85** per service (2–4 GB), plus disk.
- **AI usage:** depends entirely on the provider and how much people use it. Formula: questions per month × words per question ÷ 750 × price per thousand words. I am not quoting a figure until a provider is chosen.
- **Desktop control (optional):** one small cloud virtual machine, roughly US$20–60 a month, if you want it.
- **OpenMausBot itself:** free (Apache 2.0). The paid enterprise licence is **not needed**, because we do not use that folder.

## 7. Conflicts with your 10 security rules, and the fix for each

| # | Rule | What OpenMausBot does out of the box | Fix in the plan | Phase |
|---|---|---|---|---|
| 1 | Least privilege; nothing external without a person's click | New bots start at **full access**. Every new bot is offered "message a person", "fill login", "publish page", "share to GitHub" and "use connected app". | (a) We give OpenMausBot **no tool that sends, pays, holds, contacts anyone or changes a claim**. Those exist only in ClaimTrace, and a bot can only *propose* them, which creates a "Needs your OK" card. ClaimTrace runs the action only after a person clicks Approve. (b) Every bot is forced to "ask" and checked on every start. (c) Our three presets map onto this: Read only, Draft only, Needs approval. (d) Use only an engine that cannot run commands (OpenAI-compatible), never Claude Code or Codex with full access. (e) No saved logins, so "fill login" has nothing to use. | B, D, F |
| 2 | Each insurer fully separate | One shared workspace; separation exists only via `fleet` (needs a Linux machine with admin rights) or the paid hosted product | **One OpenMausBot service per insurer**, each with its own disk. ClaimTrace sends each signed-in user only to their own insurer's service. Staging has one: the synthetic `ten_demo` tenant. | B, F |
| 3 | Analytics off; list every outside service | PostHog analytics and a daily check-in are on by default. Even with "off the grid" on, the screen loaded Google icons and the server tried to fetch a model list. | Users never see OpenMausBot's own screen; they see ClaimTrace's. On the server: all off switches set, **plus** a test that fails if any outside address is contacted. Full list in section 9. | B, F |
| 4 | Browser sandbox with allowlist; never log in; stop at login, captcha or payment; log pages with screenshots | Its browser reaches the **whole public internet**. It *can* fill saved logins. It has no screenshot log of every page. | ClaimTrace keeps its own browser task, which only opens the six allowlisted sites (HPCSA, LPC, FSCA, CIPC/BizPortal, SAFLII, municipal lists). It stops at login, captcha or payment pages and logs each page with the time and a screenshot. Bots ask ClaimTrace for these lookups; OpenMausBot's own browser stays **off**. The live view shows our screenshots as they are taken. | E |
| 5 | Schedules make drafts and leads only | Routines run the bot with its normal actions | Scheduled runs get the Read only preset, so they can only draft. Covered by rule 1 (a). | E |
| 6 | Templates, review before publishing, per-bot limits, cost and rate caps, kill switch | Has templates and presets. Has per-bot daily and monthly cost and token caps (open-source edition). No "review before others can use it". No single kill switch. | The bot builder lives in ClaimTrace: draft, then admin review, then published. Per-bot caps use OpenMausBot's built-in caps plus ClaimTrace rate limits. Kill switch: ClaimTrace stops sending to one bot or all bots instantly, and pauses their routines. | D, F |
| 7 | Full exportable audit log | Has a decision log and admin activity file, but only some events | ClaimTrace records every request: who asked, which bot, which synthetic cases it was given, what it answered, what it proposed, who approved. Exported through the existing audit export. | B, F |
| 8 | Secrets in a secrets store (and no claim text in logs) | Keys sit in its `config.json` on the disk. Message text is printed into its log. | Keys only in Render's secret environment variables, never in pages or logs. Its log output is filtered or dropped before it reaches Render's log viewer. A test checks logs and pages for key-like text and for case text. | B, F |
| 9 | Real-data gate stays BLOCKED | n/a | No change. Bots receive synthetic cases only. The gate test must still pass. | all |
| 10 | Wording | Free-form AI text | Instructions require "lead", "indicator", "pattern". ClaimTrace's existing banned-word filter checks every bot answer before it is shown. | B, F |

**Licence and name:** Apache 2.0 allows all of this, but (1) the `enterprise/` folder must be deleted from every build (a test will check this), (2) the published package does **not** include the NOTICE file, so we copy it from the source into `THIRD_PARTY.md` and the build, and (3) we may not call our product MausBot or use the mascot. It will be "ClaimTrace Assistant", credited as "built on OpenMausBot (Apache 2.0)".

## 8. Decisions only you can make (everything else proceeds without asking)

Under rule 3, these stay **OFF** until you say yes:

- **D1. AI provider for real answers.** Off until chosen. Until then staging uses a ClaimTrace stand-in that answers from the synthetic case data only, labelled as such.
- **D2. Hosting location.** The current demo runs in Frankfurt, Germany. That is fine for synthetic data. Real claims would need South African hosting.
- **D3. Composio (connected apps, US-based).** Off.
- **D4. Desktop control on a cloud computer (Boat or our own virtual machine).** Off; browser lookups only.
- **D5. Voice providers (ElevenLabs, Fish Audio, xAI).** Off.

## 9. Every outside service OpenMausBot can contact

| Service | What it would see | Location | Our setting |
|---|---|---|---|
| PostHog (`us.i.posthog.com`) | Usage events, device facts, IP address | USA | OFF, and blocked by test |
| `cloud.openmausbot.com` | Feedback reports, cloud sign-in | Not stated | OFF (not used) |
| `accounts.openmausbot.com`, `relay1.openmausbot.com` | Email sign-in codes, phone relay | Not stated | OFF (ClaimTrace sign-in only) |
| `www.google.com` icons, `logos.composio.dev` | Which apps' icons are shown, IP address | USA | OFF (users never see its screen) |
| GitHub, `raw.githubusercontent.com`, `models.dev` | Update checks and model lists; no claim data | USA | OFF where possible; a pinned copy is used instead |
| Composio (`backend.composio.dev`) | Anything a connected app touches | USA | OFF (D3) |
| Boat (`boat.dev`) | The whole cloud computer screen | Not stated | OFF (D4) |
| ElevenLabs, Fish Audio, xAI voices | Spoken text | USA/EU | OFF (D5) |
| Cloudflare tunnel | Traffic, if used | Global | OFF (not used) |
| Anthropic, OpenAI, xAI, OpenRouter and other engines | **Claim text sent to the AI** | USA mostly | OFF until D1 |
| Dodo Payments | Cloud plan checkout | Not stated | OFF (not used) |

## 10. Plan for Phases B–G

| Phase | What gets built | How we know it works |
|---|---|---|
| **B** | A staging Render service (private, `ten_demo` only). ClaimTrace server connects to it with a stored secret. One bot, "ClaimTrace assistant", answers questions about synthetic cases through ClaimTrace sign-in. Audit rows written. Menu switch kept: OFF on the demo site. | Automated tests: no sign-in means no answer; a user of another insurer is refused; no outside address contacted; the answer passes the wording filter. Screenshots attached. |
| **C** | The simplified "Assistant" screen from your sketch: Needs your OK, six task buttons, one chat with a case picker, group room, approval cards. Technical items move to an Admin page. | Click-count test (3 or fewer to every task), screenshots, existing menu tests updated (not loosened). |
| **D** | The 12 existing agents become ready-made bots. Bot builder with templates and the three presets, plus an admin review step before others can use a bot. | A test that an unreviewed bot is invisible to others; preset tests. |
| **E** | Allowlisted lookups (6 sites) with stop-at-login, captcha or payment, plus page and screenshot logging and a live view. Then scheduled tasks that draft only. | Tests: a non-allowlisted site is refused; a login page stops the run; a schedule cannot create an external action. |
| **F** | Hardening, with one test per item: permissions, insurer separation, telemetry off, audit export, kill switch, rate and cost caps, and **a new bot cannot take an external action without approval**. | All new tests plus the existing suite pass. |
| **G** | Insurer pack sheets updated with BUILT AND TESTED / PARTIAL / PLANNED / NOT BUILT, with evidence. | Each claim in the sheets links to a test or a screenshot. |

## 11. Feature status today

| Feature | Status | Evidence |
|---|---|---|
| OpenMausBot running locally on synthetic data | BUILT AND TESTED (trial only) | Section 3 |
| ClaimTrace sign-in in front of it | NOT BUILT | Phase B |
| Insurer separation | NOT BUILT | Phase B/F |
| Assistant screen (sketch) | NOT BUILT | Phase C |
| Ready-made bots and bot builder | NOT BUILT | Phase D |
| Allowlisted browser lookups | NOT BUILT (ClaimTrace's existing public-source research stays as it is) | Phase E |
| Desktop control | NOT BUILT (needs D4) | — |
| Scheduled tasks (drafts only) | NOT BUILT | Phase E |
