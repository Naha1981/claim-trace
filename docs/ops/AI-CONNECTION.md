# Turning on AI drafts (your own key)

ClaimTrace writes **AI drafts for human review** in three places: the Assistant, "Ask the team" and the team rooms. A person always decides. The same steps are shown in the app under **Admin → AI connection**.

## Rules that always apply

- On synthetic data, drafts run whenever the connection is set up. On a real insurer's data they run only when the server's security settings are in place (PostgreSQL with verified TLS, sign-in on, stable auth secret, production build, persistent data folder) **and** that workspace's own administrator has switched model answers on in the Assistant. Model answers are off per workspace by default; off is a plain refusal, never a silent fallback to another engine.
- Drafts need a signed-in person (a token, not a shared access code). The organisation comes from that person's sign-in, never from the browser.
- Before anything reaches a model, person-bearing fields are withheld structurally (names, contact details, addresses, ID/passport numbers, bank details) and the collected names plus ID/phone/email/bank patterns are masked in free text. The known limitation stands: a name typed freely into chat text cannot be detected reliably (see docs/LIMITATIONS.md).
- The key stays on the server. It never appears on a screen, in a response or in a log. `/api/ai/status` needs sign-in, so open it from a signed-in tab.
- A reply that came from the model says "AI draft for human review". A reply that did not says "Rules reply, no model run" or "Sample reply, no model run". If the AI call fails, the screen says so plainly. It never swaps in a made-up answer.

## Steps (Render)

1. Open the ClaimTrace service on Render, then **Environment**.
2. Add these four settings:

   | Setting | Value |
   |---|---|
   | `CLAIMTRACE_MODEL_MODE` | `cloud_api` |
   | `CLAIMTRACE_AI_API_URL` | Your provider's address. It must start with `https://` and end in `/chat/completions`. For Google Gemini: `https://generativelanguage.googleapis.com/v1beta/openai/chat/completions` |
   | `CLAIMTRACE_AI_API_KEY` | Your key (at least 16 characters) |
   | `CLAIMTRACE_AI_MODEL` | The model name exactly as your provider lists it, for example `gemini-2.5-flash` |

3. Save, then **Manual Deploy → Deploy latest commit** (about 2.5 minutes).
4. Sign in as the insurer administrator, open **Admin → AI connection** and press **Test connection**.

## What Test connection does

It makes one real call to your provider and shows:

- **Connected** or **Not working**, with one plain sentence, for example "The provider refused the key", "The provider does not know the model …" or "The provider says the quota or free limit is used up".
- **Provider status:** the status code from your provider (200 means it worked).
- **Model name:** found in the provider's list, NOT in the provider's list, or the provider has no list to check.
- How long it took, and when it ran.

Only an insurer administrator can press it, and it is limited to 6 presses a minute. Each test is written to the audit log without the key.

## Your own Assistant copy (optional)

If your organisation runs its own Assistant copy (OpenMausBot), set `CLAIMTRACE_ASSISTANT_URL_<TENANT>` and `CLAIMTRACE_ASSISTANT_SECRET_<TENANT>`. The Assistant then uses that copy. Without it, the Assistant uses the AI connection above.

## Which model, per insurer (today and later)

Today the connection above is **per deployment**: the operator's key and chosen model live in server environment variables, and every workspace on that deployment shares the connection. A workspace administrator only chooses whether model answers are on or off for their organisation (AI workspace header, or Admin → Assistant log), and the screen shows the configured model name so they know what they are switching on. The key never appears on a screen, in a response, or in a log.

Free-tier note: Google Gemini's OpenAI-compatible endpoint (table above) works within the free daily limits when the provider allows it; draft volume is capped by the Assistant's rate limit and the provider's quota, and quota exhaustion surfaces as a plain refusal, never a made-up answer.

When insurers come on board, each insurer gets its own deployment/data plane, so each insurer's own environment already carries its own key and model choice. On top of that, the per-workspace Assistant settings (today just model on/off in the workspace ledger) are where a future per-insurer model preference belongs — for example a preferred model selected from the operator's configured allowlist. Preferences must never store API keys in workspace data; keys stay in the deployment's server environment (or a future encrypted secret store), and every answer keeps recording the actual model and provider in the audit trail.
