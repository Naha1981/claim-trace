// ClaimTrace's side of the claims-agents bridge (Naha1981/claims-agents playbooks).
//
// Two settings switch it on, and nothing else:
//   CLAIMTRACE_CLAIMS_AGENTS_URL  where the bridge answers, e.g.
//                                 http://127.0.0.1:10000/api/claims-agents-bridge/answer (the bridge inside this server)
//                                 or https://... for a bridge run elsewhere
//   CLAIMTRACE_CLAIMS_AGENTS_KEY  shared signing key, at least 32 characters. It signs a short-lived
//                                 assertion (tenant, user, role, expiry, audience); the key itself is never sent.
// With either one missing, the bridge is off and the built-in rules answer, as before.
//
// What is sent: the agent id, the claim reference, the user's message (ID, phone, email and bank
// numbers removed) and the built-in rules' findings. Not the claim record: the bridge reads that
// itself from the signed-in organisation's own store. What comes back is checked field by field and
// must name the playbook that wrote it; the approval card is always re-imposed by ClaimTrace, so the
// bridge can never switch on sending, paying, filing or deciding. When the bridge refuses or fails,
// the built-in rules answer and the response says so in plain words.

import { ASSERTION_HEADER, assertionKey, mintAssertion } from './claimsAgentsAssertion';

export type BackendFinding = { summary: string; evidence_class: string };
export type BackendAnswer = { findings: BackendFinding[]; next_human_step: string; innocent_explanations: string[] };
export type BackendPlaybook = { key: string; name: string; package: string; release: string };
export type BackendSubject = { tenant_id: string; user_id: string; role: string };
export type BackendFetch = (url: string, init: { method: string; headers: Record<string, string>; body?: string; signal: AbortSignal }) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;
export type BackendResult =
  | { used: 'claims_agents_service'; answer: BackendAnswer; playbook: BackendPlaybook; model: string | null; ms: number }
  | { used: 'built_in_rules'; reason: string; code: string; status: number | null; ms: number };

/** The bridge gives itself 25 seconds; ClaimTrace waits one second more so the bridge's own answer arrives. */
export const BRIDGE_DEADLINE_MS = 25_000;
export const CLIENT_WAIT_MS = BRIDGE_DEADLINE_MS + 1_000;
export const CONTRACT = 'ct-claims-agents-1';

