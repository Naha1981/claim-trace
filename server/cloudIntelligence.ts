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
    const code = /^CLOUD_MODEL_[A-Z0-9_]+$/.test((e as Error).message) ? (e as Error).message : 'CLOUD_MODEL_UNAVAILABLE';
    if (code !== 'CLOUD_MODEL_BUSY') lastOutcome = { ok: false, at: new Date().toISOString(), code };
    throw Error(code);
  } finally {
    clearTimeout(deadline); scope.signal?.removeEventListener('abort', cancelled); inFlight -= 1;
  }
}
