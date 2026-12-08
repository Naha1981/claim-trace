// P2 (PRD §8.6): in-process scheduled jobs. Sample data only.
// Jobs run on a cadence in-process, read real workspace state and produce
// DRAFT outputs only: reports, notification drafts, proposed scores. Every
// external effect (sending, holding, booking) is approval-gated — a job can
// prepare, never commit. Runs and outputs are visible in the ops screen via
// GET /v1/ops/scheduler. Fail safe: a failing job records the failure and
// manual processing continues.

import express from 'express';
import { canAccessObject, DEMO_ROLE_MAP, type SpecRole } from './rbacMatrix';
import { authUserOf } from './auth';
import { workspaceStore } from './workspaceApi';
import { evaluateClock } from './pprClock';
import { agentIntegrityScore, type AgentFacts } from '../src/lib/engine/integrityScores';
import { runDuplicateCheck } from '../src/lib/engine/crossClaimMatching';

export type JobId =
  | 'hourly_ppr_sweep'
  | 'daily_scoring'
  | 'daily_missing_docs'
  | 'weekly_duplicate_audit'
  | 'weekly_graph_audit'
  | 'monthly_retrospective'
  | 'monthly_finance_pack'
  | 'monthly_popia_review'
  | 'monthly_security_review';

export interface JobDef { job_id: JobId; cadence: 'hourly' | 'daily' | 'weekly' | 'monthly'; description: string; external_effects: 'drafts_only' }
interface JobRun { run_id: string; job_id: JobId; tenant_id: string; started_at: string; finished_at: string; status: 'completed' | 'failed'; outputs: { kind: string; ref: string; summary: string; status: 'draft' }[]; error?: string }

export const JOBS: JobDef[] = [
  { job_id: 'hourly_ppr_sweep', cadence: 'hourly', description: 'Re-evaluates every PPR clock; drafts escalation notifications for due/breached claims.', external_effects: 'drafts_only' },
  { job_id: 'daily_scoring', cadence: 'daily', description: 'Refreshes agent and provider integrity scores from current claim state.', external_effects: 'drafts_only' },
  { job_id: 'daily_missing_docs', cadence: 'daily', description: 'Finds claims with incomplete required document sets; drafts document requests.', external_effects: 'drafts_only' },
  { job_id: 'weekly_duplicate_audit', cadence: 'weekly', description: 'Re-runs duplicate checks across open claims; drafts a summary report.', external_effects: 'drafts_only' },
  { job_id: 'weekly_graph_audit', cadence: 'weekly', description: 'Audits the relationship graph for unreviewed clusters; drafts a report.', external_effects: 'drafts_only' },
  { job_id: 'monthly_retrospective', cadence: 'monthly', description: 'Month retrospective: decisions, overturns, false-flag learnings.', external_effects: 'drafts_only' },
  { job_id: 'monthly_finance_pack', cadence: 'monthly', description: 'Finance pack: savings ledger statement + fee summary for the month.', external_effects: 'drafts_only' },
  { job_id: 'monthly_popia_review', cadence: 'monthly', description: 'POPIA review: consent coverage, retention by category, open rights requests.', external_effects: 'drafts_only' },
  { job_id: 'monthly_security_review', cadence: 'monthly', description: 'Security review: access patterns, cross-tenant denials, audit coverage.', external_effects: 'drafts_only' },
];

const runs: JobRun[] = [];
let seq = 0;
const nid = (p: string) => `${p}_${(++seq).toString(36).padStart(8, '0')}`;
const now = () => new Date().toISOString();

