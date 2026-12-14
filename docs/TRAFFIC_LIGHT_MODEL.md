# Insurer traffic-light model for open claims

SYNTHETIC DATA, no real people. Status: built and tested on synthetic data (14 Dec 2026). It is not in production, not approved by an insurer, and makes no POPIA compliance claim. Every rule threshold and review time is illustrative until an insurer sets its own.

ClaimTrace **recommends a route. The insurer decides.** ClaimTrace never pays, declines, holds or releases a claim, never sends a message, and never changes the PPR claim clock.

## What each light means

| Light | Primary message | Workflow | What ClaimTrace does |
|---|---|---|---|
| GREEN | No flags detected | Normal process | Nothing extra: no review task, queue, delay or data request. An audit event is written. Never "fraud-free" or "safe". |
| AMBER | Review after payment | Pay normally | Records the reasons. When the insurer's payment is recorded, one post-payment review item opens for the review team. Payment date is never touched. |
| RED | Human review required | Reviewer before payout | One pre-payout review record with reason, rule, evidence, related policies, required verification, owner and a deadline from the catalogue. A named, authorised person must dispose it. Red alone is not a decline. |
| NOT FULLY ASSESSED | Information incomplete | Check data | A required check could not run (missing, unavailable or simulated data). Never shown as green, never made red automatically. |

The screen shows the light and one sentence first, then "Why: reasons and evidence" on request, then a link to the investigation view (progressive disclosure). The detail now shows on the existing Claims queue, Needs your OK and Case workspace screens. No new pages were added: the red pre-payout list sits in Needs your OK, the amber after-payment list and the twelve routing scenarios sit on the Claims queue, and the rule catalogue sits in Compliance → Proposed internal controls.

## Six separate concepts (typed in `src/lib/engine/routing/types.ts`)

1. **Risk classification** (`RouteLight`): green / amber / red / not_assessed.
2. **Completeness** (`Completeness` + per-check `CheckStatus`): done no flag, done with flag, not performed, source unavailable, information missing, incomplete.
3. **Recommended route** (`RecommendedRoute`): normal_process / post_payment_review / pre_payout_review / check_data.
4. **Human review status** (`HumanReviewStatus`): none / awaiting_review / in_progress / disposed / closed.
5. **Actual claim status**: the insurer's own status. Routing reads it and never writes it.
6. **Actual payment status** (`PaymentStatus`): only what the insurer's system recorded. ClaimTrace never pays.

## Rules (catalogue `ct-routing-synthetic` v1, effective 2026-12-14)

Only rules that are **approved and enabled** count. The approvals are a SYNTHETIC PILOT record (illustrative, not an insurer approval). A proposed rule is still evaluated and shown as "proposed, not counted".

| Rule | Kind | Counts | What it checks |
|---|---|---|---|
| H-01 | Hard | Yes | Same bank account, phone or beneficiary on this claim and another policy in the book. Needs a source record on **both** sides, otherwise the check is *incomplete* (not red). A verified family, representative/executor, parlour-paid-directly or group-scheme relationship exempts it. |
| H-02 | Hard | Yes | Natural death inside **this product's verified** waiting period. Checks commencement date, cover effective date, death date and type, product terms, reinstatement/lapse and exceptions. Unverified terms or a missing date means *incomplete*. Never uses the month number alone and never assumes a generic waiting period. |
| S-01 | Soft | Yes | Document inconsistency. |
| S-02 | Soft | Yes | Death reported by word of mouth. |
| S-03 | Soft | Yes | Late death registration. The 30-day threshold is **proposed, illustrative**. |
| S-04 | Soft | Yes | Unusual registration office. |
| S-05 | Soft | Yes | Shared certifying doctor. |
| S-06 | Soft | Yes | Agent pattern. |
| S-07 | Soft | Yes | Possible living-person signal. |
| S-08 | Soft | Yes | Shared details with a declared but unverified relationship (amber, never red). |
| S-09 | Soft | Only from a **live** verification | Bank account holder check (AVS-R). In ClaimTrace AVS-R is simulated, so it is **never counted and never shown as verified**. |
| C-01 | Combination | **No** (proposed, disabled) | Would make 3+ soft indicators red. Not approved, so 3, 4 or 5 soft indicators stay amber. |

Counting rules:

- Hard absorbs soft in the same family. Only one soft indicator counts per family, so there is no double counting.
- Red if any counted hard rule fires.
- Amber if any counted soft indicator fires.
- Green only if every required check completed with no flag.
- Otherwise the light is not_assessed.
- A red or amber claim with gaps also shows "NOT FULLY ASSESSED".

Waiting periods by product (fictional):

| Product | Natural death | Reinstatement | Terms |
|---|---|---|---|
| SYN-FUN-STD | 6 months | Restarts it; continued-cover exception | Verified |
| SYN-FUN-PLUS | 3 months | Does not restart it | Verified |
| SYN-FUN-NEW | 6 months | n/a | **Not verified**, so claims are not fully assessed |

Review times are **proposed, illustrative**: red 8 SA business hours, amber 10 SA business days. They never pause or change the PPR clock. Elapsed red review time is recorded.

### Who may change rules

- Only a signed-in person with `manage_model_thresholds` (compliance) may change a rule. Approving also needs `approve_model_change`.
- Every change makes a new catalogue version with an audit row. Earlier assessments keep the version they used.
- `changeRule()` refuses any actor that is not a person, and the API refuses agent/AI headers. **AI never changes rules or decides a light.**

## Old → new mapping

