// Plug-in point for the claims-agents service (Apache-2.0, Naha1981/claims-agents).
//
// This build cannot reach that repository, so its code is not copied in. When
// the insurer or NahaLabs runs it as a service, set:
//   CLAIMTRACE_CLAIMS_AGENTS_URL=https://...   (or http://127.0.0.1:<port>/ for a service on the same machine)
//   CLAIMTRACE_CLAIMS_AGENTS_KEY=...            (optional bearer key)
// and agent chat asks that service to write the answer. Until then, and
// whenever the service fails or answers outside the contract, the built-in
// rules answer and the response says so.
//
// What is sent: the agent id, the claim reference, the user's message and the
// built-in rules' findings. Not the raw claim record. What comes back is
// checked field by field; the approval card is always re-imposed so the
// service can never switch on sending, paying or deciding.

export type BackendFinding = { summary: string; evidence_class: string };
export type BackendAnswer = { findings: BackendFinding[]; next_human_step: string; innocent_explanations: string[] };
export type BackendFetch = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal: AbortSignal }) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

export function claimsAgentsBackendUrl(env: NodeJS.ProcessEnv): string | null {
  const url = String(env.CLAIMTRACE_CLAIMS_AGENTS_URL ?? '').trim();
  if (/^https:\/\/[^\s/]+/i.test(url) || /^http:\/\/127\.0\.0\.1:\d+\//.test(url)) return url;
  return null;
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

export async function askClaimsAgentsBackend(
  env: NodeJS.ProcessEnv,
  payload: { agent_id: string; case_ref: string | null; message: string; rules_findings: BackendFinding[] },
  fetchImpl: BackendFetch = (u, i) => fetch(u, i) as unknown as ReturnType<BackendFetch>,
  timeoutMs = 8000,
): Promise<{ used: 'claims_agents_service'; answer: BackendAnswer } | { used: 'built_in_rules'; reason: string }> {
  const url = claimsAgentsBackendUrl(env);
  if (!url) return { used: 'built_in_rules', reason: 'claims-agents service not configured' };
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const key = String(env.CLAIMTRACE_CLAIMS_AGENTS_KEY ?? '').trim();
    const res = await fetchImpl(url, { method: 'POST', headers: { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) }, body: JSON.stringify({ contract: 'ct-claims-agents-1', ...payload }), signal: ctl.signal });
    if (!res.ok) return { used: 'built_in_rules', reason: `claims-agents service answered ${res.status}` };
    const answer = parseBackendAnswer(await res.json().catch(() => null));
    return answer ? { used: 'claims_agents_service', answer } : { used: 'built_in_rules', reason: 'claims-agents answer did not fit the contract' };
  } catch {
    return { used: 'built_in_rules', reason: 'claims-agents service did not answer' };
  } finally { clearTimeout(timer); }
}
