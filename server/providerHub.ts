// Provider hub: one switchboard for every outside data source.
//
// Mode per source comes from configuration, never from code:
//   CLAIMTRACE_PROVIDER_<KIND>=off|synthetic|live
//   CLAIMTRACE_PROVIDER_<KIND>_URL=https://...      (live only)
//   CLAIMTRACE_PROVIDER_<KIND>_KEY=...               (live only; a secret, never logged)
//   CLAIMTRACE_PROVIDER_<KIND>_NAME=...              (shown on screen; default "provider to be selected")
// Register lookups (Home Affairs, doctor and company registers, court records,
// person search) default to off; the others default to synthetic.
//
// Rules that cannot be switched off:
// - A person runs every check, with a purpose and a claim reference. An agent
//   can only propose a check (agentProposal); it never runs one.
// - Live is refused while this build's release gate refuses live data
//   (assertEvaluationRelease). The connector is built and tested; it opens when
//   the gate does, by configuration.
// - The audit log keeps who, when, which source, which mode and a keyed hash of
//   the request. Never the ID number, account number, phone or name.
// - A live answer that does not fit the contract is rejected, never repaired.
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import fs from 'node:fs';
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { assertEvaluationRelease } from './releasePolicy';
import {
  CONTRACT_VERSION, PROVIDER_KINDS, PROVIDER_SPECS, PROVIDER_TO_BE_SELECTED, SYNTHETIC_PROVIDER_LABEL,
  contractProblems, indicatorsFor, isProviderKind, syntheticAnswer, type Indicator, type ProviderKind,
} from '../src/lib/providers/catalogue';
import { lintOutboundMessage } from '../src/lib/engine/lint';
import { syntheticData } from './dataMode';
import { authUserOf, SAMPLE_ROLE_TENANT } from './auth';
import { canViewIntegrationStatus } from '../src/lib/auth/settingsAccess';
import { personKey } from './userRateLimit';
import { insurerData } from './dataMode';

export type ProviderMode = 'off' | 'synthetic' | 'live';
export type Effective = 'off' | 'synthetic' | 'live' | 'blocked';
export type ProviderState = {
  kind: ProviderKind;
  label: string;
  mode: ProviderMode;
  effective: Effective;
  provider_name: string;
  reason: string;
  register: boolean;
  approval_required: true;
  cost_cents: number | null;
  configured: { url: boolean; key: boolean; name: boolean };
  set_by: 'default' | 'configuration' | 'screen';
};

const envKey = (kind: ProviderKind, suffix = '') => `CLAIMTRACE_PROVIDER_${kind.toUpperCase()}${suffix}`;
const MODES: readonly ProviderMode[] = ['off', 'synthetic', 'live'];

/** Whether live data may flow at all in this build. Injected in tests; in the app it is the release gate. */
export type LiveGate = () => { open: boolean; reason: string };
export const releaseGate = (env: NodeJS.ProcessEnv = process.env): LiveGate => () => {
  if ((env.CLAIMTRACE_DATA_MODE || 'synthetic') === 'synthetic') return { open: false, reason: 'This copy runs on synthetic data only, so no live provider is called.' };
  try { assertEvaluationRelease(env); return { open: true, reason: 'Release gate open.' }; } catch (e) { return { open: false, reason: e instanceof Error ? e.message : 'Release gate closed.' }; }
};

