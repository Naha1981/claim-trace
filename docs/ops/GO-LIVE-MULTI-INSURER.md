# Go live for several insurers at once (Render, synthetic test data)

## 1. Deploy
Render → service **claimtrace-test** → **Manual Deploy** → **Deploy latest commit**. Wait for "Live".

## 2. Turn on AI with your own key (Render → claimtrace-test → Environment)
| Setting | Value |
|---|---|
| `CLAIMTRACE_MODEL_MODE` | `cloud_api` |
| `CLAIMTRACE_AI_API_URL` | OpenAI: `https://api.openai.com/v1/chat/completions` · Google Gemini: `https://generativelanguage.googleapis.com/v1beta/openai/chat/completions` · Anthropic: `https://api.anthropic.com/v1/chat/completions` |
| `CLAIMTRACE_AI_API_KEY` | your key (never put it in the code or in chat) |
| `CLAIMTRACE_AI_MODEL` | the model name your provider gives you |
| `CLAIMTRACE_AI_AGENTS_MENU` | `on` |

Save, then redeploy. Check: sign in first, then open `/api/ai/status` in the same browser tab. Signed out it answers 401 (that is correct). Signed in it must show `"configured": true` and your provider. It never shows the key.

What the AI does: it writes plain-English drafts (agent chat, team chat, research summaries). ID numbers, phone numbers, email addresses and bank account numbers are removed before anything is sent. Names are not removed. It never decides, pays or sends. If the key is wrong, the rules still answer and the screen says the AI draft is not available.

**Synthetic data only.** AI drafts run only on this synthetic-data host. On a host holding a real insurer's data, the AI connection refuses by design. Do not promise AI drafts on an insurer's live claims.

## 2b. The address check and address report
The address check works on a live server with no extra setting: with no Google key it uses the free OpenStreetMap service (one lookup a second). For rooftop-level matches, add a Google key: in Google Cloud enable **Geocoding API** (and **Street View Static API** if you want Street View) on one key, restricted to those APIs. In Render → Environment add `GOOGLE_MAPS_API_KEY`. Save and redeploy.

Five checks run on each policy address, then a person decides:
1. **Address match:** how precisely the address is found: a single property, the street only, the suburb only, or not found.
2. **Seen on:** the same address on other claims in the same organisation, with the claim references. Never across organisations.
3. **Address type:** a home, a business, an institution (hospital, parlour, police station), a post box, a stand or farm, or only a street or suburb.
4. **Distance from parlour:** straight-line distance to the funeral parlour on the claim, from the insurer's own parlour list.
5. **Documents:** the address on each document (death certificate, ID, proof of residence) against the policy address.
6. **Reviewed by:** a claims user records whether the property matches the policy schedule. Their name and the time are kept.

Each line is **Clear**, **Check** or **High**, with one sentence. The report appears on the address check screen, in the case file (Geospatial tab) and in the evidence pack PDF. It never says "verified".

**Outside data plugs in by setting, with no rebuild:** another geocoder, an address-type source, a parlour registry and a document service. See `docs/ops/ADDRESS-DATA-SOURCES.md`.

**Street View is off** unless `CLAIMTRACE_STREETVIEW_ENABLED=true` is set as well as the Google key. When on, the image is never stored, cached or put in the case file (Google's terms forbid it); only the panorama ID and capture date are kept.

**Storage:** ClaimTrace keeps the normalised address, the map point, the precision, the address type, the parlour name and point, the normalised document addresses, the flags and the person's answer. It does not keep what the map service wrote back.

**Who can run it:** assessors, claims managers and investigators. An insurer admin can read results and keep the parlour list.

**Free allowance:** Google gives 10,000 geocodes and 10,000 Street View images a month; the metadata check is free. ClaimTrace stops at 9,000 of each per month (`CLAIMTRACE_GOOGLE_GEOCODE_MONTHLY_CAP`, `CLAIMTRACE_GOOGLE_STREETVIEW_MONTHLY_CAP`).

**Live test after deploy:** sign in as a claims user, open **Address check**, add one parlour to the list, then check (a) a full street address, (b) a suburb name only, and (c) the same street address again under two other claim references. Expect Clear, High on Address match, and High on Seen on, in that order.

## 3. Each insurer gets its own account
On the sign-in page, in the **Organisation account** box, each insurer clicks **Sign up** and enters an organisation name, an admin email and a password (10+ characters). That creates a separate organisation:
- their uploads, claims, leads, users and audit trail are visible only to them;
- their admin adds their own team (Settings → **Users and roles** → **Add user**) and can switch on two-step sign-in (MFA).

Tested: insurer B cannot see insurer A's claims, uploaded files, users or agent chats (local run, 13 Dec 2026).

The sample role accounts (`Sample#2026`) are for your own walkthrough. Insurers should use their own organisation account.

## 4. Their test files
Upload CSV or Excel up to 50 MB per file. Column names are matched automatically and the person confirms them. If ID numbers in a file pass the South African ID check, the app shows a warning but still saves the file.

## 5. Limits on the free Render plan (512 MB memory)
- The site sleeps after 15 minutes of no use. Open it about 10 minutes before you present.
- Keep each upload to about 5,000 claims if several people upload at the same time.
- The **stored-claims** fraud-network screen needs a database. The upload-and-scan check (six-month or look-back check) works without one. To switch on the stored-claims screen, move to a plan with at least 1 GB of memory and set `CLAIMTRACE_DEV_PGLITE_DIR=/var/data/pglite` (measured: about 630 MB with it, about 290 MB without).
- Real claims stay blocked on this host by design, until the pilot agreement, POPIA sign-off and South African hosting are in place.
