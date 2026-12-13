# At-a-glance colours (13 Dec 2026)

SYNTHETIC DATA, no real people. Colour sets the order a person works in. It never decides a claim
and never blocks a payment. Thresholds are illustrative, not calibrated.

## One meaning, everywhere

| Colour | Word on screen | Rule (open claims, `src/lib/engine/claimLight.ts`) |
|---|---|---|
| Red | **Check first** | The file contradicts itself (bank account does not match, or the person may be alive), or 3 or more checks fired |
| Amber | **Investigate** | One or two checks fired (word-of-mouth death report, unusual registration office, shared certifier, agent pattern, bank account not checked yet) |
| Green | **Nothing found** | No check fired |

Each light also has its own icon and word, so it reads without colour (greyscale, colour-blind users).
The words match the Before payout queue (Check first / Investigate) and the six-month check front page.

Money keeps one colour per meaning (tokens `--ct-money-*`): Protected blue, Saved green, Found gold,
Recovered teal, Cleared grey. They are never added together on screen.

## Where it shows

| Screen | What changed |
|---|---|
| Home | Three coloured tiles (red / amber / green: count and rands) at the top; every "Needs you" row has its light and a coloured edge; Overdue counter turns red; money tiles tinted by meaning |
| Claims queue | The same three tiles, tap one to show only those claims; a Colour column; coloured row edge; bank check as a red / green / amber pill; a banner on the selected claim with its light and reasons |
| Needs your OK | Light on every queue card (and each card's own age, previously every card showed the selected claim's age); a banner with light and reasons; the checks as red "Yes" / quiet "No" chips; the long "who can decide" text folded |
| Case workspace | Banner with light and reasons; rule table Yes in red, No in green |
| Recovery desk | Each case: Worth recovering (green, money practically recoverable), Stop spending (grey, write-off route) or Check route (amber); the separate API record moved below the cases |
| Executive board | The "Today" panel was showing as unstyled text because a broken comment in `src/index.css` switched its styles off; it is styled again (tokens only), with coloured money tiles and lights on the "Needs you" rows |

Not changed: the six-month check screens (owner instruction) and Before payout (already colour-coded).

## Tests

- `src/lib/engine/claimLight.test.ts`: each rule, the 3-check threshold, totals, sorting, words, recovery colours.
- `tests/e2e/glance.spec.ts`: tiles add up to the claims waiting; three different colours; colour filter shows only that colour;
  Needs your OK and Case workspace agree for the same claim; recovery words; Executive "Today" panel styled.
  Removing `src/glance.css` makes two of these fail (checked).
- `tests/ci-gates/design-tokens.spec.ts` now also checks `src/glance.css` (tokens only, no raw colours).
