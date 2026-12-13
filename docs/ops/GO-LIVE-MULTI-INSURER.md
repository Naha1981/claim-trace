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

## 2b. Turn on the Google address check
In Google Cloud, enable **Geocoding API** and **Street View Static API** on one key and restrict the key to those two APIs. In Render → claimtrace-test → Environment add `GOOGLE_MAPS_API_KEY` = that key. Save and redeploy.

What it does (server-side calls only, no browser automation, no Google Earth, no Aerial View):
1. Geocodes the policy address and reads how precise the match is: **rooftop**, **street range**, or **suburb only**.
2. Asks Street View if imagery exists within 50 m of that point, and from when.
3. Only if imagery exists, shows the Street View image in the case.
4. A claims user records whether the property matches the policy schedule. The app keeps their name and the time.

The screen never says "verified". It states the three facts above.

**Storage:** the Street View image is never stored, cached or put in the case file (Google's terms forbid it). ClaimTrace keeps only the panorama ID, the capture date, the precision, the map point and the person's answer. The panorama ID re-opens the same view.

**Who can run it:** assessors, claims managers and investigators. A new insurer's admin account can read results; the admin adds a claims user under Settings → Users and roles.

**Free allowance:** Google gives 10,000 geocodes and 10,000 Street View images a month; the metadata check is free. ClaimTrace stops at 9,000 of each per month (`CLAIMTRACE_GOOGLE_GEOCODE_MONTHLY_CAP`, `CLAIMTRACE_GOOGLE_STREETVIEW_MONTHLY_CAP`).

**Live test to run once the key is set:** sign in as a claims user, open **Address check**, check one South African address on a main street (imagery expected) and one rural farm address (no imagery expected). Both states must appear as described above.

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