| Before (14 Dec morning) | Now |
|---|---|
| `claimLight`: "person may be alive" was red on its own | S-07 soft, so amber |
| `claimLight`: AVS-R mismatch was red on its own | S-09, simulated, never counted. The claim is not fully assessed. |
| `claimLight`: AVS-R "not checked" made a claim amber | It is a completeness gap, not an indicator |
| `claimLight`: 3+ ordinary checks made red (`RED_AT_HITS = 3`) | Removed. 3+ soft stays amber; only an approved combination rule could change that, and C-01 is not approved. |
| Labels "Check first / Investigate / Nothing found" | "RED · Human review required / AMBER · Review after payment / GREEN · No flags detected / NOT FULLY ASSESSED" |
| Lights computed in the browser per screen | Computed once on the server (`/api/v1/claim-routing`). Every screen shows the same answer. |
| Before payout amber advice "Pay once the checks below are answered" | "Pay normally. A person reviews the checks below after payment; they never delay or block it." |
| Look-back front page (`trafficLight.ts`, High/Medium/Low) | Unchanged. It colours paid claims in a look-back, not open-claim routing. |

What this means for the shared sample queue: every sample claim is at best NOT FULLY ASSESSED, because the bank check is simulated. That is intended: simulated is never verified. SYN-CLM-002 is red (H-02, verified six-month term). The twelve routing scenarios (SYN-TL-01…12) show every route.

## Architecture

```
claims book (store)  ──►  factsFromPreview / scenario book
                              │
                 src/lib/engine/routing/assess.ts   (pure, deterministic, browser-safe)
                     assessClaim(facts, book, catalogue) → Assessment
                              │  inputs_sha256 = facts + book entries used + catalogue version
                 server/claimRouting.ts   (per-workspace state, idempotent; one PostgreSQL row per workspace, forced row-level security)
                     ensureAssessed → assessments (versioned), red review records,
                     amber items on recorded payment, audit, metrics
                              │
                 /api/v1/claim-routing   overview · claims/:ref · assess · payment-recorded
                                         reviews/:id/disposition · reviews/:id/action · catalogue · audit
                              │
                 src/lib/routing/useClaimRouting.ts  (one shared read)
                 src/components/routing/ClaimRouting.tsx  (badge, strip, detail, review forms, lists, dashboard, catalogue)
```

Security and integrity:

- **Sign-in and tenant:** sign-in is required whenever it is on. The tenant comes from the token only. Cross-workspace reads and actions return 404.
- **Synthetic only:** any other data mode returns 503 `SYNTHETIC_ONLY`, with no flag or header that bypasses it.
- **Signed-out sample visitor:** only when sign-in is switched off (allowed on synthetic data only). The visitor can **read** but never act; every change needs a signed-in, named person.
- **Writes:** every write needs an Idempotency-Key and a reason of at least 10 characters.
- **Refused actions:** a refused action writes `security.routing_action_denied` and changes nothing.
- **Disposition audit:** every disposition records who, role, reason, time and evidence. The audit details always carry `payment_executed: false`, `claim_status_changed: false` and `ppr_clock_changed: false`.
- **Storage (per insurer):** with a database, each insurer workspace's routing (catalogue, assessments, reviews, payment records, audit) is its own PostgreSQL row in `claim_routing_state` (migration `011_claim_routing.sql`). Row-level security is forced, so it also binds the app's own database role: a transaction sees and writes only the workspace it set, a connection with no workspace sees nothing, and there is no cross-insurer view. Colours and review decisions survive restarts and redeploys. Every change is saved before the response is sent; if the save fails, the request returns 503 and nothing from it is kept. Writes carry a version check, so two servers never overwrite each other silently (the second gets 409 and tries again). Without a database (tests, a local preview) a local file is used instead. Routing saved earlier in one shared file or row is split per workspace once at start-up; the old copy is renamed and never read again.
- **Escalation:** "Escalate for an authorised decision" points to the existing two-person decision and adverse-action/appeal route. Red never becomes a decline here.

Permissions (new capabilities in `server/rbacMatrix.ts`):

| Capability | Roles |
|---|---|
| `red_review_clear` | claims_manager, senior_investigator |
| `red_review_act` | the above plus assessor, investigator |
| `amber_review_act` | the above plus head_of_recoveries |
| `record_payment_status` | claims_manager, finance |

Executives see counts only. Legal sees detail without action buttons.

## OpenUI

`GET /claims/:ref` returns `openui`: a structured result (badge, sentence, reasons, gaps, buttons). It has `decides: false`, and its only buttons are allow-listed ClaimTrace routes that this viewer is permitted to use (`open_investigation`, `red_disposition`, `amber_action`). No OpenUI renderer is installed in this repository yet. The contract ships and the built-in React screens render the same data.

## Dashboard (Home → "Claim routing")

The dashboard uses real counts only: there is no assumed green rate. It shows:

- totals and percentages per light;
- red reviews awaiting review and the median red review time;
- amber reviews outstanding and completed;
- reviewer outcomes and the red cleared (false-positive) rate;
- confirmed irregularities and claims paid without intervention.

Suspected exposure is shown on its own line. Confirmed savings stay in the savings ledger and recovered money stays in recovery cases. They are never added together.

## Future payment/hold integration (documented, NOT active)

An insurer could later choose to feed red dispositions into its own claims system.

- **How it would work:** a signed webhook from the insurer's side would read `/reviews` and the insurer's system would act on its own rules.
- **What is not built:** nothing in ClaimTrace calls a payment, hold or decline API. No such endpoint, flag or environment variable exists.
- **What it would need first:** a contract, the insurer's approval of the rule catalogue, live AVS-R, and a security review.
