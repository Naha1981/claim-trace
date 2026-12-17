// Recovery action API from Thabiso's spec 1 section 1 (16 endpoints).
// Saved after every change (initRecoveryPersistence; a PostgreSQL app_state row on an insurer
// server), so recovery cases survive restarts and deploys (16 Dec 2026 staging rehearsal: they
// were memory-only and vanished on every deploy). Auth: when NAHASHIELD_LOGIN=on the global
// /api middleware has already required a bearer token and we use its role;
// with login off (the pilot contact's sample) the demo-role header maps through
// DEMO_ROLE_MAP so the sample keeps working.
// Hard rules from the spec: Idempotency-Key on every mutation, X-Request-ID
// correlation on every response, object-level tenant authorisation, cash is
// recognised only after reconciliation clears it, and nothing here ever
// repudiates a claim, accuses a person, or starts recovery without human
// approval. Webhook events are recorded in memory, never dispatched (no
// external contact).

import express from 'express';
import { createHash, randomUUID } from 'node:crypto';
import { accessOf, canAccessObject, DEMO_ROLE_MAP, type Access, type Capability, type SpecRole } from './rbacMatrix';
import { authUserOf } from './auth';
import { bindActorIdentity, isCents, safeIdempotency, sampleTenant, type ReplayRecord } from './apiSafety';
import { quarantineState, readState, stateExists, writeState } from './stateDb';

type Route = 'internal_review' | 'demand_letter' | 'civil_claim' | 'compensation_order' | 'criminal_referral' | 'write_off';
type CaseStatus = 'open' | 'investigating' | 'pending_approval' | 'pursuing' | 'closed_recovered' | 'closed_written_off';

interface Evidence { evidence_id: string; evidence_type: string; source: string; document_id?: string; description?: string; hash?: string; added_by: string; added_at: string }
interface Valuation { asset_type?: string; tenure_type?: string; estimated_sale_proceeds_cents: number; legal_costs_cents: number; auction_costs_cents: number; outstanding_bond_cents: number; arrears_cents: number; probability_of_recovery: number; time_to_recovery_months?: number; net_realisable_value_cents: number; expected_value_cents: number; recommended_route: Route; confidence: string; reason: string; calculated_at: string }
interface RecoveryAction { action_id: string; action_type: string; recipient_type?: string; channel?: string; template_id?: string; scheduled_for?: string; status: 'pending_approval' | 'approved' | 'rejected'; approval_required: true; decision?: { decision: string; approver_id: string; reason?: string; at: string } }
interface Payment { payment_id: string; payment_reference: string; amount_cents: number; received_at: string; bank_statement_id?: string; reconciliation_status: 'pending' | 'cleared'; recorded_by: string; matched_bank_statement_id?: string; bank_statement_line_id?: string; matched_by?: string; cleared_at?: string }
interface AuditEntry { seq: number; at: string; actor_role: string; actor_id: string; action: string; details: Record<string, unknown>; prev_hash: string; hash: string }
interface RecoveryCase {
  recovery_case_id: string; claim_id: string; policy_id?: string; tenant_id: string; scope_key: string; status: CaseStatus;
  amount_paid_cents: number; reason: string; notes?: string; owner_id?: string; route?: Route; recommended_route?: Route;
  evidence: Evidence[]; valuation?: Valuation; route_decision?: { route: Route; decision: string; approver_id: string; reason?: string; at: string };
  actions: RecoveryAction[]; payments: Payment[]; amount_written_off_cents: number;
  audit: AuditEntry[]; events: { event: string; at: string; dispatched: false }[];
  created_at: string; updated_at: string;
}

const cases = new Map<string, RecoveryCase>();
const idempotency = new Map<string, ReplayRecord>();
let seq = 0;
const nid = (p: string) => `${p}_${(++seq).toString(36).padStart(8, '0')}`;
const now = () => new Date().toISOString();
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const boundedReference = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0 && v.length <= 256 && !/[\u0000-\u001f\u007f]/.test(v);
const positiveCents = (v: unknown): v is number => isCents(v) && v > 0;
function validReceivedAt(v: unknown): v is string {
  if (typeof v !== 'string' || !/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-](?:0\d|1[0-4]):[0-5]\d)$/.test(v)) return false;
  return Number.isFinite(Date.parse(v)) && new Date(v.slice(0, 10)).toISOString().slice(0, 10) === v.slice(0, 10);
}
// BigInt cap arithmetic avoids rounding when summing individually safe integers.
// No storage migration, FX/fees/refunds or canonical cross-source identity implied.
function reservedReceipts(k: RecoveryCase): bigint | null {
  if (!positiveCents(k.amount_paid_cents) || !isCents(k.amount_written_off_cents) || k.payments.some(p => !positiveCents(p.amount_cents))) return null;
  return k.payments.reduce((sum, p) => sum + BigInt(p.amount_cents), 0n);
}


