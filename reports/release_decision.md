# Release decision

## Update after fixes (16 Dec 2026): still **NO-GO**, now for different reasons

- **F-01 to F-07 (all P1) are fixed.** Each has a regression test that fails on the old code, and each passed a live retest on a rebuilt server with a fresh database (`security_findings.md`, "Retest after fixes"; `qa/phase2/evidence/retest.json`).
- **CONDITIONAL GO is not reached yet.** The P2 findings F-08 to F-20, plus the new F-34, are neither fixed nor accepted in writing. F-08 is an exposure across insurers, which this rubric treats as a NO-GO condition on its own.
- The final release gate under the NahaLabs protocol says **DO NOT SHIP, 56/100** (`docs/release/RELEASE_GATE_2026-12-16.md`).

The original pre-fix decision follows, unchanged.


## Decision: **NO-GO**

The brief's rubric says NO-GO if there is any P0, a critical cross-tenant leak, an integrity failure, or an unverified critical control. This build meets three of those conditions.

1. **Cross-tenant integrity and disclosure in the emergency controls.**
   - One insurer can read another insurer's kill switches and incident audit (F-01, F-03).
   - One insurer can switch another insurer's rule back on (F-02).
2. **Unverified critical control.** The emergency stop is a record only. No engine checks it, while the screen promises that nothing will run (F-04).
3. **Financial integrity.**
   - One saving can be booked twice, doubling the 15% fee (F-07).
   - The person who proposes a saving can confirm it alone, although the documents promise two-person sign-off (F-06).
   - A shared idempotency cache can hand one insurer another insurer's claim reply and silently drop the claim (F-05).

There are no P0s. Many protections held: token handling, revocation, cross-site writes, uploads, injection, evidence downloads, collision isolation and the AI gate (security_findings.md, "What held").

## What it takes to move up

| To reach | Needs |
|---|---|
| **CONDITIONAL GO** | F-01 to F-07 fixed, each with a regression test that fails without the fix, and retested in this rig. Each P2 (F-08 to F-20) either fixed or accepted in writing by a named person at the insurer and at NahaLabs. |
| **GO FOR CONTROLLED PILOT** | No open P0 or P1, all gates passed. That also needs the owed items: keyboard accessibility check, Threat Dragon model, a clean reseeded rerun of every script, and a staging scan (Nuclei) on a real TLS staging host. |

**A production GO is not possible from this work.** It was a local, synthetic, 1–2 user test.

## Sign-off

| Role | Name | Decision | Date |
|---|---|---|---|
| QA / AppSec (this report) | Arena agent | NO-GO | 16 Dec 2026 |
| Product owner | — | — | — |
| Insurer risk owner | — | — | — |
