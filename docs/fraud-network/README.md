# Fraud Network Investigation

Finds where claimants, parlours, doctors and agents meet across funeral and
life claims. It produces **leads** for a person to check. It never decides a
claim, and an unfinished check never holds up an honest family.

Status by phase: see [STEP0-AUDIT.md](STEP0-AUDIT.md) for the plan.

| Phase | What | State |
| --- | --- | --- |
| 1 | Party cards | Built (this section) |
| 2 | Collision rules a–h and j, rated against peers | Not started |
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
