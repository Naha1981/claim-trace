# Turning on AI drafts (your own key)

ClaimTrace writes **AI drafts for human review** in three places: the Assistant, "Ask the team" and the team rooms. A person always decides. The same steps are shown in the app under **Admin → AI connection**.

## Rules that always apply

- AI drafts run only on synthetic data; on a real insurer's data the AI connection refuses by design.
- Drafts need a signed-in person. The organisation comes from that person's sign-in, never from the browser.
- ID numbers, phone numbers, email addresses and bank account numbers are removed before anything is sent. Names are not removed.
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
