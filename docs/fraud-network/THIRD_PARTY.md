# Third-party components: Fraud Network Investigation

Each component is pinned to an exact version at least 14 days old when added,
with its licence checked. AGPL and GPL code is never embedded: it runs as a
separate service or is skipped. The full shortlist and advice is in
[STEP0-AUDIT.md](STEP0-AUDIT.md).

| Component | Version | Licence | Source | Used for | How | Phase |
| --- | --- | --- | --- | --- | --- | --- |
| libphonenumber-js | 1.13.16 (published 2026-11-10) | MIT | https://www.npmjs.com/package/libphonenumber-js | Phone numbers to E.164 for party matching | npm dependency, server only (`libphonenumber-js/min`) | 1 |

Phase 2 (collision rules) adds no third-party component. The peer-rate
statistics (Wilson interval) are written in the app.

## Changes from the Step 0 pins

- **libphonenumber-js:** Step 0 named 1.13.17 (published 2026-11-19). 1.13.16
  (published 2026-11-10) was installed instead. Correction: an earlier note
  here said 1.13.17 was under 14 days old. That was wrong: it was 23 days old
  when Phase 1 was built and met the rule. Both versions meet it; 1.13.16 stays
  until there is a reason to move.

## Considered, not added

- **libpostal:** needs an always-on service (about 2 GB of memory). The owner
  chose not to run a second paid service, so there is an adapter slot only (`libpostalAddress`, off).
- **fuzzball 2.2.6 (MIT):** not needed yet. Phase 1 never joins people by name,
  so fuzzy matching moves to Phase 3 (Splink, batch, MIT), which proposes
  matches for a person to confirm.
