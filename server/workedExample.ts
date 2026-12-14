// Worked-example seeder (Thabiso's worked-example order + spec 6).
// Loads the sample sample case into the real claims workspace so the pilot contact
// can click through the actual system with no upload. Sample data only,
// clearly labelled sample. Create once per seed scope; NEVER reset existing claims.
// The duplicate check runs through the REAL engine (crossClaimMatching).

import express from 'express';
import { createHash, randomUUID } from 'node:crypto';
import { workspaceStore, persistWorkspaceState } from './workspaceApi';
import { authUserOf } from './auth';
import { sampleTenant } from './apiSafety';
import { accessOf } from './rbacMatrix';
import { assertEvaluationRelease } from './releasePolicy';
import { runDuplicateCheck, type ClaimFacts } from '../src/lib/engine/crossClaimMatching';

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const now = () => new Date().toISOString();
const SAMPLE_IDS = ['CLM-2026-00421', 'CLM-2026-00880', 'CLM-2026-00887'];

type ClaimRow = Parameters<typeof workspaceStore.claims.set>[1];

function sampleClaims(tenant: string, ids: string[], namespace: string): ClaimRow[] {
  const t = now();
  let seq = 0;
  const nid = (p: string) => `${p}_ex_${namespace}_${++seq}`;
  const base = {
    tenant_id: tenant, claim_type: 'funeral', channel: 'worked_example',
    amount_approved_cents: 0, amount_paid_cents: 0,
    fraud_risk_score: null as number | null, duplicate_risk_score: null as number | null,
    evidence_strength_score: null as number | null,
    clock_status: 'waiting_documents', clock_started_at: null, clock_due_at: null, clock_paused_at: null,
    required_documents: ['death_certificate', 'claimant_id'], escalations_sent: [], pauses: [], document_findings: [],
    documents: [], notes: [], indicators: [], evidence_links: [], consent_ids: [] as string[],
    created_at: t,
  };
  const note = (content: string) => ({ note_id: nid('nte'), note_type: 'sample_label', content, visibility: 'internal', author_id: 'worked_example', created_at: t });
  const doc = (type: string, seed: string) => ({ document_id: nid('doc'), document_type: type, storage_reference: 'sample://worked-example', sha256_hash: sha(seed), uploaded_by: 'worked_example' });

  const case1: ClaimRow = {
    ...base,
    claim_id: ids[0], policy_id: 'POL-EX-421', status: 'paid',
    deceased_person_id: 'pex_deceased_421', claimant_person_id: 'pex_claimant_421',
    date_of_death: '2026-05-12', amount_claimed_cents: 2_500_000,
    amount_approved_cents: 2_500_000, amount_paid_cents: 2_500_000,
    agent_id: 'agent_118', owner_id: 'worked_example',
    fraud_risk_score: 8, duplicate_risk_score: 5, evidence_strength_score: 95,
    submitted_at: '2026-05-14T08:00:00.000Z', decided_at: '2026-05-15T15:00:00.000Z',
    documents: [doc('death_certificate', 'sample-death-cert-421'), doc('id_document', 'sample-id-421'), doc('bank_statement', 'sample-bank-421')],
    notes: [note('SAMPLE worked example. Fictional people. Cleared and paid in 1 business day.')],
    consent_ids: ['cns_ex421'],
  };

  const case2dup: ClaimRow = {
    ...base,
    claim_id: ids[1], policy_id: 'POL-EX-880', status: 'paid',
    deceased_person_id: 'pex_deceased_887', claimant_person_id: 'pex_claimant_880',
    date_of_death: '2026-06-03', amount_claimed_cents: 2_500_000,
    amount_approved_cents: 2_500_000, amount_paid_cents: 2_500_000,
    agent_id: 'agent_204', owner_id: 'worked_example',
    submitted_at: '2026-06-04T09:00:00.000Z', decided_at: '2026-06-06T15:00:00.000Z',
    documents: [doc('death_certificate', 'sample-death-cert-887')],
    notes: [note('SAMPLE worked example. The earlier claim on the same fictional deceased under a second policy.')],
    consent_ids: ['cns_ex880'],
  };

  const case2: ClaimRow = {
    ...base,
    claim_id: ids[2], policy_id: 'POL-EX-887', status: 'held',
    deceased_person_id: 'pex_deceased_887', claimant_person_id: 'pex_claimant_887',
    date_of_death: '2026-06-03', amount_claimed_cents: 7_500_000,
    agent_id: 'agent_204', owner_id: 'worked_example',
    fraud_risk_score: 92, evidence_strength_score: 78,
    submitted_at: '2026-06-05T08:00:00.000Z',
    documents: [doc('death_certificate', 'sample-death-cert-887'), doc('claim_form', 'sample-form-887')],
    notes: [
      note('SAMPLE worked example. Fictional people. Policy 21 days old; cover raised R25,000 to R75,000 ten days before death; SIM swap 36h before bank change; consent incomplete. Indicator, not a finding of fraud.'),
    ],
    indicators: [
      { indicator_id: nid('ind'), rule_id: 'TIMING-01', severity: 'high', status: 'open', summary: 'Policy only 21 days old at date of death. Indicator, not a finding of fraud.' },
      { indicator_id: nid('ind'), rule_id: 'TIMING-02', severity: 'high', status: 'open', summary: 'Cover raised R25,000 to R75,000 ten days before death. Indicator, not a finding of fraud.' },
      { indicator_id: nid('ind'), rule_id: 'KYC-03', severity: 'medium', status: 'open', summary: 'SIM swap 36 hours before the bank detail change. Indicator, not a finding of fraud.' },
      { indicator_id: nid('ind'), rule_id: 'NET-04', severity: 'medium', status: 'open', summary: 'Bank account appears on 3 unrelated claims. Indicator, not a finding of fraud.' },
      { indicator_id: nid('ind'), rule_id: 'CONSENT-05', severity: 'medium', status: 'open', summary: 'Consent incomplete; must be fixed before checks can rely on personal data.' },
    ],
    consent_ids: [] as string[],
  };

  return [case1, case2dup, case2].map(c => structuredClone(c));
}

