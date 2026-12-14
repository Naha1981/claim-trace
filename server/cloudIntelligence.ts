// Operator API key: one OpenAI-compatible chat-completions connection for every AI draft.
// Works with any provider that speaks that format (OpenAI, Google Gemini's OpenAI endpoint,
// Anthropic's OpenAI endpoint, Groq, Mistral, OpenRouter and others). Plug and play:
//
//   CLAIMTRACE_MODEL_MODE=cloud_api
//   CLAIMTRACE_AI_API_URL=https://<provider>/.../chat/completions
//   CLAIMTRACE_AI_API_KEY=<key>            (never logged, never sent to the browser)
//   CLAIMTRACE_AI_MODEL=<model name>
//
// Guards that stay on: the release gate (synthetic hosts only: on an insurer-data host every call refuses),
// ID numbers, phone numbers, email addresses and bank account numbers are redacted before the prompt
// leaves (names are NOT removed), every reply is an unapproved draft (it never decides, pays or sends),
// one audit entry per request without the prompt or the key, a 25 s deadline and a 128 KB reply cap.
import { createHash, randomUUID } from 'node:crypto';
import { assertEvaluationRelease } from './releasePolicy';
import { redactPii } from '../src/lib/voice/piiRedact';
import { LOCAL_DRAFT_SYSTEM_PROMPT, currentIntelligenceScope } from './localIntelligence';

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const MODEL_NAME = /^[A-Za-z0-9_./:@-]{1,120}$/;

export type CloudConfig = { url: string; model: string; key: string; host: string };

/** Reads the operator's settings. Throws CLOUD_MODEL_CONFIG_REQUIRED (no detail, never the key) when incomplete. */
export function cloudModelConfig(env: NodeJS.ProcessEnv = process.env): CloudConfig {
  let url: URL;
  try { url = new URL(env.CLAIMTRACE_AI_API_URL ?? ''); } catch { throw Error('CLOUD_MODEL_CONFIG_REQUIRED'); }
  const key = String(env.CLAIMTRACE_AI_API_KEY ?? '').trim();
  const model = String(env.CLAIMTRACE_AI_MODEL ?? '').trim();
  if (url.protocol !== 'https:' || url.username || url.password || url.hash || !/\/chat\/completions$/.test(url.pathname)
    || key.length < 16 || /\s/.test(key) || !MODEL_NAME.test(model)) throw Error('CLOUD_MODEL_CONFIG_REQUIRED');
  return { url: url.href, model, key, host: url.host };
}

/** Safe status for screens and health: never the key. */
export function cloudModelStatus(env: NodeJS.ProcessEnv = process.env): { mode: 'cloud_api'; configured: boolean; provider_host: string | null; model: string | null } {
  try { const c = cloudModelConfig(env); return { mode: 'cloud_api', configured: true, provider_host: c.host, model: c.model }; }
  catch { return { mode: 'cloud_api', configured: false, provider_host: null, model: null }; }
}

/** Last outcome of a real draft, for the integrations health screen (no prompt, no key). */
let lastOutcome: { ok: boolean; at: string; code?: string } | null = null;
export const lastCloudOutcome = () => lastOutcome;

let inFlight = 0;
const MAX_IN_FLIGHT = 4;

