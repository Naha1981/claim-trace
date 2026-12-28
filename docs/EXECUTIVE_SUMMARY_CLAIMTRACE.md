# ClaimTrace — Executive Summary for the CEO and CFO

**Four pages · 28 December 2026 · Companion to the full due-diligence briefing "How ClaimTrace Works"**

ClaimTrace helps life and funeral insurers check claims. It finds leads for a person to review. It never decides a claim, pays a claim, or moves money. This summary gives you the financial case, the control case, and the honest limits — in that order.

---

## Page 1 — The problem and what changes

**The problem is systematic, not dramatic.** Funeral and life claims are small, high-volume and paid fast under a 2-business-day regulatory clock. The losses are spread across thousands of ordinary-looking payments: natural-death claims inside waiting periods, the same life paid twice, one bank account or phone quietly collecting across unrelated claims, a parlour or doctor whose volume nobody peer-compares, an agent whose book churns early claims, documents edited after the fact — plus honest process leakage (paid above cover, arrears not deducted, premiums already stopped). Industry reporting (ASISA fraud statistics for 2025, checked against our product research) records thousands of dishonest death-claim attempts a year, R54.9 million in actual claims losses and over R1 billion prevented by existing controls across the industry. The exact figures matter less than the structure: **most leakage is patterned across claims, and our current workflow reviews one claim at a time.**

**Why current processes miss it.** Handlers work single files under time pressure. SIU receives referrals late, without linked records or an evidence trail. Investigators rebuild networks in spreadsheets from stale exports. Finance cannot separate "prevented" from "recovered" because nobody recorded the states separately. Compliance often cannot prove who approved what — or whether the approver proposed it.

**What ClaimTrace changes.** Claims enter once and are frozen as first-notice snapshots. The system links people, providers, policies, accounts, phones and documents **inside your book only**, applies published deterministic rules, and routes every open claim: **RED** (person reviews before payout — not a decline), **AMBER** (pay normally, review after payment), **GREEN** (normal process), **grey** (data incomplete — never shown as clean). Paid-claims files can be re-scanned retrospectively for leakage and rings. Decisions that harm a claimant need a second person and can be appealed. Every rand on the board traces to evidence a person confirmed.

**What it is not.** Not a payment engine (no connection to payment rails; your core system still pays and declines). Not a fraud verdict (every hit carries an innocent explanation; the word "proven" is banned on screen). Not a calibrated score (thresholds ship illustrative until you approve your own). Not connected to Home Affairs, bank verification, telco or company/doctor registers in this build (labelled simulated/off, never faked). Not cross-insurer (isolated tenant design). Not a motor product.

---

## Page 2 — The financial case, stated conservatively

