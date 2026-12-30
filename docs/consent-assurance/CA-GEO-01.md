# Consent Assurance & Geospatial Verification (CA-GEO-01)

Status: engineering preview on `feat/consent-assurance-geospatial`. Not approved for production policy issuance.

## Product intent

Give an insurer an auditable way to compare a life-assured person's outdoor consent-capture photograph and device-reported location with the residential address recorded for the policy. The location result is corroborative evidence only. It is not proof of identity, occupancy, ownership, freedom from coercion, comprehension or informed consent.

The capability extends the existing Consent Review and Evidence Vault. It does not replace OTP/independent contact checks or the insurer's approved consent record.

## Included in this first engineering slice

- Additive PostgreSQL migration `018_consent_geospatial.sql` for a declared address and its reference point, plus the latest capture assessment.
- Insurer staff can set an address reference from the declared address and an approved geocode / field-verification source. The source and stated GPS accuracy are recorded.
- The consent detail view provides a rear-camera still-photo workflow. It requests a fresh high-accuracy browser geolocation reading at the time of capture.
- The image is processed by the existing evidence-ingestion engine, its original bytes are retained in the Evidence Vault, and its SHA-256 / examination metadata are retained.
- The location comparison uses WGS84 haversine distance and includes both reference and capture accuracy.
- Outcomes are `consistent`, `discrepancy` or `inconclusive`. These are investigation states, not automated policy decisions.
- The exact declared address and raw latitude/longitude values are redacted from the regular `/api/state` response. Audit details record the status, distance, accuracy and evidence reference, not the exact coordinates.
- The synthetic preview does not enable camera, GPS or address storage.

## Current comparison rules

- A reference or capture accuracy worse than 50 metres is inconclusive.
- The match radius is `max(30 m, reference_accuracy + capture_accuracy + 15 m)`.
- The discrepancy radius is `max(250 m, reference_accuracy + capture_accuracy + 100 m)`.
- A distance between those radii is inconclusive and requires human review.

These are conservative initial engineering thresholds, not calibrated regulatory standards. A point-radius result cannot establish that a person stood on the exact cadastral parcel or at the front door. Address geocoder precision, high-density housing, apartment blocks and multi-unit properties require dedicated review. A later version should compare against authoritative building footprints / parcel polygons where legally available.

## Required before real insurer rollout

1. **Insured-facing capture:** replace the operator-assisted flow with a short-lived, single-use invitation delivered through an independently verified contact channel. The current preview uses an authenticated insurer evidence-writer session and is not an insured-person self-service journey.
2. **Identity and liveness:** bind the respondent to the life assured using an insurer-approved, accessible method. A camera frame does not identify the person holding the phone.
3. **Actual informed consent:** capture the approved insurer wording, policy/product, proposer, premium, cover amount, exclusions/waiting periods, language comprehension, affirmative choice and withdrawal/correction route. Location capture acknowledgement is separate from policy consent.
4. **Video/audio option:** add a controlled video or equivalent accessible alternative if the insurer's approved consent design requires a recorded statement. This first slice stores a still image only.
5. **Location integrity:** browser GPS is device-reported and can be spoofed. Do not describe it as tamper-proof or hardware-attested. Assess device integrity, replay resistance and visual-geolocation support separately.
6. **Visual-geolocation engine:** no Picarta/PyCarda or other visual place-recognition API is integrated in this slice. Any external engine needs a privacy, security, residency, retention and contractual assessment before insurer data is sent to it.
7. **Security and privacy:** exact address and GPS values are hidden from bootstrap/audit output but this slice does not yet add dedicated field-level encryption, a KMS-backed key lifecycle, retention enforcement, or narrowly scoped original-photo access. Complete those controls before processing live residential coordinates or photographs.
8. **Governance:** the insurer must approve purpose, lawful basis, transparency wording, data minimisation, alternative methods, retention, access roles, DPIA / POPIA impact assessment and human-review rules. Do not use a location discrepancy as an automatic decline, delay or fraud finding.
9. **Operational validation:** test on representative South African urban, rural, informal-settlement, sectional-title and multi-dwelling addresses; calibrate thresholds with ground-truthed data and report false matches / inconclusive rates.

## Safety and decision boundary

A location-consistent result means only that a device-reported point fell within the configured proximity band of the insurer's address reference at capture time. It does not prove the photo was taken by the insured person, at the exact property, or that consent was informed and voluntary. A discrepancy is a prompt for an authorised person to review the complete file. No automated issue, decline, payment or claim-routing action is connected to this feature.
