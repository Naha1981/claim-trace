# ClaimTrace — 10-slide insurer pitch outline

**Rule for this deck:** every capability on slides 1–10 is **Live** or **Partial** in the current build, and labelled so on the slide. Anything **Not built** appears only in Appendix A. Speaker notes flag where a Partial item needs your data or a provider contract before it fires.

---

### Slide 1 — The leak is systematic, not dramatic
- Funeral/life claims: small, high-volume, paid fast. Losses hide in patterns across claims.
- Industry context (ASISA 2025): thousands of dishonest death-claim attempts; R54.9m lost; R1bn+ prevented by existing controls.
- **Show:** your own book's first-year claim bands from a sample scan (pilot to follow).
- **Controls:** — (problem framing; no product claim on this slide)

### Slide 2 — One claim at a time cannot see a network
- Handlers see a file; rings live *between* files (same account, phone, doctor, parlour, agent).
- ClaimTrace links claims inside your book with tokenised party cards and source-linked matches.
- **Show:** Case Workspace → Identity/Banking sections; shared-value match with source records both sides. **[Live]**

### Slide 3 — Every open claim gets a light, with reasons
- RED: review before payout (not a decline) · AMBER: pay normally, review after · GREEN: normal process · Grey: data incomplete, never shown clean.
- Deterministic published rules (H-01 shared account/phone/beneficiary · H-02 verified waiting period · H-03 living-person signal [pilot rule]); same facts = same light on every screen.
- **Show:** Claims queue badges + "Why" reasons. **[Live engine; Partial calibration — thresholds are yours to approve]**

### Slide 4 — Queues, not chaos: Needs Your OK
- Reds land as review records (owner, deadline, required verification). Ambers open only after *your* payment is recorded.
- Clearing needs a named authorised person + written reason + cited evidence. Declines need a second person. Appeals built in.
- **Show:** `/needs-ok` disposition flow. **[Live]**

### Slide 5 — The investigator's workspace
- One claim, 16 sections: documents & death, identity, banking, phone, address, medical/mortuary, parlour/providers, policy/waiting, network, forensics, staff audit, external checks…
- Every hit ships its innocent explanation and the exact source to confirm next. Sections with no connected source say "not checked" — never pretend.
- **Show:** `/case-workspace` sections + green/grey report views. **[Live; Partial where a section's data source isn't connected]**

### Slide 6 — Look back over the whole paid book
- Upload a paid-claims file; get High/Medium/Low tiers with "why this tier" per claim.
- Leakage separated from fraud signals and from money owed to customers; categories never summed into one headline.
- **Show:** `/leakage` + `/six-month-check` (first-year bands, duplicate-payment lines). **[Live with your file]**

### Slide 7 — Rings, providers and agents, peer-compared
- Shared-account rings (≥4 linked), one life on many policies, parlour/doctor/agent volumes vs peers — small numbers don't flag (Wilson bounds).
- Integrity scores/bands for agents & providers with innocent-control adjustments; bands recommend, nothing auto-blocks.
- **Show:** `/risk-radar`, `/checks` leaderboards. **[Partial — thresholds illustrative until tuned on your book]**

### Slide 8 — Documents you can defend
- PDF edit scan, producer/date mismatches, reused-image (dHash) matching, bank-statement arithmetic — on your uploaded documents.
- Originals sealed in a SHA-256 hash-chained vault; tampered originals refused, never substituted.
- **Show:** `/document-forensics`, `/vault` verification. **[Live on uploaded documents]**

### Slide 9 — Money Finance can sign
- Protected / Saved / Found / Recovered kept as separate states; Recovered counts only when **bank-matched + Finance-signed**.
- Flags are worth R0. Fees (if contracted) only on creditable value. Statements freeze monthly; double-counting prevented.
- **Show:** `/savings-ledger`, `/reports` certificate. **[Live]**

### Slide 10 — Prove it on your book before you trust it
- Pilot: retrospective scan → joint threshold tuning → measured false-positive (red-cleared) rate → Finance money-integrity test → signed go/no-go.
- Controls underneath: PostgreSQL forced row-level security per insurer, insurer mode refuses to start without verified-TLS DB + sign-in + strong secrets, full audit, TOTP MFA, four-eyes role grants. **[Live]**
- **Ask:** approval for the controlled pilot with named SIU/claims/Finance counterparts.

**Speaker note for slides 5–7:** where a check needs data your export doesn't carry (beneficiary-change history, premium receipts, mortuary registers) or a licensed feed (bank/telco/registers), say so and name the manual confirmation — the product names the exact source. Never present simulated sources as checks that ran.

---

## Appendix A — Not built (do not present as capabilities)

| # | Item | Status | Nearest honest statement |
|---|---|---|---|
| A1 | Live Home Affairs / bank AVS-R / telco SIM-RICA / CIPC / HPCSA / court register feeds | **Not built / not connected** (simulated or off; connector path is live-held behind configuration + contracts) | "The rules are built; the feed is a contract and configuration step in the pilot plan" |
| A2 | Cross-insurer duplicate-claim matching | **Not built** | "Detection is within your book; cross-insurer needs an industry feed" |
| A3 | Motor/short-term fraud (staged accidents, injury, tow/lawyer/assessor rings, medical billing) | **Not built** | "Life/funeral/estate product; your motor SIU keeps those verticals" |
| A4 | Payment hold/release into your core system | **Not built** (documented webhook design only) | "Reds create review records; your payment path is untouched" |
| A5 | SSO/SAML/OIDC, passkeys | **Not built** | "Password + authenticator-app MFA today; federation is integration scope" |
| A6 | Multi-instance HA / failover; SA-residency hosting on the shipped blueprint | **Not built / Planned** | "Single enforced instance; residency is a deployment decision to settle contractually" |
| A7 | Live WhatsApp/SMS/claimant messaging; liveness/face-match scoring | **Not built** (portal logic and sealed challenge video exist; delivery/scoring vendor-dependent) | "Drafts and capture in-product; sending stays in your channels" |
| A8 | Turnkey core-system connectors (policy admin, payments, document spooler) | **Not built** | "File/API/webhook intake is the integration surface" |
| A9 | OpenUI renderer; WORM evidence storage; automatic retention enforcement | **Not built** | "Structured `openui` contract ships without a renderer; vault is a hash chain, not WORM" |
| A10 | Calibrated thresholds / measured false-positive rates on your book | **Not built yet** (pilot deliverable) | "We measure them together in the pilot; nobody can quote them today" |
