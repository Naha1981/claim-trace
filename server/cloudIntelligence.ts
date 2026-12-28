// Operator API key: one OpenAI-compatible chat-completions connection for every AI draft.
// Works with any provider that speaks that format (OpenAI, Google Gemini's OpenAI endpoint,
// Anthropic's OpenAI endpoint, Groq, Mistral, OpenRouter and others). Plug and play:
//
//   CLAIMTRACE_MODEL_MODE=cloud_api
//   CLAIMTRACE_AI_API_URL=https://<provider>/.../chat/completions
//   CLAIMTRACE_AI_API_KEY=<key>            (never logged, never sent to the browser)
//   CLAIMTRACE_AI_MODEL=<model name>
//
// Guards that stay on: signed-in scope plus the release gate (an insurer-data host must pass its
// security settings or every call refuses); ID numbers, phone numbers, email addresses and bank
// account numbers are redacted before the prompt leaves, structured name fields and caller-supplied
// names are redacted too (a name typed freely into chat text cannot be detected reliably - known
// limitation with mitigations in docs/LIMITATIONS.md), every reply is an unapproved draft (it never
// decides, pays or sends), one audit entry per request without the prompt or the key, a 25 s deadline
// and a 128 KB reply cap.
import { createHash, randomUUID } from 'node:crypto';
import { assertEvaluationRelease } from './releasePolicy';
import { redactPii } from '../src/lib/voice/piiRedact';
import { LOCAL_DRAFT_SYSTEM_PROMPT, currentIntelligenceScope } from './localIntelligence';

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const MODEL_NAME = /^[A-Za-z0-9_./:@-]{1,120}$/;
const CLOSED_GROK_HOST = /(?:^|\.)x\.ai$/i;
const CLOSED_GROK_MODEL = /(?:^|[/:-])grok(?:[0-9_.-]|$)/i;
export const OPEN_SOURCE_RECOMMENDED_MODELS = [
  'meta-llama/Llama-3.3-70B-Instruct',
  'Qwen/Qwen2.5-72B-Instruct',
  'mistralai/Mistral-Small-24B-Instruct-2501',
  'llama3.3',
  'qwen2.5',
  'mistral',
] as const;

export type CloudConfig = { url: string; model: string; key: string; host: string };

/** Reads the operator's settings. Throws CLOUD_MODEL_CONFIG_REQUIRED (no detail, never the key) when incomplete. */
export function cloudModelConfig(env: NodeJS.ProcessEnv = process.env): CloudConfig {
  let url: URL;
  try { url = new URL(env.CLAIMTRACE_AI_API_URL ?? ''); } catch { throw Error('CLOUD_MODEL_CONFIG_REQUIRED'); }
  const key = String(env.CLAIMTRACE_AI_API_KEY ?? '').trim();
  const model = String(env.CLAIMTRACE_AI_MODEL ?? '').trim();
  if (url.protocol !== 'https:' || url.username || url.password || url.hash || !/\/chat\/completions$/.test(url.pathname)
    || key.length < 16 || /\s/.test(key) || !MODEL_NAME.test(model)) throw Error('CLOUD_MODEL_CONFIG_REQUIRED');
  if (CLOSED_GROK_HOST.test(url.hostname) || CLOSED_GROK_MODEL.test(model)) throw Error('CLOUD_MODEL_NON_OPEN_SOURCE_BLOCKED');
  return { url: url.href, model, key, host: url.host };
}

/** Safe status for screens and health: never the key. */
export function cloudModelStatus(env: NodeJS.ProcessEnv = process.env): { mode: 'cloud_api'; configured: boolean; provider_host: string | null; model: string | null } {
  try { const c = cloudModelConfig(env); return { mode: 'cloud_api', configured: true, provider_host: c.host, model: c.model }; }
  catch { return { mode: 'cloud_api', configured: false, provider_host: null, model: null }; }
}

/** Last outcome of a real draft or connection test, for admin settings and health (no prompt, no key).
 * requested_model is CLAIMTRACE_AI_MODEL as this server read it; answered_model is the name the provider
 * reported in its reply. They differ when a provider serves a different model than the one set. */
export type CloudOutcome = { ok: boolean; at: string; code?: string; requested_model?: string; answered_model?: string | null; provider_host?: string };
let lastOutcome: CloudOutcome | null = null;
export const lastCloudOutcome = () => lastOutcome;

