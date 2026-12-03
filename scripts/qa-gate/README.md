# QA gate: OpenHands regression check

An AI-agent regression gate for ClaimTrace changes. An OpenHands agent runs the
repo's own check (`npm test`) in a QA copy of the tree and returns a strict
verdict. Free stack only: the agent's brain is the free-tier Gemini key; no
paid API, no Docker.

Proven 3 Dec 2026 on main tip `78e5e365`:

- Planted regression (`caseRef` binding dropped in `server/insuranceTeam.ts`)
  -> agent ran `npm test` and answered `VERDICT: FAIL`, naming
  `server/insuranceTeam.test.ts`, the failing test and the assertion.
- Clean tree -> `VERDICT: PASS`, 574 tests.
- One gate run takes about a minute.

## Setup (once)

```bash
# Python 3.12+ is required (openhands-ai no longer supports 3.10)
uv venv /tmp/oh-venv --python 3.12
uv pip install --python /tmp/oh-venv/bin/python openhands-ai "agent-client-protocol<1"
```

The `agent-client-protocol<1` pin matters: 1.x removed `acp.helpers`, which
the OpenHands SDK imports.

## Run a gate

```bash
# QA copy of the tree at the commit under test
git clone --shared /path/to/claim-trace /tmp/ct-qa
cd /tmp/ct-qa && git checkout <commit> && npm ci --no-audit --no-fund

GEMINI_API_KEY=... /tmp/oh-venv/bin/python scripts/qa-gate/runner.py clean
```

Exit code 0 = PASS, 1 = FAIL/UNCLEAR. Full agent event logs land in
`/tmp/ct-qa-<state>-events.jsonl`.

Environment knobs: `QA_WORKSPACE` (tree under test), `QA_MODEL`,
`QA_CHECK` (check command; defaults to the full `npm test`).

Notes:

- The runner sandbox has no tmux; the runner forces the subprocess terminal.
- Browser tools are off; the agent gets terminal + file editor only, and the
  prompt forbids edits during a gate run.
- Production deploys stay two-step manual (push into the tracked branch +
  Render trigger); this gate has no deploy effect.
