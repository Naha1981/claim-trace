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

---

## Addendum — Prompt 3 decision, 2026-12-26

**Decision: CONDITIONAL GO FOR CONTROLLED PILOT** — conditions below. This pass found no P0/P1/P2 defects; confirmed live: logout/expiry/replay revocation, JWT tamper resistance, second-admin approval lifecycle, TC-001 journey, TC-025 grounding, SEC-TENANT-06/07 scoping. Three P4s opened (NEW-P3-01 note audit gap, NEW-P3-02 gateway tenant binding hygiene, NEW-P3-03 claim GET Cache-Control).

Conditions before pilot data flows:
1. Merge PR #150 (hardening branch) so the pilot runs the fixed tree this pass was executed against.
2. Execute the BLOCKED runtime items on staging: TC-026/TC-027 browser checks (Playwright/axe, keyboard walk), TC-028 k6 concurrency run, live Postgres RLS retests from Prompt 1.
3. Schedule NEW-P3-01…03 fixes (small, handler-level) with regression tests.

Nothing BLOCKED above is claimed as passed. Report-only pass: no defects were fixed in this branch for Prompt 3.
