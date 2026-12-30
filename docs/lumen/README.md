# ClaimTrace Intelligence Workbench — Lumen integration (Phase 1 pilot)

**Status:** Phase 1 complete on branch `feat/lumen-intelligence-workbench` (not merged).
Synthetic demonstration data only. Genuine HoloViz Lumen 1.4.1 — no mock chat interface.

## What it is

An interactive analytical workspace inside ClaimTrace's Portfolio Intelligence
section (`/workbench`, "Intelligence Workbench" in `src/navigation.ts`). Users ask
natural-language questions; a deterministic compiler generates SQL; Lumen's
`DuckDBSource` executes it against an approved snapshot; the UI shows the SQL,
a data-driven chart, a table, and a labelled explanation (Confirmed / Assumption /
Not found). Results link back to the Relationship Map, Risk Radar and Portfolio
Intelligence. Contextual entry points exist on Portfolio Intelligence (`/leakage`),
Risk Radar (`/risk-radar`), Relationship Map (`/network`), Evidence Vault (`/vault`)
and Board & Finance (`/savings-ledger`).

Lumen discovers and quantifies; AI agents investigate assigned leads; humans decide.
See `lumen-agents-architecture.md` (working papers) for the full collaboration design.

## Architecture (data contract)

```
Browser (WorkbenchView)
  └─ POST /api/lumen/ask            (ClaimTrace origin, signed-in session)
       └─ server/lumenWorkbench.ts
            • RBAC gate: analytics_workbench (executive = summary-only)
            • insurer mode → refused (synthetic pilot only)
            • tenant/user/role from verified sign-in only
            • HMAC assertion (aud claimtrace-lumen, exp 90s) + audit log entry
            • └─ POST /v1/ask ──► lumen-service/app.py (127.0.0.1:5006)
                                   • verifies assertion, dataset = synthetic-demo
                                   • compiler.py: question → SQL (templates only)
                                   • Lumen DuckDBSource.execute(sql) on snapshot
                                   • returns rows, SQL, chart spec, explanation
```

- **Read-only:** the Python service has no write path to ClaimTrace; the proxy
  only forwards questions and returns analysis results.
- **No external AI model:** question understanding is a deterministic compiler
  over supported forms. Unsupported questions return an honest "not supported"
  with the supported list. A local-model provider can be added later behind
  `server/modelPolicy.ts` without changing this contract.
- **Privacy:** snapshot data is synthetic with pseudonymous tokens
  (`BNK-…`, `INS-…`, `PHN-…`). No raw IDs, bank accounts, phone numbers, names
  or evidence bytes enter the analytical context. Executive (summary) answers
  have claim references stripped server-side.
- **Failure isolation:** if the service is unreachable, the Workbench shows an
  unavailable state; the rest of ClaimTrace is unaffected.

## Running it

```bash
# 1. Python service (isolated; never installed into the Node app)
cd lumen-service
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
CLAIMTRACE_LUMEN_SERVICE_SECRET='choose-a-24+-char-secret' .venv/bin/python app.py

# 2. ClaimTrace (same secret; URL defaults to http://127.0.0.1:5006)
CLAIMTRACE_LUMEN_SERVICE_SECRET='choose-a-24+-char-secret' npm run dev
```

Python tests: `cd lumen-service && CLAIMTRACE_LUMEN_SERVICE_SECRET=test-secret-0123456789 .venv/bin/python -m unittest test_service -v`
Node tests: `npm test` (see `server/lumenWorkbench.test.ts`).

## Environment

| Variable | Meaning |
|---|---|
| `CLAIMTRACE_LUMEN_SERVICE_SECRET` | Shared HMAC secret (Node proxy + Python service). Unset/short → Workbench reports "not configured". |
| `CLAIMTRACE_LUMEN_URL` | Python service base URL (default `http://127.0.0.1:5006`). |
| `LUMEN_SERVICE_HOST` / `LUMEN_SERVICE_PORT` | Python bind address (default loopback only — do not expose publicly). |

## Snapshot

`lumen-service/snapshot.py` builds a deterministic synthetic dataset (seeded):
540 claims over 2026-07…2026-12 with traffic-light outcomes, findings across the
16 qualification checks, evidence completeness by document type, and the four
financial measures kept separate (exposure / verified / recovered / costs, in
integer cents). One banking token is shared across several insured persons so
the banking-pattern worked example is real in the data.

## Phase status vs the build brief

- **Phase 1 (done):** isolated Python/Lumen service, signed communication,
  synthetic read-only datasets, verified genuine queries/visualisations.
- **Phase 2 (pilot slice done):** Workbench page in Portfolio Intelligence with
  prompt library, SQL transparency, tables/charts, and entry points from
  Portfolio Intelligence, Risk Radar, Relationship Map, Evidence Vault and
  Board & Finance. Saved/re-runnable analyses are a later increment.
- **Phases 3–5:** connect authorised live datasets per source (claims, six-month
  analysis, relationship intelligence, evidence metadata, agent analytics,
  financial records), saved reports/exports, and the extended security test
  battery. Real insurer data stays behind existing release/approval gates.