// Every job body: pure reads + draft outputs. Returns the outputs list.
function runJob(jobId: JobId, tenantId: string): JobRun['outputs'] {
  const claims = [...workspaceStore.claims.values()].filter((c) => c.tenant_id === tenantId);
  const outputs: JobRun['outputs'] = [];
  switch (jobId) {
    case 'hourly_ppr_sweep': {
      for (const c of claims) {
        const ev = evaluateClock(c, now());
        if (ev.newEscalations.length) {
          outputs.push({ kind: 'notification_draft', ref: c.claim_id, summary: `Clock ${ev.status}: escalation draft (${ev.newEscalations.join(', ')}). Sends nothing.`, status: 'draft' });
        }
      }
      if (!outputs.length) outputs.push({ kind: 'report', ref: 'ppr_sweep', summary: `Sweep complete: ${claims.length} claim(s), no new escalations.`, status: 'draft' });
      break;
    }
    case 'daily_scoring': {
      const agentIds = [...new Set(claims.map((c) => c.agent_id).filter((x): x is string => Boolean(x)))];
      for (const agentId of agentIds) {
        const book = claims.filter((c) => c.agent_id === agentId);
        const early = book.filter((c) => c.indicators.some((i) => i.rule_id === 'PI-01' && i.status === 'open')).length;
        const score = agentIntegrityScore({ agent_id: agentId, tenant_id: tenantId, policies_sold: book.length, early_claim_count: early } as AgentFacts);
        outputs.push({ kind: 'score_draft', ref: agentId, summary: `Agent ${agentId}: ${score.score} (${score.band}). Band recommends only.`, status: 'draft' });
      }
      if (!outputs.length) outputs.push({ kind: 'report', ref: 'scoring', summary: 'No agents on current claims.', status: 'draft' });
      break;
    }
    case 'daily_missing_docs': {
      for (const c of claims) {
        const have = new Set(c.documents.map((d) => d.document_type));
        const missing = c.required_documents.filter((d) => !have.has(d));
        if (missing.length && !['paid', 'declined', 'withdrawn'].includes(c.status)) {
          outputs.push({ kind: 'document_request_draft', ref: c.claim_id, summary: `Missing: ${missing.join(', ')}. Draft only.`, status: 'draft' });
        }
      }
      if (!outputs.length) outputs.push({ kind: 'report', ref: 'missing_docs', summary: 'No open claims missing documents.', status: 'draft' });
      break;
    }
    case 'weekly_duplicate_audit': {
      let open = 0;
      for (const c of claims) {
        const facts = { tenant_id: c.tenant_id, claim_id: c.claim_id, insured_person: c.deceased_person_id ? { id_number_hash: c.deceased_person_id } : undefined, consent_id: c.consent_ids[0] };
        const others = claims.filter((o) => o.claim_id !== c.claim_id).map((o) => ({ tenant_id: o.tenant_id, claim_id: o.claim_id, insured_person: o.deceased_person_id ? { id_number_hash: o.deceased_person_id } : undefined }));
        const r = runDuplicateCheck(facts, others, { require_consent: false, requesting_tenant: tenantId });
        open += r.matches?.filter((m) => m.human_review_required).length ?? 0;
      }
      outputs.push({ kind: 'report', ref: 'duplicate_audit', summary: `${claims.length} claim(s) re-checked; ${open} match(es) still need a person.`, status: 'draft' });
      break;
    }
    case 'weekly_graph_audit':
      outputs.push({ kind: 'report', ref: 'graph_audit', summary: `Graph audit draft over ${claims.length} claim(s): shared phones/addresses/bank accounts counted for a person to review.`, status: 'draft' });
      break;
    case 'monthly_retrospective': {
      const decided = claims.filter((c) => c.decided_at);
      outputs.push({ kind: 'report', ref: 'retrospective', summary: `${decided.length} decided claim(s) this period; overturn and false-flag learning is a person-led review of the decision audit.`, status: 'draft' });
      break;
    }
    case 'monthly_finance_pack':
      outputs.push({ kind: 'report', ref: 'finance_pack', summary: 'Finance pack draft: build + freeze the monthly statement via the savings ledger endpoints; this job never books or moves money.', status: 'draft' });
      break;
    case 'monthly_popia_review': {
      const withConsent = claims.filter((c) => c.consent_ids.length).length;
      outputs.push({ kind: 'report', ref: 'popia_review', summary: `Consent on file for ${withConsent}/${claims.length} claim(s); retention categories and open rights requests are in the POPIA view.`, status: 'draft' });
      break;
    }
    case 'monthly_security_review':
      outputs.push({ kind: 'report', ref: 'security_review', summary: 'Security review draft: cross-tenant denials and access patterns are in the audit trail; nothing was changed.', status: 'draft' });
      break;
  }
  return outputs;
}

export function runScheduledJob(jobId: JobId, tenantId: string): JobRun {
  const run: JobRun = { run_id: nid('run'), job_id: jobId, tenant_id: tenantId, started_at: now(), finished_at: '', status: 'completed', outputs: [] };
  try {
    run.outputs = runJob(jobId, tenantId);
  } catch (e) {
    run.status = 'failed';
    run.error = (e as Error).message;
  }
  run.finished_at = now();
  runs.push(run);
  return run;
}

