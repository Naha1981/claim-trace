// The one place the team room and the agent chat talk to /api/insurance-team.
// Every call carries the signed-in person's token. A failed draft is never turned into sample text:
// the person sees the real reason (signed out, provider error with its code, or timeout).
// The only "Sample reply, no model run" label comes from the server's deliberate test stub
// (CLAIMTRACE_SAMPLE_MODEL_STUB=1), which answers with model "deterministic-sample".
import { authHeader } from '../auth/clientAuth';

/** The server gives a model 25 seconds; the browser waits longer so a slow draft is never thrown away. */
export const CLIENT_TIMEOUT_MS = 30_000;

export type TeamChatBody = {
  agent_id: string; text: string; synthetic_only: boolean; case_ref?: string;
  history?: unknown[]; memory?: string[];
  handoff?: { from_agent_id: string; text: string; hops: number };
};
export type TeamChatReply = { text: string; provider?: string; model?: string; label?: string };
type Deps = { fetcher?: typeof fetch; auth?: () => Record<string, string>; timeoutMs?: number };

/** Why a draft did not arrive, in plain words, with the server's code when there is one. */
export class TeamChatError extends Error {
  constructor(message: string, readonly status: number | null, readonly code: string | null) { super(message); this.name = 'TeamChatError'; }
}

function headers(auth: () => Record<string, string>, json: boolean): Record<string, string> {
  return { ...(json ? { 'content-type': 'application/json' } : {}), ...auth() };
}

/** Plain reason for a failed response. 401 always says sign in; other errors keep the server's sentence and code. */
export function failureMessage(status: number, body: { error?: unknown; code?: unknown }): TeamChatError {
  const code = typeof body.code === 'string' && /^[A-Z][A-Z0-9_]{2,60}$/.test(body.code) ? body.code : null;
  if (status === 401) return new TeamChatError('You are signed out, so no AI draft was made. Sign in and ask again.', 401, code ?? 'SIGN_IN_REQUIRED');
  const said = typeof body.error === 'string' && body.error.trim() ? body.error.trim().slice(0, 400) : `The server answered with status ${status} and no reason.`;
  return new TeamChatError(code && !said.includes(code) ? `${said} (code ${code})` : said, status, code);
}

/** The team's agents, by name. Sends the sign-in, because with sign-in on the list itself needs it. */
export async function fetchTeamIds(deps: Deps = {}): Promise<Record<string, string>> {
  const r = await (deps.fetcher ?? fetch)('/api/insurance-team', { headers: headers(deps.auth ?? authHeader, false) });
  const j = await r.json().catch(() => ({})) as { agents?: Array<{ id: string; name: string }>; error?: unknown; code?: unknown };
  if (!r.ok) throw failureMessage(r.status, j);
  const map: Record<string, string> = {};
  for (const a of j.agents || []) map[a.name] = a.id;
  return map;
}

/** One draft from one agent. Throws TeamChatError with the real reason; never returns made-up text. */
export async function postTeamChat(body: TeamChatBody, deps: Deps = {}): Promise<TeamChatReply> {
  const ctrl = new AbortController();
  const ms = deps.timeoutMs ?? CLIENT_TIMEOUT_MS;
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    let r: Response;
    try {
      r = await (deps.fetcher ?? fetch)('/api/insurance-team/chat', { method: 'POST', headers: headers(deps.auth ?? authHeader, true), body: JSON.stringify(body), signal: ctrl.signal });
    } catch (e) {
      if (ctrl.signal.aborted) throw new TeamChatError(`The AI took longer than ${Math.round(ms / 1000)} seconds, so no draft was made. Try again.`, null, 'CLIENT_TIMEOUT');
      throw new TeamChatError('The ClaimTrace server could not be reached, so no AI draft was made. Check your connection and try again.', null, 'NETWORK');
    }
    const j = await r.json().catch(() => ({})) as Record<string, unknown>;
    if (!r.ok) throw failureMessage(r.status, j);
    if (typeof j.text !== 'string' || !j.text.trim()) throw new TeamChatError('The server answered without a draft, so nothing is shown.', r.status, 'EMPTY_REPLY');
    return { text: j.text, provider: typeof j.provider === 'string' ? j.provider : undefined, model: typeof j.model === 'string' ? j.model : undefined, label: typeof j.label === 'string' ? j.label : undefined };
  } finally {
    clearTimeout(t);
  }
}

