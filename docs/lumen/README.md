# ClaimTrace Intelligence Workbench (Phase 1 pilot)

**Status:** Phase 1 on branch `feat/lumen-intelligence-workbench` (not merged).
Synthetic demonstration data only. The analysis runs **in-process** inside the
existing ClaimTrace Node server — there is no second service to deploy, configure
or pay for. (An earlier revision ran an isolated Python/Lumen service behind an
HMAC-signed proxy; Task B ported it in-process with golden-answer parity — same
seeded snapshot, same answers — and retired the Python service.)

## What it is

An interactive analytical workspace inside ClaimTrace's Portfolio Intelligence
section (`/workbench`, "Intelligence Workbench" in `src/navigation.ts`). Users ask
natural-language questions; a deterministic compiler turns supported question
forms into analytical queries; the in-process engine executes the equivalent
aggregation over the approved synthetic snapshot; the UI shows the generated SQL,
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
            • audit log entry per question (WORKBENCH_ASK)
            • └─ server/lumenEngine.ts (in-process)
                  • lumenCompiler.ts: question → query (templates only)
                  • executes the aggregation over lumenSnapshot.ts data
                  • returns rows, SQL, chart spec, explanation
```

- **Read-only:** the engine touches only the in-memory synthetic snapshot; it has
  no write path to ClaimTrace data and never reads the insurer database.
- **No external AI model:** question understanding is a deterministic compiler
  over supported forms. Unsupported questions return an honest "not supported"
  with the supported list. A local-model provider can be added later behind
  `server/modelPolicy.ts` without changing this contract.
- **Privacy:** snapshot data is synthetic with pseudonymous tokens
  (`BNK-…`, `INS-…`, `PHN-…`). No raw IDs, bank accounts, phone numbers, names
  or evidence bytes enter the analytical context. Executive (summary) answers
  have claim references stripped server-side.
- **Failure isolation:** an analysis failure returns a generic error and an
  unavailable state in the Workbench; the rest of ClaimTrace is unaffected.

## Running it

Just run ClaimTrace as usual — no extra service, secret or environment variable:

```bash
npm run dev   # or the normal production start; /workbench is live in synthetic mode
```

In insurer mode the Workbench refuses with `WORKBENCH_SYNTHETIC_ONLY` by design:
real insurer datasets require separate approval (Phase 3+).

Tests: `npm test` (`server/lumenEngine.test.ts` pins golden answers captured from
the retired Python service; `server/lumenWorkbench.test.ts` pins the route
contract — RBAC, summary stripping, audit logging).

## Snapshot

`server/lumenSnapshot.ts` builds a deterministic synthetic dataset (seeded,
CPython-compatible MT19937 — bit-for-bit the dataset the retired Python service
served): 540 claims over 2026-07…2026-12 with traffic-light outcomes, findings
across the 16 qualification checks, evidence completeness by document type, and
the four financial measures kept separate (exposure / verified / recovered /
costs, in integer cents). One banking token (`BNK-51ED02AA`) is shared across
several insured persons so the banking-pattern worked example is real in the
data. Snapshot fingerprint: `2aaddfa91a80`.

## Phase status vs the build brief

- **Phase 1 (done):** in-process analytical engine (ported from the isolated
  Python/Lumen service with golden parity), RBAC-gated routes, synthetic
  read-only datasets, verified genuine queries/visualisations.
- **Phase 2 (pilot slice done):** Workbench page in Portfolio Intelligence with
  prompt library, SQL transparency, tables/charts, and entry points from
  Portfolio Intelligence, Risk Radar, Relationship Map, Evidence Vault and
  Board & Finance. Saved/re-runnable analyses are a later increment.
- **Phases 3–5:** connect authorised live datasets per source (claims, six-month
  analysis, relationship intelligence, evidence metadata, agent analytics,
  financial records), saved reports/exports, and the extended security test
  battery. Real insurer data stays behind existing release/approval gates.