export function claimsAgentsBackendUrl(env: NodeJS.ProcessEnv): string | null {
  const url = String(env.CLAIMTRACE_CLAIMS_AGENTS_URL ?? '').trim();
  if (/^https:\/\/[^\s/]+/i.test(url) || /^http:\/\/127\.0\.0\.1:\d+\//.test(url)) return url;
  return null;
}

export function claimsAgentsBackendConfig(env: NodeJS.ProcessEnv): { configured: boolean; url: string | null; host: string | null; reason: string | null } {
  const url = claimsAgentsBackendUrl(env);
  const host = url ? new URL(url).host : null;
  if (!url) return { configured: false, url: null, host: null, reason: String(env.CLAIMTRACE_CLAIMS_AGENTS_URL ?? '').trim() ? 'CLAIMTRACE_CLAIMS_AGENTS_URL must start with https:// or http://127.0.0.1:<port>/' : 'CLAIMTRACE_CLAIMS_AGENTS_URL is not set' };
  if (!assertionKey(env)) return { configured: false, url, host, reason: 'CLAIMTRACE_CLAIMS_AGENTS_KEY is not set (at least 32 characters, no spaces)' };
  return { configured: true, url, host, reason: null };
}

/** Strict check of the service's answer. Returns null when it does not fit. */
export function parseBackendAnswer(body: unknown): BackendAnswer | null {
  if (!body || typeof body !== 'object') return null;
  const b = body as Record<string, unknown>;
  const text = (v: unknown, max: number) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
  if (!Array.isArray(b.findings) || b.findings.length > 20) return null;
  if (!b.findings.every((f) => f && typeof f === 'object' && text((f as BackendFinding).summary, 600) && text((f as BackendFinding).evidence_class, 40))) return null;
  if (!text(b.next_human_step, 300) || !/^(A person|Two people)/.test(String(b.next_human_step))) return null;
  const innocent = Array.isArray(b.innocent_explanations) ? b.innocent_explanations.filter((x) => text(x, 400)).slice(0, 5) as string[] : [];
  return { findings: (b.findings as BackendFinding[]).map((f) => ({ summary: f.summary, evidence_class: f.evidence_class })), next_human_step: String(b.next_human_step), innocent_explanations: innocent };
}

/** The playbook the answer names. An answer that does not name one is outside the contract. */
export function parseBackendPlaybook(body: unknown): BackendPlaybook | null {
  const p = (body as { playbook?: Record<string, unknown> } | null)?.playbook;
  const ok = (v: unknown, max: number) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
  if (!p || !ok(p.key, 80) || !ok(p.name, 120) || !ok(p.package, 80)) return null;
  return { key: String(p.key), name: String(p.name), package: String(p.package), release: ok(p.release, 40) ? String(p.release) : '' };
}

// Last bridge outcome per organisation, for the status card. Never holds a key, token, prompt or answer.
export type BridgeOutcome = { outcome: 'ok' | 'failed'; code: string; http_status: number | null; at: string; playbook: string | null };
const lastOutcomes = new Map<string, BridgeOutcome>();
export const lastBridgeOutcome = (tenantId: string): BridgeOutcome | null => lastOutcomes.get(tenantId) ?? null;
export const resetBridgeOutcomes = () => lastOutcomes.clear();
function remember(tenantId: string, o: BridgeOutcome) { lastOutcomes.set(tenantId, o); if (lastOutcomes.size > 5000) lastOutcomes.delete(lastOutcomes.keys().next().value as string); }

/** Plain words for why the bridge did not answer. */
export function plainBridgeReason(status: number | null, code: string, caseRef: string | null): string {
  if (code === 'NOT_CONFIGURED') return 'the claims-agents bridge is switched off (its two settings are not both set)';
  if (code === 'NO_PLAYBOOK_FOR_AGENT') return 'no claims-agents playbook covers this agent';
  if (code === 'CASE_NOT_VISIBLE') return `the claims-agents bridge can't see claim ${caseRef ?? ''} in your organisation`.replace('claim  in', 'that claim in');
  if (code === 'ASSERTION_EXPIRED') return 'the claims-agents bridge refused the request because the signed sign-in had expired';
  if (status === 401) return `the claims-agents bridge refused the sign-in (code ${code})`;
  if (code === 'MODEL_DISABLED_RULES_ONLY') return 'no AI model is switched on, so the claims-agents playbook could not write an answer';
  if (code === 'BRIDGE_DEADLINE' || code === 'TIMEOUT') return 'the claims-agents bridge did not answer within 25 seconds';
  if (code === 'CONTRACT_MISMATCH') return 'the claims-agents answer did not fit the contract';
  if (code === 'UNREACHABLE') return 'the claims-agents bridge could not be reached';
  return `the claims-agents bridge answered ${status ?? 'nothing'} (code ${code})`;
}

const CODE = /^[A-Z][A-Z0-9_]{2,60}$/;

export async function askClaimsAgentsBackend(
  env: NodeJS.ProcessEnv,
  subject: BackendSubject,
  payload: { agent_id: string; case_ref: string | null; message: string; rules_findings: BackendFinding[]; playbook?: string | null },
  fetchImpl: BackendFetch = (u, i) => fetch(u, i) as unknown as ReturnType<BackendFetch>,
  timeoutMs = CLIENT_WAIT_MS,
): Promise<BackendResult> {
  const started = Date.now();
  const cfg = claimsAgentsBackendConfig(env);
  if (!cfg.configured || !cfg.url) return { used: 'built_in_rules', reason: plainBridgeReason(null, 'NOT_CONFIGURED', payload.case_ref), code: 'NOT_CONFIGURED', status: null, ms: 0 };
  const failed = (status: number | null, code: string): BackendResult => {
    remember(subject.tenant_id, { outcome: 'failed', code, http_status: status, at: new Date().toISOString(), playbook: null });
    return { used: 'built_in_rules', reason: plainBridgeReason(status, code, payload.case_ref), code, status, ms: Date.now() - started };
  };
  let assertion: string;
  try { assertion = mintAssertion(assertionKey(env)!, subject); } catch { return failed(null, 'ASSERTION_SUBJECT_INVALID'); }
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const { playbook, ...rest } = payload;
    const res = await fetchImpl(cfg.url, { method: 'POST', headers: { 'content-type': 'application/json', [ASSERTION_HEADER]: assertion }, body: JSON.stringify({ contract: CONTRACT, ...rest, ...(playbook ? { playbook } : {}) }), signal: ctl.signal });
    const body = await res.json().catch(() => null) as Record<string, unknown> | null;
    if (!res.ok) return failed(res.status, typeof body?.code === 'string' && CODE.test(body.code) ? body.code : `HTTP_${res.status}`);
    const answer = parseBackendAnswer(body);
    const named = parseBackendPlaybook(body);
    if (!answer || !named) return failed(res.status, 'CONTRACT_MISMATCH');
    const model = typeof body?.model === 'string' && body.model.length <= 120 ? body.model : null;
    remember(subject.tenant_id, { outcome: 'ok', code: 'OK', http_status: res.status, at: new Date().toISOString(), playbook: named.key });
    return { used: 'claims_agents_service', answer, playbook: named, model, ms: Date.now() - started };
  } catch {
    return failed(null, ctl.signal.aborted ? 'TIMEOUT' : 'UNREACHABLE');
  } finally { clearTimeout(timer); }
}

/** Reads the bridge's own status (playbook count, package) with a signed assertion. Null when it cannot be read. */
export async function readBridgeStatus(env: NodeJS.ProcessEnv, subject: BackendSubject, fetchImpl: BackendFetch = (u, i) => fetch(u, i) as unknown as ReturnType<BackendFetch>): Promise<{ playbook_count: number; package: string; release: string } | { error: string }> {
  const cfg = claimsAgentsBackendConfig(env);
  if (!cfg.configured || !cfg.url) return { error: 'NOT_CONFIGURED' };
  if (!/\/answer\/?$/.test(cfg.url)) return { error: 'STATUS_URL_UNKNOWN' };
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 4000);
  try {
    const res = await fetchImpl(cfg.url.replace(/\/answer\/?$/, '/status'), { method: 'GET', headers: { [ASSERTION_HEADER]: mintAssertion(assertionKey(env)!, subject) }, signal: ctl.signal });
    const body = await res.json().catch(() => null) as Record<string, unknown> | null;
    if (!res.ok) return { error: typeof body?.code === 'string' && CODE.test(body.code) ? body.code : `HTTP_${res.status}` };
    if (!Number.isInteger(body?.playbook_count)) return { error: 'STATUS_UNREADABLE' };
    return { playbook_count: Number(body!.playbook_count), package: String(body!.package ?? ''), release: String(body!.release ?? '') };
  } catch { return { error: ctl.signal.aborted ? 'TIMEOUT' : 'UNREACHABLE' }; }
  finally { clearTimeout(timer); }
}