/** The room message shown when a draft failed. Always source "error", never sample text. */
export function failedTurnText(err: unknown): string {
  const why = err instanceof TeamChatError ? err.message : err instanceof Error && err.message ? err.message : 'No AI draft arrived.';
  return `No AI draft from me this time. ${why}`;
}

/** Read server-sent events from a fetch body: calls onEvent(name, data) for each complete event. */
async function readEvents(body: ReadableStream<Uint8Array>, onEvent: (name: string, data: unknown) => void): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffered = '';
  const flush = (block: string) => {
    let name = 'message'; const data: string[] = [];
    for (const line of block.split('\n')) {
      if (line.startsWith('event:')) name = line.slice(6).trim();
      else if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
    }
    if (!data.length) return;
    let parsed: unknown; try { parsed = JSON.parse(data.join('\n')); } catch { return; }
    onEvent(name, parsed);
  };
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffered += decoder.decode(value, { stream: true }).replace(/\r/g, '');
      let end: number;
      while ((end = buffered.indexOf('\n\n')) >= 0) { flush(buffered.slice(0, end)); buffered = buffered.slice(end + 2); }
    }
    if (buffered.trim()) flush(buffered);
  } finally { reader.releaseLock?.(); }
}

export type StreamHandlers = { onStart?: (info: { stub: boolean }) => void; onDelta?: (textSoFar: string) => void };

/**
 * One draft from one agent, shown as it is written. Same sign-in, same checks and same label as postTeamChat.
 * onDelta gets the text so far. The returned reply is the server's final, whole draft; if the stream fails,
 * this throws TeamChatError with the real reason, and the partial text must not be shown as a draft.
 */
export async function streamTeamChat(body: TeamChatBody, handlers: StreamHandlers = {}, deps: Deps = {}): Promise<TeamChatReply> {
  const ctrl = new AbortController();
  const ms = deps.timeoutMs ?? CLIENT_TIMEOUT_MS;
  const t = setTimeout(() => ctrl.abort(), ms);
  const timedOut = () => new TeamChatError(`The AI took longer than ${Math.round(ms / 1000)} seconds, so no draft was made. Try again.`, null, 'CLIENT_TIMEOUT');
  try {
    let r: Response;
    try {
      r = await (deps.fetcher ?? fetch)('/api/insurance-team/chat/stream', { method: 'POST', headers: { ...headers(deps.auth ?? authHeader, true), accept: 'text/event-stream' }, body: JSON.stringify(body), signal: ctrl.signal });
    } catch {
      if (ctrl.signal.aborted) throw timedOut();
      throw new TeamChatError('The ClaimTrace server could not be reached, so no AI draft was made. Check your connection and try again.', null, 'NETWORK');
    }
    // Refusals before the model runs (sign-in, checks, busy) come back as ordinary JSON with the server's sentence.
    if (!r.ok || !(r.headers.get('content-type') ?? '').includes('text/event-stream') || !r.body) {
      const j = await r.json().catch(() => ({})) as Record<string, unknown>;
      throw failureMessage(r.ok ? 502 : r.status, r.ok ? { error: 'The server did not stream an answer, so nothing is shown.', code: 'NOT_STREAMED' } : j);
    }
    let soFar = '';
    let final: TeamChatReply | null = null;
    let failed: TeamChatError | null = null;
    try {
      await readEvents(r.body, (name, data) => {
        const d = (data ?? {}) as Record<string, unknown>;
        if (name === 'start') handlers.onStart?.({ stub: d.stub === true });
        else if (name === 'delta' && typeof d.text === 'string') { soFar += d.text; handlers.onDelta?.(soFar); }
        else if (name === 'done' && typeof d.text === 'string' && d.text.trim()) final = { text: d.text, provider: typeof d.provider === 'string' ? d.provider : undefined, model: typeof d.model === 'string' ? d.model : undefined, label: typeof d.label === 'string' ? d.label : undefined };
        else if (name === 'error') failed = failureMessage(typeof d.status === 'number' ? d.status : 503, d);
      });
    } catch {
      if (ctrl.signal.aborted) throw timedOut();
      throw new TeamChatError('The answer stopped arriving before it was finished, so no draft is shown. Try again.', null, 'STREAM_BROKEN');
    }
    if (failed) throw failed;
    if (!final) throw new TeamChatError('The answer stopped arriving before it was finished, so no draft is shown. Try again.', null, 'STREAM_INCOMPLETE');
    return final;
  } finally {
    clearTimeout(t);
  }
}