function factsOf(c: ClaimRow): ClaimFacts {
  return {
    tenant_id: String(c.tenant_id), claim_id: String(c.claim_id), policy_id: String(c.policy_id ?? ''),
    insured_person: c.deceased_person_id ? { id_number_hash: String(c.deceased_person_id) } : undefined,
    claimant: c.claimant_person_id ? { id_number_hash: String(c.claimant_person_id) } : undefined,
    agent_id: c.agent_id ? String(c.agent_id) : undefined,
    claim_submitted_at: String(c.submitted_at ?? ''),
    consent_id: Array.isArray(c.consent_ids) ? (c.consent_ids[0] as string | undefined) : undefined,
  };
}

// Private additive metadata travels with existing JSON claim records. It is not
// authenticated ownership/canonical persistence; malformed/legacy collisions hold.
function seedBody(tenant: string, ids: string[], result: ReturnType<typeof runDuplicateCheck>, checkedAt: string) {
  return {
    seeded: true, sample: true, tenant_id: tenant, claims: ids,
    write_policy: 'non_destructive_create_once_v1',
    duplicate_check: {
      duplicate_check_id: result.check_id, claim_id: ids[2],
      duplicate_risk_score: result.duplicate_risk_score, risk_level: result.risk_level,
      matches: result.matches.map(m => ({ match_type: m.match_type, matched_claim_id: m.matched_claim_id ?? null, match_confidence: m.match_confidence, recommended_action: m.recommended_action })),
      innocent_explanations: result.innocent_explanations, human_review_required: result.human_review_required,
    },
    checked_at: checkedAt,
  };
}
type SeedBody = ReturnType<typeof seedBody>;
interface SeedReceipt { body: SeedBody; body_sha256: string; signal_ids: string[] }
type SeedClaim = ClaimRow & { worked_example_seed?: { version: 1; scope_key: string; receipt?: SeedReceipt } };

