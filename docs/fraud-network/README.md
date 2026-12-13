# Fraud Network Investigation

Finds where claimants, parlours, doctors and agents meet across funeral and
life claims. It produces **leads** for a person to check. It never decides a
claim, and an unfinished check never holds up an honest family.

Status by phase: see [STEP0-AUDIT.md](STEP0-AUDIT.md) for the plan.

| Phase | What | State |
| --- | --- | --- |
| 1 | Party cards | Built (this section) |
| 2 | Collision rules a–h and j, rated against peers | Built ([below](#phase-2-collision-rules)) |
| 3 | Entity resolution and review queue | Not started |
| 4–8 | Registers, workspace, documents, OSINT, reporting | Not started |

## Phase 1: party cards

Every claim gets a card listing the people, providers and contact points on
it. When the same party is on another claim, the card says how many, with
links. A count is not a finding: Phase 2 rates counts against a peer baseline.

**Where:** Intake snapshot screen, under the intake fields (`/intake-snapshot?claim=…`).

**When parties are read:** when a claims file is imported, and when one claim is
lodged by hand or API. Importing the same file again adds nothing.

### What is a party

| Role | Kind | Read from | How two claims are matched |
| --- | --- | --- | --- |
| Deceased, policyholder, claimant | person | `insured_id`/`insured_name`, `policyholder_id`, `claimant_id`/`claimant_name` | 13-digit ID number only |
| Beneficiary, bank account holder | person | `beneficiary_name`, `account_holder` | Never: no ID column, so the person stays on their own claim |
| Payout bank account | bank_account | `bank_account` | Digits only (branch code left out) |
| Contact phone | phone | `phone` | E.164 via libphonenumber-js: `082 555 0101`, `+27 (82) 555-0101` and `0027825550101` are one number |
| Contact e-mail | email | `email` | Lower case, no spaces |
| Address | address | `address` | Rule-based normaliser (below) |
| Funeral parlour, certifying doctor | funeral_parlour, doctor | `funeral_parlour`, `doctor` | Name without titles and trading words (`normaliseProviderName`) |
| Agent | agent | `agent` | Lower case, single spaces |
| Household | household | `household` | As given |

Roles and kinds are plain text in the database, so motor roles need no schema
change later.

**A name alone never joins two people.** Two beneficiaries called the same are
two people until Phase 3 proposes a match and a person confirms it.

### What each party stores

Per claim and role (`claim_party`): the value as given, the normalised value,
the name, the source (file and column), notes from reading it (for example "ID
number fails its check digit"), when and by whom it was captured, and its
retention date.

Per party (`party`): a keyed token (HMAC-SHA-256 with a random key per insurer),
a safe label (a mask, initials or an organisation name) and its kind.

Checks (`party_verification`): what was checked, verified / unverified /
failed, where, the answer received, the date, who checked, and the cost. Only
appended; the newest is shown.

### Protections

- **Bank account numbers are never stored, returned or shown**, to any role.
  The card shows `•••• 1234`. The token is made in memory and the digits
  dropped. Tests scan the party tables, every card response and the server log
  for the sample account numbers.
- **Masked for roles that do not handle claims** (finance, compliance, legal):
  they see `ID •••• 0086`, initials, `•••• 0101`. Executives do not see cards.
- **Every card view is logged** (`party_view_log`): who, role, claim, and whether
  personal values were shown.
- **Retention:** values and names are erased when their date passes (the
  `CLAIMTRACE_PERSONAL_RETENTION_DAYS` setting, default 5 years). Recording a
  claim outcome restarts the clock. Tokens stay, so counts still work after
  erasure. An erased value cannot be restored.
- **Forced row-level security** by insurer on every table, tested as an ordinary
  database role on PGlite and on PostgreSQL 16, 17 and 18. Each insurer has its own
  token key, so tokens cannot be compared across insurers (no pooling without
  a data-sharing agreement).
- **Innocent explanation beside every count:** a phone, e-mail, address or bank
  account shared only inside one household says "Families often share a
  phone". Providers say "Used on N other claims": serving many families is
  their job.
- The check form refuses long numbers in the answer, so an ID or account number
  is not typed into the record by accident.

### Address normaliser

`src/lib/engine/partyCards.ts` has an adapter with two entries:

- `rule_based` (on): lower case, no punctuation, street abbreviations spelled
  out (`Rd` → `road`, `Cres` → `crescent`), country removed, 4-digit postal
  code read from the end.
- `libpostal` (off): a slot only. libpostal needs its own always-on service
  (about 2 GB of memory); the owner chose not to run one. Turning it on needs
  only an adapter body and `enabled: true`.

Fuzzy name matching is not in Phase 1. It belongs to Phase 3 (Splink, batch),
where uncertain matches go to a review queue and nothing is merged
automatically.

### API

| Method | Path | Roles |
| --- | --- | --- |
| GET | `/api/parties/claims/:ref` | assessor, claims manager, investigators, head of recoveries, finance, compliance, legal, insurer admin |
| POST | `/api/parties/:partyId/checks` | assessor, claims manager, investigators, insurer admin |

Body for a check: `check_name`, `status` (`verified` / `unverified` / `failed`),
`source`, `answer_received`, `checked_at` (optional, not in the future),
`cost_zar` (optional), `claim_ref` (optional). Sign-in required. 600 requests a
minute. Without a database both answer 503 and the rest of the app works.

### Files

- `db/migrations/008_party_cards.sql`: tables, append-only and erase-only guards, RLS.
- `src/lib/engine/partyCards.ts`: normalisers, address adapter, party builder, wording.
- `server/partyCards.ts`: store, upload and lodge hooks, retention sweep, routes.
- `src/components/recon/PartyCardPanel.tsx`: the card on the Intake snapshot screen.
- `src/lib/engine/partyCardsSample.ts`: fictional sample book (seed data).
- Tests: `src/lib/engine/partyCards.test.ts`, `server/partyCards.test.ts`
  (also run on PostgreSQL 16 and 17 in CI).

### Sample data

`partyCardsSampleCsv()` gives five fictional claims. Import it as a claims file
to see the cases. Every ID number in it fails its check digit.

- FNP-001 to FNP-003: one phone typed three ways, one household. The family case:
  no lead.
- FNP-004 and FNP-005: one bank account typed two ways, two unrelated households.
  Shown as "Also on 1 other claim."
- The same beneficiary name on FNP-001 and FNP-004: two people.

### Not in Phase 1

Rules, scores and holds (Phase 2); match candidates and review queue (Phase 3);
register checks and their costs in the savings ledger (Phase 4); the graph
(Phase 5).

## Phase 2: collision rules

Finds where claims meet: the same doctor, parlour, agent, bank account, phone,
address or payer across claims. Each result is a **lead** with the matched
fields and their source, the date checked, how sure the match is, how the
pattern compares with peers, the most likely innocent reason, the next check,
and whether the payment should wait.

**Thresholds are illustrative, not calibrated.** Every default below is a
starting point, to be set on the insurer's own past claims. No fraud rates are
assumed or invented. Each lead and each screen says so.

### The rules

| Rule | Pattern | Compared with | Columns needed | Can hold a payment? |
| --- | --- | --- | --- | --- |
| a | Same deceased (13-digit ID) twice on one policy, or on 3+ separate policies | Share of lives in the book with more than one claim | `insured_id`, `policy_ref` | **Yes**, twice on one policy only |
| b | Doctor certifying many deaths within a year of cover starting | Other doctors in the province | `doctor`, `claim_date`, `policy_inception_date` | No |
| c | Parlour reporting most deaths itself, or working outside its main province | Other parlours in the province / in the book | `funeral_parlour` + `informant` or `province` | No |
| d | One bank account, phone or e-mail on claims from unrelated households | Share of contact points shared in the book | `bank_account`, `phone`, `email` (+ `household`) | **Yes**, a bank account on 3+ households |
| e | One address on claims from unrelated households | Book baseline (99th percentile) | `address` (+ `household`) | No |
| f | One policyholder paying on many lives | Book baseline (99th percentile) | `policyholder_id`, `insured_id` | No |
| g | Claimant not the policyholder or beneficiary, no shared surname, no family relationship | Share of the book with no link; skipped above 15% (the file lacks the fields) | `claimant_name`, `insured_name` (+ `claimant_relationship`) | No |
| h | Agent's claims bunched just after the waiting period (180 + 90 days) | Other agents in the province | `agent`, `claim_date`, `policy_inception_date` | No |
| j | Home Affairs office and doctor pair with many late registrations (30+ days) | Other doctors at the same office | `dha_office`, `doctor`, `claim_date`, `death_registered_date` | No |
| k | Lawyer or claims representative whose claims mostly come with one funeral parlour and doctor | That pair's share of the province's other lawyer claims (the lawyer's own claims left out) | `lawyer`, `funeral_parlour`, `doctor` | No |
| l | Doctor certifying many deaths of people who lived in another province | Other doctors where the deaths happen (a province with many migrant workers raises every doctor there) | `doctor`, `province`, `death_province` | No |

Rule i (motor) is out of scope. Rule a across insurers needs a shared feed
(Insurance Crime Bureau / Veritas): the slot is there and **off**. Each insurer
turns it on with its own access and a data-sharing agreement. No data is pooled.

Two optional columns were added to the file reader: `claimant_relationship`
(for example "Relationship to deceased") and `informant` (who reported the death).

### How a rate is judged

- **Rates, not presence.** A busy hospital doctor or a large parlour is on many
  claims. That alone never raises a lead.
- A provider is rated only with enough claims (for example 8 for a doctor), and
  only on the claims where the dates are present.
- The provider's rate uses the **lower bound of a 95% Wilson interval**, so 2 of
  2 does not count as 100%.
- It is compared with the **higher of** its local peers (same province, or the
  same office for rule j) and the rest of the book. A few quiet peers cannot
  make an honest provider stand out, and a slow rural office is judged against
  its own doctors.
- A lead needs at least twice the peer rate (`multiple`, adjustable).
- **Identity-match confidence** is shown separately from the strength of the
  pattern. A person joins only by a valid ID number (0.99); an ID that fails
  its check digit is 0.85; names are never joined. Provider names after
  cleaning are 0.8, because spelling variants can be missed.

### Hold or 4-hour lane

Only two patterns can ask for a payment to wait:
- the same deceased claimed twice on one policy;
- one bank account receiving payouts for three or more unrelated households.

Every other lead leaves the payment **in the 4-hour lane while someone looks**.
A hold is a recommendation shown on the claim with its reason. Marking the lead
"explained" releases it. Nothing is stopped automatically.

Lead statuses: `open` → `looking` → `explained` or `referred`. Every change
needs a note and is kept in `lead_flag_event`.

### Where it shows

- **Look-back review** (Retrospective leakage screen): any uploaded CSV or Excel
  file gets a "Where claims meet" section. It runs in memory, as part of the
  same worker as the six-month review, and nothing is stored. The "Load claim
  network sample" button loads the seed book.
- **Intake snapshot**: under the party card, "Where this claim meets others"
  shows the leads on the claim, the hold or lane, and the review buttons. The
  rules run 5 seconds after each claims-file import, or on demand.

### API

| Method | Path | Roles |
| --- | --- | --- |
| GET | `/api/network/rules` | readers (as party cards) |
| GET | `/api/network/leads?status=&rule=` | readers |
| GET | `/api/network/claims/:ref` | readers |
| GET | `/api/network/leads/:id/history` | readers |
| POST | `/api/network/leads/:id/status` | claims manager, investigators, head of recoveries, insurer admin |
| POST | `/api/network/run` | investigators, head of recoveries, insurer admin |
| GET | `/api/network/config` | readers |
| PUT | `/api/network/config` | head of recoveries, insurer admin (a reason is required) |

Readers are: assessor, claims manager, investigators, head of recoveries,
finance, compliance, legal and insurer admin. Executives have no access. Leads
carry masks, initials and organisation names only, never ID numbers, account
digits or claimant names. Sign-in is required, with a limit of 300 requests a
minute. Without a database the routes answer 503.

### Stored data (migration 009)

- `claim_fact`: the claim-level fields the rules need (dates, province, office,
  claimant link, parlour-as-informant). The policy number is a keyed token.
  - Each row is written once.
  - The retention date can only move later.
  - Rows are deleted after retention.
- `collision_rule_config`: settings, one row per change, with who changed them
  and why (append-only).
- `lead_flag`: one row per lead, updated when the pattern is found again. A lead
  no longer found is kept and marked `not_seen_since`. The rule, subject and
  first-raised time never change, and a lead is never deleted.
- `lead_flag_event`: status history (append-only).
- Forced row-level security by tenant on all four tables.

### Sample data

`buildCollisionSample()` (in `src/lib/engine/collisionRulesSample.ts`) gives
about 975 fictional claims, May to October 2026. For each rule it plants one
pattern and one innocent look-alike:

| Rule | Planted | Innocent look-alike (must not raise a lead or hold) |
| --- | --- | --- |
| a | Same deceased twice on one policy | Mother covered by two daughters on two policies |
| b | Doctor: 9 of 12 deaths within a year of cover | Hospital doctor with 60 deaths at the normal rate |
| c | Parlour as informant on 10 of 12 deaths | Busy parlour, 50 deaths, normal informant rate |
| d | One account, four unrelated households | One family sharing an account across three claims |
| e | One address, six unrelated households | Family home with three claims |
| f | One policyholder, seven unrelated lives | Breadwinner covering three relatives |
| g | Three claimants with no link | Daughter-in-law with another surname |
| h | Agent: 8 of 10 claims just after the waiting period | Busy agent at the normal rate |
| j | Office and doctor pair: 6 of 7 registered late | Slow rural office where every doctor is late |
| k | Lawyer: 6 of 7 claims with one parlour and doctor | Big law firm on 40 claims with every parlour and doctor |
| l | Doctor: 7 of 9 deaths were of people from other provinces | Province where every doctor certifies deaths of migrant workers |

On this book the rules raise 13 leads, every one planted, and hold six claims
(rules a and d). Eight seeds give the same result.

The older stress book (`stressBook.ts`) uses placeholder bank accounts and ID
numbers with no digits, so it cannot exercise rules a, d or f. Phase 1 joins
only on real digits. Its agent ring also dies within weeks of cover, which is
outside rule h's window; the existing early-claim rules cover that pattern.

### Tests

- `src/lib/engine/collisionRules.test.ts` (30 tests):
  - one per rule, plus a false-positive test for each rule's innocent look-alike;
  - skipped rules when columns are missing;
  - settings, wording and no raw values in the output;
  - a 20,000-claim book (about one second).
- `server/collisionRules.test.ts` (12 tests), against the stored book as a
  non-superuser role, so row-level security really applies:
  - holds and release, tenant isolation, settings, re-runs;
  - database guards, and the upload hook.
  - Also runs on PostgreSQL 16 and 17 in CI.

### What these rules cannot catch

- A genuine policy, a real death and the right beneficiary, including murder for money.
- A corrupt official or doctor whose records look correct.
- A false cause of death on a genuine certificate.
- Informal burials with no paper trail.

The rules can also wrongly point at honest providers who simply serve many
families. Every lead needs a person to check it.

### Not in Phase 2

- Fuzzy name matching and the review queue (Phase 3).
- The graph (Phase 5).
- Wiring a hold into payment release: today it is a recommendation on the claim.
- Calibrating thresholds on a real insurer's past claims, which needs that
  insurer's data, mapping and sign-off.
