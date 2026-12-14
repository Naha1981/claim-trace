# Traffic-light assessment: what existed, what conflicted, what changed

SYNTHETIC DATA, no real people. 14 Dec 2026. The model itself is in `docs/TRAFFIC_LIGHT_MODEL.md`.

## What already existed (kept)

- `src/lib/engine/trafficLight.ts`: look-back colours for paid claims (High/Medium/Low). Unchanged.
- `src/lib/engine/prePayout.ts` and the Before payout screen: 48-hour screening against the whole book. Kept. Only its amber advice changed.
- `workspaceApi` `/decision` (a decline becomes an adverse-action proposal with two people) and `/appeals`. Reused: red escalation points there.
- PPR clock (`server/pprClock.ts`, 2 SA business days). Untouched. Routing never reads or writes it.
- Role matrix (`server/rbacMatrix.ts`). Extended with four capabilities.

## Conflicts found with the requested model, and how each was resolved

| Conflict | Resolution |
|---|---|
| `claimLight` turned 3+ ordinary checks red | Removed. 3+ soft indicators stay amber; the combination rule C-01 exists but is proposed and disabled. |
| `claimLight` counted "bank not checked yet" as an amber hit | Now a completeness gap |
| `claimLight` treated a simulated AVS-R mismatch and a living-person signal as red on their own | AVS-R simulated is never counted; living person is soft (S-07) |
| Each screen computed its own light in the browser | One server answer for every screen. A test fails if a screen computes its own light again. |
| Before payout amber advice implied waiting | "Pay normally… never delay or block it". A test pins it. |
| Seed claims carry no bank, phone or product fields | A labelled fictional fixture (`SAMPLE_FIXTURE`) supplies product and death type. Plus twelve synthetic routing scenarios with their own policy book. |

## Twelve scenarios (all automated tests)

| # | Scenario | Result |
|---|---|---|
| 1 | No flags, complete data | GREEN, no task |
| 2 | One document inconsistency | AMBER (S-01), post-payment item after payment |
| 3 | Two soft signals | AMBER (S-02, S-06), no item until paid |
| 4 | Shared bank account | RED (H-01) |
| 5 | Shared phone / beneficiary | RED (H-01) |
| 6 | Second-month natural death, verified terms | RED (H-02) |
| 7 | Family shared account, declared relationship | AMBER (S-08). Innocent explanation recorded after payment. |
| 8 | Unavailable / simulated verification | NOT FULLY ASSESSED |
| 9 | Red cleared by an authorised reviewer | Audited, nothing paid |
| 10 | Unauthorised clear | 403, no change, security audit row |
| 11 | Mixed signals | RED. Hard wins; the soft indicators are counted once. |
| 12 | Waiting-period data incomplete | NOT FULLY ASSESSED, not red |

## Simulated or not yet connected

- **AVS-R bank check:** simulated, never counted, never shown as verified.
- **Payment records:** the routing scenarios carry fictional payment records. On the claim book, finance records the insurer's payment by hand.
- **Rule approvals:** a synthetic pilot record.
- **Review times:** proposed.
- **OpenUI renderer:** not installed; the contract ships.
- **Routing state:** with a database, stored in PostgreSQL, one row per insurer workspace with forced row-level security (migration `011_claim_routing.sql`). It survives restarts and redeploys. Without a database (tests, a local preview) it uses a local file.

## Before production (insurer side and ours)

1. The insurer approves its own rule catalogue, waiting-period terms per product, and review times.
2. Live AVS-R and a live policy-book feed (bank, phone and beneficiary with source references on both sides).
3. ~~Routing state moved to PostgreSQL with row-level security, like users and workspaces.~~ **Done in this PR:** migration `011_claim_routing.sql`, tested in `server/claimRoutingDb.test.ts` (restart keeps colours; cross-insurer reads and writes refused; an unscoped connection sees nothing).
4. Insurer payment-status feed (read only) instead of the manual record.
5. Security gate run on the routing routes. Legal review of the wording and the adverse-action path. POPIA assessment by the insurer.