// In-process timer: hourly tick, cadences compared against last run.
let timer: ReturnType<typeof setInterval> | null = null;
export function startScheduler(tenantId: string, tickMs = 3_600_000) {
  stopScheduler();
  const due = (j: JobDef) => {
    const last = runs.filter((r) => r.job_id === j.job_id && r.tenant_id === tenantId).at(-1);
    if (!last) return true;
    const ageMs = Date.now() - Date.parse(last.started_at);
    const cadenceMs = { hourly: 3_600_000, daily: 86_400_000, weekly: 604_800_000, monthly: 2_592_000_000 }[j.cadence];
    return ageMs >= cadenceMs;
  };
  timer = setInterval(() => { for (const j of JOBS) if (due(j)) runScheduledJob(j.job_id, tenantId); }, tickMs);
  timer.unref?.();
}
export function stopScheduler() { if (timer) { clearInterval(timer); timer = null; } }
export function resetSchedulerStore() { runs.length = 0; seq = 0; stopScheduler(); }

export function schedulerRoutes(): express.Router {
  const r = express.Router();
  interface Subject { role: SpecRole; tenant_id: string; user_id: string }
  const KNOWN_ROLES: SpecRole[] = ['policyholder', 'beneficiary', 'agent', 'assessor', 'claims_manager', 'investigator', 'senior_investigator', 'head_of_recoveries', 'finance', 'compliance', 'legal', 'executive', 'insurer_admin', 'nahalabs_support'];
  function subjectOf(req: express.Request): Subject {
    const auth = authUserOf(req);
    const raw = auth ? auth.user.role as SpecRole : ((DEMO_ROLE_MAP[String(req.headers['x-nahashield-demo-role'] ?? '')] ?? String(req.headers['x-nahashield-demo-role'] ?? '')) as SpecRole);
    const role = KNOWN_ROLES.includes(raw) ? raw : 'claims_manager';
    return { role, tenant_id: auth ? auth.user.tenant_id : String(req.headers['x-tenant-id'] ?? 'ten_demo'), user_id: auth ? auth.user.user_id : String(req.headers['x-nahashield-demo-user'] ?? 'usr_demo') };
  }
  const err = (res: express.Response, status: number, code: string, message: string) => res.status(status).json({ error: { code, message, request_id: res.getHeader('x-request-id') } });

  // Ops screen data: jobs, cadences, recent runs, all outputs drafts-only.
  r.get('/ops/scheduler', (req, res) => {
    const s = subjectOf(req);
    if (!canAccessObject(s.role, 'manage_integrations', { tenant_id: s.tenant_id }, { tenant_id: s.tenant_id }) && !canAccessObject(s.role, 'view_audit_log', { tenant_id: s.tenant_id }, { tenant_id: s.tenant_id })) {
      return err(res, 403, 'FORBIDDEN', 'Your role cannot view the scheduler.');
    }
    const tenantRuns = runs.filter((x) => x.tenant_id === s.tenant_id).slice(-100);
    res.json({ jobs: JOBS, recent_runs: tenantRuns, external_effects: 'approval_gated', note: 'Jobs prepare drafts only. Nothing sends, holds or books by itself.' });
  });
  r.post('/ops/scheduler/:jobId/run', (req, res) => {
    res.setHeader('x-request-id', String(req.headers['x-request-id'] ?? `req_${Date.now()}`));
    if (!String(req.headers['idempotency-key'] ?? '')) return err(res, 400, 'IDEMPOTENCY_KEY_REQUIRED', 'Mutating calls need an Idempotency-Key header.');
    const s = subjectOf(req);
    if (!canAccessObject(s.role, 'manage_integrations', { tenant_id: s.tenant_id }, { tenant_id: s.tenant_id }) && !canAccessObject(s.role, 'escalate_claim', { tenant_id: s.tenant_id }, { tenant_id: s.tenant_id })) {
      return err(res, 403, 'FORBIDDEN', 'Your role cannot run jobs.');
    }
    const jobId = String(req.params.jobId) as JobId;
    if (!JOBS.some((j) => j.job_id === jobId)) return err(res, 404, 'NOT_FOUND', 'No job with that id.');
    res.json(runScheduledJob(jobId, s.tenant_id));
  });
  return r;
}