/** One draft from the operator's provider. The caller must already be inside an intelligence scope (signed-in workspace). */
export async function cloudReply(prompt: string, fetcher: typeof fetch = fetch, env: NodeJS.ProcessEnv = process.env): Promise<{ text: string; provider: string; model: string; attempts: string[] }> {
  const scope = currentIntelligenceScope();
  if (!scope) throw Error('CLOUD_MODEL_SCOPE_REQUIRED');
  // The operator's key is spent only for a signed-in person in their own organisation's workspace.
  if (scope.signedIn !== true) throw Error('CLOUD_MODEL_SIGN_IN_REQUIRED');
  assertEvaluationRelease(env);
  if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 64000) throw Error('CLOUD_MODEL_INPUT_INVALID');
  const config = cloudModelConfig(env);
  scope.assertCurrent();
  if (inFlight >= MAX_IN_FLIGHT) throw Error('CLOUD_MODEL_BUSY');
  inFlight += 1;
  const requestId = randomUUID();
  const controller = new AbortController();
  const cancelled = () => controller.abort();
  scope.signal?.addEventListener('abort', cancelled, { once: true });
  const deadline = setTimeout(cancelled, 25_000); deadline.unref();
  const safePrompt = redactPii(prompt).redacted;
  try {
    await scope.appendAudit({ event: 'claimtrace.cloud_draft.requested', outcome: 'allowed', details: { request_id: requestId, provider_host: config.host, model: config.model, prompt_sha256: sha(safePrompt), redacted: safePrompt !== prompt } } as never, requestId);
    const messages = [{ role: 'system', content: LOCAL_DRAFT_SYSTEM_PROMPT }, { role: 'user', content: safePrompt }];
    const send = (extra: Record<string, unknown>) => fetcher(config.url, {
      method: 'POST', redirect: 'error', signal: controller.signal,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${config.key}` },
      body: JSON.stringify({ model: config.model, messages, ...extra }),
    });
    let response = await send({ max_tokens: 900, temperature: 0.2 });
    // Some newer models refuse max_tokens/temperature: one retry in the form they accept.
    if (response.status === 400) { await response.body?.cancel().catch(() => {}); response = await send({ max_completion_tokens: 900 }); }
    if (response.status !== 200 || !response.headers.get('content-type')?.toLowerCase().includes('application/json') || !response.body) {
      await response.body?.cancel().catch(() => {});
      throw Error(`CLOUD_MODEL_HTTP_${response.status}`);
    }
    const reader = response.body.getReader(); let bytes = 0; const chunks: Uint8Array[] = [];
    try { for (;;) { const chunk = await reader.read(); if (chunk.done) break; bytes += chunk.value.byteLength; if (bytes > 128 * 1024) throw Error('CLOUD_MODEL_OUTPUT_LIMIT'); chunks.push(chunk.value); } }
    finally { await reader.cancel().catch(() => {}); }
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as { choices?: Array<{ message?: { content?: unknown } }>; model?: unknown };
    const text = body?.choices?.[0]?.message?.content;
    if (typeof text !== 'string' || !text.trim() || text.length > 20000) throw Error('CLOUD_MODEL_INVALID_OUTPUT');
    scope.assertCurrent();
    await scope.appendAudit({ event: 'claimtrace.cloud_draft.completed', outcome: 'ok', details: { request_id: requestId, result_sha256: sha(text), decision_approved: false } } as never, requestId);
    lastOutcome = { ok: true, at: new Date().toISOString() };
    return { text: text.trim(), provider: `Your AI provider (${config.host}) · draft`, model: typeof body.model === 'string' ? body.model.slice(0, 120) : config.model, attempts: [] };
  } catch (e) {
    // Our own 25-second deadline (not the person leaving the page) is named, so the page can say "took too long".
    const timedOut = controller.signal.aborted && !scope.signal?.aborted && !/^CLOUD_MODEL_/.test((e as Error).message);
    const code = timedOut ? 'CLOUD_MODEL_TIMEOUT' : /^CLOUD_MODEL_[A-Z0-9_]+$/.test((e as Error).message) ? (e as Error).message : 'CLOUD_MODEL_UNAVAILABLE';
    if (code !== 'CLOUD_MODEL_BUSY') lastOutcome = { ok: false, at: new Date().toISOString(), code };
    throw Error(code);
  } finally {
    clearTimeout(deadline); scope.signal?.removeEventListener('abort', cancelled); inFlight -= 1;
  }
}

/** Plain words for a draft that could not be made. Built from the error code only: never the key, prompt or provider text. */
export function plainModelError(code: string): string {
  if (code === 'CLOUD_MODEL_SIGN_IN_REQUIRED') return 'Sign in to get an AI draft.';
  if (code === 'CLOUD_MODEL_CONFIG_REQUIRED' || code === 'MODEL_DISABLED_RULES_ONLY') return 'No AI connection is set up. An administrator adds it in Admin, AI connection.';
  if (/^LIVE_DATA_RELEASE_BLOCKED/.test(code)) return 'AI drafts run only on synthetic data; on a real insurer\'s data the AI connection refuses by design.';
  if (code === 'CLOUD_MODEL_HTTP_401' || code === 'CLOUD_MODEL_HTTP_403') return 'The AI provider refused the key. An administrator checks the key in Admin, AI connection, Test connection.';
  if (code === 'CLOUD_MODEL_HTTP_404') return 'The AI provider does not know this model name. An administrator checks the model name with Test connection.';
  if (code === 'CLOUD_MODEL_HTTP_429') return 'The AI provider says the free limit or quota is used up. Try again later.';
  if (code === 'CLOUD_MODEL_BUSY') return 'The AI connection is busy. Try again in a moment.';
  if (code === 'CLOUD_MODEL_TIMEOUT') return 'The AI provider took longer than 25 seconds, so no draft was made. Try again.';
  if (/^CLOUD_MODEL_HTTP_5/.test(code)) return 'The AI provider had an error. Try again in a moment.';
  return 'The AI draft did not arrive. Nothing was decided. Try again, or ask an administrator to run Test connection.';
}

export type ConnectionTest = {
  ok: boolean; provider_host: string | null; model: string | null;
  /** listed: the provider's model list has this name; not_listed: it does not; unknown: the provider has no list. */
  model_check: 'listed' | 'not_listed' | 'unknown';
  provider_status: number | null; latency_ms: number | null; message: string; tested_at: string;
};

/** Admin "Test connection": reads the provider's model list, then makes one real, tiny call. No claim data is sent. */
export async function cloudConnectionTest(fetcher: typeof fetch = fetch, env: NodeJS.ProcessEnv = process.env): Promise<ConnectionTest> {
  const at = new Date().toISOString();
  let config: CloudConfig;
  try { config = cloudModelConfig(env); }
  catch { return { ok: false, provider_host: null, model: null, model_check: 'unknown', provider_status: null, latency_ms: null, message: 'Not set up. Add CLAIMTRACE_AI_API_URL, CLAIMTRACE_AI_API_KEY and CLAIMTRACE_AI_MODEL on the server (Render, Environment), with CLAIMTRACE_MODEL_MODE=cloud_api, then redeploy.', tested_at: at }; }
  const scope = currentIntelligenceScope();
  if (!scope) throw Error('CLOUD_MODEL_SCOPE_REQUIRED');
  if (scope.signedIn !== true) throw Error('CLOUD_MODEL_SIGN_IN_REQUIRED');
  assertEvaluationRelease(env);
  const headers = { authorization: `Bearer ${config.key}` };
  const base = { provider_host: config.host, model: config.model, tested_at: at };
  // 1. Does the model name exist? OpenAI-style providers list models next to /chat/completions.
  let model_check: ConnectionTest['model_check'] = 'unknown';
  try {
    const listUrl = config.url.replace(/\/chat\/completions$/, '/models');
    const r = await fetcher(listUrl, { method: 'GET', redirect: 'error', signal: AbortSignal.timeout(10_000), headers });
    if (r.status === 401 || r.status === 403) { await r.body?.cancel().catch(() => {}); return { ...base, ok: false, model_check, provider_status: r.status, latency_ms: null, message: `The provider refused the key (status ${r.status}). Check CLAIMTRACE_AI_API_KEY.` }; }
    if (r.ok && r.headers.get('content-type')?.toLowerCase().includes('application/json')) {
      const text = await r.text();
      if (text.length < 2_000_000) {
        const j = JSON.parse(text) as { data?: Array<{ id?: unknown }>; models?: Array<{ id?: unknown; name?: unknown }> };
        const ids = [...(j.data ?? []), ...(j.models ?? [])].flatMap((m) => [m?.id, (m as { name?: unknown })?.name]).filter((x): x is string => typeof x === 'string').map((x) => x.replace(/^models\//, ''));
        if (ids.length) model_check = ids.includes(config.model.replace(/^models\//, '')) ? 'listed' : 'not_listed';
      }
    } else await r.body?.cancel().catch(() => {});
  } catch { model_check = 'unknown'; }
  // 2. One real call with a fixed, data-free prompt.
  const started = Date.now();
  try {
    const r = await fetcher(config.url, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(25_000),
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify({ model: config.model, messages: [{ role: 'user', content: 'Connection test. Reply with the single word OK.' }], max_tokens: 5 }),
    });
    const latency_ms = Date.now() - started;
    let answered = false;
    if (r.status === 200 && r.headers.get('content-type')?.toLowerCase().includes('application/json')) {
      const text = await r.text();
      try { const j = JSON.parse(text.slice(0, 200_000)) as { choices?: Array<{ message?: { content?: unknown } }> }; answered = typeof j?.choices?.[0]?.message?.content === 'string'; } catch { answered = false; }
    } else await r.body?.cancel().catch(() => {});
    await scope.appendAudit({ event: 'claimtrace.cloud_connection.tested', outcome: r.status === 200 ? 'ok' : 'refused', details: { provider_host: config.host, model: config.model, provider_status: r.status, model_check } } as never, randomUUID());
    if (r.status === 200 && answered) {
      lastOutcome = { ok: true, at };
      return { ...base, ok: true, model_check, provider_status: 200, latency_ms, message: model_check === 'not_listed' ? `Connected, and the model answered, but "${config.model}" is not in the provider's model list. Check the spelling.` : `Connected. The model "${config.model}" answered in ${latency_ms} ms.` };
    }
    lastOutcome = { ok: false, at, code: `CLOUD_MODEL_HTTP_${r.status}` };
    const why = r.status === 404 || model_check === 'not_listed' ? `The provider does not know the model "${config.model}". Pick a model name from your provider's list and update CLAIMTRACE_AI_MODEL.`
      : r.status === 401 || r.status === 403 ? 'The provider refused the key. Check CLAIMTRACE_AI_API_KEY.'
        : r.status === 429 ? 'The provider says the quota or free limit is used up.'
          : r.status === 200 ? 'The provider answered, but not in the chat-completions format. Check CLAIMTRACE_AI_API_URL ends in /chat/completions.'
            : `The provider answered with status ${r.status}.`;
    return { ...base, ok: false, model_check, provider_status: r.status, latency_ms, message: why };
  } catch {
    return { ...base, ok: false, model_check, provider_status: null, latency_ms: Date.now() - started, message: `Could not reach ${config.host} within 25 seconds. Check CLAIMTRACE_AI_API_URL.` };
  }
}