export function providerState(kind: ProviderKind, env: NodeJS.ProcessEnv, gate: LiveGate, override?: ProviderMode): ProviderState {
  const spec = PROVIDER_SPECS[kind];
  const raw = String(env[envKey(kind)] ?? '').trim().toLowerCase();
  const fromEnv = (MODES as readonly string[]).includes(raw) ? (raw as ProviderMode) : null;
  const mode: ProviderMode = override ?? fromEnv ?? (spec.register ? 'off' : 'synthetic');
  const url = String(env[envKey(kind, '_URL')] ?? '').trim();
  const key = String(env[envKey(kind, '_KEY')] ?? '').trim();
  const name = String(env[envKey(kind, '_NAME')] ?? '').trim().slice(0, 80);
  const loopbackForTests = env.CLAIMTRACE_PROVIDER_ALLOW_LOOPBACK_FOR_TESTS === '1' && /^http:\/\/127\.0\.0\.1:\d+\//.test(url);
  const configured = { url: /^https:\/\/[^\s/]+/i.test(url) || loopbackForTests, key: key.length >= 16, name: Boolean(name) };
  const base = { kind, label: spec.label, mode, register: spec.register, approval_required: true as const, cost_cents: spec.cost_cents, configured, set_by: (override ? 'screen' : fromEnv ? 'configuration' : 'default') as ProviderState['set_by'] };
  if (mode === 'off') return { ...base, effective: 'off', provider_name: '', reason: spec.register ? 'Off by default: a register lookup is switched on only by an administrator.' : 'Switched off.' };
  if (mode === 'synthetic' && !syntheticData(env)) return { ...base, mode: 'off', effective: 'off', provider_name: '', reason: 'Not connected — manual verification required' };
  if (mode === 'synthetic') return insurerData(env)
    ? { ...base, effective: 'blocked', provider_name: PROVIDER_TO_BE_SELECTED, reason: 'Synthetic provider answers are disabled in a real insurer workspace. Configure an authorised live provider; otherwise complete a manual check outside this adapter.' }
    : { ...base, effective: 'synthetic', provider_name: `Synthetic (${SYNTHETIC_PROVIDER_LABEL})`, reason: 'Made-up answers that fit the contract. No outside call is made.' };
  const g = gate();
  const missing = [!configured.url && 'an https address', !configured.key && 'an access key (16+ characters)'].filter(Boolean);
  if (missing.length) return { ...base, effective: 'blocked', provider_name: name || PROVIDER_TO_BE_SELECTED, reason: `Live needs ${missing.join(' and ')} in the server settings.` };
  if (!g.open) return { ...base, effective: 'blocked', provider_name: name || PROVIDER_TO_BE_SELECTED, reason: `Live is ready but held: ${g.reason}` };
  return { ...base, effective: 'live', provider_name: name || PROVIDER_TO_BE_SELECTED, reason: 'Calls the licensed provider over HTTPS.' };
}

// ---------------- live connector ----------------

export type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal: AbortSignal }) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

export class ProviderError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}

/**
 * Calls a live provider. The provider (or a thin mapping service the insurer runs)
 * accepts {contract, kind, request, purpose, reference} and returns {answer}.
 * The answer must fit the contract exactly; anything else is rejected.
 */