export function workedExampleRoutes(env: NodeJS.ProcessEnv = process.env): express.Router {
  const r = express.Router();

  r.post('/seed', (req, res) => {
    res.setHeader('x-request-id', String(req.headers['x-request-id'] ?? `req_${randomUUID()}`));
    res.setHeader('cache-control', 'private, no-store');
    const fail = (status: number, code: string, message: string) => res.status(status).json({ error: { code, message, request_id: res.getHeader('x-request-id') } });
    // Sample seeding stays on sample-data servers: it would put made-up claims in an insurer's own queue.
    try { assertEvaluationRelease(env); if (!syntheticData(env)) throw Error('insurer data'); }
    catch { return fail(403, 'LIVE_DATA_RELEASE_BLOCKED', 'Worked-example seeding is for sample-data servers only. Your queue holds your own claims.'); }
    const auth = authUserOf(req);
    if (auth && accessOf(auth.user.role, 'escalate_claim') !== 'yes') return fail(403, 'FORBIDDEN', 'Your role cannot load example claims into this workspace.');
    const tenant = auth?.user.tenant_id ?? sampleTenant(req) ?? String(req.headers['x-tenant-id'] ?? 'ten_demo');
    if (typeof tenant !== 'string' || !tenant.trim() || tenant.length > 1024 || /[\u0000-\u001f\u007f]/.test(tenant)) return fail(400, 'INVALID_SEED_SCOPE', 'A bounded workspace scope is required.');
    const key = String(req.headers['idempotency-key'] ?? '');
    if (!key || key.length > 1024) return fail(400, 'IDEMPOTENCY_KEY_REQUIRED', 'A bounded Idempotency-Key is required.');
    if (req.body !== undefined && (!req.body || typeof req.body !== 'object' || Array.isArray(req.body) || Object.keys(req.body).length)) return fail(400, 'INVALID_SEED_REQUEST', 'Only the empty built-in sample request is supported; reset and custom payloads are not accepted.');
    const scope = JSON.stringify([auth ? 'account' : 'sample', tenant]);
    const namespace = sha(scope);
    // Keep legacy public demonstration references only for the default unsigned
    // walkthrough. Every other scope has deterministic disjoint claim identities.
    const ids = !auth && tenant === 'ten_demo' ? SAMPLE_IDS : SAMPLE_IDS.map(id => `${id}_ex_${namespace}`);
    const existing = ids.map(id => workspaceStore.claims.get(id) as SeedClaim | undefined);
    const hold = () => fail(409, 'SAMPLE_SEED_REVIEW_REQUIRED', 'Existing sample records need review. No claims or signals were reset, deleted or recreated.');
    const reply = (body: SeedBody, status: number) => {
      // Best-effort configured JSON before reply, NOT fsync/DB or multi-writer safety.
      // On failure retain in-memory receipts; retry may persist them, never reseed.
      try { persistWorkspaceState(); }
      catch { return fail(503, 'SAMPLE_PERSISTENCE_UNAVAILABLE', 'The sample batch may exist in memory but could not be saved. Retry this operation; do not reset its records.'); }
      return res.status(status).json(structuredClone(body));
    };
    if (existing.some(Boolean)) {
      if (!existing.every(c => c && c.tenant_id === tenant && c.worked_example_seed?.version === 1 && c.worked_example_seed.scope_key === scope)) return hold();
      const receipt = existing[2]!.worked_example_seed?.receipt;
      if (!receipt || !receipt.body || receipt.body_sha256 !== sha(JSON.stringify(receipt.body))
        || receipt.body.tenant_id !== tenant || receipt.body.seeded !== true || receipt.body.sample !== true
        || JSON.stringify(receipt.body.claims) !== JSON.stringify(ids) || receipt.body.duplicate_check?.claim_id !== ids[2]
        || !Array.isArray(receipt.body.duplicate_check.matches) || !Array.isArray(receipt.signal_ids)
        || new Set(receipt.signal_ids).size !== receipt.signal_ids.length || receipt.signal_ids.length !== receipt.body.duplicate_check.matches.length) return hold();
      const check = workspaceStore.dupChecks.get(receipt.body.duplicate_check.duplicate_check_id);
      if (!check || check.duplicate_check_id !== receipt.body.duplicate_check.duplicate_check_id || check.tenant_id !== tenant || check.claim_id !== ids[2]) return hold();
      for (const id of receipt.signal_ids) {
        const signal = workspaceStore.dupSignals.get(id);
        if (!signal || signal.duplicate_signal_id !== id || signal.tenant_id !== tenant || signal.claim_id !== ids[2] || signal.duplicate_check_id !== check.duplicate_check_id) return hold();
      }
      return reply(receipt.body, 200);
    }
    const rows: SeedClaim[] = sampleClaims(tenant, ids, namespace);
    const target = rows[2];
    const result = runDuplicateCheck(factsOf(target), rows.filter(c => c !== target).map(factsOf), { require_consent: false, requesting_tenant: tenant });
    const t = now();
    const signals = result.matches.map((m, i) => ({
      duplicate_signal_id: `dup_ex_${namespace}_${i}`, tenant_id: tenant, claim_id: target.claim_id,
      duplicate_check_id: result.check_id, match_type: m.match_type, match_confidence: m.match_confidence,
      recommended_action: m.recommended_action, status: 'open' as const,
    }));
    // Preflight all collection keys before publishing any member of the batch.
    if (workspaceStore.dupChecks.has(result.check_id) || signals.some(signal => workspaceStore.dupSignals.has(signal.duplicate_signal_id))) return hold();
    const body = seedBody(tenant, ids, result, t);
    for (const c of rows) c.worked_example_seed = { version: 1, scope_key: scope };
    target.worked_example_seed!.receipt = { body: structuredClone(body), body_sha256: sha(JSON.stringify(body)), signal_ids: signals.map(s => s.duplicate_signal_id) };
    target.duplicate_risk_score = result.duplicate_risk_score;
    // Synchronous in this Node process only. No await/independent-process claim.
    for (const c of rows) workspaceStore.claims.set(c.claim_id, c);
    workspaceStore.dupChecks.set(result.check_id, { duplicate_check_id: result.check_id, tenant_id: tenant, claim_id: target.claim_id, check_scope: ['worked_example_v1'], status: 'completed', result, created_at: t });
    for (const signal of signals) workspaceStore.dupSignals.set(signal.duplicate_signal_id, signal);
    return reply(body, 201);
  });

  return r;
}

// Spec 7 API payloads: GET /worked-cases and /worked-cases/:caseId.
// Cents in the API, fictional sample data, insurer name a placeholder variable.
import { listPayload, detailPayload } from '../src/lib/demo/workedCases';
import { syntheticData } from './dataMode';

export function workedCasesRoutes(): express.Router {
  const r = express.Router();
  r.get('/worked-cases', (_req, res) => {
    res.json(listPayload());
  });
  r.get('/worked-cases/:caseId', (req, res) => {
    const payload = detailPayload(String(req.params.caseId));
    if (!payload) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Worked case not found.' } });
    res.json(payload);
  });
  return r;
}