/** Model names compare without the provider's "models/" prefix. */
export const sameModel = (a: string | null | undefined, b: string | null | undefined) => !!a && !!b && a.replace(/^models\//, '') === b.replace(/^models\//, '');

/** The one log line per answered draft: which provider, which model was set, which model answered. Never the key or prompt. */
function logAnswered(host: string, requested: string, answered: string | null, what: string) {
  const differs = answered && !sameModel(requested, answered);
  console.log(`[ClaimTrace] AI ${what}: ${host} answered as ${answered ?? '(no model name in the reply)'}; CLAIMTRACE_AI_MODEL is ${requested}${differs ? ' (DIFFERENT model answered)' : ''}`);
}

let inFlight = 0;
const MAX_IN_FLIGHT = 4;

/** One draft from the operator's provider. The caller must already be inside an intelligence scope (signed-in workspace). */
export async function cloudReply(prompt: string, fetcher: typeof fetch = fetch, env: NodeJS.ProcessEnv = process.env, onDelta?: (text: string) => void): Promise<{ text: string; provider: string; model: string; requested_model?: string; attempts: string[] }> {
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
    // Streaming (the room shows the answer as it is written) asks the provider for server-sent events.
    const streamed = onDelta ? { stream: true } : {};
    let response = await send({ max_tokens: 900, temperature: 0.2, ...streamed });
    // Some newer models refuse max_tokens/temperature: one retry in the form they accept.
    if (response.status === 400) { await response.body?.cancel().catch(() => {}); response = await send({ max_completion_tokens: 900, ...streamed }); }
    const type = response.headers.get('content-type')?.toLowerCase() ?? '';
    const isSse = !!onDelta && type.includes('text/event-stream');
    if (response.status !== 200 || !(type.includes('application/json') || isSse) || !response.body) {
      await response.body?.cancel().catch(() => {});
      throw Error(`CLOUD_MODEL_HTTP_${response.status}`);
    }
    const reader = response.body.getReader(); let bytes = 0; const chunks: Uint8Array[] = [];
    let body: { choices?: Array<{ message?: { content?: unknown } }>; model?: unknown };
    if (isSse) {
      // OpenAI-style stream: "data: {choices:[{delta:{content}}], model}" lines, ended by "data: [DONE]".
      const decoder = new TextDecoder(); let buffered = ''; let written = ''; let model: unknown;
      const take = (line: string) => {
        const data = line.startsWith('data:') ? line.slice(5).trim() : '';
        if (!data || data === '[DONE]') return;
        let frame: { choices?: Array<{ delta?: { content?: unknown } }>; model?: unknown; error?: unknown };
        try { frame = JSON.parse(data); } catch { throw Error('CLOUD_MODEL_INVALID_OUTPUT'); }
        if (frame?.error) throw Error('CLOUD_MODEL_INVALID_OUTPUT');
        if (typeof frame?.model === 'string') model = frame.model;
        const piece = frame?.choices?.[0]?.delta?.content;
        if (typeof piece === 'string' && piece) { written += piece; scope.assertCurrent(); onDelta!(piece); }
      };
      try {
        for (;;) {
          const chunk = await reader.read(); if (chunk.done) break;
          bytes += chunk.value.byteLength; if (bytes > 128 * 1024) throw Error('CLOUD_MODEL_OUTPUT_LIMIT');
          buffered += decoder.decode(chunk.value, { stream: true });
          let nl: number;
          while ((nl = buffered.indexOf('\n')) >= 0) { const line = buffered.slice(0, nl).replace(/\r$/, ''); buffered = buffered.slice(nl + 1); take(line); }
        }
        take(buffered.trim());
      } finally { await reader.cancel().catch(() => {}); }
      body = { choices: [{ message: { content: written } }], model };
    } else {
      try { for (;;) { const chunk = await reader.read(); if (chunk.done) break; bytes += chunk.value.byteLength; if (bytes > 128 * 1024) throw Error('CLOUD_MODEL_OUTPUT_LIMIT'); chunks.push(chunk.value); } }
      finally { await reader.cancel().catch(() => {}); }
      body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as typeof body;
    }
    const text = body?.choices?.[0]?.message?.content;
    if (typeof text !== 'string' || !text.trim() || text.length > 20000) throw Error('CLOUD_MODEL_INVALID_OUTPUT');
    scope.assertCurrent();
    if (onDelta && !isSse) onDelta(text.trim()); // the provider ignored stream:true: the whole answer arrives at once
    const answered = typeof body.model === 'string' && body.model.trim() ? body.model.trim().slice(0, 120) : null;
    await scope.appendAudit({ event: 'claimtrace.cloud_draft.completed', outcome: 'ok', details: { request_id: requestId, result_sha256: sha(text), decision_approved: false, requested_model: config.model, answered_model: answered } } as never, requestId);
    lastOutcome = { ok: true, at: new Date().toISOString(), requested_model: config.model, answered_model: answered, provider_host: config.host };
    logAnswered(config.host, config.model, answered, 'draft');
    return { text: text.trim(), provider: `Your AI provider (${config.host}) · draft`, model: answered ?? config.model, requested_model: config.model, attempts: [] };
  } catch (e) {
    // Our own 25-second deadline (not the person leaving the page) is named, so the page can say "took too long".
    const timedOut = controller.signal.aborted && !scope.signal?.aborted && !/^CLOUD_MODEL_/.test((e as Error).message);
    const code = timedOut ? 'CLOUD_MODEL_TIMEOUT' : /^CLOUD_MODEL_[A-Z0-9_]+$/.test((e as Error).message) ? (e as Error).message : 'CLOUD_MODEL_UNAVAILABLE';
    if (code !== 'CLOUD_MODEL_BUSY') lastOutcome = { ok: false, at: new Date().toISOString(), code, requested_model: config.model, answered_model: null, provider_host: config.host };
    throw Error(code);
  } finally {
    clearTimeout(deadline); scope.signal?.removeEventListener('abort', cancelled); inFlight -= 1;
  }
}

