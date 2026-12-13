# Outside data sources: how to plug in a real provider

SYNTHETIC DATA, no real people. Every source in this build gives made-up answers or is off.

## What this is

ClaimTrace has one switchboard for every outside check. It is the **Data sources** screen (`/data-sources`), backed by `server/providerHub.ts`, and every check follows one contract, kept in `src/lib/providers/catalogue.ts`. Each source can be off, synthetic or live. You change that in the server settings, so no code changes are needed.

| Source | Answers | Default |
|---|---|---|
| Home Affairs | Is the ID real? Alive or dead? Recorded date of death | off (register) |
| Doctor registration | Is the doctor registered and active? | off (register) |
| Company registration | Is the company active, since when, and is the claimant a director? | off (register) |
| Bank account verification | Does the account exist and is it open? Is it held under the claimant's ID? Is it older than 3 months? | synthetic |
| Phone line, SIM owner, SIM swap, RICA | Prepaid or contract, RICA owner match, hours since SIM swap, recently ported | synthetic |
| Court records | Records under a name or ID | off (register) |
| Public-record person search | Public profiles | off (register) |
| Photo and video check | How likely the media is machine-made | synthetic |
| Address to map point | Map point, how precise it is, distance to a second address | synthetic |
| Send a message (SMS, WhatsApp, email) | Sends one approved message; synthetic writes an outbox and sends nothing; tipping-off wording is refused | synthetic |

The provider for every live source is **provider to be selected**. This repo names none.

## Rules that cannot be switched off

1. **A person runs every check.** They must tick approval and give a purpose and a claim reference. Only investigator, legal and assessor desks can run checks. An agent can only *propose* a check (`POST /api/providers/:kind/propose`); the proposal runs nothing and does not repeat the ID number.
2. **Live is held** while `CLAIMTRACE_DATA_MODE=synthetic` or while the release gate (`server/releasePolicy.ts`) refuses live data. In this build the gate always refuses. The connector is built and tested, and it opens by configuration once the pilot agreement, POPIA sign-off and release acceptance are in place.
3. **Screens cannot turn live on.** The head of forensics or the information officer can switch a source off or to synthetic on screen, with a note. Live is set only in the server settings, together with its address and key.
4. **The check log keeps no personal data.** It records who ran the check, when, the source, the mode, the claim reference, the purpose and the outcome, plus a keyed hash of the request. It never keeps the ID number, account number, phone number or name. Each entry is chained to the one before it, so an edited entry shows as "chain BROKEN".
5. **A live answer that does not fit the contract is rejected**, not repaired. The screen then shows no result rather than a guess.
6. **No register website is opened by software.** A register check means a licensed data API that a person approves, or the person searches the site themselves (see the Assistant register checks).

## Plugging in a real provider

1. Sign the contract and the operator agreement with the provider, and record its price on the Verification costs rate card.
2. The provider, or a small mapping service the insurer runs, accepts:

   ```
   POST <URL>
   Authorization: Bearer <KEY>
   X-ClaimTrace-Contract: ct-provider-1
   { "contract": "ct-provider-1", "kind": "<source>", "request": { ... }, "purpose": "...", "reference": "CLM-..." }
   ```

   It answers `{ "answer": { ... } }` with exactly the fields listed for that source in `GET /api/providers/contract`.
3. Set in the server settings, never in git:

   ```
   CLAIMTRACE_PROVIDER_<SOURCE>=live
   CLAIMTRACE_PROVIDER_<SOURCE>_URL=https://...
   CLAIMTRACE_PROVIDER_<SOURCE>_KEY=...
   CLAIMTRACE_PROVIDER_<SOURCE>_NAME=<name shown on screen>
   ```

   `<SOURCE>` is one of HOME_AFFAIRS, DOCTOR_REGISTER, COMPANY_REGISTER, BANK_VERIFICATION, TELECOM, COURT_RECORDS, PERSON_SEARCH, MEDIA_CHECK, GEOCODE, MESSAGING.
4. Run `server/providerHub.test.ts`, then check the Data sources screen: the source should show "Live, held" until the release gate opens.

## Synthetic test cases

The last digit of the main value picks the answer, so a demo can show each case on purpose. For company numbers, the serial before the `/07` type code counts.

| Source | 1 | 2 | 3 | anything else |
|---|---|---|---|---|
| Home Affairs (ID number) | alive | not found | date of death differs by 21 days | deceased, dates match |
| Doctor (practice number) | not found | suspended | erased | active |
| Company (serial) | deregistered | registered under 90 days ago | claimant is a director (if an ID is given) | active, older |
| Bank (account number) | not under the claimant's ID | closed | opened under 3 months ago | all fine |
| Telecom (phone) | SIM swapped 12 hours ago | SIM registered to someone else | not RICA-registered | fine (4 = ported in the last 30 days) |
| Court (ID number) | one civil record | none | none | none |
| Message (phone number) | last digit 0 = not accepted; otherwise queued | | | |
| Photo check (last hex digit of the SHA-256) | e or f = likely machine-made; c or d = unclear; otherwise likely real | | | |

Every answer comes with "could be innocent" wording, and every indicator is a lead for a person to check, never a decision. The thresholds are illustrative, not calibrated.
