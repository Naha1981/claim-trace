# Accessibility results (TC-027)

**Tool:** axe-core 4.10.3, injected by Playwright into each signed-in page after it settled. **Rules:** WCAG 2.0 and 2.1, levels A and AA (`wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`). Pa11y itself was not installed; axe-core is the engine Pa11y uses.

**Scope:**
- All 67 routes at 1440x900 for 5 roles: 340 runs.
- 10 key routes at 390x844 for 2 roles: 20 runs.
- **360 axe runs** in total, all on authenticated pages.
- 1366x768 and 768x1024 visits were screenshot-only (no axe).

**Evidence:** `qa/phase2/evidence/ui.json`, field `axe` on each page.

## Result

| | Count |
|---|---|
| Pages with zero violations | 338 of 360 |
| Pages with violations | 22 |
| Critical-impact violations | **0** |
| Serious-impact violations | 2 rules (below) |

| Rule | Impact | Where | Nodes | Cause | Fix |
|---|---|---|---|---|---|
| `link-name` (A11Y-01, F-27) | serious | All 10 key routes at **390x844** (claims_handler and read_only): 20 pages | 1 per page (`.ct-brand`) | The logo link's image has `alt=""` and its text "ClaimTrace" is hidden on small screens, so the link has no name (`src/components/LayoutShell.tsx:193-194`) | Add `aria-label="ClaimTrace home"` to the link |
| `color-contrast` (A11Y-02, F-29) | serious | `/address-verification`, `/map-check` (1440x900, finance_auditor) | 1 each (`.text-slate-700`) | Text on a tinted panel is below 4.5:1 | Darken the text or lighten the panel |

## Not tested

- **Keyboard-only traversal** of the primary flows (focus order, visible focus, traps): **NOT TESTED**.
- **Screen-reader reading order:** NOT TESTED.
- axe finds only about a third of WCAG issues. A clean axe run is not a WCAG pass.

**TC-027 verdict: PARTIAL.** There are no critical automated violations, but there are 2 serious rules to fix, and the keyboard check is still owed.

---

# Phase-3 retest — 2026-12-25 (custom WCAG-metric walk)

**Tooling honesty first:** Pa11y is **not installed** → **BLOCKED**. axe-core was **not re-run this phase** — the Phase-2 axe results above are historical and were **not reused as current PASSes**. This phase used a purpose-built DOM walk (`.arena/security-review/ux2.mjs`) that measures, per rendered screen: contrast of every visible text node against its effective background, button/input naming, image `alt`, heading structure, horizontal overflow, sub-12px text, and a sequential keyboard-focus walk with visible-focus detection. It complements axe where axe is blind — notably it measures `aria-hidden` text that axe skips.

**Coverage:** 48 authenticated page loads = 5 roles × (`/`, `/claims`, `/intake`, `/vault`) × 4 viewports (1440×900, 1366×768, 768×1024, 390×844), all on the 24,520-claim book. Evidence: `.held/security-review/evidence/ux-sweep.json`.

## Results

| WCAG-relevant check | Result | Verdict |
|---|---|---|
| 1.4.3 Contrast (minimum), visible text | **34 failing measurements, all one component**: `<kbd aria-hidden="true">⌘K /</kbd>` (`src/components/ModuleCommandSearch.tsx:39`), foreground rgb(86,96,121) on rgb(23,32,66) = **2.53:1** (needs 4.5:1) | **FAIL → CT-A11Y-01 (P3)**. Because the element is `aria-hidden`, axe-class tools skip it; the failure is visual-only and affects sighted low-vision users on every screen |
| 4.1.2 / 1.1.1 Name & alt | 2,332 buttons across 48 loads: **0 without an accessible name**; inputs: **0 unlabelled**; the single `alt=""` image per page is decorative inside an `aria-label`led brand link (`LayoutShell.tsx:230–231`) — correct practice | PASS |
| 1.3.1 / 2.4.2 Headings & titles | Exactly one descriptive `<h1>` per screen: “Daily Triage”, “Claims queue”, “Intake”, “Evidence vault” (48/48) | PASS |
| 2.4.7 Focus visible (keyboard) | Sequential focus walk per role on `/claims`: **100% of stops show a visible focus indicator**; first stop is always the “Skip to content” link; traversal reaches nav, search, buttons | PASS (first time this check has been run — the Phase-2 “NOT TESTED” gap is now covered for `/claims`) |
| 1.4.4 / 1.4.10 Reflow & overflow | 0 of 48 screens show horizontal overflow at 390×844 | PASS |
| Text size | 647 text nodes below 12px across 48 loads (~13/screen). The checker records counts only, not element text — no defect filed; flagged for a manual spot-check | OPEN question, no verdict |
| 2.1.1 Keyboard operation | Focus walk only (sequential focus + indicators). Full tab-order/trap testing and activation-by-keyboard were **not** run → **BLOCKED/PARTIAL** | PARTIAL |

## What this changes in the Phase-2 verdict

- The Phase-2 keyboard gap is partially closed: visible focus + skip-link verified on the primary queue screen for all 5 roles (full tab-order audit still owed).
- One new concrete AA failure (CT-A11Y-01) — invisible to axe because of `aria-hidden`, which is exactly why the custom walk exists.
- The Phase-2 axe findings (`link-name` on mobile, `color-contrast` on two finance screens) were **not re-verified** and remain open from that report; no historical PASS was reused.

**Phase-3 verdict: PARTIAL (improved).** Structure, naming and focus are strong; one systematic contrast failure on every screen; contrast/`link-name` items from Phase-2 remain open; Pa11y remains BLOCKED.

---

# Addendum — Parallel Prompt re-run (2026-12-26, merged from origin/main #151)

## Addendum — Prompt 3, 2026-12-26 (TC-027 accessibility)

**Static evidence (executed):** `aria-label` ×606, `aria-hidden` ×240, `aria-labelledby` ×64, plus `aria-selected/pressed/expanded/current/modal` in use across 205 TSX files; `:focus-visible` outlines in 11 CSS files; `prefers-reduced-motion` honoured in 3 CSS files; all 19 `<img>` usages carry `alt`. No `violates()`-style gaps were found by inspection of the static patterns. **Runtime evidence: BLOCKED** — axe/Pa11y and a keyboard-only walkthrough need a browser; none is available in the sandbox, so TC-027 is PARTIAL (static PASS, automated + keyboard runtime NOT EXECUTED). Do not read this as a WCAG pass.
