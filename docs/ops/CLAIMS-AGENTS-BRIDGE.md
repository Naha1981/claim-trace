# Claims-agents bridge

The bridge lets ClaimTrace's agent chat and chat room answer with the 11 playbooks from
`Naha1981/claims-agents` (commit `caff40b`, package `naha-claims-integrity` 1.0.0). It is **off**
until you set two settings. When it is off, refuses or fails, ClaimTrace's built-in rules answer, and
every answer says plainly which one wrote it.

SYNTHETIC DATA, no real people. AI drafts run only on synthetic data; on a real insurer's data the AI
connection refuses by design, and the rules answer instead.

## What it is

- The playbooks come from the untouched package file `vendor/claims-agents/claims-package.json`.
  ClaimTrace checks its SHA-256 at start-up and refuses to run a playbook if one byte has changed.
  The Apache-2.0 `LICENSE`, `NOTICE` and `LICENSING.md` sit beside it, unchanged.
- The bridge runs **inside the ClaimTrace server** (`/api/claims-agents-bridge`). It does not start
  the claims-agents engine: that engine needs about 220 MB of memory and its own AI key, which the
  free hosting plan and the "no new key" rule do not allow. Instead, for each question the bridge
  takes the chosen playbook's standing instructions, specialist procedure and the team brief from the
  package file and gives them, with the claim, to the AI model ClaimTrace already uses
  (`CLAIMTRACE_AI_*`, unchanged).
- Each answer has the shape ClaimTrace checks: findings (summary and evidence class), a next step
  that starts "A person" or "Two people", and up to five innocent explanations. It names the
  playbook that wrote it. ClaimTrace always adds the approval card: nothing is sent, paid, filed or
  decided by an agent.

## The two settings

Set both in Render (service → Environment), then redeploy. Nothing else changes.

| Setting | Value |
|---|---|
| `CLAIMTRACE_CLAIMS_AGENTS_URL` | `http://127.0.0.1:10000/api/claims-agents-bridge/answer` (the server's own port on Render is 10000; Render's log line "Detected service running on port …" shows it). An `https://` address works too, for a bridge run elsewhere later. |
| `CLAIMTRACE_CLAIMS_AGENTS_KEY` | Any random text of at least 32 characters, no spaces. It signs a 60-second assertion for each question (organisation, person, role, expiry, audience). The key itself is never sent, shown or logged. |

The AI connection settings (`CLAIMTRACE_MODEL_MODE`, `CLAIMTRACE_AI_API_URL`, `CLAIMTRACE_AI_MODEL`,
`CLAIMTRACE_AI_API_KEY`) are not touched. If no AI model is switched on, the bridge refuses with code
`MODEL_DISABLED_RULES_ONLY` and the rules answer.

## Which playbook answers for which agent

One table, in code at `server/claimsAgentsPlaybooks.ts` (`PLAYBOOK_MAP`). No new agents and no new
chat screen: these are the existing agents and the existing chat-room specialists of the same name.

| Playbook (claims-agents key) | ClaimTrace agent_id | Note |
|---|---|---|
| `investigator-evidence-lead` | `investigator_lead` | |
| `claims-sla-coordinator` | `claims_sla_coordinator` | |
| `document-evidence-analyst` | `document_evidence_analyst` | |
| `entity-geo-verifier` | `entity_geospatial_analyst` | |
| `network-timeline-payout-analyst` | `network_payout_analyst` | |
| `tool-integration-auditor` | `tool_integration_auditor` | default for this agent |
| `devsecops-privacy-assurance` | `tool_integration_auditor` | ask for it by name (`"playbook": "devsecops-privacy-assurance"`); in the chat room pick "DevSecOps & Privacy Assurance Analyst" |
| `agent-remuneration-auditor` | `retention_lapse_watch` | |
| `authorised-public-source-research` | `provider_network_liaison` | |
| `estate-benefit-authority-analyst` | `payout_operations` | |
| `consent-insurable-interest-analyst` | `intake_fnol_triage` | |

`death_event_corroboration`, `recovery_and_asset`, `policy_servicing` and `ombud_complaints` have no
playbook; they always answer with the built-in rules and say so.

## Where it answers

- **Chat room** (AI agents → Chat): picking one of the 11 playbook specialists asks the bridge first.
  The reply starts "The claims-agents playbook "…" answered (claims_agents_service)" and is labelled
  "AI draft for human review · claims-agents playbook: …". If the bridge fails it starts
  "ClaimTrace built-in rules answered, because …" and is labelled "Rules engine · no AI model".
- **API:** `POST /api/v1/agents/:agentId/chat` and `POST /api/v1/group-chat` return
  `written_by: "claims_agents_service"` or `"built_in_rules"`, `answered_by` in plain words, and
  `playbook` when a playbook wrote the answer.
- With the bridge switched off, the chat room works exactly as before.

## Who can see what

- The organisation always comes from the signed assertion, which ClaimTrace mints from the person's
  verified sign-in. A tenant id in the body or a header is ignored.
- The bridge reads the claim from that organisation's own store only (claims queue, then case
  workspace). A claim it cannot find there is "not visible", whoever owns it, and nothing is read.
- No assertion, a wrongly signed one or an expired one gets 401 with a plain sentence.
- The bridge writes nothing to evidence.

## How to tell it works

1. Sign in and open Settings. The "Claims-agents playbooks" card reads "Switched on … 11 playbooks
   loaded", and "Status as sent by the server" shows the JSON of `GET /api/v1/agents/backend/status`:
   `"configured": true`, `"bridge_host": "127.0.0.1:10000"`, `"playbook_count": 11`,
   `"bridge_check": "ok"`. It never shows a key or token.
2. In the chat room, tick "fictional data only", pick a synthetic claim and the
   "Document Evidence Analyst", and ask a question. The reply names the playbook.
3. `last_call` in the status then shows `"outcome": "ok"`. A failure shows `"failed"` with its code,
   for example `MODEL_DISABLED_RULES_ONLY`, `BRIDGE_DEADLINE` (no answer in 25 seconds),
   `CASE_NOT_VISIBLE` or `UNREACHABLE`.
4. Each call leaves one audit row: in agent audit (`agent.claims_agents_bridge`) and in the
   organisation's audit log (`CLAIMS_AGENTS_BRIDGE_CALL`), with person, claim, playbook and outcome.
   No prompt text, no answer text, no key.

## How to switch it off

Delete `CLAIMTRACE_CLAIMS_AGENTS_URL` (or `CLAIMTRACE_CLAIMS_AGENTS_KEY`) in Render and redeploy. The
status shows `"configured": false` with the reason, and every agent answers with the built-in rules as
before. To stop a leaked key working, change `CLAIMTRACE_CLAIMS_AGENTS_KEY` and redeploy.