// Current in-memory, single-unspecified-currency position; not bank-source confirmation.
function financialAmounts(k: RecoveryCase) {
  const reserved = reservedReceipts(k);
  if (reserved === null || reserved + BigInt(k.amount_written_off_cents) > BigInt(k.amount_paid_cents)
    || k.payments.some(p => !['pending', 'cleared'].includes(p.reconciliation_status))) return null;
  const cleared = k.payments.filter(p => p.reconciliation_status === 'cleared').reduce((n, p) => n + BigInt(p.amount_cents), 0n);
  return { paid_principal_cents: k.amount_paid_cents, pending_receipts_cents: Number(reserved - cleared),
    recorded_cleared_receipts_cents: Number(cleared), written_off_cents: k.amount_written_off_cents,
    unallocated_principal_cents: Number(BigInt(k.amount_paid_cents) - reserved - BigInt(k.amount_written_off_cents)) };
}

function subjectOf(req: express.Request): { role: SpecRole; tenant_id: string; user_id: string; scope_key: string } {
  const auth = authUserOf(req);
  if (auth) return { role: auth.user.role as SpecRole, tenant_id: auth.user.tenant_id, user_id: auth.user.user_id, scope_key: JSON.stringify(['account', auth.user.tenant_id]) };
  const demoHeader = String(req.headers['x-nahashield-demo-role'] ?? '');
  const role = (DEMO_ROLE_MAP[demoHeader] ?? demoHeader) as SpecRole;
  const known: SpecRole[] = ['policyholder', 'beneficiary', 'agent', 'assessor', 'claims_manager', 'investigator', 'senior_investigator', 'head_of_recoveries', 'finance', 'compliance', 'legal', 'executive', 'insurer_admin', 'nahalabs_support'];
  // Sample mode (login off): the demo user header lets a walkthrough show
  // two-person approvals. A signed-in token always wins over demo headers.
  const demoUser = String(req.headers['x-nahashield-demo-user'] ?? 'usr_demo');
  const tenant = sampleTenant(req) ?? String(req.headers['x-tenant-id'] ?? 'ten_demo');
  return { role: known.includes(role) ? role : 'head_of_recoveries', tenant_id: tenant, user_id: demoUser, scope_key: JSON.stringify(['sample', tenant]) };
}

let persistFile: string | null = null;
interface RecoverySnapshot { version: 1; seq: number; cases: RecoveryCase[]; idempotency: [string, ReplayRecord][] }
/** Load the saved cases (if any) and save after every change from now on. */
export function initRecoveryPersistence(file: string): void {
  persistFile = file;
  if (!stateExists(file)) return;
  try {
    const snap = JSON.parse(readState(file) ?? '') as RecoverySnapshot;
    if (snap.version !== 1 || !Array.isArray(snap.cases) || !Array.isArray(snap.idempotency)) throw new Error('bad snapshot');
    resetRecoveryStore();
    for (const k of snap.cases) cases.set(k.recovery_case_id, k);
    const t = Date.now();
    for (const [key, rec] of snap.idempotency) if (rec.expires > t) idempotency.set(key, rec);
    seq = snap.seq;
  } catch (e) {
    quarantineState(file);
    console.error(`[recovery] saved state at ${file} was unreadable and was quarantined: ${(e as Error).message}`);
  }
}
export function disableRecoveryPersistence(): void { persistFile = null; }
function persist(): void {
  if (!persistFile) return;
  const t = Date.now();
  // Replay records are kept while still valid, so a client retrying across a restart is not charged twice.
  writeState(persistFile, JSON.stringify({ version: 1, seq, cases: [...cases.values()], idempotency: [...idempotency].filter(([, rec]) => rec.expires > t) } satisfies RecoverySnapshot));
}