/** Plain words for a draft that could not be made. Built from the error code only: never the key, prompt or provider text. */
export function plainModelError(code: string): string {
  if (code === 'CLOUD_MODEL_SIGN_IN_REQUIRED') return 'Sign in to get an AI draft.';
  if (code === 'CLOUD_MODEL_NON_OPEN_SOURCE_BLOCKED') return 'Closed xAI/Grok models are not permitted. Configure an open-source model such as Llama 3.3, Qwen 2.5 or Mistral.';
  if (code === 'CLOUD_MODEL_CONFIG_REQUIRED' || code === 'MODEL_DISABLED_RULES_ONLY') return 'No AI connection is set up. An administrator adds it in Admin, AI connection.';
  if (/^INSURER_MODE_NOT_SAFE/.test(code)) return 'AI drafts are paused: this insurer-data server is missing a required security setting (database, sign-in or sign-in secret). Your administrator sees the full list at start-up.';
  if (/^LIVE_DATA_RELEASE_BLOCKED/.test(code)) return 'AI drafts are off: this server has an unknown data mode. Ask your administrator to set CLAIMTRACE_DATA_MODE to synthetic or insurer.';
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
  /** The model name the provider reported in its reply (null when it gave none). */
  answered_model?: string | null;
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
    let answered_model: string | null = null;
    if (r.status === 200 && r.headers.get('content-type')?.toLowerCase().includes('application/json')) {
      const text = await r.text();
      try {
        const j = JSON.parse(text.slice(0, 200_000)) as { choices?: Array<{ message?: { content?: unknown } }>; model?: unknown };
        answered = typeof j?.choices?.[0]?.message?.content === 'string';
        answered_model = typeof j?.model === 'string' && j.model.trim() ? j.model.trim().slice(0, 120) : null;
      } catch { answered = false; }
    } else await r.body?.cancel().catch(() => {});
    await scope.appendAudit({ event: 'claimtrace.cloud_connection.tested', outcome: r.status === 200 ? 'ok' : 'refused', details: { provider_host: config.host, model: config.model, answered_model, provider_status: r.status, model_check } } as never, randomUUID());
    if (r.status === 200 && answered) {
      logAnswered(config.host, config.model, answered_model, 'connection test');
      const mismatch = !!answered_model && !sameModel(config.model, answered_model);
      lastOutcome = { ok: !mismatch, at, requested_model: config.model, answered_model, provider_host: config.host, ...(mismatch ? { code: 'CLOUD_MODEL_DIFFERENT_MODEL' } : {}) };
      if (mismatch) return { ...base, ok: false, answered_model, model_check, provider_status: 200, latency_ms, message: `Connected, but your provider answered as "${answered_model}", not "${config.model}" which is set in CLAIMTRACE_AI_MODEL. Drafts would come from "${answered_model}". Set CLAIMTRACE_AI_MODEL to the model you want from your provider's list, save, and redeploy. (If you set a short or "latest" name on purpose, set the full name shown here instead.)` };
      return { ...base, ok: true, answered_model, model_check, provider_status: 200, latency_ms, message: model_check === 'not_listed' ? `Connected, and the model answered, but "${config.model}" is not in the provider's model list. Check the spelling.` : `Connected. The model "${answered_model ?? config.model}" answered in ${latency_ms} ms.` };
    }
    lastOutcome = { ok: false, at, code: `CLOUD_MODEL_HTTP_${r.status}`, requested_model: config.model, answered_model: null, provider_host: config.host };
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