export async function callLiveProvider(kind: ProviderKind, env: NodeJS.ProcessEnv, payload: { request: Record<string, unknown>; purpose: string; reference: string }, fetchImpl: FetchLike, timeoutMs = 10_000): Promise<Record<string, unknown>> {
  const url = String(env[envKey(kind, '_URL')] ?? '').trim();
  const key = String(env[envKey(kind, '_KEY')] ?? '').trim();
  if (!/^https:\/\//i.test(url) && !(env.CLAIMTRACE_PROVIDER_ALLOW_LOOPBACK_FOR_TESTS === '1' && /^http:\/\/127\.0\.0\.1:\d+\//.test(url))) throw new ProviderError(503, 'PROVIDER_NOT_CONFIGURED', 'The live provider address is missing or not https.');
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  let res: Awaited<ReturnType<FetchLike>>;
  try {
    res = await fetchImpl(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${key}`, 'x-claimtrace-contract': CONTRACT_VERSION },
      body: JSON.stringify({ contract: CONTRACT_VERSION, kind, request: payload.request, purpose: payload.purpose, reference: payload.reference }),
      signal: ctl.signal,
    });
  } catch {
    throw new ProviderError(502, 'PROVIDER_UNREACHABLE', 'The provider did not answer. Nothing was changed; try again later.');
  } finally { clearTimeout(timer); }
  if (!res.ok) throw new ProviderError(502, 'PROVIDER_ERROR', `The provider answered with status ${res.status}. No result is shown rather than a guess.`);
  let body: unknown;
  try { body = await res.json(); } catch { throw new ProviderError(502, 'PROVIDER_RESPONSE_INVALID', 'The provider answer was not JSON.'); }
  const answer = (body && typeof body === 'object' ? (body as { answer?: unknown }).answer : undefined) as Record<string, unknown> | undefined;
  const problems = contractProblems(PROVIDER_SPECS[kind].response, answer);
  if (problems.length) throw new ProviderError(502, 'PROVIDER_RESPONSE_INVALID', `The provider answer does not fit the contract: ${problems.slice(0, 3).join(' ')}`);
  return answer!;
}

// ---------------- audit ----------------

export type AuditEntry = {
  id: string; at: string; kind: ProviderKind; mode: Effective; provider_name: string;
  actor: string; role: string; reference: string; purpose: string;
  /** Keyed hash of the request: proves which request was made without keeping it. */
  request_hash: string;
  outcome: 'answered' | 'refused' | 'failed';
  indicators: number; cost_cents: number | null; code: string | null;
  prev_hash: string; hash: string;
};

export class ProviderAudit {
  readonly entries: AuditEntry[] = [];
  constructor(private readonly key: string, private readonly file?: string) {
    if (file && fs.existsSync(file)) {
      for (const line of fs.readFileSync(file, 'utf8').split('\n')) { if (!line.trim()) continue; try { this.entries.push(JSON.parse(line) as AuditEntry); } catch { /* a torn last line is ignored; verify() reports gaps */ } }
    }
  }
  requestHash(kind: ProviderKind, request: Record<string, unknown>): string {
    const canon = JSON.stringify(Object.keys(request).sort().map((k) => [k, request[k]]));
    return createHmac('sha256', this.key).update(`${kind}\u001f${canon}`).digest('hex');
  }
  append(e: Omit<AuditEntry, 'id' | 'prev_hash' | 'hash'>): AuditEntry {
    const prev = this.entries.length ? this.entries[this.entries.length - 1].hash : 'genesis';
    const id = `pchk_${randomUUID()}`;
    const body = { ...e, id, prev_hash: prev };
    const hash = createHash('sha256').update(JSON.stringify(body)).digest('hex');
    const full = { ...body, hash };
    this.entries.push(full);
    if (this.file) fs.appendFileSync(this.file, `${JSON.stringify(full)}\n`, { mode: 0o600 });
    return full;
  }
  /** True when every entry links to the one before it and its hash still matches. */
  verify(): { ok: boolean; broken_at: number | null } {
    let prev = 'genesis';
    for (const [i, x] of this.entries.entries()) {
      const { hash, ...body } = x;
      if (x.prev_hash !== prev || createHash('sha256').update(JSON.stringify(body)).digest('hex') !== hash) return { ok: false, broken_at: i };
      prev = hash;
    }
    return { ok: true, broken_at: null };
  }
}

// ---------------- running a check ----------------

export const RUN_ROLES = new Set(['head_of_forensics', 'legal_recoveries', 'underwriter']);
export const MODE_ROLES = new Set(['head_of_forensics', 'compliance_dpo']);
export const AUDIT_ROLES = new Set(['head_of_forensics', 'compliance_dpo', 'legal_recoveries']);

export type CheckInput = { kind: string; request: unknown; purpose: unknown; reference: unknown; approve: unknown };
export type Caller = { actor: string; role: string; agent: boolean; demo?: boolean };
export type CheckResult = {
  kind: ProviderKind; effective: Effective; provider_name: string; synthetic: boolean; label: string | null;
  answer: Record<string, unknown>; indicators: Indicator[]; innocent: string; cost_cents: number | null;
  audit_id: string; checked_at: string; contract: string;
};

export type HubDeps = { env: NodeJS.ProcessEnv; gate: LiveGate; fetch: FetchLike; audit: ProviderAudit; now?: () => Date; overrides?: Map<ProviderKind, ProviderMode> };

/** What an agent may do: describe a check for a person to approve. Nothing is called and nothing is logged as a check. */
export function agentProposal(kind: ProviderKind, request: Record<string, unknown>, why: string) {
  const spec = PROVIDER_SPECS[kind];
  return {
    proposal: true as const, kind, label: spec.label, request_fields: Object.keys(request).sort(), why: why.slice(0, 300),
    needs: 'A person with an investigator, legal or assessor desk runs this check, giving a purpose and a claim reference.',
    executed: false as const,
  };
}

export async function runProviderCheck(input: CheckInput, caller: Caller, deps: HubDeps): Promise<CheckResult> {
  const at = (deps.now ? deps.now() : new Date()).toISOString();
  if (!isProviderKind(input.kind)) throw new ProviderError(404, 'UNKNOWN_PROVIDER', 'No such data source.');
  const kind = input.kind;
  const spec = PROVIDER_SPECS[kind];
  const state = providerState(kind, deps.env, deps.gate, deps.overrides?.get(kind));
  const request = (input.request && typeof input.request === 'object' && !Array.isArray(input.request) ? input.request : {}) as Record<string, unknown>;
  const purpose = String(input.purpose ?? '').trim().slice(0, 300);
  const reference = String(input.reference ?? '').trim();
  const refuse = (status: number, code: string, message: string): never => {
    deps.audit.append({ at, kind, mode: state.effective, provider_name: state.provider_name, actor: caller.actor, role: caller.role, reference: /^[A-Za-z0-9-]{3,40}$/.test(reference) ? reference : '', purpose, request_hash: deps.audit.requestHash(kind, request), outcome: 'refused', indicators: 0, cost_cents: null, code });
    throw new ProviderError(status, code, message);
  };
  if (caller.agent) refuse(403, 'AGENT_PROPOSES_ONLY', 'An agent can propose this check; a person runs it.');
  if (!RUN_ROLES.has(caller.role)) refuse(403, 'ROLE_DENIED', 'Outside checks are run by an investigator, legal or assessor desk.');
  if (state.effective === 'synthetic' && (caller.demo !== true || !syntheticData(deps.env))) refuse(409, 'PROVIDER_NOT_CONNECTED', 'Not connected — manual verification required');
  if (state.effective === 'off') refuse(409, 'PROVIDER_OFF', `${spec.label} is switched off. ${state.reason}`);
  if (state.effective === 'blocked') refuse(409, 'PROVIDER_HELD', state.reason);
  if (input.approve !== true) refuse(400, 'APPROVAL_REQUIRED', 'Tick that you approve this check.');
  if (purpose.length < 10) refuse(400, 'PURPOSE_REQUIRED', 'Say why this check is needed (at least 10 characters).');
  if (!/^[A-Za-z0-9-]{3,40}$/.test(reference)) refuse(400, 'REFERENCE_REQUIRED', 'Give the claim reference this check is for.');
  const problems = contractProblems(spec.request, request);
  if (problems.length) refuse(400, 'REQUEST_INVALID', problems.slice(0, 3).join(' '));
  if (kind === 'messaging') {
    const lint = lintOutboundMessage(String(request.body ?? ''));
    if (!lint.ok) refuse(400, 'TIPPING_OFF_WORDING', `The wording could tip someone off (${lint.violations.join(', ')}). Reword it before sending.`);
  }

  let answer: Record<string, unknown>;
  try {
    answer = state.effective === 'synthetic' ? syntheticAnswer(kind, request) : await callLiveProvider(kind, deps.env, { request, purpose, reference }, deps.fetch);
  } catch (e) {
    const pe = e instanceof ProviderError ? e : new ProviderError(502, 'PROVIDER_FAILED', 'The check failed. Nothing was changed.');
    deps.audit.append({ at, kind, mode: state.effective, provider_name: state.provider_name, actor: caller.actor, role: caller.role, reference, purpose, request_hash: deps.audit.requestHash(kind, request), outcome: 'failed', indicators: 0, cost_cents: null, code: pe.code });
    throw pe;
  }
  const indicators = indicatorsFor(kind, answer);
  const cost = state.effective === 'live' ? spec.cost_cents : 0;
  const entry = deps.audit.append({ at, kind, mode: state.effective, provider_name: state.provider_name, actor: caller.actor, role: caller.role, reference, purpose, request_hash: deps.audit.requestHash(kind, request), outcome: 'answered', indicators: indicators.length, cost_cents: cost, code: null });
  return {
    kind, effective: state.effective, provider_name: state.provider_name, synthetic: state.effective === 'synthetic', label: state.effective === 'synthetic' ? SYNTHETIC_PROVIDER_LABEL : null,
    answer, indicators, innocent: spec.innocent, cost_cents: cost, audit_id: entry.id, checked_at: at, contract: CONTRACT_VERSION,
  };
}

// ---------------- routes ----------------

export type HubRouteDeps = {
  actor: (req: express.Request) => { role: string; userId: string };
  env?: NodeJS.ProcessEnv;
  gate?: LiveGate;
  fetch?: FetchLike;
  auditFile?: string;
  auditKey?: string;
  /** Trusted server-side context only. Never read from request bodies or headers. */
  demo?: (req: express.Request) => boolean;
};

const fetchDefault: FetchLike = (url, init) => fetch(url, init) as unknown as ReturnType<FetchLike>;

export function providerHubRoutes(deps: HubRouteDeps) {
  const env = deps.env ?? process.env;
  const gate = deps.gate ?? releaseGate(env);
  const audit = new ProviderAudit(deps.auditKey || env.CLAIMTRACE_PROVIDER_AUDIT_KEY || env.NAHASHIELD_AUTH_SECRET || randomBytes(32).toString('hex'), deps.auditFile);
  const overrides = new Map<ProviderKind, ProviderMode>();
  const hub: HubDeps = { env, gate, fetch: deps.fetch ?? fetchDefault, audit, overrides };
  const r = express.Router();
  const isDemo = (req: express.Request) => syntheticData(env) && (deps.demo ? deps.demo(req) : authUserOf(req)?.user.tenant_id === SAMPLE_ROLE_TENANT);
  const requestEnv = (req: express.Request) => isDemo(req) ? env : { ...env, CLAIMTRACE_DATA_MODE: 'insurer' };
  r.use(rateLimit({ windowMs: 60_000, limit: 300, standardHeaders: 'draft-8', legacyHeaders: false, keyGenerator: personKey, message: { error: 'Too many requests. Wait a minute and try again.', code: 'RATE_LIMITED' } }));
  r.use((_q, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });
  // The Forensics inventory grant is read-only and admits only the minimal status door.
  r.use((req, res, next) => {
    if (authUserOf(req)?.user.role === 'head_of_forensics' && !(req.method === 'GET' && req.path === '/status')) {
      return res.status(403).json({ error: 'Only an organisation administrator can manage connections. Forensics can view read-only integration status.' });
    }
    next();
  });
  const fail = (res: express.Response, e: unknown) => {
    if (e instanceof ProviderError) return res.status(e.status).json({ error: e.message, code: e.code });
    console.error('[providers]', e instanceof Error ? e.message : 'error');
    return res.status(500).json({ error: 'Something went wrong. Nothing was changed.', code: 'PROVIDER_HUB_FAILED' });
  };
  // An agent identifies itself with this header and can only propose.
  const isAgent = (req: express.Request) => Boolean(req.get('x-claimtrace-agent'));

  r.get('/', (req, res) => {
    const a = deps.actor(req);
    const g = gate();
    res.json({
      contract: CONTRACT_VERSION, ...(isDemo(req) ? { synthetic_label: SYNTHETIC_PROVIDER_LABEL } : {}),
      live_gate: g, can_run: RUN_ROLES.has(a.role), can_switch: isDemo(req) && MODE_ROLES.has(a.role), can_audit: AUDIT_ROLES.has(a.role),
      sources: PROVIDER_KINDS.map((k) => ({ ...providerState(k, requestEnv(req), gate, isDemo(req) ? overrides.get(k) : undefined), checks: PROVIDER_SPECS[k].checks, used_by: PROVIDER_SPECS[k].used_by, cost_note: PROVIDER_SPECS[k].cost_note })),
    });
  });
  r.get('/status', (req, res) => {
    const role = authUserOf(req)?.user.role ?? deps.actor(req).role;
    if (!canViewIntegrationStatus(role)) return res.status(403).json({ error: 'Only authorised claim reviewers or an organisation administrator can view integration status.' });
    res.json({ sources: PROVIDER_KINDS.map((kind) => {
      const state = providerState(kind, requestEnv(req), gate, isDemo(req) ? overrides.get(kind) : undefined);
      return { kind, effective: state.effective, provider_name: state.effective === 'live' ? state.provider_name : '' };
    }) });
  });
  r.get('/contract', (_req, res) => res.json({ contract: CONTRACT_VERSION, specs: PROVIDER_SPECS }));
  r.post('/:kind/check', async (req, res) => {
    const a = deps.actor(req);
    try { res.json(await runProviderCheck({ kind: req.params.kind, request: req.body?.request, purpose: req.body?.purpose, reference: req.body?.reference, approve: req.body?.approve }, { actor: a.userId, role: a.role, agent: isAgent(req), demo: isDemo(req) }, { ...hub, env: requestEnv(req), overrides: isDemo(req) ? overrides : undefined })); }
    catch (e) { fail(res, e); }
  });
  r.post('/:kind/propose', (req, res) => {
    if (!isProviderKind(req.params.kind)) return res.status(404).json({ error: 'No such data source.', code: 'UNKNOWN_PROVIDER' });
    const request = (req.body?.request && typeof req.body.request === 'object' ? req.body.request : {}) as Record<string, unknown>;
    res.json(agentProposal(req.params.kind, request, String(req.body?.why ?? '')));
  });
  r.post('/:kind/mode', (req, res) => {
    const a = deps.actor(req);
    try {
      if (!isDemo(req)) throw new ProviderError(403, 'MODE_NOT_ALLOWED', 'Connection settings are managed by your administrator on the server.');
      if (isAgent(req)) throw new ProviderError(403, 'AGENT_PROPOSES_ONLY', 'An agent cannot change a data source.');
      if (!MODE_ROLES.has(a.role)) throw new ProviderError(403, 'ROLE_DENIED', 'Only the head of forensics or the information officer can switch a data source.');
      if (!isProviderKind(req.params.kind)) throw new ProviderError(404, 'UNKNOWN_PROVIDER', 'No such data source.');
      const mode = String(req.body?.mode ?? '');
      // Live is set in the server settings with its address and key, never from a screen.
      if (mode !== 'off' && mode !== 'synthetic') throw new ProviderError(400, 'MODE_NOT_ALLOWED', 'A screen can switch a source off or to synthetic. Live is set in the server settings.');
      if (insurerData(env) && mode === 'synthetic') throw new ProviderError(409, 'SYNTHETIC_MODE_DISABLED', 'Synthetic answers cannot be enabled for a real insurer. Switch the source off or configure an authorised live provider.');
      const note = String(req.body?.note ?? '').trim();
      if (note.length < 5) throw new ProviderError(400, 'NOTE_REQUIRED', 'Say why (at least 5 characters).');
      const kind = req.params.kind;
      overrides.set(kind, mode);
      audit.append({ at: new Date().toISOString(), kind, mode: mode as Effective, provider_name: '', actor: a.userId, role: a.role, reference: '', purpose: `mode set to ${mode}: ${note.slice(0, 200)}`, request_hash: '', outcome: 'answered', indicators: 0, cost_cents: null, code: 'MODE_CHANGED' });
      res.json(providerState(kind, env, gate, mode));
    } catch (e) { fail(res, e); }
  });
  r.get('/audit', (req, res) => {
    const a = deps.actor(req);
    if (!AUDIT_ROLES.has(a.role)) return res.status(403).json({ error: 'The audit log is for forensics, legal and the information officer.', code: 'ROLE_DENIED' });
    res.json({ entries: audit.entries.slice(-200).reverse(), verification: audit.verify() });
  });
  return r;
}