export function recoveryRoutes(): express.Router {
  const r = express.Router();
  // Every change is saved once its reply has gone out (unchanged state is not rewritten).
  r.use((req, res, next) => { if (req.method !== 'GET' && req.method !== 'HEAD') res.on('finish', persist); next(); });

  // Correlation ID on every response.
  r.use((req, res, next) => {
    res.setHeader('x-request-id', String(req.headers['x-request-id'] ?? randomUUID()));
    next();
  });

  // Scope retries to authenticated identity/tenant/role/body, not just URL/key.
  // Process-local only; a safe replay response is not durable economic identity.
  r.use(bindActorIdentity, safeIdempotency(idempotency, req => {
    const s = subjectOf(req); return { ...s, tenant_id: s.scope_key };
  }));

  const authorize = (req: express.Request, res: express.Response, capability: Capability, kase?: RecoveryCase): { role: SpecRole; tenant_id: string; user_id: string; scope_key: string; access: Access } | null => {
    const subject = subjectOf(req);
    if (accessOf(subject.role, capability) === 'no') {
      res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Your role does not have permission for this action. Ask your administrator if you believe this is wrong.' } });
      return null;
    }
    if (kase && (kase.scope_key !== subject.scope_key || !canAccessObject(subject.role, capability, kase, subject))) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Recovery case not found.' } });
      return null;
    }
    return { ...subject, access: accessOf(subject.role, capability) };
  };

  const audit = (kase: RecoveryCase, actor: { role: string; user_id: string }, action: string, details: Record<string, unknown>) => {
    const prev = kase.audit[kase.audit.length - 1];
    const prev_hash = prev ? prev.hash : 'GENESIS';
    const entry: AuditEntry = { seq: kase.audit.length + 1, at: now(), actor_role: actor.role, actor_id: actor.user_id, action, details, prev_hash, hash: '' };
    entry.hash = sha(JSON.stringify([prev_hash, entry.seq, entry.at, entry.actor_role, entry.actor_id, entry.action, entry.details]));
    kase.audit.push(entry);
    kase.updated_at = entry.at;
  };
  const emit = (kase: RecoveryCase, event: string) => kase.events.push({ event, at: now(), dispatched: false });

  const publicCase = (k: RecoveryCase) => ({
    recovery_case_id: k.recovery_case_id, claim_id: k.claim_id, policy_id: k.policy_id, tenant_id: k.tenant_id,
    status: k.status, amount_paid_cents: k.amount_paid_cents,
    amount_recovered_cents: k.payments.filter((p) => p.reconciliation_status === 'cleared').reduce((s, p) => s + p.amount_cents, 0),
    amount_written_off_cents: k.amount_written_off_cents,
    net_realisable_value_cents: k.valuation?.net_realisable_value_cents ?? null,
    recommended_route: k.recommended_route ?? k.route ?? null, route: k.route ?? null, owner_id: k.owner_id ?? null,
    evidence: k.evidence, valuation: k.valuation ?? null, route_decision: k.route_decision ?? null,
    actions: k.actions, payments: k.payments, events: k.events,
    human_approval_required: true, automatic_adverse_action: false,
    created_at: k.created_at, updated_at: k.updated_at,
  });

  // 1.1 Create recovery case
  r.post('/', (req, res) => {
    const s = authorize(req, res, 'create_recovery_case'); if (!s) return;
    const b = req.body ?? {};
    if (!boundedReference(b.claim_id) || !positiveCents(b.amount_paid_cents) || typeof b.reason !== 'string' || !b.reason.trim()) {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'claim_id, reason and positive safe integer amount_paid_cents are required.' } });
    }
    const k: RecoveryCase = {
      recovery_case_id: nid('rcv'), claim_id: String(b.claim_id), policy_id: b.policy_id, tenant_id: s.tenant_id, scope_key: s.scope_key,
      status: 'open', amount_paid_cents: b.amount_paid_cents, reason: String(b.reason), notes: b.notes,
      route: b.initial_route, recommended_route: b.initial_route, owner_id: b.owner_id,
      evidence: [], actions: [], payments: [], amount_written_off_cents: 0, audit: [], events: [],
      created_at: now(), updated_at: now(),
    };
    for (const e of (b.evidence_ids ?? []) as string[]) k.evidence.push({ evidence_id: e, evidence_type: 'linked', source: 'insurer', added_by: s.user_id, added_at: now() });
    audit(k, s, 'recovery_case.created', { claim_id: k.claim_id, reason: k.reason, amount_paid_cents: k.amount_paid_cents });
    emit(k, 'recovery_case.created');
    cases.set(k.recovery_case_id, k);
    res.status(201).json(publicCase(k));
  });

  // 1.2 List recovery cases
  r.get('/', (req, res) => {
    const s = authorize(req, res, 'view_recovery_case'); if (!s) return;
    const q = req.query;
    let items = [...cases.values()].filter((k) => k.scope_key === s.scope_key);
    if (q.status) items = items.filter((k) => k.status === q.status);
    if (q.route) items = items.filter((k) => (k.recommended_route ?? k.route) === q.route);
    if (q.owner_id) items = items.filter((k) => k.owner_id === q.owner_id);
    if (q.min_amount_cents) items = items.filter((k) => k.amount_paid_cents >= Number(q.min_amount_cents));
    if (q.max_amount_cents) items = items.filter((k) => k.amount_paid_cents <= Number(q.max_amount_cents));
    const page = Math.max(1, Number(q.page ?? 1));
    const pageSize = Math.min(100, Math.max(1, Number(q.page_size ?? 25)));
    const total = items.length;
    items = items.slice((page - 1) * pageSize, page * pageSize);
    const view = s.access === 'summary' ? summaryCase : publicCase;
    res.json({ items: items.map(view), page, page_size: pageSize, total_count: total });
  });

  const getCase = (req: express.Request, res: express.Response, capability: Capability, allowClosed = false): { k: RecoveryCase; s: NonNullable<ReturnType<typeof authorize>> } | null => {
    const k = cases.get(String(req.params.id ?? req.params.recovery_case_id));
    // F-09: another insurer's case answers exactly like a missing one, before any role check.
    const who = subjectOf(req);
    if (!k || k.scope_key !== who.scope_key || k.tenant_id !== who.tenant_id) { res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Recovery case not found.' } }); return null; }
    const s = authorize(req, res, capability, k);
    if (!s) return null;
    if (!allowClosed && !['GET', 'HEAD'].includes(req.method) && ['closed_recovered', 'closed_written_off'].includes(k.status)) {
      res.status(409).json({ error: { code: 'RECOVERY_CASE_CLOSED', message: 'This recovery case is closed. No changes were recorded; reopening needs a separately reviewed process.' } }); return null;
    }
    return { k, s };
  };

  // Executives get aggregated value data, never raw evidence (RBAC 'summary').
  const summaryCase = (k: RecoveryCase) => ({
    recovery_case_id: k.recovery_case_id, claim_id: k.claim_id, tenant_id: k.tenant_id, status: k.status,
    amount_paid_cents: k.amount_paid_cents,
    amount_recovered_cents: k.payments.filter((p) => p.reconciliation_status === 'cleared').reduce((s, p) => s + p.amount_cents, 0),
    amount_written_off_cents: k.amount_written_off_cents,
    recommended_route: k.recommended_route ?? k.route ?? null,
    created_at: k.created_at, updated_at: k.updated_at,
  });

  // 1.3 Get recovery case
  r.get('/:id', (req, res) => {
    const got = getCase(req, res, 'view_recovery_case'); if (!got) return;
    res.json(got.s.access === 'summary' ? summaryCase(got.k) : publicCase(got.k));
  });

  // Signed read-only position: never joins a core sample recovery record.
  r.get('/:id/financial-position', (req, res) => {
    if (authUserOf(req)?.via !== 'token') return res.status(401).json({ error: { code: 'SIGNED_SESSION_REQUIRED', message: 'A signed-in session is required; no sample position is substituted.' } });
    const got = getCase(req, res, 'view_recovery_case'); if (!got) return;
    const amounts = financialAmounts(got.k);
    if (!amounts) return res.status(422).json({ error: { code: 'INVALID_RECOVERY_BALANCE', message: 'The recorded recovery balance needs source review; no position is supplied.' } });
    res.setHeader('Cache-Control', 'no-store');
    res.json({ schema_version: 1, mode: 'recorded_recovery_position', recovery_case_id: got.k.recovery_case_id,
      status: got.k.status, generated_at: now(), currency: 'unspecified', amounts, bank_cash_verified: false, production_ready: false,
      limitations: ['Current process-local recovery records only; restart loses this state. Not authoritative production persistence.',
        'Cleared means an independent matcher recorded references and the exact amount, not that original bank records were authenticated.',
        'Currency is not recorded by this legacy API. Do not combine currencies or infer ZAR from the interface.',
        'Write-offs, pending receipts and unallocated principal are not recovered cash, savings or a fee entitlement.',
        'Legal recoverability, custody, Finance mandates, insurer processing authority and release approval remain unverified.'] });
  });

  // 1.4 Update recovery case (non-financial fields)
  r.patch('/:id', (req, res) => {
    const got = getCase(req, res, 'create_recovery_case'); if (!got) return;
    const { k, s } = got;
    const b = req.body ?? {};
    if (b.status !== undefined && !['open', 'investigating'].includes(b.status)) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Generic updates allow open or investigating only. Use the authorised route and financial closure operations for other transitions.' } });
    for (const f of ['owner_id', 'route', 'status', 'notes'] as const) if (b[f] !== undefined) (k as unknown as Record<string, unknown>)[f] = b[f];
    audit(k, s, 'recovery_case.updated', { fields: Object.keys(b) });
    res.json(publicCase(k));
  });

  // 1.5 Add recovery evidence
  r.post('/:id/evidence', (req, res) => {
    const got = getCase(req, res, 'create_recovery_case'); if (!got) return;
    const { k, s } = got;
    const b = req.body ?? {};
    if (!b.evidence_type || !b.source) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'evidence_type and source are required.' } });
    const e: Evidence = { evidence_id: nid('evd'), evidence_type: String(b.evidence_type), source: String(b.source), document_id: b.document_id, description: b.description, hash: b.hash, added_by: s.user_id, added_at: now() };
    k.evidence.push(e);
    audit(k, s, 'recovery_case.evidence_added', { evidence_id: e.evidence_id, evidence_type: e.evidence_type });
    res.status(201).json(e);
  });

  const valuate = (b: Record<string, number | string | undefined>): Valuation => {
    const proceeds = Number(b.estimated_sale_proceeds_cents ?? 0);
    const costs = Number(b.legal_costs_cents ?? 0) + Number(b.auction_costs_cents ?? 0) + Number(b.outstanding_bond_cents ?? 0) + Number(b.arrears_cents ?? 0);
    const p = Number(b.probability_of_recovery ?? 0);
    const nrv = proceeds - costs;
    // Spec 1 section 1.6 pins this example: 1 500 000 proceeds, 4 500 000 costs,
    // p=0.15 -> expected -2 775 000 = NRV + p * proceeds.
    const expected = Math.round(nrv + p * proceeds);
    const recommended_route: Route = nrv < 0 || expected < 0 ? 'write_off' : p >= 0.5 ? 'civil_claim' : 'compensation_order';
    const confidence = p >= 0.6 ? 'high' : p >= 0.2 ? 'medium' : 'low';
    const reason = expected < 0
      ? 'Estimated recovery is materially below estimated legal and recovery costs.'
      : 'Expected recovery exceeds estimated costs; a human must still approve any route.';
    return {
      asset_type: b.asset_type as string | undefined, tenure_type: b.tenure_type as string | undefined,
      estimated_sale_proceeds_cents: proceeds, legal_costs_cents: Number(b.legal_costs_cents ?? 0),
      auction_costs_cents: Number(b.auction_costs_cents ?? 0), outstanding_bond_cents: Number(b.outstanding_bond_cents ?? 0),
      arrears_cents: Number(b.arrears_cents ?? 0), probability_of_recovery: p,
      time_to_recovery_months: b.time_to_recovery_months as number | undefined,
      net_realisable_value_cents: nrv, expected_value_cents: expected, recommended_route, confidence, reason,
      calculated_at: now(),
    };
  };

  // 1.6 Calculate recovery valuation
  r.post('/:id/valuation', (req, res) => {
    const got = getCase(req, res, 'recommend_recovery_route'); if (!got) return;
    const { k, s } = got;
    const v = valuate(req.body ?? {});
    k.valuation = v;
    audit(k, s, 'recovery_case.valuation_calculated', { net_realisable_value_cents: v.net_realisable_value_cents, expected_value_cents: v.expected_value_cents, recommended_route: v.recommended_route });
    res.json({ net_realisable_value_cents: v.net_realisable_value_cents, expected_value_cents: v.expected_value_cents, recommended_route: v.recommended_route, confidence: v.confidence, reason: v.reason });
  });

  // 1.7 Recommend recovery route (recommendation only; human approval always required)
  r.post('/:id/route-recommendation', (req, res) => {
    const got = getCase(req, res, 'recommend_recovery_route'); if (!got) return;
    const { k, s } = got;
    const v = k.valuation;
    const recommended: Route = v ? v.recommended_route : 'internal_review';
    const alternatives: Route[] = (['civil_claim', 'compensation_order', 'write_off', 'demand_letter'] as Route[]).filter((x) => x !== recommended).slice(0, 2);
    const reason = v
      ? v.expected_value_cents < 0
        ? 'Estimated recovery is below estimated costs, so writing off is recommended.'
        : 'Asset value is low, but a compensation order may be viable if the respondent has income or assets.'
      : 'No valuation yet; start with an internal review.';
    const evidence_gaps = ['employment_income', 'bank_account_ownership', 'asset_register'].filter((g) => !k.evidence.some((e) => e.evidence_type === g));
    k.recommended_route = recommended;
    audit(k, s, 'recovery_case.route_recommended', { recommended_route: recommended });
    emit(k, 'recovery_case.route_recommended');
    res.json({ recommended_route: recommended, alternative_routes: alternatives, reason, evidence_gaps, human_approval_required: true });
  });

  // 1.8 Approve recovery route. P0-3 / hard rule 1: the approver is the
  // signed-in session user (body approver_id ignored), and when the net
  // realisable or expected value is negative every route except write_off and
  // internal_review is blocked - the attempt is audited.
  r.post('/:id/route-approval', (req, res) => {
    const got = getCase(req, res, 'approve_recovery_route'); if (!got) return;
    const { k, s } = got;
    const b = req.body ?? {};
    if (!b.route || !b.decision) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'route and decision are required. The approver is taken from the signed-in session; approver_id in the body is ignored.' } });
    const v = k.valuation;
    if (b.decision === 'approve' && v && (v.net_realisable_value_cents < 0 || v.expected_value_cents < 0) && !['write_off', 'internal_review'].includes(String(b.route))) {
      audit(k, s, 'recovery_case.route_blocked_negative_nrv', { attempted_route: String(b.route), net_realisable_value_cents: v.net_realisable_value_cents, expected_value_cents: v.expected_value_cents });
      emit(k, 'recovery_case.route_blocked_negative_nrv');
      return res.status(422).json({ error: { code: 'NEGATIVE_NRV_BLOCKED', message: 'The estimated recovery is below the estimated cost, so this route cannot be approved. Only write-off or internal review is allowed.', net_realisable_value_cents: v.net_realisable_value_cents, expected_value_cents: v.expected_value_cents, allowed_routes: ['write_off', 'internal_review'] } });
    }
    k.route_decision = { route: b.route, decision: String(b.decision), approver_id: s.user_id, reason: b.reason, at: now() };
    if (b.decision === 'approve') { k.route = b.route; k.status = 'pursuing'; }
    audit(k, s, 'recovery_case.route_decision', { route: b.route, decision: b.decision });
    emit(k, 'recovery_case.route_approved');
    res.json(publicCase(k));
  });

  // 1.9 Create recovery action (never executes; approval always required)
  r.post('/:id/actions', (req, res) => {
    const got = getCase(req, res, 'create_recovery_case'); if (!got) return;
    const { k, s } = got;
    const b = req.body ?? {};
    if (!b.action_type) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'action_type is required.' } });
    const a: RecoveryAction = { action_id: nid('act'), action_type: String(b.action_type), recipient_type: b.recipient_type, channel: b.channel, template_id: b.template_id, scheduled_for: b.scheduled_for, status: 'pending_approval', approval_required: true };
    k.actions.push(a);
    k.status = 'pending_approval';
    audit(k, s, 'recovery_case.action_created', { action_id: a.action_id, action_type: a.action_type });
    emit(k, 'recovery_case.action_created');
    res.status(201).json(a);
  });

  // 1.10 Approve recovery action
  r.post('/:id/actions/:actionId/approval', (req, res) => {
    const got = getCase(req, res, 'approve_recovery_route'); if (!got) return;
    const { k, s } = got;
    const a = k.actions.find((x) => x.action_id === req.params.actionId);
    if (!a) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Recovery action not found.' } });
    const b = req.body ?? {};
    if (!b.decision) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'decision is required. The approver is taken from the signed-in session; approver_id in the body is ignored.' } });
    a.decision = { decision: String(b.decision), approver_id: s.user_id, reason: b.reason, at: now() };
    a.status = b.decision === 'approve' ? 'approved' : 'rejected';
    audit(k, s, 'recovery_case.action_decision', { action_id: a.action_id, decision: b.decision });
    emit(k, 'recovery_case.action_approved');
    res.json(a);
  });

  // 1.11 Record recovery payment (pending until reconciled)
  r.post('/:id/payments', (req, res) => {
    const got = getCase(req, res, 'record_recovery_payment'); if (!got) return;
    const { k, s } = got;
    const b = req.body ?? {};
    if (!boundedReference(b.payment_reference) || !positiveCents(b.amount_cents) || !validReceivedAt(b.received_at) || (b.bank_statement_id !== undefined && !boundedReference(b.bank_statement_id))) {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'A bounded source payment_reference, positive safe integer amount_cents and valid received_at with timezone are required. Optional bank_statement_id must be a bounded reference.' } });
    }
    const reference = b.payment_reference.trim();
    const bankStatement = b.bank_statement_id?.trim();
    // Conservative uniqueness in this process/tenant: no details from another case returned.
    // Caller must use a source-specific reference; aliases and cross-process identity remain unresolved.
    for (const otherCase of cases.values()) {
      if (otherCase.scope_key !== s.scope_key) continue;
      const existing = otherCase.payments.find(p => p.payment_reference === reference);
      if (!existing) continue;
      if (otherCase.recovery_case_id === k.recovery_case_id && existing.amount_cents === b.amount_cents && Date.parse(existing.received_at) === Date.parse(b.received_at) && existing.bank_statement_id === bankStatement) {
        return res.status(200).json(existing);
      }
      audit(k, s, 'recovery_case.payment_rejected', { reason: 'duplicate_or_conflicting_reference' });
      return res.status(409).json({ error: { code: 'PAYMENT_REFERENCE_CONFLICT', message: 'This source payment reference is already recorded or has conflicting details. Review original records; no additional receipt recorded.' } });
    }
    const reserved = reservedReceipts(k);
    if (reserved === null || reserved + BigInt(b.amount_cents) + BigInt(k.amount_written_off_cents) > BigInt(k.amount_paid_cents)) {
      audit(k, s, 'recovery_case.payment_rejected', { reason: 'principal_cap_or_invalid_state' });
      return res.status(422).json({ error: { code: 'RECOVERY_PRINCIPAL_EXCEEDED', message: 'Pending and cleared receipts plus written-off principal cannot exceed the recorded paid amount. Review the case amounts.' } });
    }
    const p: Payment = { payment_id: nid('pay'), payment_reference: reference, amount_cents: b.amount_cents, received_at: b.received_at, bank_statement_id: bankStatement, recorded_by: s.user_id, reconciliation_status: 'pending' };
    k.payments.push(p);
    audit(k, s, 'recovery_case.payment_received', { payment_id: p.payment_id, amount_cents: p.amount_cents, reconciliation_status: 'pending' });
    emit(k, 'recovery_case.payment_received');
    res.status(201).json(p);
  });

  // 1.12 Reconcile recovery payment (only cleared funds count as recovered)
  r.post('/:id/payments/:paymentId/reconcile', (req, res) => {
    const got = getCase(req, res, 'reconcile_recovery_payment'); if (!got) return;
    const { k, s } = got;
    const p = k.payments.find((x) => x.payment_id === req.params.paymentId);
    if (!p) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Payment not found.' } });
    const b = req.body ?? {};
    if (!p.recorded_by || p.recorded_by === s.user_id) {
      audit(k, s, 'recovery_case.payment_reconciliation_rejected', { payment_id: p.payment_id, reason: 'independent_recorder_required' });
      return res.status(403).json({ error: { code: 'INDEPENDENT_RECONCILER_REQUIRED', message: 'A different authorised user must reconcile the receipt. Missing legacy recorder identity requires source review.' } });
    }
    const statement = b.bank_statement_id ?? p.bank_statement_id;
    if (!boundedReference(statement) || !boundedReference(b.bank_statement_line_id) || !positiveCents(b.matched_amount_cents)) {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'A bank_statement_id, bank_statement_line_id and positive safe integer matched_amount_cents are required.' } });
    }
    const bankStatement = statement.trim(); const line = b.bank_statement_line_id.trim();
    if (b.matched_amount_cents !== p.amount_cents) return res.status(422).json({ error: { code: 'MATCH_AMOUNT_MISMATCH', message: 'The matched amount must equal this receipt. Partial or split allocations require separate reviewed implementation.' } });
    if (p.bank_statement_id && p.bank_statement_id !== bankStatement) return res.status(409).json({ error: { code: 'BANK_PROOF_CONFLICT', message: 'The statement reference conflicts with the recorded receipt.' } });
    const response = () => ({ payment_id: p.payment_id, reconciliation_status: p.reconciliation_status, amount_recovered_cents: p.amount_cents, ledger_status: 'recovered', matched_by: p.matched_by, bank_statement_id: p.matched_bank_statement_id, bank_statement_line_id: p.bank_statement_line_id, cleared_at: p.cleared_at });
    if (p.reconciliation_status === 'cleared') {
      if (p.bank_statement_line_id !== line || p.matched_bank_statement_id !== bankStatement) return res.status(409).json({ error: { code: 'BANK_PROOF_CONFLICT', message: 'A cleared receipt cannot be assigned a different bank record.' } });
      return res.json(response()); // Preserve original actor/time; no second event.
    }
    for (const other of cases.values()) {
      if (other.scope_key === s.scope_key && other.payments.some(payment => payment.reconciliation_status === 'cleared' && payment.matched_bank_statement_id === bankStatement && payment.bank_statement_line_id === line)) {
        audit(k, s, 'recovery_case.payment_reconciliation_rejected', { payment_id: p.payment_id, reason: 'bank_line_already_used' });
        return res.status(409).json({ error: { code: 'BANK_LINE_ALREADY_USED', message: 'That statement line has already been used for a receipt. No additional cash recognised.' } });
      }
    }
    const reserved = reservedReceipts(k);
    if (reserved === null || reserved + BigInt(k.amount_written_off_cents) > BigInt(k.amount_paid_cents)) return res.status(422).json({ error: { code: 'INVALID_RECOVERY_BALANCE', message: 'Review the case principal and receipt amounts before reconciliation.' } });
    p.reconciliation_status = 'cleared';
    p.matched_bank_statement_id = bankStatement; p.bank_statement_line_id = line;
    p.matched_by = s.user_id;
    p.cleared_at = now();
    audit(k, s, 'recovery_case.payment_cleared', { payment_id: p.payment_id, amount_cents: p.amount_cents, bank_statement_id: bankStatement, bank_statement_line_id: line });
    emit(k, 'recovery_case.payment_cleared');
    res.json(response());
  });

  // 1.13 Write off recovery case (human approval recorded)
  r.post('/:id/write-off', (req, res) => {
    const got = getCase(req, res, 'write_off_recovery'); if (!got) return;
    const { k, s } = got;
    const b = req.body ?? {};
    if (!isCents(b.amount_written_off_cents) || typeof b.reason !== 'string' || !b.reason.trim()) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'A nonnegative safe integer amount_written_off_cents and reason are required. The approver is taken from the signed-in session; approver_id in the body is ignored.' } });
    const reserved = reservedReceipts(k);
    if (reserved === null || reserved + BigInt(b.amount_written_off_cents) > BigInt(k.amount_paid_cents)) return res.status(422).json({ error: { code: 'RECOVERY_PRINCIPAL_EXCEEDED', message: 'Written-off principal plus pending/cleared receipts cannot exceed the recorded paid amount.' } });
    k.amount_written_off_cents = b.amount_written_off_cents;
    audit(k, s, 'recovery_case.written_off', { amount_written_off_cents: b.amount_written_off_cents, approver_id: s.user_id });
    emit(k, 'recovery_case.written_off');
    res.json(publicCase(k));
  });

  // 1.14 Close recovery case
  r.post('/:id/close', (req, res) => {
    const got = getCase(req, res, 'approve_recovery_route', true); if (!got) return;
    const { k, s } = got;
    const b = req.body ?? {};
    if (!['recovered', 'written_off'].includes(b.closure_reason)) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'closure_reason must be recovered or written_off. Only existing recorded amounts are used; request-body money cannot settle a balance.' } });
    const target = b.closure_reason === 'recovered' ? 'closed_recovered' : 'closed_written_off';
    if (['closed_recovered', 'closed_written_off'].includes(k.status)) {
      if (k.status === target) return res.json(publicCase(k)); // Fresh-key retry; retain original closure actor/time/events.
      return res.status(409).json({ error: { code: 'RECOVERY_CASE_CLOSED', message: 'The existing closure cannot be replaced by a different reason.' } });
    }
    const amounts = financialAmounts(k);
    if (!amounts || amounts.pending_receipts_cents !== 0 || amounts.unallocated_principal_cents !== 0
      || (b.closure_reason === 'recovered' ? amounts.written_off_cents !== 0 : amounts.written_off_cents <= 0)) {
      return res.status(422).json({ error: { code: 'RECOVERY_BALANCE_UNSETTLED', message: 'Closure requires zero pending receipts and unallocated principal. Recovered requires fully recorded-cleared principal without write-off; written_off requires a positive recorded write-off. No additional cash or write-off was recorded.' } });
    }
    k.status = target;
    audit(k, s, 'recovery_case.closed', { closure_reason: b.closure_reason, approver_id: s.user_id });
    emit(k, 'recovery_case.closed');
    res.json(publicCase(k));
  });

  // 1.15 Recovery audit trail (hash-chained; validity recomputed on read)
  r.get('/:id/audit', (req, res) => {
    const got = getCase(req, res, 'view_audit_log'); if (!got) return;
    // The audit trail is restricted to full-audit roles (compliance, legal, admin).
    if (got.s.access !== 'yes') return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Your role has limited audit access. Compliance can pull the full trail.' } });
    const { k } = got;
    let prev = 'GENESIS';
    let valid = true;
    for (const e of k.audit) {
      if (e.prev_hash !== prev || e.hash !== sha(JSON.stringify([e.prev_hash, e.seq, e.at, e.actor_role, e.actor_id, e.action, e.details]))) { valid = false; break; }
      prev = e.hash;
    }
    res.json({ recovery_case_id: k.recovery_case_id, chain_valid: valid, entries: k.audit });
  });

  return r;
}

// Test helper: reset in-memory state between test runs.
export function resetRecoveryStore() { cases.clear(); idempotency.clear(); seq = 0; }
