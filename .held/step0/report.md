# Step 0 — Baseline report (no code changes)

Date: 2026-11-29 · Branch `arena/2023e6a5-claim-trace` @ `dda1bb3` (= main `9a45e88` + open PR #129) · Preview: fresh build, `CLAIMTRACE_UI_V2=on`, `MODEL_MODE=rules_only`.

## Checks (exact results)

| Command | Result |
|---|---|
| `npm run lint` | 0 errors (warnings only, unchanged) |
| `npx tsc --noEmit` | 0 |
| `npm run build` (vite + server) | 0 |
| `npm test` | **3013 pass / 1 fail / 12 skip** — the 1 fail = `forensic-desk.spec.ts:20` ("This request only wakes the host…" removed by #126 `40c706d`; pre-existing on main) |
| `npm run check:wording` | 0 (228 files) |
| `npm run gate:lock` | 0 — "Lock check: 44 locked tests (v7 PASS list) present", 51 passed (2.5 min; needs `CT_CHROME`/`LD_LIBRARY_PATH` env) |
| delivery hashes (AGENTS order) | refresh=0, persistence changed:[] , shipment=exit 2 (expected), ai-call-inventory=0 |

## Three-state screen walk (`CLAIMTRACE_UI_V2=on`, 1440×900)

3 states × 15 routes = 45 screenshots + innerText dumps in `.held/step0/`.
States: **signed out** · **sample workspace** ("Explore worked example" CTA) · **signed-in empty org** (fresh signup "Step0 Baseline Org").

## The table

| # | What you recorded | What I see now | Verdict |
|---|---|---|---|
| 1 | **F1** `GET /api/state` signed out leaks ~20 KB workspace data | `curl` no cookie → **200, 20 025 bytes** incl. `org_id`, `org_name`, all arrays; dummy cookie identical | **Still broken** (urgent, Step 1) |
| 2 | **F2** `GET /api/auth/sample-roles` returns a working password | `curl` → 200 with **`"password":"Sample#2026"`** + role emails | **Still broken** (urgent, Step 1) |
| 3 | **F22** hand-added `ct_sample=1` opens the ~90 KB sample book | `curl` cookie → **200, 90 273 bytes**, full SYN- book | **Still broken** (urgent, Step 1; synthetic only, but cookie opens everything) |
| 4 | Menu shows 11 items with Integrations in the sidebar (Step 14a) | 11 items, Integrations still a top-level sidebar item | Still pending (Step 14a, as planned) |
| 5 | Triage cards — red must be first (F41) | Home: **RED card first** (7 / R290 000), then Amber, Green, Not assessed; counts match Claims page (7/7/1/7) | **Already correct** — screenshot `sample-home.png` |
| 6 | Dev tags like "(Living Signal)" visible to users (F30-style) | Claims table row 1: `Assured A-01 (Living Signal)`; also `(Template Hash Match)`, `(Agent Churn)` | **Still broken** — `sample-claims.png` |
| 7 | Claims "Why" shows a simulated bank result as the reason (F18/D2) | `Death reported by word of mouth. **Not verified here**: Bank account holder check (AVS-R).` | **Already fixed** (D2 wording shipped) — `sample-claims.png` |
| 8 | NeedsOK: duplicate SYN-TL-004 tables, two "Held" blocks (D4) | Page = one ranked card list, "10 waiting · ranked by deadline, then rands"; menu badge **10 = page 10**; no duplicate timeline tables | **Cannot reproduce** (D4 unification looks done) — `sample-needs-ok.png` |
| 9 | Claims page "Largest recoverable" shown twice | Single claims table, 22 claims, R 1 248 000, one count strip | **Cannot reproduce** |
| 10 | Recoveries: two tables, "Largest realistic recoveries", `Expected recovery (low)` negatives | Both present — "Largest realistic recoveries" + 10× "Expected recovery (low)" | **Still broken** — `sample-recovery.png` |
| 11 | Ledger: "Showing 1 case entries" + duplicated R20 000 blocks | One "Sealed savings statement" (net R 518 375 …) + one "Latest ledger lines" table; no duplicate block | **Cannot reproduce** — `sample-savings.png` |
| 12 | Reports detour: opens "Inspect value evidence" instead of a table | Link **still present** at top; page = pack list (no single main table) | **Still broken** — `sample-reports.png` |
| 13 | Integrations: sliced "Not connected (13 of 13)" heading, "Sample answers" labels, adapter chips | Honesty paragraph present ("Every source here gives made-up answers or is off"); adapter table rendered **empty** in preview (likely the 401s); sliced heading/labels absent | **Cannot reproduce as described** (partial honesty text exists; adapter rows didn't load — re-check signed-in) |
| 14 | Integrations: "Run a check" button with no real provider (D5) | Run-check panel **present** (Phone line/SIM/RICA); role-gated in preview ("Your desk can look but not run checks") but **not provider-gated** | **Still broken** vs D5 — `sample-integrations.png` |
| 15 | Vault: first panel IPILRA, then WinDeed, then SYN-DOC rows (17 rows) | Vault = flat "Identity document … Synthetic copy" rows + SYN-DOC rows; **no IPILRA/WinDeed panels on Vault** (they appear on Audit instead) | **Cannot reproduce as described** |
| 16 | AI workforce: FULL TOOLS heading, "Sign-in is required", "Ask" box | Under this preview env (`rules_only`) the screen is **off**: "This area is switched off on this site", menu shows "AI workforce (off)" | **Cannot reproduce here** — env-dependent; re-walk with AI enabled before Step 10 |
| 17 | Audit: SA Insurance Regulatory Research ×2, Basdeo ×2, Mandatory Evidence Tag Enum ×2 | Each appears **once** now (SA Insurance line 103, Basdeo line 89, Enum line 85) | **Cannot reproduce** (duplicates gone) — but IPILRA/WinDeed research panels also render on the **empty org** audit page (reference content, not workspace figures — flagging for the universal rule) |
| 18 | Consent: duplicate SILENT DURESS ALERT boxes, Age-Free twice | SILENT DURESS ALERT header **once**; "Age-Free" twice = panel header + table column (not two panels) | **Cannot reproduce** as duplicate panels |
| 19 | Universal rule: a real empty org shows 0 and never sample figures | All 15 empty-org screens clean: "No claims in your queue yet", "isolated and empty", "Nothing waiting", "0 outstanding, 0 done"; **zero** SYN-/689 000 hits | **Already satisfied** — `emptyorg-*.png` |
| 20 | Signed-out walk (V) must show no workspace data | Signed-out routes render visitor landing / marketing only; no SYN- data in any signed-out dump (the leak is via `/api/state`, item 1) | Screens clean; API leak stands (item 1) |

Console notes: sample state logged two 401s (preview role calling authorised APIs), empty-org walk one 403 — no page errors.

## Not covered

The full **F1–F85 / V1–V18 list was not attached** to your message and isn't in the repo — the table above covers every finding I could map from the plan, the P-specs, and your message. **Please paste the list** and I'll extend the table (with screenshots) before Step 1.

## Awaiting your "go"

When you say go, I start **Step 1** (urgent, one PR): close F1/F2/F22 — signed-out `/api/state` returns no workspace data, no address returns a password, the sample cookie opens only the sample book — with one test each and before/after screenshots at 1440×900 and 1366×768.
