# Address data sources: how outside data plugs in

The address check runs five checks on a policy address and writes the **address report**: Address match, Seen on, Address type, Distance from parlour, Documents, Reviewed by. Each line is **Clear**, **Check** or **High**, with one sentence.

All four data sources plug in through server settings (Render → Environment). Nothing has to be rebuilt; save the setting and redeploy. Outside addresses must be `https://`. The key always goes in the `Authorization: Bearer <key>` header, never in the web address, and never reaches the browser. ClaimTrace checks every answer field by field and drops anything unexpected. If a source fails, the report says it is a data gap, never a finding.

Code: `server/addressProviders.ts` (the adapter), `server/addressReport.ts` (the six lines), `server/googleAddressCheck.ts` (routes and storage). Tests: `server/addressReport.test.ts`.

| Source | Works today with no setting | To plug in outside data |
|---|---|---|
| Map service (geocoder) | Free OpenStreetMap on a live server; Google when `GOOGLE_MAPS_API_KEY` is set | `CLAIMTRACE_GEOCODER=http`, `CLAIMTRACE_GEOCODER_URL`, `CLAIMTRACE_GEOCODER_KEY`, `CLAIMTRACE_GEOCODER_NAME` |
| Address type | Built-in rules: the words in the address and the map service's place types | `CLAIMTRACE_ADDRESS_TYPE_URL`, `CLAIMTRACE_ADDRESS_TYPE_KEY` |
| Funeral parlour locations | Each insurer's own parlour list in ClaimTrace | `CLAIMTRACE_PARLOUR_REGISTRY_URL`, `CLAIMTRACE_PARLOUR_REGISTRY_KEY` |
| Document addresses | Typed in by staff on the address check | `CLAIMTRACE_DOCUMENT_ADDRESS_URL`, `CLAIMTRACE_DOCUMENT_ADDRESS_KEY` |

Sign in and open `/api/v1/address-checks/status` to see what is plugged in. It shows the names of the sources and whether each one is connected, never their web addresses or keys.

## 1. Map service

`CLAIMTRACE_GEOCODER` picks one:

- `google`: Google Geocoding v4 with `GOOGLE_MAPS_API_KEY`. This is the default when that key is set.
- `osm`: free OpenStreetMap Nominatim, one request a second. This is the default on a live server with no Google key. Set `NOMINATIM_URL` to use a self-hosted copy.
- `http`: any outside geocoder, behind a small adapter that answers this contract:

```
GET {CLAIMTRACE_GEOCODER_URL}?address=<policy address>&country=ZA
Authorization: Bearer {CLAIMTRACE_GEOCODER_KEY}

200 {"precision": "rooftop" | "street_range" | "suburb_only" | "not_resolved",
     "lat": -26.2385, "lng": 27.908,
     "types": ["premise"],              // optional, same words as Google place types
     "formatted_address": "..."}        // optional, shown once, never stored
404 = address not found
```

The monthly ceiling `CLAIMTRACE_GOOGLE_GEOCODE_MONTHLY_CAP` (default 9,000) counts Google and outside geocoder calls. OpenStreetMap calls are free and not counted.

## 2. Address type

```
POST {CLAIMTRACE_ADDRESS_TYPE_URL}
Authorization: Bearer {CLAIMTRACE_ADDRESS_TYPE_KEY}
{"address": "<normalised address>", "lat": -26.2385, "lng": 27.908}

200 {"type": "residential" | "business" | "institution" | "postal" | "stand_or_farm" | "street_only" | "area_only" | "unknown",
     "basis": "One short reason, shown to the reviewer."}
```

If the source fails or answers with an unknown type, the built-in rules answer, and the line says so.

## 3. Funeral parlour locations

ClaimTrace first looks in the insurer's own parlour list. Staff build that list on the address check screen, and the API is `GET/POST /api/v1/address-checks/parlours` and `DELETE /api/v1/address-checks/parlours/:id`. Only if the parlour is not on the list does ClaimTrace ask the outside registry:

```
GET {CLAIMTRACE_PARLOUR_REGISTRY_URL}?name=<parlour name>
Authorization: Bearer {CLAIMTRACE_PARLOUR_REGISTRY_KEY}

200 {"name": "Registered name", "lat": -26.24, "lng": 27.905}
```

The distance thresholds are illustrative, not calibrated: `CLAIMTRACE_PARLOUR_CHECK_KM` (default 50) and `CLAIMTRACE_PARLOUR_HIGH_KM` (default 150).

## 4. Document addresses

When a check has a claim reference and no document addresses were typed in, ClaimTrace asks the document service:

```
GET {CLAIMTRACE_DOCUMENT_ADDRESS_URL}?claim_ref=<claim reference>
Authorization: Bearer {CLAIMTRACE_DOCUMENT_ADDRESS_KEY}

200 {"documents": [{"document": "Death certificate", "address": "5 Church Street, Polokwane"}]}
```

At most 10 documents are read. Staff can add or change document addresses later on the check.

## Reuse on other claims

Reuse is matched within one insurer only, never across insurers. Two checks count as the same address when their normalised addresses are identical. Two precise map points (single property or street) within `CLAIMTRACE_ADDRESS_REUSE_METRES` (default 30) also count. Suburb-only points are never matched by distance, because every address in a suburb shares the same centre point.

## What is stored

The normalised address, the map point, the precision, the address type, the parlour name and point, the normalised document addresses, the flags (for example `seen_on:high`, with no addresses or names), the Street View panorama ID and date when Street View is on, who ran the check, and the person's decision. ClaimTrace does not store what was typed or what the map service wrote back. A test holds the saved file to exactly this list.

## Street View

Street View is off unless `CLAIMTRACE_STREETVIEW_ENABLED=true` and `GOOGLE_MAPS_API_KEY` are both set. When it is on, images are streamed to the reviewer with `Cache-Control: no-store` and never stored, under the ceiling `CLAIMTRACE_GOOGLE_STREETVIEW_MONTHLY_CAP` (default 9,000).