**How money is counted (this is the part Finance controls).** Five states are kept permanently separate and never blended: **Flagged** (a lead — worth R0), **Cleared** (innocent explanation recorded), **Protected** (stopped before payment by a person's decision), **Saved/Found** (confirmed outcome through review), and **Recovered** (cash matched to a bank line *and* signed off by Finance). A recovery letter sent is not "recovered". An upload never creates value. Only a person recording an outcome does, with evidence attached; Finance confirmation requires a receipt hash; entries can be reversed but not silently edited; statements freeze monthly. Double-counting the same claim/event is prevented in code.

**How fees would work.** One fee model: **15% of creditable value**. Class A outcomes credit at 100%, Class B at 50% (so 7.5% of gross), other classes are not creditable. Flags, advice and unbanked recoveries never attract fees. The exact commercial terms are a contract conversation — the point for this committee is that **the ledger cannot inflate itself**: if the pilot finds nothing, the board shows nothing.

**Payback — we will not quote a period today.** Payback = (bank-matched recoveries + verified prevented payments) − (licence + verification costs + investigator time). No live insurer has run the pilot yet, so the verified-real-world term today is R0 and any payback number would be invented. What we propose instead is pricing it together in a 90-day controlled pilot with the four terms measured (see page 4). **(Proposal)**

**Where the saving comes from, operationally.** (1) *Prevented payments* on red claims you would otherwise have paid. (2) *Recoveries* on paid claims the look-back identifies (duplicates, overpayments, shared-account rings). (3) *Avoided futile spend* on recoveries whose costs exceed value (the desk blocks negative-net-value routes). (4) *Touch reduction* on green claims, which need no review task at all. Each source is measured separately in the pilot; none is assumed in advance.

**Cost honesty.** You will spend investigator time dispositions-ing queues during tuning, and thresholds that ship with the product are a synthetic pilot — expect a false-positive rate in week one that your team tunes down. The dashboard shows the red-cleared (false-positive) rate from day one so the committee sees the tuning curve, not just the claims.

---

## Page 3 — Risk, control and technology posture

**Your data stays yours.** Each insurer runs in its own workspace. Access control is three layers deep: the signed-in token determines the organisation (never the browser), every query is scoped, and PostgreSQL **row-level security is forced on**, so the database itself refuses another organisation's rows — including from the application's own database role. Another insurer's record returns "not found", indistinguishable from a missing one. Insurer mode **refuses to start** unless verified-TLS database links, forced RLS, sign-in, a strong secret and a persistent disk are in place.

**Decisions stay human and provable.** Declines and reductions are proposals a *different* person must approve; sensitive role grants need a second administrator; clearing a red claim needs a named authorised person, a written reason and cited evidence. Every view of sensitive tabs, every decision, every export is audit-logged. Evidence originals are SHA-256 hash-chained; a tampered or missing original is refused, never substituted. AI is **off by default**; if enabled it can only draft, numbers are redacted before any call (a residual limitation for names typed into AI chat is documented with mitigations), and it can never change a rule, a light or a decision.

**Known limits the committee should price:**

| Limit | Position today |
|---|---|
| Rule thresholds | Illustrative synthetic pilot. Your SIU/claims leadership approves yours; tuning is a pilot deliverable |
| External registers (Home Affairs, bank, SIM, CIPC/HPCSA, courts) | **Not live-connected.** Screens say simulated/off. Connector path exists behind configuration and contracts |
| Cross-insurer matching | **Not built** — needs a lawful industry feed |
| Motor/short-term fraud | **Not built** — life/funeral/estate scope |
| Hosting & residency | Supplied Render blueprint stores data outside South Africa. SA-residency deployment is planned; settle contractually before real data |
| Availability | Single enforced instance; no failover/SLA in this build. ClaimTrace is never in the payment path, so downtime costs review capacity, not payments |
| Identity | Password + authenticator-app MFA. **No SSO/SAML yet** — federation is integration scope |

**POPIA position, plainly:** consent records, role-based masking, rights-request clocks (30 days), retention schedules with human-reviewed deletion, and breach-alert drafts (sending disabled) are implemented. Profile erasure is deliberately blocked on insurer installations pending retention/legal-hold verification, and organisation deletion is blocked by design. We make **no POPIA compliance claim** — your Information Officer and counsel confirm the position for your deployment. There is no third-party security certification in hand today; controls are code-tested (including PostgreSQL 16/17 tenant-denial suites in CI), and a pen test belongs in the pilot gate plan.

---

## Page 4 — The pilot we propose, and the decision requested

**Phase 1 — Retrospective proof (your file, days).** You provide a lawful 12-month paid-claims export. We re-score it together: duplicate payments, waiting-period claims, shared-account/phone rings, provider/agent concentration, leakage categories. Your SIU adjudicates a sample blind. *Exit question: did we find confirmed money your current process missed, by category, with evidence?*

**Phase 2 — Queue economics (open book, weeks).** Score the open book; you approve/modify thresholds; measure red volume, red-cleared (false-positive) rate, amber absorbability, grey ageing, and median disposition time. *Exit question: is the queue small enough and accurate enough to run?*

**Phase 3 — Money integrity (Finance test).** End-to-end: evidence → recorded outcome → bank match → Finance sign-off → frozen statement. Attempts to double-count, self-approve or edit silently must fail. *Exit question: can Finance sign the number?*

**Go/no-go criteria are agreed and signed before Phase 1 starts**, including the threshold for detection value, maximum false-positive burden, and the priced payback terms on page 2. If the pilot fails its criteria, the ledger will show that — it is built so that it cannot show anything else.

**What we are asking of this committee:** approval to run the controlled pilot on a retrospective file, with named SIU, claims-ops and Finance counterparts, and a joint go/no-go review. We are not asking you to approve live-claims reliance, enterprise rollout, or fees on unverified value today.

**The three questions we cannot yet answer confidently** (so you hear them from us first): (1) our detection/false-positive rates on *your* book — unmeasured until Phase 1–2; (2) the payback period — its inputs are R0-verified until the pilot prices them; (3) enterprise day-one readiness — residency, SSO, failover and register connections are named hardening items, not current features.

The full evidence — every page, every rule, every limit — is in the companion briefing *"How ClaimTrace Works: From Claim Intake to Investigator Report."* We would rather lose on honest numbers than win on adjectives.
