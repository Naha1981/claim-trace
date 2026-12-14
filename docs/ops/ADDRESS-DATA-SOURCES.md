# Address data sources: how outside data plugs in

The address check runs six checks on a policy address and writes the **address report**: Address match, Seen on, Address type, Building on the spot, Distance from parlour, Documents, Reviewed by. Each line is **Clear**, **Check** or **High**, with one sentence.

All the data sources plug in through server settings (Render → Environment). Nothing has to be rebuilt; save the setting and redeploy. Outside addresses must be `https://`. The key always goes in the `Authorization: Bearer <key>` header, never in the web address, and never reaches the browser. ClaimTrace checks every answer field by field and drops anything unexpected. If a source fails, the report says it is a data gap, never a finding.

Code: `server/addressProviders.ts` (the adapter), `server/addressReport.ts` (the seven lines), `server/propertyCheck.ts`, `server/propertyAgent.ts` and `server/buildingSources.ts` (the property look), `server/googleAddressCheck.ts` (routes and storage). Tests: `server/addressReport.test.ts`, `server/propertyLook.test.ts`, `server/propertyAgent.test.ts`, `server/propertyCheck.test.ts`, `server/buildingIndex.test.ts`.

| Source | Works today with no setting | To plug in outside data |
|---|---|---|
| Map service (geocoder) | Free OpenStreetMap on a live server; Google when `GOOGLE_MAPS_API_KEY` is set | `CLAIMTRACE_GEOCODER=http`, `CLAIMTRACE_GEOCODER_URL`, `CLAIMTRACE_GEOCODER_KEY`, `CLAIMTRACE_GEOCODER_NAME` |
| Address type | Built-in rules: the words in the address and the map service's place types | `CLAIMTRACE_ADDRESS_TYPE_URL`, `CLAIMTRACE_ADDRESS_TYPE_KEY` |
| Funeral parlour locations | Each insurer's own parlour list in ClaimTrace | `CLAIMTRACE_PARLOUR_REGISTRY_URL`, `CLAIMTRACE_PARLOUR_REGISTRY_KEY` |
| Document addresses | Typed in by staff on the address check | `CLAIMTRACE_DOCUMENT_ADDRESS_URL`, `CLAIMTRACE_DOCUMENT_ADDRESS_KEY` |
| Buildings at the address | OpenStreetMap buildings, live and free | `CLAIMTRACE_BUILDINGS_FILE` (Google Open Buildings / Microsoft footprints), `CLAIMTRACE_BUILDINGS_URL`, `_KEY`, `_NAME` |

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

## Building on the spot: the property agent

The question is simple: **is there a building at this address, or is it open land?** A person asks it on the address check ("Send the agent to look") or in the AI room ("go and confirm 12 Mabaso Street, Soweto is a property or open space"). In the AI room nothing runs until a person taps **Approve**.

### What the agent does

1. A real browser on the server opens the open map, **openstreetmap.org**, and types the address into the map's own search. It reads the first result and how far it is from the point the address check used. Screenshot.
2. It clicks that result, so the map moves to OpenStreetMap's own answer for the address. Screenshot.
3. It goes back to the address point at close zoom and draws a red ring (25 m) and a dot on every building the building sources found. Screenshot.
4. Only when `CLAIMTRACE_AERIAL_TILES_URL` is set: the same ring over aerial photos. Screenshot.

The agent is read only. It may open only the approved sites: the open map and its map tiles, the aerial tiles when set, and `CLAIMTRACE_PROPERTY_SITES`. Every other request is blocked and listed. It names itself to each site as `ClaimTrace-property-agent/1.0`. It never signs in, edits or submits anything; the only form it sends is the map's own search. Each screenshot is saved in the insurer's own folder with its SHA-256 fingerprint. It is served only to signed-in staff of that insurer, and only while it still matches the fingerprint.

It does not drive the Google Earth or Google Maps websites. Google's terms do not allow a robot to use them or keep their pictures. Google's own **Open Buildings** data, which Google drew from satellite photos and publishes free, is used instead.

### The answer

| Answer | When |
|---|---|
| **Building found** | A building source shows a building whose outline reaches inside the ring. The sentence counts each source on its own, for example "3 buildings in OpenStreetMap and 6 buildings in Google Open Buildings v3". |
| **No building found** | A complete footprint source (Google Open Buildings, Microsoft, or your own service that says `coverage: "complete"`) ran and shows nothing inside the ring. |
| **Cannot tell** | The address is suburb-only or was not found, no source answered, or only OpenStreetMap ran. OpenStreetMap does not map every building in South Africa, so on its own it never calls a spot open land. |

The agent's answer is never final. A person looks at the screenshots and records **Building there**, **Open land** or **Cannot tell**, with a note. That sets the report line **Building on the spot**: Clear for Building there, High for Open land, Check for Cannot tell or when nobody has looked.

### Building data

- **OpenStreetMap** (on by default, free, ODbL): live through the Overpass service, `CLAIMTRACE_OVERPASS_URL` (default `https://overpass-api.de/api/interpreter`; `off` switches it off). It also gives the land use at the spot, for example grass or a park.
- **Google Open Buildings v3** (CC BY 4.0 or ODbL) and **Microsoft Global ML Building Footprints** (ODbL): free downloads covering South Africa. Pack the area you need once:

  ```
  npx tsx scripts/import-buildings.ts --out soweto.ctb --bbox 27.80,-26.30,27.98,-26.20 --min-confidence 0.7 open_buildings_*.csv.gz
  ```

  Then set `CLAIMTRACE_BUILDINGS_FILE` to the file's path on the server, or to an `https://` address that allows byte ranges (with `CLAIMTRACE_BUILDINGS_FILE_KEY` when it needs a key). Only the building centre, area and confidence are kept, not the outlines. About 13 bytes a building.
- **Your own service**: `CLAIMTRACE_BUILDINGS_URL` answering `GET ?lat=&lng=&radius_m=` with `{ "coverage": "complete" | "partial", "buildings": [{ "lat", "lng", "area_m2"?, "confidence"? }] }`, with `CLAIMTRACE_BUILDINGS_KEY` and `CLAIMTRACE_BUILDINGS_NAME`.

Settings: `CLAIMTRACE_PROPERTY_RADIUS_METRES` (25) and `CLAIMTRACE_BUILDINGS_MIN_CONFIDENCE` (0.7). A source that is not set up, does not cover the area, or fails is shown as a data gap, never a finding.

### The browser

`npm run build` downloads a headless Chromium on Render (a few hundred MB on disk, not in memory until a look runs; `scripts/install-browser.mjs`). It never fails the build: without a browser the building sources still answer, and the result says plainly that no screenshots were taken. `CLAIMTRACE_PROPERTY_AGENT=off` switches the browser off. `CLAIMTRACE_BROWSER_WS` (`wss://` only) uses a remote browser instead, and `CLAIMTRACE_BROWSER_PATH` uses one already on the machine. One look runs at a time, and each person may run 6 a minute.

### What is stored for a look

The answer and its sentence, the radius, the nearest building's distance, the count per source, the land-use words, the agent's steps (what it did, the site, the time, the screenshot file name and SHA-256), the blocked sites, who ran it, and the person's decision and note. The screenshots are kept in the insurer's own folder. The typed address and the building points are not stored.

API: `POST /api/v1/address-checks/:id/look`, `GET /api/v1/address-checks/:id/screens/:n`, `POST /api/v1/address-checks/:id/look/person` (`{ decision: building_there | open_land | cannot_tell, note }`), and `look: true` on `POST /api/v1/address-checks`.
