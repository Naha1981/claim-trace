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

## Addendum — Prompt 3, 2026-12-26 (TC-027 accessibility)

**Static evidence (executed):** `aria-label` ×606, `aria-hidden` ×240, `aria-labelledby` ×64, plus `aria-selected/pressed/expanded/current/modal` in use across 205 TSX files; `:focus-visible` outlines in 11 CSS files; `prefers-reduced-motion` honoured in 3 CSS files; all 19 `<img>` usages carry `alt`. No `violates()`-style gaps were found by inspection of the static patterns. **Runtime evidence: BLOCKED** — axe/Pa11y and a keyboard-only walkthrough need a browser; none is available in the sandbox, so TC-027 is PARTIAL (static PASS, automated + keyboard runtime NOT EXECUTED). Do not read this as a WCAG pass.
