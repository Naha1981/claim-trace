# ClaimTrace insurer OpenMausBot runtime connection

**Purpose:** connect one insurer's ClaimTrace deployment to that insurer's separately operated OpenMausBot workspace through the official stdio MCP interface.

This is a live control-plane integration, not a browser simulation. ClaimTrace starts the official OpenMausBot MCP client on the private insurer worker and calls the OpenMausBot tools for health, bot listing, bot creation, bounded conversation reads and task dispatch.

## Deployment boundary

For each insurer, provision its own OpenMausBot workspace and keep its data directory, model connections, computer/browser configuration, credentials, logs and network identity separate. Do not point two insurers at the same workspace or share a pairing token.

The current ClaimTrace bridge deliberately binds one `CLAIMTRACE_OPENMAUSBOT_TENANT` to one endpoint and token in that ClaimTrace server process. This fits the separate-per-insurer deployment model. A shared multi-insurer ClaimTrace server must not reuse this single environment-variable configuration as a tenant selector.

Use Node.js 24 or later on the private runtime worker. Install the official CLI on that worker:

```sh
npm install --global openmausbot
openmausbot --version
```

Run OpenMausBot using its documented self-hosting path. Prefer HTTPS with a private hostname or a private overlay network. Do not expose the OpenMausBot listener directly to the public internet or forward its loopback listener without the supported pairing/proxy design.

Configure the insurer's bots, model provider, permitted computer, browser, connected applications, bot tool grants and human approval settings in the OpenMausBot workspace. ClaimTrace does not silently create a cloud computer or grant a bot unrestricted access.

### Enable live browser and computer work

For a server-side insurer deployment, use a dedicated **cloud or container computer** owned by that insurer. Do not use the ClaimTrace application host as the computer and do not give agents access to staff desktops or shared host files.

- Provision the computer in the insurer's OpenMausBot workspace and select it for the bots that need computer access.
- Configure the browser engine in the same OpenMausBot server account. The upstream self-hosting guide documents the browser install step for a Linux service account: `npx --yes openmausbot browser install --with-deps` for system dependencies (administrator step), followed by `npx --yes openmausbot browser install` as the service user. Some Docker images already include the browser.
- Grant only the browser/computer tools the specific bot needs. A bot's ordinary chat message can then trigger its configured tools; ClaimTrace displays the resulting messages and task state from OpenMausBot.
- Configure the insurer's allowlisted destinations, sign-in methods, network egress and human hand-back/approval rules before any live portal is used.
- Use OpenMausBot's paired web/desktop app for computer setup, live viewing and grants. The MCP interface intentionally cannot provision computers or change grants.
- Host-desktop control is a separate OpenMausBot desktop-app capability with operating-system permissions. It is not supplied by the headless ClaimTrace MCP worker. For unattended insurer operations, use the insurer-owned cloud/container computer instead.

OpenMausBot's self-hosting documentation distinguishes server-side browser and cloud/container computer work from controlling the host desktop. Treat these as separate deployment choices and acceptance tests.

## Pair the ClaimTrace MCP client

1. Sign in to the insurer's OpenMausBot workspace as its authorised administrator.
2. In OpenMausBot, open **Settings → Devices → Add a phone** (or the equivalent device-pairing flow in the installed release) and create a one-time pairing code. Do not paste the code or returned token into ClaimTrace chat or a source file.
3. Exchange the one-time code against the insurer's OpenMausBot server using its documented `POST /api/auth/pair` endpoint. The endpoint returns a session token. Treat that token as a password; it authorises the paired MCP client and can be revoked in OpenMausBot's device settings.
4. Store the token as a secret in the insurer's ClaimTrace server environment, alongside the exact tenant ID and workspace URL. Do not place it in Vite variables, browser storage, a URL, a frontend request, or a committed environment file.
5. Install the `openmausbot` CLI on the same private worker that runs the ClaimTrace server, and ensure the service account can execute it.

Required ClaimTrace server environment:

| Variable | Purpose |
| --- | --- |
| `CLAIMTRACE_OPENMAUSBOT_TENANT` | Exact authenticated ClaimTrace tenant ID for this isolated deployment |
| `CLAIMTRACE_OPENMAUSBOT_URL` | OpenMausBot server origin, e.g. `https://agents.insurer.example` |
| `CLAIMTRACE_OPENMAUSBOT_TOKEN` | Paired MCP session token (secret) |
| `CLAIMTRACE_OPENMAUSBOT_MCP_COMMAND` | Optional CLI executable path; defaults to `openmausbot` |
| `CLAIMTRACE_OPENMAUSBOT_MCP_TIMEOUT_MS` | Optional timeout, 1,000–120,000 ms; defaults to 45,000 |
| `CLAIMTRACE_OPENMAUSBOT_ALLOW_PRIVATE_HTTP` | Set to `true` only for an intentionally private LAN/loopback endpoint; HTTPS is preferred |
| `CLAIMTRACE_OPENMAUSBOT_TASKS_ENABLED` | Must be explicitly set to `true` before ClaimTrace can dispatch bot tasks; defaults off |
| `CLAIMTRACE_OPENMAUSBOT_MODEL_POLICY_APPROVED` | Must be explicitly set to `true` only after the insurer approves model provider, processing location and data-use path; defaults off |

Restart the ClaimTrace server after changing secret configuration. Task dispatch remains locked unless both `CLAIMTRACE_OPENMAUSBOT_TASKS_ENABLED=true` and `CLAIMTRACE_OPENMAUSBOT_MODEL_POLICY_APPROVED=true` are present. Set the second flag only after the insurer has verified that the selected model provider, processing location, retention and data-use terms are approved for the intended data. This flag is an administrator attestation; it is not an automated residency certification. In ClaimTrace, open **AI agents → My agents → Connected runtime** and use **Refresh**. The status reads the real OpenMausBot health, bot list and model catalogue; it does not generate placeholder bot records.

## What ClaimTrace currently calls

The bridge uses the official OpenMausBot MCP tools:

- `get_system_health` and `list_bots` to confirm the paired workspace and show its real bots.
- `create_bot` to create a bot in the insurer's OpenMausBot workspace.
- `get_bot_messages` to read a bounded recent transcript.
- `send_bot_message` to dispatch a task to the selected bot, with a unique idempotency/send ID.

The UI opens the actual insurer workspace URL in a separate tab for computer, browser, schedules, connected apps, model selection and admin settings. This is intentional: the OpenMausBot MCP v1 contract does not expose computer/VM lifecycle or permission-grant management. Those operations remain under the insurer's authorised OpenMausBot administrator.

## ClaimTrace operating boundary

- ClaimTrace's claims intake, document checks, deterministic rules, traffic-light routing, evidence records, reports, clocks, recovery and Finance ledgers work without OpenMausBot.
- The agent runtime is optional. A disconnected or stopped OpenMausBot workspace must not block claims processing.
- ClaimTrace masks common ID, phone, email and bank-number patterns in task prompts before dispatch. This is minimisation, not proof that all personal information has been removed. Use minimum necessary context and do not dispatch claim identifiers or evidence unless the insurer has approved the processing purpose, location, transfer path and operator agreement.
- Every task started from ClaimTrace is an audited request by the signed-in user. The user explicitly presses **Run task**. Any external work or consequence remains governed by the insurer's configured OpenMausBot grants and approvals.
- Do not grant agents authority to pay, decline, release, transfer funds or send claimant/provider messages. Do not allow an AI agent to make a claim decision.
- A browser or computer action on a live insurer portal must run only in the approved insurer-owned computer, with named human authorisation, an allowlisted destination and a retained audit/evidence trail. It must stop before any insurer form submission, payment or final decision unless an independently approved workflow explicitly authorises that exact action.

## Licence and release note

ClaimTrace uses the OpenMausBot public MCP/CLI interface; it does not vendor the upstream application source into ClaimTrace. The upstream project documents its core as Apache-2.0, while separately identifying `enterprise/` features that have different production and third-party hosting/white-label terms. Do not copy Enterprise code or assume Apache-2.0 covers it. OpenMausBot/MausBot trademarks are not granted by the Apache copyright licence. Obtain any required commercial/partner permission before hosting, bundling, rebranding or distributing upstream product components.

A successful ClaimTrace health check proves only that the paired MCP workspace answered. It does not prove that an insurer's computer, browser session, model, connected app, register, portal access, POPIA/residency controls or live workflow is configured and accepted. Test those separately in that insurer's workspace before any production use.
