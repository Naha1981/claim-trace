# Release decision: Prompt 1

**Date:** 2026-12-26 · **Code:** `main` `7ba80b9` (Step 13 merged via PR #147)

## Decision: **CONDITIONAL GO** — synthetic/demo operation yes; real insurer tenant data only after condition 1

The brief's NO-GO triggers are any P0, a critical cross-tenant leak, an integrity failure, or an unverified critical control. This run found:

- **No P0, no P1.** F-01…F-07 all retest PASS.
- **No cross-tenant leak observed** in any probe (claims, savings, kill switches, incident audit, collision marker, workspaces, cache ETags).
- **No integrity failure:** audit chain valid, evidence originals hash-verified, sequential-id oracle closed.
- **One critical control remains unverified live:** the Postgres forced-RLS tenant wall in insurer mode (BLOCKED here — no Postgres in sandbox). Supporting evidence exists (45/45 suites, in-process harness, green CI `postgres-integration` on the merge run) but it is not the live two-tenant torture retest.

## Conditions

1. **Before real tenant data:** one live insurer-mode run of the torture battery against a real Postgres (the `qa/phase2` harness in insurer mode), including F-15 (DB-role audit tamper) and F-34 (DB-drop behaviour). Until then, synthetic/sample operation only.
2. **F-14 (P2):** fix concurrent-edit conflicts or accept in writing. Two staff can silently overwrite each other's claim edits today, both told "saved".
3. **At deploy:** confirm TLS termination so `Secure` cookies and HSTS are actually sent, and that the production CSP (with script hashes) is the one being served (F-16 partial).

## P3 backlog (fix soon, not blockers)

NEW-01 bare-factory demo-header trust (fail closed in the factory) · NEW-02 double-extension filenames · NEW-03 active-content PDFs flagged at ingest · npm audit jsdom/parse5 chain upgrade.

## Explicitly not retested

F-20 (savings screen/ledger mismatch, historical P2), F-21…F-33 tail, SSRF live probes (BLOCKED), Playwright UI suites (no Chromium in sandbox). Their historical severities stand until a run covers them.

*Report-only run: nothing was fixed. Next step is the owner's call on Prompts 2–4 and on scheduling the fixes above.*
