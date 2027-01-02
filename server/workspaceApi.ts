// Claims workspace APIs from Thabiso's spec 2 sections 2-6: claims, duplicate
// detection, evidence, adverse actions + appeals, and notification drafts.
// In-memory, sample data only. Same conventions as the recovery API:
// Idempotency-Key on mutations, X-Request-ID on responses, consistent error
// envelope, RBAC matrix + tenant object checks. POPIA pattern holds: checks
// recommend, humans decide; adverse actions need approval; appeals always
// available; notifications are DRAFTS ONLY - the app never sends SMS or email.

import express from 'express';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { accessOf, canAccessObject, DEMO_ROLE_MAP, type Access, type Capability, type SpecRole } from './rbacMatrix';
import { authUserOf } from './auth';
import { isCents, EVIDENCE_CLASSES, validSha256 } from './apiSafety';
import { runDuplicateCheck, type ClaimFacts } from '../src/lib/engine/crossClaimMatching';
import { renderDraft, wordingProblems, MESSAGE_TEMPLATES, type TemplateId, type TemplateVars } from './messageTemplates';
import { documentSetComplete, evaluateClock, extendDeadlineBusinessDays, MAX_PAUSE_BUSINESS_DAYS, pprDeadline, requiredDocumentsFor, validRequiredDocuments } from './pprClock';
import { corroborateDeath, type DeathEvidence, type EvidenceGroup } from '../src/lib/engine/deathCorroboration';
import { evaluatePolicyRisk, type PolicyFacts } from '../src/lib/engine/policyRisk';
import {
  scanPdfForEdits, dHashFromRgba, perceptualHashesSimilar, perceptualMatchFinding, dateConflictFindings, serialFindings,
  signatureReuseFindings, balanceMathFindings, type DocumentFinding, type DocDateFacts, type SerialFacts,
  type SignatureFact, type BankStatementFacts,
} from '../src/lib/engine/docForensics';
import { agentIntegrityScore, providerIntegrityScore, leaderboard, type AgentFacts, type ProviderFacts, type IntegrityScore } from '../src/lib/engine/integrityScores';
import { extractPdfText } from './documentClaimsParse';
import { assessExtractedDocuments, extractDocument, serialMismatchFindings, type ExtractedDocument } from '../src/lib/document-intelligence/extract';
import { strictBase64 } from './strictBase64';
import * as savings from './savingsLedger';
import { redactPii } from '../src/lib/voice/piiRedact';
import { resolveVoiceCommand, VOICE_COMMANDS } from '../src/lib/voice/voiceCommands';
import * as voiceStore from './voiceStore';
import { readState, writeState, stateExists, quarantineState } from './stateDb';

const KNOWN_ROLES: SpecRole[] = ['policyholder', 'beneficiary', 'agent', 'assessor', 'claims_manager', 'investigator', 'senior_investigator', 'head_of_recoveries', 'finance', 'compliance', 'legal', 'executive', 'insurer_admin', 'nahalabs_support'];
interface Subject { role: SpecRole; tenant_id: string; user_id: string }

// What the document reader made of an uploaded file, stored with the claim
// (item 3 of the live-pack fixes): the same reader the pack panel uses,
// never a second one. Absent when a document was registered by metadata only.
interface DocumentReading {
  document_type_read: string;
  fields: Record<string, string>;
  transactions: number;
  unread_labels: string[];
  pages_read?: number;
  chars_extracted?: number;
  error?: string;
  file_name?: string;
  /** Full transaction lines, so later uploads can re-run the same pack
   * checks the pack panel runs (statement arithmetic needs the amounts,
   * not just their count). */
  transaction_lines?: Array<{ date: string; description: string; amount: number; balance: number | null }>;
  invoice_line_amounts?: number[];
}
interface Claim {
  claim_id: string; tenant_id: string; policy_id: string; claim_type: string; status: string;
  deceased_person_id?: string; claimant_person_id?: string; date_of_death?: string;
  amount_claimed_cents: number; amount_approved_cents: number; amount_paid_cents: number;
  channel?: string; agent_id?: string; owner_id?: string;
  fraud_risk_score: number | null; duplicate_risk_score: number | null; evidence_strength_score: number | null;
  clock_status: string; clock_started_at: string | null; clock_due_at: string | null; clock_paused_at: string | null;
  required_documents: string[]; escalations_sent: string[];
  /** F-14: bumps on every edit; PATCH with If-Match / expected_version refuses a stale write. Missing = 1. */
  version?: number;
  pauses: { paused_at: string; business_days: number; reason: string; by: string }[];
  documents: { document_id: string; document_type: string; storage_reference?: string; sha256_hash?: string; uploaded_by?: string; reading?: DocumentReading }[];
  notes: { note_id: string; note_type: string; content: string; visibility: string; author_id: string; created_at: string }[];
  indicators: { indicator_id: string; rule_id: string; severity: string; status: string; summary: string }[];
  evidence_links: { evidence_id: string; link_type: string; indicator_id?: string }[];
  document_findings: DocumentFinding[];
  document_finding_reviews?: FindingReview[];
  document_finding_second_reviews?: FindingSecondReview[];
  consent_ids: string[];
  submitted_at: string; created_at: string; decided_at?: string; payment_instruction?: Record<string, unknown>;
}
interface CitationSnapshot { evidence_id: string; hash: string; evidence_class: string; document_id?: string }
interface FindingReview {
  review_id: string; tenant_id: string; claim_id: string; finding_id: string; finding_sha256: string; finding_snapshot: DocumentFinding;
  outcome: 'needs_source_check' | 'explained' | 'escalate_for_review'; reason: string; evidence_ids: string[]; citation_snapshots?: CitationSnapshot[];
  reviewed_by: string; reviewed_at: string; acknowledged_unverified: true; source_verified: false; receipt_sha256: string;
}
interface FindingSecondReview {
  second_review_id: string; tenant_id: string; claim_id: string; finding_id: string; review_id: string; review_receipt_sha256: string;
  outcome: 'agree_with_review' | 'request_reconciliation'; reason: string; reviewed_by: string; reviewed_at: string;
  acknowledged_unverified: true; source_verified: false; receipt_sha256: string;
}
interface DupCheck { duplicate_check_id: string; tenant_id: string; claim_id: string; check_scope: string[]; status: string; result?: ReturnType<typeof runDuplicateCheck>; created_at: string }
interface DupSignal { duplicate_signal_id: string; tenant_id: string; claim_id: string; duplicate_check_id: string; match_type: string; match_confidence: number; recommended_action: string; status: 'open' | 'resolved'; resolution?: { resolution: string; reason: string; reviewer_id: string; at: string } }
interface EvidenceItem { evidence_id: string; tenant_id: string; claim_id: string; evidence_type: string; source: string; document_id?: string; description?: string; evidence_class?: string; hash?: string; strength?: Record<string, unknown>; created_at: string }
interface AdverseAction { adverse_action_id: string; tenant_id: string; claim_id: string; action_type: string; reason_code: string; reason_text: string; evidence_ids: string[]; amount_cents?: number; proposed_by: string; status: 'proposed' | 'active' | 'rejected' | 'reversed'; expires_at?: string; approval?: { decision: string; approver_id: string; reason?: string; at: string }; automatic: false; appeal_available: true; created_at: string }
interface Appeal { appeal_id: string; tenant_id: string; claim_id: string; adverse_action_id: string; claimant_id: string; appeal_reason: string; status: 'received' | 'overturned' | 'upheld'; decision?: { outcome: string; reviewer_id: string; outcome_reason?: string; evidence_ids?: string[]; at: string }; created_at: string }
interface Notification { notification_id: string; tenant_id: string; claim_id: string; recipient_id: string; channel: string; template_id: string; language: string; status: string; rendered_body?: string; wording_warnings: string[]; approved_by?: string; approved_at?: string; approved_draft_sha256?: string; approval_receipt_sha256?: string; send_disabled: true; created_at: string }
interface AuditEvent { audit_id: string; tenant_id: string; claim_id: string; actor_id: string; action: string; details?: Record<string, unknown>; at: string }
// P1-5: document registry per tenant: perceptual hashes + doctor-signature
// facts recorded during document-findings runs, used for cross-claim checks.
interface DocRegistryEntry { entry_id: string; tenant_id: string; claim_id: string; document_label?: string; perceptual_hash?: string; signatures: SignatureFact[] }

const claims = new Map<string, Claim>();
const dupChecks = new Map<string, DupCheck>();
const dupSignals = new Map<string, DupSignal>();
const evidence = new Map<string, EvidenceItem>();
const adverseActions = new Map<string, AdverseAction>();
const appeals = new Map<string, Appeal>();
const notifications = new Map<string, Notification>();
const auditEvents = new Map<string, AuditEvent>();
const docRegistry = new Map<string, DocRegistryEntry>();
// P1-6: integrity scores per tenant, keyed kind:subject. Bands recommend only.
const riskScores = new Map<string, { tenant_id: string; kind: 'agent' | 'provider'; score: IntegrityScore; scored_at: string }>();
// Retain old receipts as untrusted legacy history; NEVER serve or infer authority from them.
const idem = new Map<string, { status: number; body: unknown }>();
interface ScopedWorkspaceReplay { version: 1; payload_sha256: string; response_sha256: string; status: number; body: unknown }
const scopedIdem = new Map<string, ScopedWorkspaceReplay>();
const REPLAY_CAPACITY = 10000;
const replayHash = (value: unknown) => createHash('sha256').update(JSON.stringify(value ?? null)).digest('hex');
const validReplayScope = (key: unknown): key is string => {
  if (typeof key !== 'string') return false;
  try {
    const scope: unknown = JSON.parse(key);
    return Array.isArray(scope) && scope.length === 7 && key === JSON.stringify(scope) && scope.every(v => typeof v === 'string' && v.length > 0 && v.length <= 1024)
      && ['account', 'sample'].includes(scope[0]) && KNOWN_ROLES.includes(scope[3])
      && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(scope[4]) && scope[5].startsWith('/');
  } catch { return false; }
};
function validScopedReplayEntries(value: unknown): value is [string, ScopedWorkspaceReplay][] {
  if (!Array.isArray(value)) return false;
  const seen = new Set<string>();
  return value.every(entry => {
    if (!Array.isArray(entry) || entry.length !== 2 || !validReplayScope(entry[0]) || seen.has(entry[0])) return false;
    seen.add(entry[0]);
    const r = entry[1];
    return r && typeof r === 'object' && r.version === 1 && Number.isInteger(r.status) && r.status >= 200 && r.status < 300
      && typeof r.payload_sha256 === 'string' && /^[a-f0-9]{64}$/.test(r.payload_sha256)
      && typeof r.response_sha256 === 'string' && Object.hasOwn(r, 'body') && replayHash(r.body) === r.response_sha256;
  });
}
let seq = 0;
const nid = (p: string) => `${p}_${(++seq).toString(36).padStart(8, '0')}`;
const now = () => new Date().toISOString();
const positiveCents = (n: unknown): n is number => isCents(n) && n > 0;
const boundedReference = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0 && v.length <= 256 && !/[\u0000-\u001f\u007f]/.test(v);
const MAX_NOTE_CHARS = 10_000;
const NOTE_VISIBILITY = new Set(['internal']);
// Bounded metadata registration, not an upload/original-content attestation.
const MAX_CLAIM_DOCUMENTS = 256;
type DocumentMetadata = { document_type: string; storage_reference?: string; sha256_hash?: string };
const validDocumentMetadata = (value: unknown): value is DocumentMetadata => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const d = value as Record<string, unknown>;
  return !Object.hasOwn(d, 'document_id') && boundedReference(d.document_type)
    && (d.storage_reference === undefined || boundedReference(d.storage_reference))
    && (d.sha256_hash === undefined || validSha256(d.sha256_hash));
};
const registeredDocument = (d: DocumentMetadata, user: string): Claim['documents'][number] => ({
  document_id: nid('doc'), document_type: d.document_type, uploaded_by: user,
  ...(d.storage_reference !== undefined ? { storage_reference: d.storage_reference } : {}),
  ...(d.sha256_hash !== undefined ? { sha256_hash: d.sha256_hash } : {}),
});
const FINDING_REVIEW_OUTCOMES = new Set(['needs_source_check', 'explained', 'escalate_for_review']);
const validFindingReviewReason = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0 && v.length <= 2000 && !/[\u0000-\u0008\u000b-\u001f\u007f]/.test(v);
const validStoredFinding = (f: unknown): f is DocumentFinding => recordValue(f) && boundedReference(f.finding_id) && boundedReference(f.kind)
  && typeof f.summary === 'string' && f.summary.length <= 16384 && recordValue(f.details) && typeof f.next_human_step === 'string'
  && typeof f.evidence_class === 'string' && EVIDENCE_CLASSES.has(f.evidence_class) && ['info', 'review', 'priority_review'].includes(String(f.severity))
  && Array.isArray(f.innocent_explanations) && f.innocent_explanations.every(x => typeof x === 'string');
const validFindingReviewHistory = (c: Claim): boolean => {
  if (!Array.isArray(c.document_findings) || c.document_findings.length > 10000 || !c.document_findings.every(validStoredFinding)) return false;
  const findingIds = new Set(c.document_findings.map(f => f.finding_id));
  if (findingIds.size !== c.document_findings.length) return false;
  const rows = c.document_finding_reviews;
  if (rows === undefined) return true;
  if (!Array.isArray(rows) || rows.length > 10000 || new Set(rows.map(r => r?.finding_id)).size !== rows.length || new Set(rows.map(r => r?.review_id)).size !== rows.length) return false;
  return rows.every(r => {
    if (!r || !boundedReference(r.review_id) || r.tenant_id !== c.tenant_id || r.claim_id !== c.claim_id || !boundedReference(r.finding_id)
      || !findingIds.has(r.finding_id) || !validStoredFinding(r.finding_snapshot) || r.finding_snapshot.finding_id !== r.finding_id
      || r.finding_sha256 !== replayHash(r.finding_snapshot) || !FINDING_REVIEW_OUTCOMES.has(r.outcome) || !validFindingReviewReason(r.reason)
      || !boundedReference(r.reviewed_by) || typeof r.reviewed_at !== 'string' || !Number.isFinite(Date.parse(r.reviewed_at))
      || r.acknowledged_unverified !== true || r.source_verified !== false || !Array.isArray(r.evidence_ids) || r.evidence_ids.length > 256
      || !r.evidence_ids.every(boundedReference) || new Set(r.evidence_ids).size !== r.evidence_ids.length) return false;
    // Absent means legacy/unknown. Never synthesise a review-time snapshot on read.
    if (r.citation_snapshots !== undefined && (!Array.isArray(r.citation_snapshots) || r.citation_snapshots.length !== r.evidence_ids.length
      || !r.citation_snapshots.every((e, i) => recordValue(e) && e.evidence_id === r.evidence_ids[i] && validEvidenceHash(e.hash)
        && typeof e.evidence_class === 'string' && EVIDENCE_CLASSES.has(e.evidence_class)
        && (e.document_id === undefined || boundedReference(e.document_id))
        && Object.keys(e).every(key => ['evidence_id', 'hash', 'evidence_class', 'document_id'].includes(key))))) return false;
    const { receipt_sha256, ...receipt } = r;
    return receipt_sha256 === replayHash(receipt);
  });
};
const validEvidenceHash = (v: unknown): v is string => typeof v === 'string' && /^sha256:/i.test(v) && validSha256(v);
// This compares caller-supplied metadata only: it does not read or authenticate bytes.
const claimedDigest = (value: unknown): string | null => validSha256(value) ? (value as string).replace(/^sha256:/i, '').toLowerCase() : null;
const validDocumentBinding = (e: { document_id?: unknown; hash?: unknown }, c: Claim): boolean => {
  if (e.document_id === undefined) return true; // Existing metadata-only evidence remains supported.
  if (!boundedReference(e.document_id) || !Array.isArray(c.documents)) return false;
  const matches = c.documents.filter(d => d && d.document_id === e.document_id);
  const digest = claimedDigest(e.hash);
  return matches.length === 1 && digest !== null && claimedDigest(matches[0].sha256_hash) === digest;
};
const usableEvidence = (e: EvidenceItem, c: Claim) => e.tenant_id === c.tenant_id && e.claim_id === c.claim_id
  && validEvidenceHash(e.hash) && typeof e.evidence_class === 'string' && EVIDENCE_CLASSES.has(e.evidence_class) && validDocumentBinding(e, c);
const SECOND_REVIEW_OUTCOMES = new Set(['agree_with_review', 'request_reconciliation']);
const validSecondReviewHistory = (c: Claim): boolean => {
  const rows = c.document_finding_second_reviews;
  if (rows === undefined) return true;
  if (!Array.isArray(rows) || rows.length > 10000 || new Set(rows.map(r => r?.review_id)).size !== rows.length || new Set(rows.map(r => r?.second_review_id)).size !== rows.length) return false;
  return rows.every(r => {
    const parent = c.document_finding_reviews?.find(p => p.review_id === r?.review_id);
    if (!r || !parent || !boundedReference(r.second_review_id) || r.tenant_id !== c.tenant_id || r.claim_id !== c.claim_id || r.finding_id !== parent.finding_id
      || r.review_receipt_sha256 !== parent.receipt_sha256 || !SECOND_REVIEW_OUTCOMES.has(r.outcome) || !validFindingReviewReason(r.reason)
      || !boundedReference(r.reviewed_by) || r.reviewed_by === parent.reviewed_by || typeof r.reviewed_at !== 'string' || !Number.isFinite(Date.parse(r.reviewed_at))
      || r.acknowledged_unverified !== true || r.source_verified !== false) return false;
    const { receipt_sha256, ...receipt } = r;
    return receipt_sha256 === replayHash(receipt);
  });
};
const validFindingHistories = (c: Claim) => validFindingReviewHistory(c) && validSecondReviewHistory(c);
const secondReviewSourceCurrent = (c: Claim, review: FindingReview): boolean => {
  const finding = c.document_findings.find(f => f.finding_id === review.finding_id);
  if (!finding || replayHash(finding) !== review.finding_sha256 || (review.evidence_ids.length && review.citation_snapshots === undefined)) return false;
  return (review.citation_snapshots ?? []).every(snapshot => {
    const e = evidence.get(snapshot.evidence_id);
    return !!e && e.evidence_id === snapshot.evidence_id && usableEvidence(e, c) && claimedDigest(e.hash) === claimedDigest(snapshot.hash)
      && e.evidence_class === snapshot.evidence_class && e.document_id === snapshot.document_id;
  });
};
const publicPaymentInstruction = (p: Record<string, unknown>) => ({
  payment_id: p.payment_id, beneficiary_id: p.beneficiary_id, amount_cents: p.amount_cents, payment_method: p.payment_method,
  ...(p.bank_account_token !== undefined ? { bank_account_token: p.bank_account_token } : {}),
  approved_by: p.approved_by, instructed_at: p.instructed_at, status: p.status,
});


function subjectOf(req: express.Request): Subject {
  const auth = authUserOf(req);
  if (auth) return { role: auth.user.role as SpecRole, tenant_id: auth.user.tenant_id, user_id: auth.user.user_id };
  const demoHeader = String(req.headers['x-nahashield-demo-role'] ?? '');
  const role = (DEMO_ROLE_MAP[demoHeader] ?? demoHeader) as SpecRole;
  // Sample mode (login off): the demo user header lets a walkthrough show the
  // two-person approve/review flow. A signed-in token always wins over this.
  const demoUser = String(req.headers['x-nahashield-demo-user'] ?? 'usr_demo');
  return { role: KNOWN_ROLES.includes(role) ? role : 'claims_manager', tenant_id: String(req.headers['x-tenant-id'] ?? 'ten_demo'), user_id: demoUser };
}

// Shared strict ID-discovery query; scope is never accepted as a query parameter.
function findingPickerQuery(q: express.Request['query']) {
  const numeric = (v: unknown, fallback: number, max: number): number | null => v === undefined ? fallback
    : typeof v === 'string' && /^[1-9][0-9]{0,5}$/.test(v) && Number(v) <= max ? Number(v) : null;
  const page = numeric(q.page, 1, 100000); const pageSize = numeric(q.page_size, 10, 25);
  if (Object.keys(q).some(k => !['q', 'page', 'page_size'].includes(k)) || page === null || pageSize === null
    || (q.q !== undefined && (typeof q.q !== 'string' || q.q.length > 256 || /[\u0000-\u001f\u007f]/.test(q.q)))) return null;
  return { page, pageSize, query: typeof q.q === 'string' ? q.q.trim().toLowerCase() : '' };
}

export function workspaceApiRoutes(): express.Router {
  const r = express.Router();

  r.use((req, res, next) => {
    res.setHeader('x-request-id', String(req.headers['x-request-id'] ?? `req_${randomUUID()}`));
    next();
  });
  r.use((req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    const key = String(req.headers['idempotency-key'] ?? '');
    const fail = (status: number, code: string, message: string) => res.status(status).json({ error: { code, message, request_id: res.getHeader('x-request-id') } });
    if (!key || key.length > 1024) return fail(400, 'IDEMPOTENCY_KEY_REQUIRED', 'A bounded Idempotency-Key is required.');
    // Keep existing finish-hook storage semantics visible: not atomic with acknowledgment,
    // crash-safe financial durability, or interprocess compare-and-swap (Prompt10 still gated).
    res.on('finish', () => { if (persistFile && res.statusCode < 500) persistWorkspaceState(); });
    const legacyKey = `${req.method} ${req.path} ${key}`;
    if (idem.has(legacyKey)) return fail(409, 'LEGACY_REPLAY_REVIEW_REQUIRED', 'This key has legacy replay history without trusted identity or payload binding. No response or additional action is supplied; review the original records.');
    const subject = subjectOf(req);
    const scope = JSON.stringify([authUserOf(req) ? 'account' : 'sample', subject.tenant_id, subject.user_id, subject.role, req.method, req.path, key]);
    if (!validReplayScope(scope)) return fail(400, 'INVALID_REPLAY_SCOPE', 'A valid request scope is required.');
    const digest = replayHash(req.body);
    const seen = scopedIdem.get(scope);
    if (seen) {
      if (seen.payload_sha256 !== digest) return fail(409, 'IDEMPOTENCY_CONFLICT', 'This key was already used with a different payload.');
      return res.status(seen.status).json(structuredClone(seen.body));
    }
    // Never expire or evict a successful workflow receipt and silently repeat its effect.
    if (scopedIdem.size + idem.size >= REPLAY_CAPACITY) return fail(503, 'REPLAY_CAPACITY_REVIEW_REQUIRED', 'Replay storage needs operator review. No old receipts were removed and no new action was performed.');
    const json = res.json.bind(res);
    res.json = ((body: unknown) => {
      if (res.statusCode >= 200 && res.statusCode < 300) {
        const snapshot: unknown = JSON.parse(JSON.stringify(body ?? null));
        scopedIdem.set(scope, { version: 1, payload_sha256: digest, response_sha256: replayHash(snapshot), status: res.statusCode, body: snapshot });
      }
      return json(body);
    }) as typeof res.json;
    next();
  });

  const err = (res: express.Response, status: number, code: string, message: string, details?: unknown) =>
    res.status(status).json({ error: { code, message, details, request_id: res.getHeader('x-request-id') } });

  // Every action writes an audit event (hard rule 7). GET /claims/:id/audit reads them back, tenant-scoped.
  const audit = (tenantId: string, claimId: string, actorId: string, action: string, details?: Record<string, unknown>): AuditEvent => {
    const e: AuditEvent = { audit_id: nid('aud'), tenant_id: tenantId, claim_id: claimId, actor_id: actorId, action, details, at: now() };
    auditEvents.set(e.audit_id, e);
    return e;
  };

  // PPR clock escalation: audit the event and create a neutral claimant DRAFT
  // (approval required; sending stays disabled by design).
  const escalateClock = (c: Claim, esc: string) => {
    c.escalations_sent.push(esc);
    audit(c.tenant_id, c.claim_id, 'system', `claim.clock_escalation.${esc}`, { clock_due_at: c.clock_due_at });
    if (esc === 'breached') return;
    const draft = renderDraft('claim_clock_update_v1', { insurer_name: 'Your insurer', claim_reference: c.claim_id, due_date: c.clock_due_at ?? undefined });
    const n: Notification = {
      notification_id: nid('ntf'), tenant_id: c.tenant_id, claim_id: c.claim_id, recipient_id: c.claimant_person_id ?? 'claimant',
      channel: 'sms', template_id: 'claim_clock_update_v1', language: 'en',
      status: draft.status, rendered_body: draft.body, wording_warnings: wordingProblems(draft.body),
      send_disabled: true, created_at: now(),
    };
    notifications.set(n.notification_id, n);
    audit(c.tenant_id, c.claim_id, 'system', 'claim.notification_drafted', { notification_id: n.notification_id, template_id: n.template_id, trigger: esc });
  };

  // Recompute clock state on read; fires each escalation threshold once. The
  // clock never resets automatically: only the document-set completion starts
  // it, and only an explicit pause/resume changes its course.
  const refreshClock = (c: Claim) => {
    const evaluation = evaluateClock(c, now());
    if (c.clock_status !== 'paused') c.clock_status = evaluation.status;
    for (const esc of evaluation.newEscalations) escalateClock(c, esc);
  };

  const authorize = (req: express.Request, res: express.Response, capabilities: Capability[], object?: { tenant_id: string }): (Subject & { access: Access }) | null => {
    const s = subjectOf(req);
    const best = capabilities.reduce<Access>((a, c) => {
      const order: Access[] = ['no', 'summary', 'limited', 'yes'];
      const cur = accessOf(s.role, c);
      return order.indexOf(cur) > order.indexOf(a) ? cur : a;
    }, 'no');
    if (best === 'no') { err(res, 403, 'FORBIDDEN', 'Your role does not have permission for this action.'); return null; }
    if (object && !canAccessObject(s.role, capabilities[0], object, s)) { err(res, 404, 'NOT_FOUND', 'Not found.'); return null; }
    return { ...s, access: best };
  };

  const citedEvidence = (value: unknown, c: Claim, res: express.Response, persisted = false): string[] | null => {
    if (!Array.isArray(value) || value.length > 256 || !value.every(boundedReference) || new Set(value).size !== value.length) {
      err(res, persisted ? 409 : 400, 'INVALID_EVIDENCE_REFERENCES', 'Evidence references must be a bounded unique list of record IDs.'); return null;
    }
    if (value.some(id => { const e = evidence.get(id); return !e || !usableEvidence(e, c); })) {
      err(res, persisted ? 409 : 422, 'EVIDENCE_REVIEW_REQUIRED', 'A referenced evidence record is unavailable or not usable for this claim. No decision was changed.'); return null;
    }
    return [...value];
  };

  const publicClaim = (c: Claim) => ({
    claim_id: c.claim_id, policy_id: c.policy_id, tenant_id: c.tenant_id, claim_type: c.claim_type, status: c.status,
    amount_claimed_cents: c.amount_claimed_cents, amount_approved_cents: c.amount_approved_cents, amount_paid_cents: c.amount_paid_cents,
    fraud_risk_score: c.fraud_risk_score, duplicate_risk_score: c.duplicate_risk_score, evidence_strength_score: c.evidence_strength_score,
    version: c.version ?? 1,
    clock_status: c.clock_status, clock_started_at: c.clock_started_at, clock_due_at: c.clock_due_at, required_documents: c.required_documents, owner_id: c.owner_id ?? null, agent_id: c.agent_id ?? null,
    indicators: c.indicators, documents: c.documents.map((d) => ({ ...d, storage_reference: undefined })), notes_count: c.notes.length,
    document_findings: c.document_findings,
    next_action: c.indicators.some((i) => i.status === 'open') ? 'review_duplicate_signal' : null,
    automatic_adverse_action: false, appeal_available: true,
    submitted_at: c.submitted_at, created_at: c.created_at, decided_at: c.decided_at ?? null,
  });

  // ---- 2. Claims API ----

  // Minimised signed discovery only; no sample fallback or claim-clock side effects.
  r.get('/finding-review-claims', (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!authUserOf(req)) return err(res, 401, 'SIGNED_SESSION_REQUIRED', 'Sign in to list workspace finding-review records.');
    const s = authorize(req, res, ['view_evidence']); if (!s) return;
    if (s.access !== 'yes') return err(res, 403, 'FORBIDDEN', 'Full evidence access is required.');
    const parsed = findingPickerQuery(req.query);
    if (!parsed) return err(res, 400, 'INVALID_PICKER_QUERY', 'Use a bounded ID query, positive page up to 100000 and page_size from 1 to 25. Scope comes only from the signed session.');
    const { page, pageSize, query } = parsed;
    const ids: string[] = [];
    for (const [key, c] of claims) {
      if (c?.tenant_id !== s.tenant_id) continue;
      if (!boundedReference(c.claim_id) || key !== c.claim_id) return err(res, 409, 'CLAIM_ID_REVIEW_REQUIRED', 'Workspace record identities need reconciliation. No identity was repaired.');
      if (canAccessObject(s.role, 'view_evidence', c, s) && c.claim_id.toLowerCase().includes(query)) ids.push(c.claim_id);
    }
    ids.sort(); const start = (page - 1) * pageSize;
    res.json({ items: ids.slice(start, start + pageSize).map(claim_id => ({ claim_id })), page, page_size: pageSize, total_count: ids.length, has_more: start + pageSize < ids.length });
  });

  // 2.1 Create claim
  r.post('/claims', (req, res) => {
    const s = authorize(req, res, ['submit_claim', 'escalate_claim', 'register_claim']); if (!s) return;
    const b = req.body ?? {};
    if (!b.policy_id || !positiveCents(b.amount_claimed_cents)) {
      return err(res, 400, 'VALIDATION_ERROR', 'One or more fields are invalid.', [{ field: 'amount_claimed_cents', issue: 'must_be_positive_integer' }]);
    }
    if (!boundedReference(b.claim_type)) return err(res, 400, 'INVALID_CLAIM_TYPE', 'claim_type must be a bounded nonblank string without control characters.');
    // Optional reference fields must be short text when given (an object here used to be stored as-is).
    for (const field of ['deceased_person_id', 'claimant_person_id', 'date_of_death', 'channel', 'agent_id'] as const) {
      if (b[field] !== undefined && b[field] !== null && !boundedReference(b[field])) return err(res, 400, 'VALIDATION_ERROR', 'One or more fields are invalid.', [{ field, issue: 'must_be_short_text' }]);
    }
    const documentInputs: unknown = b.documents === undefined ? [] : b.documents;
    if (!Array.isArray(documentInputs) || documentInputs.length > MAX_CLAIM_DOCUMENTS || !documentInputs.every(validDocumentMetadata)) return err(res, 400, 'INVALID_DOCUMENT_METADATA', 'documents must be an array of at most 256 valid registrations: bounded document_type, optional bounded storage_reference and full SHA-256 metadata; document_id is server-issued.');
    const additions: unknown = b.required_documents;
    if (additions !== undefined && !validRequiredDocuments(additions)) return err(res, 400, 'INVALID_REQUIRED_DOCUMENTS', 'required_documents must be a nonempty unique list of at most 256 bounded document types when supplied.');
    const claimType = b.claim_type.trim().toLowerCase();
    // Caller metadata may add requirements, never erase the existing template baseline.
    const requiredDocuments = [...new Set([...requiredDocumentsFor(claimType), ...(additions === undefined ? [] : additions as string[])])];
    if (!validRequiredDocuments(requiredDocuments)) return err(res, 400, 'INVALID_REQUIRED_DOCUMENTS', 'Combined baseline and additional document requirements exceed the technical bound.');
    const created = now();
    const initialDocs = documentInputs.map(d => registeredDocument(d, s.user_id));
    // P0-1: the PPR clock runs on SA business days and starts only once the
    // required document set is complete - not at claim creation.
    const setComplete = documentSetComplete(requiredDocuments, initialDocs.map((d) => d.document_type));
    const c: Claim = {
      claim_id: nid('clm'), tenant_id: s.tenant_id, policy_id: String(b.policy_id), claim_type: claimType, status: 'received',
      deceased_person_id: b.deceased_person_id, claimant_person_id: b.claimant_person_id, date_of_death: b.date_of_death,
      amount_claimed_cents: b.amount_claimed_cents, amount_approved_cents: 0, amount_paid_cents: 0,
      channel: b.channel, agent_id: b.agent_id,
      fraud_risk_score: null, duplicate_risk_score: null, evidence_strength_score: null,
      clock_status: setComplete ? 'running' : 'waiting_documents',
      clock_started_at: setComplete ? created : null,
      clock_due_at: setComplete ? pprDeadline(created).toISOString() : null,
      clock_paused_at: null,
      required_documents: requiredDocuments, escalations_sent: [], pauses: [],
      documents: initialDocs,
      notes: [], indicators: [], evidence_links: [], document_findings: [], consent_ids: b.consent_id ? [String(b.consent_id)] : [],
      submitted_at: created, created_at: created,
    };
    claims.set(c.claim_id, c);
    audit(c.tenant_id, c.claim_id, s.user_id, 'claim.created', { claim_type: c.claim_type, amount_claimed_cents: c.amount_claimed_cents, clock_status: c.clock_status });
    if (setComplete) audit(c.tenant_id, c.claim_id, s.user_id, 'claim.clock_started', { reason: 'required_documents_complete', clock_due_at: c.clock_due_at });
    res.status(201).json(publicClaim(c));
  });

  // 2.3 List claims (filter in the store, not after loading)
  r.get('/claims', (req, res) => {
    const s = authorize(req, res, ['view_own_claim']); if (!s) return;
    const q = req.query;
    let items = [...claims.values()].filter((c) => c.tenant_id === s.tenant_id);
    // CT-LOCAL-03: own-only roles list their own claims, never the tenant's whole book.
    if (OWN_ONLY_ROLES.has(s.role)) items = items.filter((c) => ownClaimLink(c, s));
    for (const c of items) refreshClock(c);
    if (q.status) items = items.filter((c) => c.status === q.status);
    if (q.clock_status) items = items.filter((c) => c.clock_status === q.clock_status);
    if (q.owner_id) items = items.filter((c) => c.owner_id === q.owner_id);
    if (q.agent_id) items = items.filter((c) => c.agent_id === q.agent_id);
    if (q.risk_level) items = items.filter((c) => (c.duplicate_risk_score ?? 0) >= (q.risk_level === 'high' ? 85 : q.risk_level === 'medium' ? 70 : 0) && (q.risk_level === 'low' ? (c.duplicate_risk_score ?? 0) < 70 : true));
    if (q.min_amount_cents) items = items.filter((c) => c.amount_claimed_cents >= Number(q.min_amount_cents));
    if (q.max_amount_cents) items = items.filter((c) => c.amount_claimed_cents <= Number(q.max_amount_cents));
    if (q.submitted_from) items = items.filter((c) => c.submitted_at >= String(q.submitted_from));
    if (q.submitted_to) items = items.filter((c) => c.submitted_at <= String(q.submitted_to) + 'T23:59:59Z');
    const sort = String(q.sort ?? 'submitted_at');
    const dir = q.order === 'asc' ? 1 : -1;
    items.sort((a, b) => dir * String((a as unknown as Record<string, unknown>)[sort] ?? '').localeCompare(String((b as unknown as Record<string, unknown>)[sort] ?? '')));
    const page = Math.max(1, Number(q.page ?? 1));
    const pageSize = Math.min(100, Math.max(1, Number(q.page_size ?? 25)));
    const total = items.length;
    items = items.slice((page - 1) * pageSize, page * pageSize);
    res.json({ items: items.map(publicClaim), page, page_size: pageSize, total_count: total });
  });

  // CT-LOCAL-03: view_own_claim means the person's OWN claim. For the own-only account roles
  // (policyholder, beneficiary, agent) the tenant check alone is not sufficient: the claim must
  // actually belong to them (owner of record, or the claim's agent). The denial looks exactly
  // like an absent claim, so nothing about the claim's existence leaks.
  const OWN_ONLY_ROLES = new Set<SpecRole>(['policyholder', 'beneficiary', 'agent']);
  const ownClaimLink = (c: Claim, viewer: Subject): boolean =>
    c.owner_id === viewer.user_id || (viewer.role === 'agent' && c.agent_id === viewer.user_id);
  const getClaim = (req: express.Request, res: express.Response, caps: Capability[], updateClock = true): { c: Claim; s: Subject & { access: Access } } | null => {
    const c = claims.get(String(req.params.claimId ?? req.params.id));
    // F-09: another insurer's claim answers exactly like a missing one, before any role check.
    if (!c || c.tenant_id !== subjectOf(req).tenant_id) { err(res, 404, 'NOT_FOUND', 'Claim not found.'); return null; }
    // Read scope only: write endpoints keep the existing same-tenant 403 convention (a wrong-role
    // writer is told the action is forbidden, not that the claim exists).
    if (caps.includes('view_own_claim') && OWN_ONLY_ROLES.has(subjectOf(req).role) && !ownClaimLink(c, subjectOf(req))) { err(res, 404, 'NOT_FOUND', 'Claim not found.'); return null; }
    const s = authorize(req, res, caps, c);
    if (s && updateClock) refreshClock(c);
    return s ? { c, s } : null;
  };

  // P1-3 (Test 3): death corroboration across the tenant's own records.
  // >=2 independent evidence groups to corroborate; conflicts open
  // human-review indicators; never a verdict, never "fake death".
  const DOC_GROUPS: Record<string, EvidenceGroup> = {
    death_certificate: 'medical', doctor_letter: 'medical', hospital_record: 'medical',
    mortuary_register: 'mortuary', funeral_parlour_confirmation: 'mortuary',
    police_report: 'police', saps_entry: 'police',
    community_letter: 'community', employer_confirmation: 'community', family_statement: 'community',
    bank_statement: 'financial', estate_account: 'financial',
    rica_record: 'telecom', network_deregistration: 'telecom',
  };
  r.post('/claims/:claimId/death-corroboration', (req, res) => {
    const got = getClaim(req, res, ['raise_indicator', 'view_claim_indicators']); if (!got) return;
    const { c, s } = got;
    const evidenceItems: DeathEvidence[] = [];
    for (const d of c.documents) {
      const g = DOC_GROUPS[d.document_type];
      if (g) evidenceItems.push({ evidence_id: d.document_id, group: g, source: d.document_type, description: `${d.document_type} on file`, death_certificate_hash: d.sha256_hash });
    }
    for (const link of c.evidence_links) {
      const e = evidence.get(link.evidence_id);
      if (!e) continue;
      const g = DOC_GROUPS[e.evidence_type];
      if (g) evidenceItems.push({ evidence_id: e.evidence_id, group: g, source: e.source, description: e.description ?? e.evidence_type, death_certificate_hash: e.hash });
    }
    // Cross-claim correlation inside this tenant only.
    const others = [...claims.values()].filter((o) => o.tenant_id === c.tenant_id && o.claim_id !== c.claim_id);
    const myCertHashes = new Set(evidenceItems.map((e) => e.death_certificate_hash).filter(Boolean));
    const sameCert = others.filter((o) => o.documents.some((d) => d.sha256_hash && myCertHashes.has(d.sha256_hash))).map((o) => o.claim_id);
    const sameMortuary = others.filter((o) => o.documents.some((d) => d.document_type === 'mortuary_register' && c.documents.some((m) => m.document_type === 'mortuary_register' && m.storage_reference && m.storage_reference === d.storage_reference))).map((o) => o.claim_id);
    const result = corroborateDeath(
      {
        claim_id: c.claim_id, deceased_person_id: c.deceased_person_id ?? '', date_of_death: c.date_of_death,
        other_claims: others.map((o) => ({ claim_id: o.claim_id, deceased_person_id: o.deceased_person_id ?? '' })),
        post_death_activity: [], // sample feeds surface through the telecom engine; none claim live data
      },
      evidenceItems,
      { same_certificate_hash: sameCert, same_mortuary: sameMortuary },
    );
    for (const conflict of result.conflicts) {
      c.indicators.push({ indicator_id: nid('ind'), rule_id: 'DC-' + conflict.kind.toUpperCase().replace(/_/g, '-'), severity: 'review', status: 'open', summary: `${conflict.summary} ${conflict.innocent_explanations[0] ?? ''}`.trim() });
    }
    audit(c.tenant_id, c.claim_id, s.user_id, 'claim.death_corroboration_run', { status: result.status, independent_group_count: result.independent_group_count, conflict_count: result.conflicts.length });
    res.json({
      claim_id: c.claim_id, ...result,
      evidence_class_note: 'Each contributing item keeps its own evidence class; this assessment is an Inference, never a Verified Fact.',
      next_human_step: result.human_review_required ? 'A person works the review tasks before the claim moves.' : 'A person may proceed; corroboration is recorded in the timeline.',
    });
  });

  // P1-4 (Tests 4, 12): consent / insurable-interest / coordinated-harm
  // indicators. Body facts merge over claim-derived facts. Every indicator
  // is a lead with innocent explanations; the claim is never blocked here.
  r.post('/claims/:claimId/policy-risk-indicators', (req, res) => {
    const got = getClaim(req, res, ['raise_indicator', 'view_claim_indicators']); if (!got) return;
    const { c, s } = got;
    const b = (req.body ?? {}) as Partial<PolicyFacts>;
    const sameDeceased = c.deceased_person_id
      ? [...claims.values()].filter((o) => o.tenant_id === c.tenant_id && o.claim_id !== c.claim_id && o.deceased_person_id === c.deceased_person_id).length
      : 0;
    const facts: PolicyFacts = {
      claim_id: c.claim_id,
      date_of_death: c.date_of_death,
      other_policies_on_deceased: sameDeceased,
      consent_captured: c.consent_ids.length > 0,
      ...Object.fromEntries(Object.entries(b).filter(([, v]) => v !== undefined)),
    } as PolicyFacts;
    const { indicators, never_a_verdict } = evaluatePolicyRisk(facts);
    for (const ind of indicators) {
      c.indicators.push({ indicator_id: nid('ind'), rule_id: ind.rule_id, severity: ind.severity, status: 'open', summary: `${ind.flag} ${ind.innocent_explanations[0] ?? ''}`.trim() });
    }
    audit(c.tenant_id, c.claim_id, s.user_id, 'claim.policy_indicators_run', { indicator_count: indicators.length, rule_ids: indicators.map((i) => i.rule_id) });
    res.json({ claim_id: c.claim_id, indicators, never_a_verdict, automatic_adverse_action: false, next_human_step: indicators.length ? 'A person works each indicator as a lead, starting with any priority_review.' : 'No indicators; a person may proceed.' });
  });

  // P1-5 (Test 6): document and media forensics. Findings are leads; the
  // claim is never held or decided here.
  r.post('/claims/:claimId/document-findings', (req, res) => {
    const got = getClaim(req, res, ['raise_indicator'], false); if (!got) return;
    const { c, s } = got;
    if (s.access !== 'yes') return err(res, 403, 'FORBIDDEN', 'Full finding-generation access is required.');
    const b: unknown = req.body;
    if (!validDocFindingsInput(b)) return err(res, 400, 'INVALID_FINDINGS_INPUT', 'Supply at least one supported, bounded document check with valid metadata, bytes/pixels or signed safe-integer statement amounts.');
    if (b.signature_facts?.some(f => f.claim_id !== c.claim_id)) return err(res, 422, 'FINDINGS_CLAIM_MISMATCH', 'Supplied signature facts must describe this claim. Cross-claim comparison uses retained same-tenant registrations.');
    if (!Array.isArray(c.document_findings) || (b.doc_dates?.document_date_of_death !== undefined && !validDateOnly(c.date_of_death))
      || (b.doc_dates?.document_issue_date !== undefined && (typeof c.submitted_at !== 'string' || !Number.isFinite(Date.parse(c.submitted_at))))) return err(res, 409, 'CLAIM_FACT_REVIEW_REQUIRED', 'Retained claim facts need review before recording new findings.');
    for (const o of docRegistry.values()) {
      if (o?.tenant_id !== c.tenant_id) continue;
      const parent = claims.get(o.claim_id);
      if (!parent || parent.tenant_id !== c.tenant_id || !boundedReference(o.entry_id) || !validSignatureFacts(o.signatures)
        || o.signatures.some(f => f.claim_id !== o.claim_id) || (o.perceptual_hash !== undefined && (typeof o.perceptual_hash !== 'string' || !/^[0-9a-f]{16}$/i.test(o.perceptual_hash)))) return err(res, 409, 'FINDINGS_REGISTRY_REVIEW_REQUIRED', 'Retained document comparison metadata needs review. No finding or clock change was made.');
    }
    const { findings, entry, error } = runDocumentFindings(c, b);
    if (error) return err(res, 400, error.code, error.message);
    refreshClock(c);
    c.document_findings.push(...findings);
    docRegistry.set(entry.entry_id, entry);
    audit(c.tenant_id, c.claim_id, s.user_id, 'claim.document_findings_run', { finding_count: findings.length, kinds: [...new Set(findings.map((f) => f.kind))], registry_entry_id: entry.entry_id });
    res.json({ claim_id: c.claim_id, findings, perceptual_hash: entry.perceptual_hash ?? null, method: 'caller_supplied_document_checks_v2', content_hash_verified: false, source_authenticated: false, human_review_required: true, automatic_adverse_action: false, limitation: 'Caller-supplied metadata and bytes are unverified inputs; findings are inferences, not authenticated originals, independent corroboration or adjudication.', next_human_step: findings.length ? 'A person works each finding as a lead, starting with any priority_review.' : 'No inconsistencies found by the checks that were run.' });
  });

  // Discovery of existing citation candidates only, never verification or reservation.
  r.get('/claims/:claimId/finding-review-evidence', (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!authUserOf(req)) return err(res, 401, 'SIGNED_SESSION_REQUIRED', 'Sign in to find citation record IDs.');
    const got = getClaim(req, res, ['view_evidence'], false); if (!got) return;
    const { c, s } = got;
    if (s.access !== 'yes') return err(res, 403, 'FORBIDDEN', 'Full evidence access is required.');
    if (c.claim_id !== req.params.claimId || !boundedReference(c.claim_id)) return err(res, 409, 'CLAIM_ID_REVIEW_REQUIRED', 'Workspace record identity needs reconciliation.');
    const parsed = findingPickerQuery(req.query);
    if (!parsed) return err(res, 400, 'INVALID_PICKER_QUERY', 'Use a bounded ID query, positive page up to 100000 and page_size from 1 to 25. Claim and tenant scope cannot be overridden.');
    const { page, pageSize, query } = parsed; const ids: string[] = [];
    for (const [key, e] of evidence) {
      if (e?.tenant_id !== c.tenant_id || e.claim_id !== c.claim_id) continue;
      // Check the whole scoped set before filtering: no partial list hides a bad row.
      if (!boundedReference(e.evidence_id) || key !== e.evidence_id || !usableEvidence(e, c)) return err(res, 409, 'EVIDENCE_REVIEW_REQUIRED', 'Retained citation metadata needs reconciliation. No partial list or repair was supplied. Manual citations are still rechecked when saving.');
      if (e.evidence_id.toLowerCase().includes(query)) ids.push(e.evidence_id);
    }
    ids.sort(); const start = (page - 1) * pageSize;
    res.json({ claim_id: c.claim_id, items: ids.slice(start, start + pageSize).map(evidence_id => ({ evidence_id })), page, page_size: pageSize, total_count: ids.length, has_more: start + pageSize < ids.length, source_verified: false });
  });

  // Human lead annotations only: never evidence authentication or a claim decision.
  r.get('/claims/:claimId/document-finding-reviews', (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!authUserOf(req)) return err(res, 401, 'SIGNED_SESSION_REQUIRED', 'Sign in to view finding reviews.');
    const got = getClaim(req, res, ['view_evidence'], false); if (!got) return;
    const { c, s } = got;
    if (s.access !== 'yes') return err(res, 403, 'FORBIDDEN', 'Full evidence access is required.');
    if (!validFindingHistories(c)) return err(res, 409, 'FINDING_HISTORY_REVIEW_REQUIRED', 'Retained findings or review history need reconciliation. No history was changed.');
    const reviewsById = new Map((c.document_finding_reviews ?? []).map(r => [r.finding_id, r]));
    const items = c.document_findings.map(finding => {
      const review = reviewsById.get(finding.finding_id) ?? null;
      const second_review = c.document_finding_second_reviews?.find(r => r.review_id === review?.review_id) ?? null;
      return { finding, review, review_state: !review ? 'not_reviewed' : review.finding_sha256 === replayHash(finding) ? 'recorded' : 'source_changed', second_review,
        can_record_second_review: !!review && !second_review && accessOf(s.role, 'raise_indicator') === 'yes' && s.user_id !== review.reviewed_by && secondReviewSourceCurrent(c, review) };
    });
    res.json({ claim_id: c.claim_id, items, can_record_review: accessOf(s.role, 'raise_indicator') === 'yes', source_verified: false, automatic_adverse_action: false });
  });
  // Disposable read-only worksheet, not a persisted/canonical report or custody seal.
  r.get('/claims/:claimId/document-finding-worksheet', (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!authUserOf(req)) return err(res, 401, 'SIGNED_SESSION_REQUIRED', 'Sign in to prepare a finding worksheet.');
    const got = getClaim(req, res, ['view_evidence'], false); if (!got) return;
    const { c, s } = got;
    if (s.access !== 'yes') return err(res, 403, 'FORBIDDEN', 'Full evidence access is required.');
    if (!validFindingHistories(c)) return err(res, 409, 'FINDING_HISTORY_REVIEW_REQUIRED', 'Retained findings or review history need reconciliation. No history was changed.');
    // Technical bounds, not insurer policy. Never silently omit part of a dossier.
    if (c.document_findings.length > 256 || (c.document_finding_reviews ?? []).reduce((n, r) => n + r.evidence_ids.length, 0) > 1024) return err(res, 413, 'WORKSHEET_TOO_LARGE', 'This draft exceeds the worksheet bound. A complete larger-dossier workflow is required; nothing was truncated.');
    const reviewsById = new Map((c.document_finding_reviews ?? []).map(r => [r.finding_id, r]));
    const items = c.document_findings.map(finding => {
      const review = reviewsById.get(finding.finding_id) ?? null;
      const citations = (review?.evidence_ids ?? []).map(evidence_id => {
        const e = evidence.get(evidence_id);
        const snapshot = review?.citation_snapshots?.find(v => v.evidence_id === evidence_id);
        const available = e && e.evidence_id === evidence_id && usableEvidence(e, c);
        // Compare only the minimised registered hash/class/document reference, never original bytes.
        const comparison = !available ? 'unavailable' : !snapshot ? 'not_captured'
          : claimedDigest(e.hash) === claimedDigest(snapshot.hash) && e.evidence_class === snapshot.evidence_class && e.document_id === snapshot.document_id ? 'unchanged_metadata' : 'metadata_changed';
        return { evidence_id, availability: available ? 'available_metadata' as const : 'unavailable' as const, comparison,
          ...(available ? { hash: e.hash, evidence_class: e.evidence_class, ...(e.document_id === undefined ? {} : { document_id: e.document_id }) } : {}),
          ...(snapshot ? { review_metadata: snapshot } : {}) };
      });
      return { finding, review, review_state: !review ? 'not_reviewed' : review.finding_sha256 === replayHash(finding) ? 'recorded' : 'source_changed', citations,
        second_review: c.document_finding_second_reviews?.find(r => r.review_id === review?.review_id) ?? null };
    });
    const worksheet = {
      schema_version: 1, status: 'draft_only', claim_id: c.claim_id, prepared_by: s.user_id, generated_at: now(),
      counts: { findings: items.length, not_reviewed: items.filter(i => i.review_state === 'not_reviewed').length,
        recorded: items.filter(i => i.review_state === 'recorded').length, source_changed: items.filter(i => i.review_state === 'source_changed').length,
        unavailable_citations: items.reduce((n, i) => n + i.citations.filter(e => e.availability === 'unavailable').length, 0) },
      items, source_verified: false, final_report: false, automatic_adverse_action: false,
      limitations: [
        'DRAFT finding-review worksheet only, not a final insurer report or court-ready submission.',
        'Findings are unverified leads; explained reviews do not authenticate a source or decide a claim.',
        'Current citation metadata is compared with captured review-time hash/class/document-reference metadata when present. Legacy reviews are not backfilled. Unavailable citations retain historical metadata only, never foreign replacement metadata. Neither snapshot authenticates original bytes or detects changes to unrecorded metadata fields.',
        'Source changes require reconciliation. Original reviewer snapshots and local receipt hashes are retained, not independent signatures or a custody record.',
        'This subset omits other feature contributions, financial reconciliation, originals, disclosure review, legal review and required signatures. It is not complete report coverage.',
        'This worksheet is not persisted or sealed. Preparation time is not a source event time; later downloads can differ. No claim, clock, review or audit state is changed.',
      ],
    };
    const encoded = JSON.stringify(worksheet);
    if (Buffer.byteLength(encoded, 'utf8') > 4 * 1024 * 1024) return err(res, 413, 'WORKSHEET_TOO_LARGE', 'The complete worksheet exceeds the four MiB technical bound. Nothing was truncated.');
    res.type('application/json').send(encoded);
  });
  r.post('/claims/:claimId/document-findings/:findingId/review', (req, res) => {
    if (!authUserOf(req)) return err(res, 401, 'SIGNED_SESSION_REQUIRED', 'Sign in to record a finding review.');
    const got = getClaim(req, res, ['raise_indicator'], false); if (!got) return;
    const { c, s } = got;
    if (s.access !== 'yes') return err(res, 403, 'FORBIDDEN', 'Full finding-review access is required.');
    const b = req.body ?? {};
    if (!FINDING_REVIEW_OUTCOMES.has(b.outcome) || !validFindingReviewReason(b.reason) || b.acknowledged_unverified !== true) return err(res, 400, 'INVALID_FINDING_REVIEW', 'Choose a review outcome, give a reason up to 2000 characters, and acknowledge that this does not verify the source.');
    if (!validFindingHistories(c)) return err(res, 409, 'FINDING_HISTORY_REVIEW_REQUIRED', 'Retained findings or review history need reconciliation. No history was changed.');
    const finding = c.document_findings.find(f => f.finding_id === req.params.findingId);
    if (!finding) return err(res, 404, 'FINDING_NOT_FOUND', 'Finding not found on this claim.');
    const citations = citedEvidence(b.evidence_ids === undefined ? [] : b.evidence_ids, c, res); if (!citations) return;
    const reason = b.reason.trim(); const hash = replayHash(finding);
    const seen = c.document_finding_reviews?.find(r => r.finding_id === finding.finding_id);
    if (seen) {
      if (seen.finding_sha256 === hash && seen.reviewed_by === s.user_id && seen.outcome === b.outcome && seen.reason === reason
        && JSON.stringify(seen.evidence_ids) === JSON.stringify(citations)) return res.json({ review: seen, automatic_adverse_action: false });
      return err(res, 409, 'FINDING_REVIEW_ALREADY_RECORDED', 'The original review is retained. Changed source or review intent requires reconciliation, not overwrite.');
    }
    const receipt = {
      review_id: nid('fvr'), tenant_id: c.tenant_id, claim_id: c.claim_id, finding_id: finding.finding_id,
      finding_sha256: hash, finding_snapshot: structuredClone(finding), outcome: b.outcome as FindingReview['outcome'], reason,
      evidence_ids: citations, citation_snapshots: citations.map(evidence_id => {
        const e = evidence.get(evidence_id)!; // citedEvidence validated same-claim metadata synchronously above.
        return { evidence_id, hash: e.hash!, evidence_class: e.evidence_class!, ...(e.document_id === undefined ? {} : { document_id: e.document_id }) };
      }), reviewed_by: s.user_id, reviewed_at: now(), acknowledged_unverified: true as const, source_verified: false as const,
    };
    const recorded: FindingReview = { ...receipt, receipt_sha256: replayHash(receipt) };
    (c.document_finding_reviews ??= []).push(recorded);
    audit(c.tenant_id, c.claim_id, s.user_id, 'claim.document_finding_reviewed', { review_id: recorded.review_id, finding_id: finding.finding_id, finding_sha256: hash, receipt_sha256: recorded.receipt_sha256, outcome: recorded.outcome, evidence_ids: citations });
    res.status(201).json({ review: recorded, automatic_adverse_action: false });
  });

  // Independent annotation of the retained lead review; never a financial/report release approval.
  r.post('/claims/:claimId/document-findings/:findingId/second-review', (req, res) => {
    if (!authUserOf(req)) return err(res, 401, 'SIGNED_SESSION_REQUIRED', 'Sign in to record an independent second review.');
    const got = getClaim(req, res, ['raise_indicator'], false); if (!got) return;
    const { c, s } = got;
    if (s.access !== 'yes') return err(res, 403, 'FORBIDDEN', 'Full finding-review access is required.');
    const b = req.body ?? {};
    if (!SECOND_REVIEW_OUTCOMES.has(b.outcome) || !validFindingReviewReason(b.reason) || b.acknowledged_unverified !== true) return err(res, 400, 'INVALID_SECOND_REVIEW', 'Choose a second-review outcome, give a reason up to 2000 characters and acknowledge the source remains unverified.');
    if (!validFindingHistories(c)) return err(res, 409, 'FINDING_HISTORY_REVIEW_REQUIRED', 'Retained review history needs reconciliation. Nothing was repaired.');
    const parent = c.document_finding_reviews?.find(r => r.finding_id === req.params.findingId);
    if (!parent) return err(res, 409, 'FIRST_REVIEW_REQUIRED', 'A retained first review on this claim is required.');
    if (parent.reviewed_by === s.user_id) return err(res, 403, 'INDEPENDENT_REVIEWER_REQUIRED', 'A different signed-in reviewer must perform the second review.');
    const reason = b.reason.trim();
    const seen = c.document_finding_second_reviews?.find(r => r.review_id === parent.review_id);
    if (seen) {
      if (seen.reviewed_by === s.user_id && seen.outcome === b.outcome && seen.reason === reason) return res.json({ second_review: seen, automatic_adverse_action: false });
      return err(res, 409, 'SECOND_REVIEW_ALREADY_RECORDED', 'Original second review retained. Changed intent requires reconciliation, not overwrite.');
    }
    if (!secondReviewSourceCurrent(c, parent)) return err(res, 409, 'REVIEW_SOURCE_RECONCILIATION_REQUIRED', 'Finding or citation metadata changed, is unavailable, or was not captured at review time. Reconcile before a new second review.');
    const receipt = { second_review_id: nid('fvs'), tenant_id: c.tenant_id, claim_id: c.claim_id, finding_id: parent.finding_id, review_id: parent.review_id,
      review_receipt_sha256: parent.receipt_sha256, outcome: b.outcome as FindingSecondReview['outcome'], reason, reviewed_by: s.user_id, reviewed_at: now(),
      acknowledged_unverified: true as const, source_verified: false as const };
    const second_review: FindingSecondReview = { ...receipt, receipt_sha256: replayHash(receipt) };
    (c.document_finding_second_reviews ??= []).push(second_review);
    audit(c.tenant_id, c.claim_id, s.user_id, 'claim.document_finding_second_reviewed', { second_review_id: second_review.second_review_id, review_id: parent.review_id, receipt_sha256: second_review.receipt_sha256, outcome: second_review.outcome });
    res.status(201).json({ second_review, automatic_adverse_action: false });
  });

  // P1-6 (Tests 7, 8): agent + provider integrity scores and leaderboards.
  // Bands recommend review only; a score never blocks anyone automatically.
  r.post('/agent-risk/score', (req, res) => {
    const s = authorize(req, res, ['raise_indicator']); if (!s) return;
    const facts = { ...(req.body ?? {}), tenant_id: s.tenant_id } as AgentFacts;
    if (!facts.agent_id) return err(res, 400, 'VALIDATION_ERROR', 'agent_id is required.', [{ field: 'agent_id', issue: 'required' }]);
    const score = agentIntegrityScore(facts);
    riskScores.set(`${s.tenant_id}:agent:${facts.agent_id}`, { tenant_id: s.tenant_id, kind: 'agent', score, scored_at: now() });
    audit(s.tenant_id, 'portfolio', s.user_id, 'agent_risk_scored', { agent_id: facts.agent_id, score: score.score, band: score.band, detection_count: score.detections.length });
    res.json(score);
  });
  r.post('/provider-risk/score', (req, res) => {
    const s = authorize(req, res, ['raise_indicator']); if (!s) return;
    const facts = { ...(req.body ?? {}), tenant_id: s.tenant_id } as ProviderFacts;
    if (!facts.provider_id) return err(res, 400, 'VALIDATION_ERROR', 'provider_id is required.', [{ field: 'provider_id', issue: 'required' }]);
    const score = providerIntegrityScore(facts);
    riskScores.set(`${s.tenant_id}:provider:${facts.provider_id}`, { tenant_id: s.tenant_id, kind: 'provider', score, scored_at: now() });
    audit(s.tenant_id, 'portfolio', s.user_id, 'provider_risk_scored', { provider_id: facts.provider_id, provider_type: facts.provider_type, score: score.score, band: score.band, detection_count: score.detections.length });
    res.json(score);
  });
  const board = (kind: 'agent' | 'provider', tenantId: string) => leaderboard([...riskScores.values()].filter((x) => x.tenant_id === tenantId && x.kind === kind).map((x) => x.score));
  r.get('/agent-risk/leaderboard', (req, res) => {
    const s = authorize(req, res, ['view_claim_indicators']); if (!s) return;
    res.json({ kind: 'agent', items: board('agent', s.tenant_id), bands_recommend_only: true, automatic_action: false });
  });
  r.get('/provider-risk/leaderboard', (req, res) => {
    const s = authorize(req, res, ['view_claim_indicators']); if (!s) return;
    res.json({ kind: 'provider', items: board('provider', s.tenant_id), bands_recommend_only: true, automatic_action: false });
  });

  // P1-7 (Test 11): savings ledger. Money is integer cents; confirmations
  // need the Finance approver capability; protected money never pays a fee.
  r.post('/savings-ledger', (req, res) => {
    const s = authorize(req, res, ['confirm_saving']); if (!s) return;
    try {
      const b = (req.body ?? {}) as { claim_id?: string; kind?: savings.SavingsKind; savings_class?: savings.SavingsClass; gross_cents?: number; description?: string };
      const e = savings.proposeEntry({ tenant_id: s.tenant_id, claim_id: b.claim_id, kind: b.kind ?? 'saving', savings_class: b.savings_class, gross_cents: Number(b.gross_cents), description: String(b.description ?? ''), proposed_by: s.user_id });
      audit(s.tenant_id, e.claim_id ?? 'portfolio', s.user_id, 'savings.entry_proposed', { entry_id: e.entry_id, kind: e.kind, savings_class: e.savings_class, gross_cents: e.gross_cents, credited_cents: e.credited_cents, fee_cents: e.fee_cents });
      res.status(201).json({ ...e, class_b_fee_note: e.savings_class === 'B' ? savings.CLASS_B_FEE_NOTE : undefined });
    } catch (e2) {
      const er = e2 as Error & { code?: string; existing_entry_id?: string };
      err(res, er.code === 'DUPLICATE_SAVING' ? 409 : 400, er.code ?? 'VALIDATION_ERROR', er.message, er.existing_entry_id ? { existing_entry_id: er.existing_entry_id } : undefined);
    }
  });
  r.get('/savings-ledger', (req, res) => {
    const s = authorize(req, res, ['view_savings_ledger']); if (!s) return;
    res.json({ items: savings.listEntries(s.tenant_id), money_unit: 'integer_cents', protected_fee: 0, class_b_fee_note: savings.CLASS_B_FEE_NOTE });
  });
  r.post('/savings-ledger/:entryId/confirm', (req, res) => {
    const s = authorize(req, res, ['confirm_saving']); if (!s) return;
    try {
      const e = savings.confirmEntry(s.tenant_id, req.params.entryId, s.user_id);
      audit(s.tenant_id, e.claim_id ?? 'portfolio', s.user_id, 'savings.entry_confirmed', { entry_id: e.entry_id, receipt_id: e.receipt?.receipt_id, receipt_sha256: e.receipt?.sha256, finance_approver: s.user_id, proposed_by: e.proposed_by });
      res.json(e);
    } catch (e2) { const er = e2 as Error & { code?: string }; err(res, er.code === 'NOT_FOUND' ? 404 : er.code === 'SECOND_PERSON_REQUIRED' ? 409 : 400, er.code ?? 'VALIDATION_ERROR', er.message); }
  });
  r.post('/savings-ledger/:entryId/reverse', (req, res) => {
    const s = authorize(req, res, ['confirm_saving']); if (!s) return;
    try {
      const e = savings.reverseEntry(s.tenant_id, req.params.entryId, s.user_id, String((req.body ?? {}).reason ?? ''));
      audit(s.tenant_id, e.claim_id ?? 'portfolio', s.user_id, 'savings.entry_reversed', { entry_id: e.entry_id, reason: e.reversal?.reason });
      res.json(e);
    } catch (e2) { const er = e2 as Error & { code?: string }; err(res, er.code === 'NOT_FOUND' ? 404 : 400, er.code ?? 'VALIDATION_ERROR', er.message); }
  });
  r.get('/savings-ledger/statements', (req, res) => {
    const s = authorize(req, res, ['view_savings_ledger']); if (!s) return;
    res.json({ items: savings.listStatements(s.tenant_id) });
  });
  r.post('/savings-ledger/statements/build', (req, res) => {
    const s = authorize(req, res, ['view_savings_ledger']); if (!s) return;
    try {
      const st = savings.buildStatement(s.tenant_id, String((req.body ?? {}).month ?? ''));
      audit(s.tenant_id, 'portfolio', s.user_id, 'savings.statement_built', { statement_id: st.statement_id, month: st.month, entries: st.totals.entries });
      res.json(st);
    } catch (e2) { const er = e2 as Error & { code?: string }; err(res, 400, er.code ?? 'VALIDATION_ERROR', er.message); }
  });
  r.post('/savings-ledger/statements/:statementId/freeze', (req, res) => {
    const s = authorize(req, res, ['confirm_saving']); if (!s) return;
    try {
      const st = savings.freezeStatement(s.tenant_id, req.params.statementId, s.user_id);
      audit(s.tenant_id, 'portfolio', s.user_id, 'savings.statement_frozen', { statement_id: st.statement_id, frozen_hash: st.frozen_hash });
      res.json(st);
    } catch (e2) { const er = e2 as Error & { code?: string }; err(res, er.code === 'NOT_FOUND' ? 404 : 400, er.code ?? 'VALIDATION_ERROR', er.message); }
  });

  // P1-8 (Test 13): voice. Transcription happens on the device (Vosk, local);
  // the API only ever sees text, redacted before preview. Voice can never
  // approve, reject, pay, send, hold or delete.
  r.post('/voice/transcribe', (req, res) => {
    const s = authorize(req, res, ['view_own_claim']); if (!s) return;
    const b = (req.body ?? {}) as { transcript_text?: string; engine?: string };
    if (!b.transcript_text?.trim()) return err(res, 400, 'VALIDATION_ERROR', 'transcript_text is required. Audio never belongs in this call: transcription happens on the device.', [{ field: 'transcript_text', issue: 'required' }]);
    const red = redactPii(b.transcript_text);
    audit(s.tenant_id, 'voice', s.user_id, 'voice.transcript_redacted', { pii_count: red.pii_found.length, engine: b.engine ?? 'vosk-browser' });
    res.json({ redacted_transcript: red.redacted, pii_found: red.pii_found, engine: b.engine ?? 'vosk-browser', mode: 'live-local', raw_audio_stored: false, next_human_step: 'Check the redacted text, edit it if needed, then confirm the command.' });
  });
  r.post('/voice/command', (req, res) => {
    const s = authorize(req, res, ['view_own_claim']); if (!s) return;
    const b = (req.body ?? {}) as { command_text?: string; confirmed?: boolean };
    if (!b.command_text?.trim()) return err(res, 400, 'VALIDATION_ERROR', 'command_text is required.', [{ field: 'command_text', issue: 'required' }]);
    const resolved = resolveVoiceCommand(b.command_text);
    if (!resolved) return res.json({ resolved: false, reason: 'No safe command matched. Voice can open pages and prepare reads or drafts; it can never approve, reject, pay, send, hold or delete.', available_commands: VOICE_COMMANDS.map((c) => ({ name: c.name, example: c.example })) });
    if (resolved.claim_ref) {
      const target = claims.get(resolved.claim_ref);
      if (!target || target.tenant_id !== s.tenant_id) return err(res, 404, 'NOT_FOUND', 'That claim reference is not on record for your organisation.');
    }
    if (b.confirmed !== true) return res.json({ resolved: true, confirmed: false, command: resolved.command, claim_ref: resolved.claim_ref ?? null, preview: resolved.preview, href: resolved.href ?? null, next_human_step: 'A person confirms before anything happens.' });
    audit(s.tenant_id, resolved.claim_ref ?? 'voice', s.user_id, 'voice.command_confirmed', { command_id: resolved.command.command_id, claim_ref: resolved.claim_ref ?? null });
    res.json({ resolved: true, confirmed: true, command: resolved.command, claim_ref: resolved.claim_ref ?? null, href: resolved.href ?? null, executed: resolved.command.kind === 'navigate', automatic_adverse_action: false });
  });
  r.post('/voice/reply', (req, res) => {
    const s = authorize(req, res, ['submit_claim']); if (!s) return;
    const b = (req.body ?? {}) as { claim_id?: string; transcript_text?: string };
    const c = b.claim_id ? claims.get(b.claim_id) : undefined;
    if (!c || c.tenant_id !== s.tenant_id) return err(res, 404, 'NOT_FOUND', 'That claim reference is not on record for your organisation.');
    if (!b.transcript_text?.trim()) return err(res, 400, 'VALIDATION_ERROR', 'transcript_text is required.', [{ field: 'transcript_text', issue: 'required' }]);
    const red = redactPii(b.transcript_text);
    const draft = voiceStore.addVoiceReply({ tenant_id: c.tenant_id, claim_id: c.claim_id, redacted_transcript: red.redacted, pii_found: red.pii_found, created_by: s.user_id });
    audit(c.tenant_id, c.claim_id, s.user_id, 'voice.reply_drafted', { reply_id: draft.reply_id, pii_count: red.pii_found.length });
    res.status(201).json({ ...draft, raw_audio_stored: false, next_human_step: 'A person reviews this draft. Sending stays disabled by design.' });
  });
  r.get('/voice/commands', (req, res) => {
    const s = authorize(req, res, ['view_own_claim']); if (!s) return;
    res.json({ items: VOICE_COMMANDS, count: VOICE_COMMANDS.length, never_by_voice: ['approve', 'reject', 'pay', 'send', 'delete', 'hold', 'transfer', 'decline', 'reverse', 'freeze'] });
  });

  // 2.2 Get claim
  r.get('/claims/:claimId', (req, res) => {
    const got = getClaim(req, res, ['view_own_claim']); if (!got) return;
    // NEW-P3-03: sensitive claim reads are never cacheable (matches sibling routes).
    res.set('Cache-Control', 'no-store');
    res.setHeader('ETag', `"v${got.c.version ?? 1}"`);
    res.json(publicClaim(got.c));
  });

  // P1-9b: PATCH /claims/:id - narrow editable fields only. Status, approved
  // and paid amounts move only through the decision and payment endpoints.
  r.patch('/claims/:claimId', (req, res) => {
    const got = getClaim(req, res, ['escalate_claim']); if (!got) return;
    const { c, s } = got;
    const b = (req.body ?? {}) as Record<string, unknown>;
    const blocked = ['status', 'amount_approved_cents', 'amount_paid_cents', 'fraud_risk_score', 'duplicate_risk_score', 'clock_status'].filter((f) => f in b);
    if (blocked.length) return err(res, 400, 'FIELD_NOT_PATCHABLE', `These fields change only through their own endpoints: ${blocked.join(', ')}.`);
    for (const field of ['owner_id', 'agent_id', 'channel'] as const) {
      if (b[field] !== undefined && !boundedReference(b[field])) return err(res, 400, 'VALIDATION_ERROR', 'One or more fields are invalid.', [{ field, issue: 'must_be_short_text' }]);
    }
    // F-14: optimistic concurrency. A caller that read version N sends If-Match: "vN" (or
    // expected_version: N); if someone else saved in between, nothing changes and the
    // caller gets 409 with the current version, instead of silently overwriting.
    const current = c.version ?? 1;
    const ifMatch = String(req.header('if-match') ?? '').replace(/^W\//, '').replace(/"/g, '').replace(/^v/, '').trim();
    const expectedRaw = ifMatch !== '' ? ifMatch : b.expected_version;
    if (expectedRaw !== undefined && expectedRaw !== null && expectedRaw !== '') {
      const expected = Number(expectedRaw);
      if (!Number.isInteger(expected) || expected < 1) return err(res, 400, 'VALIDATION_ERROR', 'If-Match / expected_version must be a claim version number.');
      if (expected !== current) {
        res.setHeader('ETag', `"v${current}"`);
        return res.status(409).json({ error: { code: 'VERSION_CONFLICT', message: 'Someone else updated this claim — refresh to see their changes. Nothing was saved.', current_version: current } });
      }
    }
    const changes: Record<string, { from: string | null; to: string }> = {};
    for (const field of ['owner_id', 'agent_id', 'channel'] as const) {
      const next = b[field];
      if (typeof next !== 'string') continue;
      changes[field] = { from: (c[field] as string | undefined) ?? null, to: next };
      c[field] = next;
    }
    const changed = Object.keys(changes);
    if (!changed.length) return err(res, 400, 'VALIDATION_ERROR', 'Nothing patchable supplied. Editable fields: owner_id, agent_id, channel.');
    c.version = current + 1;
    audit(c.tenant_id, c.claim_id, s.user_id, 'claim.updated', { fields: changed, changes, version: c.version });
    res.setHeader('ETag', `"v${c.version}"`);
    res.json(publicClaim(c));
  });

  // 2.4 Assign claim
  r.post('/claims/:claimId/assignment', (req, res) => {
    const got = getClaim(req, res, ['escalate_claim']); if (!got) return;
    const { c } = got;
    const b = req.body ?? {};
    if (!b.assignee_id) return err(res, 400, 'VALIDATION_ERROR', 'assignee_id is required.', [{ field: 'assignee_id', issue: 'required' }]);
    c.owner_id = String(b.assignee_id);
    c.notes.push({ note_id: nid('nte'), note_type: 'assignment', content: `Assigned: ${String(b.assignment_reason ?? 'review')}`, visibility: 'internal', author_id: got.s.user_id, created_at: now() });
    res.json(publicClaim(c));
  });

  // 2.5 Add claim note
  r.post('/claims/:claimId/notes', (req, res) => {
    const got = getClaim(req, res, ['raise_indicator', 'view_claim_indicators']); if (!got) return;
    const { c, s } = got;
    const b = req.body ?? {};
    if (!b.note_type || !b.content) return err(res, 400, 'VALIDATION_ERROR', 'note_type and content are required.');
    // Bounded (torture test 14 Dec 2026: a 200 KB note and any visibility word were stored as given).
    if (!boundedReference(b.note_type)) return err(res, 400, 'VALIDATION_ERROR', 'One or more fields are invalid.', [{ field: 'note_type', issue: 'must_be_short_text' }]);
    if (typeof b.content !== 'string' || b.content.length > MAX_NOTE_CHARS) return err(res, 400, 'VALIDATION_ERROR', `A note can be up to ${MAX_NOTE_CHARS.toLocaleString('en-ZA')} characters.`, [{ field: 'content', issue: 'too_long' }]);
    if (b.visibility !== undefined && !NOTE_VISIBILITY.has(String(b.visibility))) return err(res, 400, 'VALIDATION_ERROR', 'Notes are internal to your organisation.', [{ field: 'visibility', issue: 'must_be_internal' }]);
    const n = { note_id: nid('nte'), note_type: b.note_type, content: b.content, visibility: 'internal', author_id: s.user_id, created_at: now() };
    c.notes.push(n);
    // NEW-P3-01: the note is audited like every other claim action. Metadata carries only
    // pseudonymous ids (actor, role, note id/type) - never the note content itself.
    audit(c.tenant_id, c.claim_id, s.user_id, 'claim.note_added', { note_id: n.note_id, note_type: n.note_type, actor_role: s.role });
    res.status(201).json(n);
  });

  // 2.6 Add claim document. When content is supplied (content_base64), the
  // same document reader the pack panel uses runs on it here: the result is
  // stored on the document record and its findings join the claim's
  // document_findings, so an insurer working a real claim sees the reading.
  r.post('/claims/:claimId/documents', async (req, res) => {
    // Do not refresh/mutate the claim clock before validation of a rejected write.
    const got = getClaim(req, res, ['upload_claim_document'], false); if (!got) return;
    const { c } = got;
    const b: unknown = req.body;
    if (!validDocumentMetadata(b)) return err(res, 400, 'INVALID_DOCUMENT_METADATA', 'A bounded document_type, optional bounded storage_reference and full SHA-256 metadata are required when supplied; document_id is server-issued.');
    if (!Array.isArray(c.documents) || c.documents.length >= MAX_CLAIM_DOCUMENTS
      || c.documents.some(d => !d || !boundedReference(d.document_id) || !boundedReference(d.document_type))
      || new Set(c.documents.map(d => d.document_id)).size !== c.documents.length) return err(res, 409, 'DOCUMENT_REGISTRY_REVIEW_REQUIRED', 'Existing document registrations or capacity need review. No registration was added.');
    if (!boundedReference(c.claim_type) || !validRequiredDocuments(c.required_documents)
      || !requiredDocumentsFor(c.claim_type).every(type => c.required_documents.includes(type))) return err(res, 409, 'DOCUMENT_REQUIREMENTS_REVIEW_REQUIRED', 'Existing document requirements need review against the retained template baseline. No registration or clock change was made.');
    const d = registeredDocument(b, got.s.user_id);
    if (c.documents.some(existing => existing.document_id === d.document_id)) return err(res, 409, 'DOCUMENT_REGISTRY_REVIEW_REQUIRED', 'A generated reference conflicts with retained history. No registration was added.');
    // Read the file content with the pack reader (all registry validation
    // above already passed, so a rejected write still mutates nothing).
    let reading: DocumentReading | undefined;
    const readingFindings: DocumentFinding[] = [];
    const unreadableFinding = (severity: 'info' | 'review', summary: string, details: Record<string, unknown>) => {
      readingFindings.push({
        finding_id: nid('dfind'), kind: 'document_unreadable', severity, evidence_class: 'verified_fact',
        summary, details,
        innocent_explanations: ['The file may be a scan or image whose text sits outside the readable text layer, or a document type the reader does not classify.'],
        next_human_step: 'A person reads the document itself, or requests a readable copy from the sender.',
      });
    };
    const contentB64 = (b as { content_base64?: unknown }).content_base64;
    if (contentB64 !== undefined) {
      if (typeof contentB64 !== 'string' || contentB64.length > 14_000_000) return err(res, 413, 'DOCUMENT_CONTENT_TOO_LARGE', 'Document content is too large (10 MB limit). No registration was added.');
      const buffer = strictBase64(contentB64);
      if (!buffer) return err(res, 400, 'INVALID_DOCUMENT_CONTENT', 'Document content is not valid base64. No registration was added.');
      const fileName = boundedReference((b as { file_name?: unknown }).file_name) ? String((b as { file_name?: unknown }).file_name).slice(0, 160) : 'document.pdf';
      try {
        let text: string;
        let pages: string[] | null = null;
        let pagesRead: number | undefined;
        let charsExtracted: number | undefined;
        if (buffer.subarray(0, 5).toString('latin1') === '%PDF-' || /\.pdf$/i.test(fileName)) {
          const extracted = await extractPdfText(buffer, 10);
          pages = extracted.pages;
          pagesRead = extracted.pages.length;
          charsExtracted = extracted.totalChars;
          text = pages.join('\n');
          if (!extracted.readable) {
            reading = { document_type_read: 'unknown', fields: {}, transactions: 0, unread_labels: [], pages_read: pagesRead, chars_extracted: charsExtracted, error: `This PDF has no readable text layer: extraction returned no readable text on any of the ${pagesRead} page(s) read (${charsExtracted} characters extracted in total).` };
            unreadableFinding('review', `${fileName} could not be read: ${reading.error}`, { document_label: fileName, pages_read: pagesRead, chars_extracted: charsExtracted });
          }
        } else {
          text = buffer.toString('utf8');
        }
        if (!reading) {
          const doc = extractDocument(text.slice(0, 64_000));
          if (pages) readingFindings.push(...serialMismatchFindings(fileName, pages));
          if (doc.type === 'unknown') {
            unreadableFinding('info', `${fileName} could not be recognised as a claim document: ${text.trim().length} characters were read but no document type matched, so no fields were extracted.`, { document_label: fileName, chars_read: text.trim().length });
          }
          reading = {
            document_type_read: doc.type, fields: doc.values, transactions: doc.transactions.length,
            unread_labels: doc.unreadLabels ?? [],
            file_name: fileName,
            transaction_lines: doc.transactions,
            invoice_line_amounts: doc.invoiceLineAmounts,
            ...(pagesRead !== undefined ? { pages_read: pagesRead, chars_extracted: charsExtracted } : {}),
          };
        }
      } catch (e) {
        reading = { document_type_read: 'unknown', fields: {}, transactions: 0, unread_labels: [], pages_read: 0, chars_extracted: 0, error: `This PDF could not be read: ${(e as Error).message}` };
        unreadableFinding('review', `${fileName} could not be read: ${(e as Error).message}`, { document_label: fileName });
      }
    }
    if (reading) d.reading = reading;
    refreshClock(c);
    c.documents.push(d);
    // Same reader, same checks as the pack panel: re-run the full assessment
    // over every document on this claim that carries a reading, and append
    // only the findings this upload produced (deduplicated by kind+summary
    // against what is already stored, so re-running never duplicates).
    const appendedFindings: DocumentFinding[] = [];
    if (reading && !reading.error) {
      const KNOWN_TYPES = new Set(['death_certificate', 'id_document', 'bank_statement', 'invoice', 'claim_form', 'beneficiary_nomination', 'medical_certificate', 'burial_order', 'third_party_payment_declaration', 'saps_report', 'postmortem_report', 'policy_schedule', 'physician_statement', 'employer_details', 'birth_certificate', 'student_proof', 'marriage_certificate', 'divorce_decree', 'letters_of_executorship', 'will', 'trust_deed', 'deed_of_cession', 'proof_of_residence']);
      const packDocs: Array<{ label: string; doc: ExtractedDocument }> = [];
      for (const prior of c.documents) {
        const r = prior.reading;
        if (!r || r.error || !KNOWN_TYPES.has(r.document_type_read)) continue;
        packDocs.push({
          label: r.file_name ?? prior.document_type,
          doc: {
            type: r.document_type_read as ExtractedDocument['type'],
            values: r.fields, transactions: r.transaction_lines ?? [],
            invoiceLineAmounts: r.invoice_line_amounts ?? [],
            ...(r.unread_labels.length ? { unreadLabels: r.unread_labels } : {}),
          },
        });
      }
      if (packDocs.length) {
        const assessed = assessExtractedDocuments(packDocs);
        readingFindings.push(...assessed.findings);
        for (const check of assessed.pack.checks) {
          if (check.result !== 'inconsistent') continue;
          readingFindings.push({
            finding_id: nid('dfind'), kind: 'document_mismatch', severity: 'review', evidence_class: 'verified_fact',
            summary: `${check.label}: ${check.detail}`,
            details: { check_id: check.id, check_label: check.label },
            innocent_explanations: ['The pack check detail explains the gap; a person reviews the source documents side by side.'],
            next_human_step: check.next_step,
          });
        }
      }
    }
    if (readingFindings.length) {
      const seen = new Set(c.document_findings.map((f) => `${f.kind}|${f.summary}`));
      for (const f of readingFindings) {
        const key = `${f.kind}|${f.summary}`;
        if (seen.has(key)) continue;
        seen.add(key);
        c.document_findings.push(f);
        appendedFindings.push(f);
      }
    }
    audit(c.tenant_id, c.claim_id, got.s.user_id, 'claim.document_added', { document_id: d.document_id, document_type: d.document_type, ...(reading ? { reading_type: reading.document_type_read, finding_count: appendedFindings.length } : {}) });
    // P0-1: the clock starts when the required set first completes; it is
    // never reset automatically by later uploads.
    if (!c.clock_started_at && documentSetComplete(c.required_documents, c.documents.map((x) => x.document_type))) {
      c.clock_started_at = now();
      c.clock_due_at = pprDeadline(now()).toISOString();
      c.clock_status = 'running';
      audit(c.tenant_id, c.claim_id, got.s.user_id, 'claim.clock_started', { reason: 'required_documents_complete', clock_due_at: c.clock_due_at });
    }
    res.status(201).json(appendedFindings.length ? { ...d, findings: appendedFindings } : d);
  });

  // 2.6b Pause the PPR clock for investigation (capped at 2 business days)
  r.post('/claims/:claimId/clock/pause', (req, res) => {
    const got = getClaim(req, res, ['escalate_claim', 'hold_claim']); if (!got) return;
    const { c, s } = got;
    const b = req.body ?? {};
    const days = Number(b.pause_business_days);
    if (!Number.isInteger(days) || days < 1) return err(res, 400, 'VALIDATION_ERROR', 'pause_business_days must be a positive integer of business days.');
    if (days > MAX_PAUSE_BUSINESS_DAYS) return err(res, 422, 'PAUSE_CAP_EXCEEDED', 'An investigation pause cannot exceed 2 business days.');
    if (!b.reason) return err(res, 400, 'VALIDATION_ERROR', 'reason is required.');
    if (!c.clock_started_at || !c.clock_due_at) return err(res, 422, 'BUSINESS_RULE_VIOLATION', 'The PPR clock has not started; the required document set is incomplete.');
    if (c.clock_status === 'paused') return err(res, 422, 'BUSINESS_RULE_VIOLATION', 'The PPR clock is already paused. Resume it before pausing again.');
    c.clock_status = 'paused';
    c.clock_paused_at = now();
    c.clock_due_at = extendDeadlineBusinessDays(c.clock_due_at, days).toISOString();
    c.pauses.push({ paused_at: c.clock_paused_at, business_days: days, reason: String(b.reason), by: s.user_id });
    audit(c.tenant_id, c.claim_id, s.user_id, 'claim.clock_paused', { business_days: days, reason: String(b.reason), clock_due_at: c.clock_due_at });
    res.json(publicClaim(c));
  });

  // 2.6c Resume a paused PPR clock
  r.post('/claims/:claimId/clock/resume', (req, res) => {
    const got = getClaim(req, res, ['escalate_claim', 'hold_claim']); if (!got) return;
    const { c, s } = got;
    if (c.clock_status !== 'paused') return err(res, 422, 'BUSINESS_RULE_VIOLATION', 'The PPR clock is not paused.');
    c.clock_paused_at = null;
    c.clock_status = evaluateClock(c, now()).status;
    audit(c.tenant_id, c.claim_id, s.user_id, 'claim.clock_resumed', { clock_status: c.clock_status, clock_due_at: c.clock_due_at });
    res.json(publicClaim(c));
  });

  // 2.6d Claim audit trail (every action on the claim, tenant-scoped)
  r.get('/claims/:claimId/audit', (req, res) => {
    // F-10: the audit trail needs view_audit_log (the matrix gives Executive none).
    const got = getClaim(req, res, ['view_audit_log']); if (!got) return;
    const items = [...auditEvents.values()]
      .filter((e) => e.tenant_id === got.c.tenant_id && e.claim_id === got.c.claim_id)
      .sort((a, b) => a.at.localeCompare(b.at));
    res.json({ claim_id: got.c.claim_id, items });
  });

  const factsOf = (c: Claim): ClaimFacts => ({
    tenant_id: c.tenant_id, claim_id: c.claim_id, policy_id: c.policy_id,
    insured_person: c.deceased_person_id ? { id_number_hash: c.deceased_person_id } : undefined,
    claimant: c.claimant_person_id ? { id_number_hash: c.claimant_person_id } : undefined,
    agent_id: c.agent_id,
    document: c.documents.find((d) => d.sha256_hash) ? { sha256_hash: c.documents.find((d) => d.sha256_hash)!.sha256_hash } : undefined,
    consent_id: c.consent_ids[0],
    claim_submitted_at: c.submitted_at,
  });

  // 2.7 Run claim checks (sample checks; duplicate uses the real engine)
  r.post('/claims/:claimId/checks', (req, res) => {
    // F-12: running checks writes scores and indicators, so it needs raise_indicator (not a view right).
    const got = getClaim(req, res, ['raise_indicator']); if (!got) return;
    const { c } = got;
    const wanted: string[] = (req.body?.checks ?? ['identity', 'death', 'beneficiary', 'duplicate', 'fraud', 'documents', 'clock']) as string[];
    const results = wanted.map((check) => {
      if (check === 'duplicate') {
        const others = [...claims.values()].filter((o) => o.tenant_id === c.tenant_id && o.claim_id !== c.claim_id).map(factsOf);
        const result = runDuplicateCheck(factsOf(c), others, { require_consent: false });
        // F-12: a check that did not run leaves the score empty (null), never a made-up 0.
        if (result.check_status !== 'completed') return { check_type: check, status: 'data_gap', result: 'not_run', reason: result.error?.code ?? result.check_status };
        c.duplicate_risk_score = result.duplicate_risk_score;
        if (result.duplicate_risk_score >= 70) {
          const sig: DupSignal = { duplicate_signal_id: nid('dup'), tenant_id: c.tenant_id, claim_id: c.claim_id, duplicate_check_id: result.check_id, match_type: result.matches[0]?.match_type ?? 'unknown', match_confidence: result.matches[0]?.match_confidence ?? 0, recommended_action: result.recommended_action, status: 'open' };
          dupSignals.set(sig.duplicate_signal_id, sig);
          c.indicators.push({ indicator_id: nid('ind'), rule_id: 'DUP-01', severity: result.risk_level, status: 'open', summary: 'A possible duplicate signal needs human review. No action has been taken on the claim.' });
          return { check_type: check, status: 'failed', result: 'duplicate_claim_detected', duplicate_signal_id: sig.duplicate_signal_id };
        }
        return { check_type: check, status: 'passed', result: 'no_duplicate_found' };
      }
      // F-13: compare against the claim's required set, not "any file uploaded".
      if (check === 'documents') {
        const have = new Set(c.documents.map((d) => d.document_type));
        const missing = (c.required_documents ?? []).filter((t) => !have.has(t));
        const complete = c.documents.length > 0 && missing.length === 0 && documentSetComplete(c.required_documents, c.documents.map((d) => d.document_type));
        return complete
          ? { check_type: check, status: 'passed', result: 'documents_present' }
          : { check_type: check, status: 'failed', result: 'documents_missing', missing_documents: missing };
      }
      if (check === 'clock') return { check_type: check, status: c.clock_status === 'overdue' ? 'failed' : 'passed', result: c.clock_status };
      // P0-4 / hard rule 3: identity, death, beneficiary and fraud are
      // stand-ins until real integrations exist. They NEVER report 'passed':
      // missing data is a data_gap, otherwise the result is labelled
      // simulated with the reason, so no UI can show a green tick.
      const simulated: Record<string, { gap: (cl: Claim) => string | null; reason: string }> = {
        identity: {
          gap: (cl) => (!cl.claimant_person_id && !cl.deceased_person_id) ? 'no claimant or deceased person on the claim' : (!cl.documents.some((d) => d.document_type === 'claimant_id') ? 'claimant_id document not on file' : null),
          reason: 'Simulated stand-in: no live identity verification (e.g. Home Affairs) is connected.',
        },
        death: {
          gap: (cl) => (!cl.date_of_death && !cl.documents.some((d) => d.document_type === 'death_certificate')) ? 'no date of death or death certificate on file' : null,
          reason: 'Simulated stand-in: no live death-registration corroboration is connected.',
        },
        beneficiary: {
          gap: (cl) => (!cl.claimant_person_id ? 'no claimant on the claim' : null),
          reason: 'Simulated stand-in: beneficiary verification is not connected to a live source.',
        },
        fraud: {
          gap: () => null,
          reason: 'Simulated stand-in: fraud scoring engines are not connected; no live evaluation ran.',
        },
      };
      const def = simulated[check];
      if (def) {
        const gap = def.gap(c);
        return gap
          ? { check_type: check, status: 'data_gap', result: 'not_run', reason: `Missing data: ${gap}.` }
          : { check_type: check, status: 'simulated', result: 'not_run', reason: def.reason };
      }
      return { check_type: check, status: 'data_gap', result: 'unknown_check', reason: 'Unknown check type.' };
    });
    res.json({ claim_id: c.claim_id, checks: results, synthetic: true, automatic_adverse_action: false });
  });

  // Current active human decisions remain authoritative until their reviewed
  // transition/appeal path resolves them. Proposals/rejections are NOT holds.
  const activeClaimReviews = (c: Claim) => [...adverseActions.values()].filter(a => a.tenant_id === c.tenant_id && a.claim_id === c.claim_id && a.status === 'active');
  const independentlyApproved = (a: AdverseAction) => {
    const approval = a.approval;
    return boundedReference(a.proposed_by) && !!approval && boundedReference(approval.approver_id)
      && approval.decision === 'approve' && approval.approver_id !== a.proposed_by;
  };

  // 2.8 Claim decision (human decision only; evidence-based). P0-2 / hard rule 1:
  // the approver is ALWAYS the signed-in session user; any approver_id in the
  // request body is ignored. A decline or reduction is adverse, so it only
  // takes effect through propose -> approve by a DIFFERENT user (5.1/5.2).
  r.post('/claims/:claimId/decision', (req, res) => {
    const got = getClaim(req, res, ['decline_claim', 'reduce_claim', 'approve_hold']); if (!got) return;
    const { c, s } = got;
    const b = req.body ?? {};
    if (!b.decision || !b.reason_code) return err(res, 400, 'VALIDATION_ERROR', 'decision and reason_code are required. The approver is taken from the signed-in session; approver_id in the body is ignored.');
    if (!['approve', 'decline', 'reduce'].includes(b.decision)) return err(res, 422, 'BUSINESS_RULE_VIOLATION', 'decision must be approve, decline or reduce.');
    if (c.payment_instruction !== undefined) return err(res, 409, 'PAYMENT_INSTRUCTION_REVIEW_REQUIRED', 'An instruction is already recorded. Reconcile it before changing the claim decision. No instruction or money state was changed.');
    if (activeClaimReviews(c).length || ['on_hold', 'declined'].includes(c.status)) return err(res, 409, 'ACTIVE_REVIEW_TRANSITION_REQUIRED', 'An active or unresolved adverse decision requires its reviewed appeal/transition process. Ordinary decisions cannot overwrite it; no claim state, money or review was changed.');
    const citations = citedEvidence(b.evidence_ids === undefined ? [] : b.evidence_ids, c, res); if (!citations) return;
    if (b.decision === 'approve' || b.decision === 'reduce') {
      const amount = b.decision === 'approve' && b.amount_approved_cents === undefined ? c.amount_claimed_cents : b.amount_approved_cents;
      if (!isCents(amount)) return err(res, 400, 'VALIDATION_ERROR', 'amount_approved_cents must be a nonnegative safe integer in minor units.');
      if (!positiveCents(c.amount_claimed_cents) || !isCents(c.amount_paid_cents) || c.amount_paid_cents !== 0) return err(res, 409, 'MONEY_STATE_REVIEW_REQUIRED', 'Existing claim money needs review before recording a new decision.');
      if (amount > c.amount_claimed_cents) return err(res, 422, 'BUSINESS_RULE_VIOLATION', 'Approval or reduction cannot exceed the recorded claimed amount.');
    }
    if (b.decision === 'approve') {
      c.status = 'approved';
      c.amount_approved_cents = b.amount_approved_cents === undefined ? c.amount_claimed_cents : b.amount_approved_cents;
      c.decided_at = now();
      c.notes.push({ note_id: nid('nte'), note_type: 'decision', content: `approve: ${String(b.reason_text ?? b.reason_code)}`, visibility: 'internal', author_id: s.user_id, created_at: now() });
      audit(c.tenant_id, c.claim_id, s.user_id, 'claim.decision.approved', { amount_approved_cents: c.amount_approved_cents, reason_code: String(b.reason_code), evidence_ids: citations });
      return res.json({ ...publicClaim(c), decided_by: s.user_id, appeal_available: true, appeal_route: '/api/v1/appeals' });
    }
    const a: AdverseAction = {
      adverse_action_id: nid('adv'), tenant_id: c.tenant_id, claim_id: c.claim_id, action_type: String(b.decision),
      reason_code: String(b.reason_code), reason_text: String(b.reason_text ?? b.reason_code), evidence_ids: citations,
      amount_cents: b.decision === 'reduce' ? b.amount_approved_cents : undefined,
      proposed_by: s.user_id, status: 'proposed', automatic: false, appeal_available: true, created_at: now(),
    };
    adverseActions.set(a.adverse_action_id, a);
    audit(c.tenant_id, c.claim_id, s.user_id, `claim.decision_proposed.${a.action_type}`, { adverse_action_id: a.adverse_action_id, reason_code: a.reason_code, amount_cents: a.amount_cents, evidence_ids: citations });
    return res.status(202).json({
      adverse_action: { ...a, human_approval_required: true }, claim: publicClaim(c),
      message: 'A decline or reduction takes effect only after a different user approves it at POST /v1/adverse-actions/:id/approval. The claim is unchanged.',
      appeal_available: true, appeal_route: '/api/v1/appeals',
    });
  });

  // 2.9 Claim payment instruction (records an instruction; no money moves here)
  r.post('/claims/:claimId/payment-instruction', (req, res) => {
    const got = getClaim(req, res, ['record_recovery_payment', 'confirm_saving']); if (!got) return;
    const { c, s } = got;
    const b = req.body ?? {};
    const method = b.payment_method === undefined ? 'eft' : b.payment_method;
    if (!boundedReference(b.beneficiary_id) || !positiveCents(b.amount_cents) || !boundedReference(method)
      || (b.bank_account_token !== undefined && !boundedReference(b.bank_account_token))) return err(res, 400, 'VALIDATION_ERROR', 'A bounded beneficiary/method, positive safe integer amount_cents and bounded bank token when supplied are required. approved_by in the body is ignored.');
    const active = activeClaimReviews(c);
    if (active.length && (active.length !== 1 || active[0].action_type !== 'reduce' || !independentlyApproved(active[0])
      || !isCents(active[0].amount_cents) || active[0].amount_cents !== c.amount_approved_cents || c.status !== 'approved')) {
      return err(res, 409, 'ACTIVE_REVIEW_TRANSITION_REQUIRED', 'An active hold, decline or inconsistent reduction needs human transition review before an instruction. No instruction, claim or money state was changed.');
    }
    if (c.status !== 'approved') return err(res, 422, 'BUSINESS_RULE_VIOLATION', 'Only an approved claim can receive a payment instruction.');
    if (!positiveCents(c.amount_claimed_cents) || !isCents(c.amount_approved_cents) || c.amount_approved_cents > c.amount_claimed_cents
      || c.amount_paid_cents !== 0) return err(res, 409, 'MONEY_STATE_REVIEW_REQUIRED', 'Existing claim money needs review before an instruction can be recorded.');
    if (b.amount_cents > c.amount_approved_cents) return err(res, 422, 'BUSINESS_RULE_VIOLATION', 'Payment cannot exceed the approved amount.');
    const scope = JSON.stringify([authUserOf(req) ? 'account' : 'sample', s.tenant_id]);
    const intent = replayHash([s.user_id, b.beneficiary_id, b.amount_cents, method, b.bank_account_token ?? null]);
    const approval = replayHash([c.amount_claimed_cents, c.amount_approved_cents, c.decided_at ?? null]);
    if (c.payment_instruction !== undefined) {
      const seen = c.payment_instruction;
      if (seen && seen.version === 1 && seen.replay_scope_key === scope && seen.intent_sha256 === intent && seen.approval_sha256 === approval
        && seen.intent_sha256 === replayHash([seen.approved_by, seen.beneficiary_id, seen.amount_cents, seen.payment_method, seen.bank_account_token ?? null])
        && seen.status === 'instructed_not_dispatched' && boundedReference(seen.payment_id)
        && typeof seen.instructed_at === 'string' && seen.receipt_sha256 === replayHash(publicPaymentInstruction(seen))) return res.json(publicPaymentInstruction(seen));
      return err(res, 409, 'PAYMENT_INSTRUCTION_REVIEW_REQUIRED', 'An existing instruction needs review. It was not overwritten, repeated or automatically promoted.');
    }
    const body = { payment_id: nid('payi'), beneficiary_id: b.beneficiary_id, amount_cents: b.amount_cents, payment_method: method,
      ...(b.bank_account_token !== undefined ? { bank_account_token: b.bank_account_token } : {}),
      approved_by: s.user_id, instructed_at: now(), status: 'instructed_not_dispatched' };
    // One record per claim, not instalments, verified authority, bank dispatch,
    // economic transaction identity, or a cross-process/durable reservation.
    c.payment_instruction = { ...body, version: 1, replay_scope_key: scope, intent_sha256: intent, approval_sha256: approval, receipt_sha256: replayHash(body) };
    audit(c.tenant_id, c.claim_id, s.user_id, 'claim.payment_instructed', { payment_id: body.payment_id, amount_cents: b.amount_cents });
    res.status(201).json(body);
  });

  // ---- 3. Duplicate detection API ----

  // 3.1 Run duplicate check (real engine; consent and validation from TC-DUP-027/028)
  r.post('/duplicate-checks', (req, res) => {
    const s = authorize(req, res, ['view_claim_indicators']); if (!s) return;
    const b = req.body ?? {};
    if (!b.claim_id) return err(res, 400, 'VALIDATION_ERROR', 'claim_id is required.');
    const c = claims.get(String(b.claim_id));
    // F-09: another insurer's record answers exactly like a missing one (no existence oracle).
    if (!c || c.tenant_id !== s.tenant_id) return err(res, 404, 'NOT_FOUND', 'Claim not found.');
    const scope: string[] = b.check_scope ?? ['same_deceased', 'same_claimant', 'same_beneficiary', 'same_bank_account', 'same_phone', 'same_device', 'same_address', 'same_agent', 'same_provider', 'same_document'];
    // TC-DUP-031: a repeat submission returns the existing check (202), one job only.
    const existing = [...dupChecks.values()].find((d) => d.tenant_id === s.tenant_id && d.claim_id === c.claim_id && JSON.stringify(d.check_scope) === JSON.stringify(scope));
    if (existing) return res.status(202).json({ duplicate_check_id: existing.duplicate_check_id, status: existing.status, idempotent: true });
    const facts = factsOf(c);
    if (b.consent_id && !c.consent_ids.includes(String(b.consent_id))) c.consent_ids.push(String(b.consent_id));
    facts.consent_id = b.consent_id ?? c.consent_ids[0];
    const others = [...claims.values()].filter((o) => o.tenant_id === c.tenant_id && o.claim_id !== c.claim_id).map(factsOf);
    const result = runDuplicateCheck(facts, others, { require_consent: true, requesting_tenant: s.tenant_id });
    if (result.error) return err(res, result.error.status, result.error.code, result.error.code === 'CONSENT_REQUIRED' ? 'Consent is required before a duplicate check can run.' : 'The claim data is not valid for a duplicate check.', result.error.field ? [{ field: result.error.field, issue: result.error.code }] : undefined);
    const d: DupCheck = { duplicate_check_id: nid('dupchk'), tenant_id: s.tenant_id, claim_id: c.claim_id, check_scope: scope, status: 'completed', result, created_at: now() };
    dupChecks.set(d.duplicate_check_id, d);
    for (const m of result.matches) {
      const sig: DupSignal = { duplicate_signal_id: nid('dup'), tenant_id: s.tenant_id, claim_id: c.claim_id, duplicate_check_id: d.duplicate_check_id, match_type: m.match_type, match_confidence: m.match_confidence, recommended_action: m.recommended_action, status: 'open' };
      dupSignals.set(sig.duplicate_signal_id, sig);
    }
    c.duplicate_risk_score = result.duplicate_risk_score;
    res.status(201).json({
      duplicate_check_id: d.duplicate_check_id, claim_id: c.claim_id,
      duplicate_risk_score: result.duplicate_risk_score, risk_level: result.risk_level,
      matches: result.matches.map((m) => ({ match_type: m.match_type, matched_claim_id: m.matched_claim_id ?? null, match_confidence: m.match_confidence, matched_fields: m.matched_fields, recommended_action: m.recommended_action })),
      innocent_explanations: result.innocent_explanations, human_review_required: result.human_review_required,
      automatic_adverse_action: false, accusation_wording: false, appeal_available: true,
    });
  });

  // 3.2 Get duplicate check
  // P1-9b: list + audit reads for duplicate checks and appeals.
  r.get('/duplicate-checks', (req, res) => {
    const s = authorize(req, res, ['view_claim_indicators']); if (!s) return;
    const items = [...dupChecks.values()].filter((d) => d.tenant_id === s.tenant_id).map((d) => ({ duplicate_check_id: d.duplicate_check_id, claim_id: d.claim_id, status: d.status, check_scope: d.check_scope, created_at: d.created_at }));
    res.json({ items, total_count: items.length });
  });

  r.get('/duplicate-checks/:id/audit', (req, res) => {
    const s = authorize(req, res, ['view_audit_log']); if (!s) return;
    const d = dupChecks.get(req.params.id);
    if (!d || d.tenant_id !== s.tenant_id) return err(res, 404, 'NOT_FOUND', 'Duplicate check not found.');
    const items = [...auditEvents.values()].filter((e) => e.tenant_id === s.tenant_id && e.claim_id === d.claim_id && e.action.includes('duplicate'));
    res.json({ duplicate_check_id: d.duplicate_check_id, items });
  });

  r.get('/appeals', (req, res) => {
    const s = authorize(req, res, ['view_claim_indicators']); if (!s) return;
    const items = [...appeals.values()].filter((a) => a.tenant_id === s.tenant_id);
    res.json({ items, total_count: items.length });
  });

  r.get('/appeals/:id', (req, res) => {
    const s = authorize(req, res, ['view_claim_indicators']); if (!s) return;
    const a = appeals.get(req.params.id);
    if (!a || a.tenant_id !== s.tenant_id) return err(res, 404, 'NOT_FOUND', 'Appeal not found.');
    res.json(a);
  });

  r.get('/duplicate-checks/:id', (req, res) => {
    const s = authorize(req, res, ['view_claim_indicators']); if (!s) return;
    const d = dupChecks.get(String(req.params.id));
    // F-09: another insurer's record answers exactly like a missing one (no existence oracle).
    if (!d || d.tenant_id !== s.tenant_id) return err(res, 404, 'NOT_FOUND', 'Duplicate check not found.');
    res.json({ duplicate_check_id: d.duplicate_check_id, claim_id: d.claim_id, check_scope: d.check_scope, status: d.status, created_at: d.created_at, result: d.result ?? null, signals: [...dupSignals.values()].filter((x) => x.duplicate_check_id === d.duplicate_check_id) });
  });

  // 3.3 Resolve duplicate signal (human resolution with reason)
  r.post('/duplicate-signals/:id/resolution', (req, res) => {
    const s = authorize(req, res, ['raise_indicator', 'view_claim_indicators']); if (!s) return;
    const sig = dupSignals.get(String(req.params.id));
    // F-09: another insurer's record answers exactly like a missing one (no existence oracle).
    if (!sig || sig.tenant_id !== s.tenant_id) return err(res, 404, 'NOT_FOUND', 'Duplicate signal not found.');
    const b = req.body ?? {};
    if (!b.resolution || !b.reason) return err(res, 400, 'VALIDATION_ERROR', 'resolution and reason are required. The reviewer is taken from the signed-in session; reviewer_id in the body is ignored.');
    if (!['false_positive', 'confirmed_duplicate', 'legitimate_link'].includes(b.resolution)) return err(res, 422, 'BUSINESS_RULE_VIOLATION', 'resolution must be false_positive, confirmed_duplicate or legitimate_link.');
    sig.status = 'resolved';
    sig.resolution = { resolution: String(b.resolution), reason: String(b.reason), reviewer_id: s.user_id, at: now() };
    audit(sig.tenant_id, sig.claim_id, s.user_id, 'duplicate_signal.resolved', { duplicate_signal_id: sig.duplicate_signal_id, resolution: String(b.resolution) });
    res.json(sig);
  });

  // ---- 4. Evidence API ----

  // 4.1 Add evidence
  r.post('/evidence', (req, res) => {
    const s = authorize(req, res, ['upload_claim_document', 'raise_indicator']); if (!s) return;
    const b = req.body ?? {};
    if (!boundedReference(b.claim_id) || !boundedReference(b.evidence_type) || !boundedReference(b.source)) return err(res, 400, 'VALIDATION_ERROR', 'Bounded claim_id, evidence_type and source are required.');
    // Hard rule 7: every evidence item carries a SHA-256 hash and an
    // evidence class. No class or no hash = not evidence, 400.
    const classKey = typeof b.evidence_class === 'string' ? b.evidence_class.toLowerCase() : '';
    if (!EVIDENCE_CLASSES.has(classKey)) return err(res, 400, 'EVIDENCE_CLASS_REQUIRED', `evidence_class must be one of: ${[...EVIDENCE_CLASSES].join(', ')}.`);
    if (!validEvidenceHash(b.hash)) return err(res, 400, 'EVIDENCE_HASH_REQUIRED', 'hash must have SHA-256 format sha256:<64 hex characters>. Format alone does not verify content or provenance.');
    const c = claims.get(String(b.claim_id));
    // F-09: another insurer's record answers exactly like a missing one (no existence oracle).
    if (!c || c.tenant_id !== s.tenant_id) return err(res, 404, 'NOT_FOUND', 'Claim not found.');
    if (b.document_id !== undefined && !boundedReference(b.document_id)) return err(res, 400, 'INVALID_DOCUMENT_REFERENCE', 'document_id must be a bounded nonblank record ID when supplied.');
    if (!validDocumentBinding(b, c)) return err(res, 422, 'EVIDENCE_DOCUMENT_REVIEW_REQUIRED', 'The supplied document reference must resolve uniquely on this claim with matching full claimed SHA-256 metadata. This does not verify content or source.');
    const e: EvidenceItem = { evidence_id: nid('evd'), tenant_id: s.tenant_id, claim_id: c.claim_id, evidence_type: String(b.evidence_type), source: String(b.source), document_id: b.document_id, description: b.description, evidence_class: classKey, hash: String(b.hash), created_at: now() };
    evidence.set(e.evidence_id, e);
    audit(s.tenant_id, e.claim_id, s.user_id, 'claim.evidence_added', { evidence_id: e.evidence_id, evidence_class: classKey, ...(e.document_id !== undefined ? { document_id: e.document_id } : {}) });
    res.status(201).json(e);
  });

  // 4.2 Get evidence (executives get a summary, never raw evidence)
  r.get('/evidence/:id', (req, res) => {
    const s = authorize(req, res, ['view_evidence']); if (!s) return;
    const e = evidence.get(String(req.params.id));
    // F-09: another insurer's record answers exactly like a missing one (no existence oracle).
    if (!e || e.tenant_id !== s.tenant_id) return err(res, 404, 'NOT_FOUND', 'Evidence not found.');
    if (s.access === 'summary') return res.json({ evidence_id: e.evidence_id, claim_id: e.claim_id, evidence_type: e.evidence_type, evidence_class: e.evidence_class ?? null, created_at: e.created_at, summary_only: true });
    res.json(e);
  });

  // 4.3 Link evidence to claim
  r.post('/claims/:claimId/evidence-links', (req, res) => {
    const got = getClaim(req, res, ['raise_indicator', 'upload_claim_document']); if (!got) return;
    const { c, s } = got;
    const b = req.body ?? {};
    if (!boundedReference(b.evidence_id) || !boundedReference(b.link_type) || (b.indicator_id !== undefined && !boundedReference(b.indicator_id))) return err(res, 400, 'VALIDATION_ERROR', 'Bounded evidence_id, link_type and optional indicator_id are required.');
    const e = evidence.get(b.evidence_id);
    if (!e || e.tenant_id !== c.tenant_id) return err(res, 404, 'NOT_FOUND', 'Evidence not found.');
    if (e.claim_id !== c.claim_id) return err(res, 422, 'EVIDENCE_CLAIM_MISMATCH', 'Evidence must belong to this claim. Cross-claim references require a separately reviewed workflow.');
    if (!usableEvidence(e, c) || !Array.isArray(c.evidence_links)) return err(res, 409, 'EVIDENCE_REVIEW_REQUIRED', 'Existing evidence metadata needs review before a new link can be recorded.');
    if (b.indicator_id !== undefined && (!Array.isArray(c.indicators) || !c.indicators.some(i => i.indicator_id === b.indicator_id))) return err(res, 422, 'INDICATOR_REFERENCE_INVALID', 'The indicator must belong to this claim.');
    const existing = c.evidence_links.find(l => l && l.evidence_id === e.evidence_id && l.link_type === b.link_type && l.indicator_id === b.indicator_id);
    if (existing) return res.json(existing);
    const link = { evidence_id: e.evidence_id, link_type: b.link_type, ...(b.indicator_id !== undefined ? { indicator_id: b.indicator_id } : {}) };
    c.evidence_links.push(link);
    audit(c.tenant_id, c.claim_id, s.user_id, 'claim.evidence_linked', link);
    res.status(201).json(link);
  });

  // 4.4 Calculate evidence strength (deterministic, explainable)
  r.post('/evidence/:id/strength', (req, res) => {
    const s = authorize(req, res, ['view_evidence']); if (!s) return;
    if (s.access !== 'yes') return err(res, 403, 'FORBIDDEN', 'Full evidence access is required to record an assessment.');
    const e = evidence.get(String(req.params.id));
    // F-09: another insurer's record answers exactly like a missing one (no existence oracle).
    if (!e || e.tenant_id !== s.tenant_id) return err(res, 404, 'NOT_FOUND', 'Evidence not found.');
    const linkedClaim = claims.get(e.claim_id);
    if (!linkedClaim || !usableEvidence(e, linkedClaim) || !boundedReference(e.source) || !Array.isArray(linkedClaim.evidence_links) || !Array.isArray(linkedClaim.documents)
      || !Number.isFinite(Date.parse(e.created_at))) return err(res, 409, 'EVIDENCE_REVIEW_REQUIRED', 'Existing evidence metadata needs review before a new assessment.');
    const sourceScores: Record<string, number> = { insurer_finance: 90, home_affairs: 95, bank: 90, claimant: 50, agent: 60, insurer: 80 };
    const sourceReliability = Object.hasOwn(sourceScores, e.source) ? sourceScores[e.source] : 50;
    // Legacy metadata heuristic, NOT independent corroboration or original verification.
    // Multiple annotations/repeated rows for the same evidence do not add more support.
    const hasLink = linkedClaim.evidence_links.some(l => l && l.evidence_id === e.evidence_id && boundedReference(l.link_type)
      && (l.indicator_id === undefined || (Array.isArray(linkedClaim.indicators) && linkedClaim.indicators.some(i => i?.indicator_id === l.indicator_id))));
    const documents = new Set(linkedClaim.documents.filter(d => d && boundedReference(d.document_id)).map(d => d.document_id)).size;
    const corroboration = Math.min(100, 40 + (hasLink ? 20 : 0) + documents * 5);
    // No verified provenance attestation exists in this route; hash syntax earns no points.
    const provenance = 0;
    const ageDays = (Date.now() - Date.parse(e.created_at)) / 86_400_000;
    const recency = Math.min(100, Math.max(20, Math.round(100 - ageDays * 2)));
    const score = Math.round(sourceReliability * 0.35 + corroboration * 0.25 + provenance * 0.2 + recency * 0.2);
    const label = score >= 70 ? 'strong' : score >= 40 ? 'moderate' : 'weak';
    e.strength = { evidence_id: e.evidence_id, evidence_strength_score: score, source_reliability: sourceReliability, corroboration, provenance, recency, label,
      method: 'workspace_metadata_heuristic_v2', document_reference_check: e.document_id === undefined ? 'not_supplied' : 'same_claim_matching_claimed_digest', provenance_basis: 'not_verified_no_points_awarded', content_hash_verified: false, source_authenticated: false,
      automatic_adverse_action: false, human_review_required: true,
      limitation: 'Caller metadata and record links are not authenticated originals or independent corroboration. A full-length hash is not content verification.' };
    if (linkedClaim) linkedClaim.evidence_strength_score = score;
    res.json(e.strength);
  });

  // ---- 5. Adverse-action API (approval-gated; appeal always available) ----

  // 5.1 Create adverse action (proposal only, never automatic)
  r.post('/adverse-actions', (req, res) => {
    const s = authorize(req, res, ['hold_claim', 'raise_indicator']); if (!s) return;
    const b = req.body ?? {};
    if (!b.claim_id || !b.action_type || !b.reason_code || !b.reason_text) return err(res, 400, 'VALIDATION_ERROR', 'claim_id, action_type, reason_code and reason_text are required. The proposer is taken from the signed-in session; proposed_by in the body is ignored.');
    const c = claims.get(String(b.claim_id));
    // F-09: another insurer's record answers exactly like a missing one (no existence oracle).
    if (!c || c.tenant_id !== s.tenant_id) return err(res, 404, 'NOT_FOUND', 'Claim not found.');
    const citations = citedEvidence(b.evidence_ids === undefined ? [] : b.evidence_ids, c, res); if (!citations) return;
    const a: AdverseAction = { adverse_action_id: nid('adv'), tenant_id: s.tenant_id, claim_id: c.claim_id, action_type: String(b.action_type), reason_code: String(b.reason_code), reason_text: String(b.reason_text), evidence_ids: citations, amount_cents: typeof b.amount_cents === 'number' ? b.amount_cents : undefined, proposed_by: s.user_id, status: 'proposed', expires_at: b.expires_at, automatic: false, appeal_available: true, created_at: now() };
    adverseActions.set(a.adverse_action_id, a);
    audit(c.tenant_id, c.claim_id, s.user_id, 'adverse_action.proposed', { adverse_action_id: a.adverse_action_id, action_type: a.action_type, reason_code: a.reason_code, evidence_ids: citations });
    res.status(201).json({ ...a, human_approval_required: true });
  });

  // 5.2 Approve adverse action (only approvers; claim changes state only now)
  r.post('/adverse-actions/:id/approval', (req, res) => {
    const s = authorize(req, res, ['approve_hold', 'decline_claim']); if (!s) return;
    const a = adverseActions.get(String(req.params.id));
    // F-09: another insurer's record answers exactly like a missing one (no existence oracle).
    if (!a || a.tenant_id !== s.tenant_id) return err(res, 404, 'NOT_FOUND', 'Adverse action not found.');
    const b = req.body ?? {};
    if (!b.decision) return err(res, 400, 'VALIDATION_ERROR', 'decision is required. The approver is taken from the signed-in session; approver_id in the body is ignored.');
    if (!['approve', 'reject'].includes(b.decision)) return err(res, 422, 'BUSINESS_RULE_VIOLATION', 'decision must be approve or reject.');
    if (b.reason !== undefined && typeof b.reason !== 'string') return err(res, 400, 'VALIDATION_ERROR', 'reason must be text when supplied.');
    if (a.proposed_by === s.user_id) return err(res, 403, 'PROPOSER_CANNOT_APPROVE', 'The proposer cannot approve their own adverse action; a different signed-in user must approve it.');
    const c = claims.get(a.claim_id);
    if (!c || c.tenant_id !== a.tenant_id) return err(res, 409, 'LINKED_RECORD_REVIEW_REQUIRED', 'The linked review records need manual review. No decision was changed.');
    // Fresh HTTP keys cannot rewrite a completed human review or reactivate a reversal.
    // An exact retry preserves the original actor/time and emits no second audit event.
    if (a.status !== 'proposed' || a.approval) {
      if (a.status === (b.decision === 'approve' ? 'active' : 'rejected') && a.approval && a.approval.decision === b.decision
        && a.approval.approver_id === s.user_id && a.approval.reason === b.reason) return res.json({ ...a, appeal_available: true, appeal_route: '/api/v1/appeals' });
      return err(res, 409, 'REVIEW_ALREADY_DECIDED', 'This review cannot be overwritten or reactivated. Review the original decision and use the appeal process.');
    }
    if (b.decision === 'approve' && !citedEvidence(a.evidence_ids, c, res, true)) return;
    if (!['hold', 'decline', 'reduce'].includes(a.action_type) || !a.proposed_by
      || (a.action_type === 'reduce' && (typeof a.amount_cents !== 'number' || !Number.isSafeInteger(a.amount_cents) || a.amount_cents < 0
        || !Number.isSafeInteger(c.amount_claimed_cents) || a.amount_cents > c.amount_claimed_cents))) return err(res, 409, 'ACTION_REVIEW_REQUIRED', 'This proposed action needs manual review before a decision can be recorded.');
    if (b.decision === 'approve' && ['decline', 'reduce'].includes(a.action_type) && (!positiveCents(c.amount_claimed_cents) || c.amount_paid_cents !== 0)) return err(res, 409, 'MONEY_STATE_REVIEW_REQUIRED', 'Existing claim money needs review before applying a monetary claim decision.');
    if (b.decision === 'approve' && ['decline', 'reduce'].includes(a.action_type) && c.payment_instruction !== undefined) return err(res, 409, 'PAYMENT_INSTRUCTION_REVIEW_REQUIRED', 'An instruction is already recorded. Reconcile it before applying a monetary claim decision.');
    if (b.decision === 'approve') {
      const active = activeClaimReviews(c).filter(other => other.adverse_action_id !== a.adverse_action_id);
      // Preserve independent concurrent holds and their separate appeals, but
      // never let a new monetary decision overwrite one, or vice versa.
      if (active.length && !(a.action_type === 'hold' && c.status === 'on_hold' && active.every(other => other.action_type === 'hold' && independentlyApproved(other)))) {
        return err(res, 409, 'ACTIVE_REVIEW_TRANSITION_REQUIRED', 'Another active adverse decision needs its reviewed transition process. This proposal is retained and may still be rejected; no existing review or claim state was changed.');
      }
      if (!active.length && ['on_hold', 'declined'].includes(c.status)) return err(res, 409, 'ACTIVE_REVIEW_TRANSITION_REQUIRED', 'Claim state and active review records need reconciliation before another adverse approval. No decision was applied.');
    }
    a.approval = { decision: String(b.decision), approver_id: s.user_id, reason: b.reason, at: now() };
    a.status = b.decision === 'approve' ? 'active' : 'rejected';
    if (c && a.status === 'active') {
      if (a.action_type === 'hold') c.status = 'on_hold';
      if (a.action_type === 'decline') { c.status = 'declined'; c.decided_at = now(); }
      if (a.action_type === 'reduce') { c.status = 'approved'; c.amount_approved_cents = Number(a.amount_cents ?? 0); c.decided_at = now(); }
    }
    audit(a.tenant_id, a.claim_id, s.user_id, a.status === 'active' ? 'adverse_action.approved' : 'adverse_action.rejected', { adverse_action_id: a.adverse_action_id, action_type: a.action_type, reason: b.reason ? String(b.reason) : undefined, evidence_ids: a.evidence_ids });
    if (c && a.status === 'active' && (a.action_type === 'decline' || a.action_type === 'reduce')) {
      audit(a.tenant_id, a.claim_id, s.user_id, `claim.decision_applied.${a.action_type}`, { adverse_action_id: a.adverse_action_id, amount_approved_cents: c.amount_approved_cents });
      c.notes.push({ note_id: nid('nte'), note_type: 'decision', content: `${a.action_type}: ${a.reason_text}`, visibility: 'internal', author_id: s.user_id, created_at: now() });
    }
    res.json({ ...a, appeal_available: true, appeal_route: '/api/v1/appeals' });
  });

  // 5.3 Create appeal (always available to claimant side)
  r.post('/appeals', (req, res) => {
    const s = authorize(req, res, ['submit_claim', 'view_own_claim']); if (!s) return;
    const b = req.body ?? {};
    if (!b.claim_id || !b.adverse_action_id || !b.claimant_id || !b.appeal_reason) return err(res, 400, 'VALIDATION_ERROR', 'claim_id, adverse_action_id, claimant_id and appeal_reason are required.');
    const a = adverseActions.get(String(b.adverse_action_id));
    // F-09: another insurer's record answers exactly like a missing one (no existence oracle).
    if (!a || a.tenant_id !== s.tenant_id) return err(res, 404, 'NOT_FOUND', 'Adverse action not found.');
    const c = claims.get(String(b.claim_id));
    // F-09: another insurer's record answers exactly like a missing one (no existence oracle).
    if (!c || c.tenant_id !== s.tenant_id) return err(res, 404, 'NOT_FOUND', 'Claim not found.');
    if (a.claim_id !== c.claim_id) return err(res, 422, 'APPEAL_CLAIM_MISMATCH', 'The appeal must refer to the claim belonging to this adverse action.');
    const ap: Appeal = { appeal_id: nid('apl'), tenant_id: s.tenant_id, claim_id: String(b.claim_id), adverse_action_id: a.adverse_action_id, claimant_id: String(b.claimant_id), appeal_reason: String(b.appeal_reason), status: 'received', created_at: now() };
    appeals.set(ap.appeal_id, ap);
    res.status(201).json(ap);
  });

  // 5.4 Decide appeal (a separate reviewer; overturning reverses the action)
  r.post('/appeals/:id/decision', (req, res) => {
    const s = authorize(req, res, ['decline_claim', 'approve_hold']); if (!s) return;
    const ap = appeals.get(String(req.params.id));
    // F-09: another insurer's record answers exactly like a missing one (no existence oracle).
    if (!ap || ap.tenant_id !== s.tenant_id) return err(res, 404, 'NOT_FOUND', 'Appeal not found.');
    const b = req.body ?? {};
    if (!b.outcome) return err(res, 400, 'VALIDATION_ERROR', 'outcome is required. The reviewer is taken from the signed-in session; reviewer_id in the body is ignored.');
    if (!['overturned', 'upheld'].includes(b.outcome)) return err(res, 422, 'BUSINESS_RULE_VIOLATION', 'outcome must be overturned or upheld.');
    if (b.outcome_reason !== undefined && typeof b.outcome_reason !== 'string') return err(res, 400, 'VALIDATION_ERROR', 'outcome_reason must be text when supplied.');
    const a = adverseActions.get(ap.adverse_action_id);
    const c = claims.get(ap.claim_id);
    if (!a || !c || a.tenant_id !== ap.tenant_id || c.tenant_id !== ap.tenant_id || a.claim_id !== c.claim_id) return err(res, 409, 'LINKED_RECORD_REVIEW_REQUIRED', 'The linked review records need manual review. No decision was changed.');
    if (a.approval?.approver_id === s.user_id) return err(res, 422, 'BUSINESS_RULE_VIOLATION', 'The appeal reviewer must be different from the original approver.');
    const citations = citedEvidence(b.evidence_ids === undefined ? [] : b.evidence_ids, c, res); if (!citations) return;
    if (ap.status !== 'received' || ap.decision) {
      if (ap.status === b.outcome && ap.decision && ap.decision.outcome === b.outcome && ap.decision.reviewer_id === s.user_id
        && ap.decision.outcome_reason === b.outcome_reason && JSON.stringify(ap.decision.evidence_ids ?? []) === JSON.stringify(citations)) return res.json(ap);
      return err(res, 409, 'REVIEW_ALREADY_DECIDED', 'This completed appeal review cannot be overwritten. Review the original decision.');
    }
    if (a.status !== 'active' || a.approval?.decision !== 'approve' || !a.proposed_by || !a.approval.approver_id
      || a.approval.approver_id === a.proposed_by) return err(res, 409, 'ADVERSE_REVIEW_REQUIRED', 'The original adverse review must be resolved before deciding this appeal. The lodged appeal is retained.');
    // Do not invent monetary/state restoration for a decline/reduction, or release
    // a superseding decision. These need a separately reviewed transition workflow.
    if (b.outcome === 'overturned' && (a.action_type !== 'hold' || c.status !== 'on_hold')) return err(res, 409, 'ACTION_REVIEW_REQUIRED', 'This reversal needs manual claim-state review. The lodged appeal is retained and no decision was changed.');
    ap.status = b.outcome;
    ap.decision = { outcome: String(b.outcome), reviewer_id: s.user_id, outcome_reason: b.outcome_reason, evidence_ids: citations, at: now() };
    audit(ap.tenant_id, ap.claim_id, s.user_id, `appeal.${b.outcome}`, { appeal_id: ap.appeal_id, adverse_action_id: ap.adverse_action_id, evidence_ids: citations });
    if (b.outcome === 'overturned') {
      a.status = 'reversed';
      const otherActive = [...adverseActions.values()].some(other => other.adverse_action_id !== a.adverse_action_id
        && other.tenant_id === c.tenant_id && other.claim_id === c.claim_id && other.status === 'active');
      if (!otherActive) c.status = 'under_review';
    }
    res.json(ap);
  });

  // Content/target fingerprints and local receipt consistency only, NOT a
  // signature, lawful communication approval or immutable source authentication.
  const notificationDigest = (n: Notification): string | null => {
    if (![n.notification_id, n.tenant_id, n.claim_id, n.recipient_id, n.template_id].every(boundedReference)
      || n.channel !== 'sms' || n.language !== 'en' || !MESSAGE_TEMPLATES.some(t => t.id === n.template_id)
      || typeof n.rendered_body !== 'string' || !n.rendered_body.trim() || n.rendered_body.length > 16384
      || !Array.isArray(n.wording_warnings) || !n.wording_warnings.every(w => typeof w === 'string')
      || typeof n.send_disabled !== 'boolean' || typeof n.created_at !== 'string' || !Number.isFinite(Date.parse(n.created_at))) return null;
    return replayHash([n.notification_id, n.tenant_id, n.claim_id, n.recipient_id, n.channel, n.template_id, n.language,
      n.rendered_body, n.wording_warnings, n.send_disabled, n.created_at]);
  };
  const validNotificationApproval = (n: Notification, digest: string | null) => digest !== null && n.send_disabled === true
    && n.status === 'draft_approved_not_sent' && n.wording_warnings.length === 0 && wordingProblems(n.rendered_body!).length === 0
    && boundedReference(n.approved_by) && typeof n.approved_at === 'string' && Number.isFinite(Date.parse(n.approved_at))
    && n.approved_draft_sha256 === digest && n.approval_receipt_sha256 === replayHash([n.notification_id, digest, n.approved_by, n.approved_at]);
  const publicNotification = (n: Notification) => {
    const digest = notificationDigest(n);
    const recorded = [n.approved_by, n.approved_at, n.approved_draft_sha256, n.approval_receipt_sha256].some(v => v !== undefined);
    return { ...n, draft_sha256: digest, approval_integrity: validNotificationApproval(n, digest) ? 'recorded_metadata_matches'
      : recorded || n.status === 'draft_approved_not_sent' ? 'review_required' : 'not_recorded' };
  };

  // ---- 6. Notification API: DRAFTS ONLY. The app never sends SMS or email. ----

  // 6.1 Create a notification draft (template rendering; sending is disabled by design)
  r.post('/notifications', (req, res) => {
    const s = authorize(req, res, ['request_documents', 'raise_indicator']); if (!s) return;
    const b = req.body ?? {};
    if (![b.claim_id, b.recipient_id, b.template_id].every(boundedReference) || b.channel !== 'sms' || (b.language !== undefined && b.language !== 'en')) return err(res, 400, 'VALIDATION_ERROR', 'Bounded claim/recipient/template IDs, sms channel and English draft language are supported by the current templates only.');
    if (!MESSAGE_TEMPLATES.some((t) => t.id === b.template_id)) return err(res, 400, 'VALIDATION_ERROR', 'Unknown template_id.');
    const c = claims.get(String(b.claim_id));
    // F-09: another insurer's record answers exactly like a missing one (no existence oracle).
    if (!c || c.tenant_id !== s.tenant_id) return err(res, 404, 'NOT_FOUND', 'Claim not found.');
    const variableFields = ['insurer_name', 'claim_reference', 'document_type', 'due_date', 'phone_number', 'office_hours'];
    if (!recordValue(b.variables) || !boundedReference(b.variables.insurer_name) || Object.keys(b.variables).some(k => !variableFields.includes(k))
      || Object.values(b.variables).some(v => typeof v !== 'string' || !v.trim() || v.length > 1024 || /[\u0000-\u001f\u007f]/.test(v))) return err(res, 400, 'VALIDATION_ERROR', 'Supply the insurer name and supported plain-text template variables only; no blank, object or control-character values.');
    const vars = b.variables as TemplateVars;
    const draft = renderDraft(b.template_id as TemplateId, vars);
    const warnings = wordingProblems(draft.body);
    const n: Notification = {
      notification_id: nid('ntf'), tenant_id: s.tenant_id, claim_id: c.claim_id, recipient_id: String(b.recipient_id),
      channel: String(b.channel), template_id: String(b.template_id), language: String(b.language ?? 'en'),
      status: warnings.length ? 'draft_needs_rewording' : draft.status,
      rendered_body: draft.body, wording_warnings: warnings,
      send_disabled: true, created_at: now(),
    };
    notifications.set(n.notification_id, n);
    audit(c.tenant_id, c.claim_id, s.user_id, 'claim.notification_drafted', { notification_id: n.notification_id, template_id: n.template_id });
    res.status(201).json({ ...publicNotification(n), message: 'Draft only. ClaimTrace never sends SMS or email to claimants; a person sends approved wording from the insurer\'s own systems.' });
  });

  // 6.1b Approve a notification draft (approver from the signed-in session; the draft is still never sent by the app)
  r.post('/notifications/:id/approval', (req, res) => {
    if (authUserOf(req)?.via !== 'token') return err(res, 401, 'SIGNED_SESSION_REQUIRED', 'A signed-in session is required for wording approval; no sample approval is substituted.');
    const s = authorize(req, res, ['request_documents', 'raise_indicator']); if (!s) return;
    if (s.access !== 'yes' || !boundedReference(s.user_id)) return err(res, 403, 'FORBIDDEN', 'Full wording-review permission and a bounded signed actor are required.');
    const n = notifications.get(String(req.params.id));
    // F-09: another insurer's record answers exactly like a missing one (no existence oracle).
    if (!n || n.tenant_id !== s.tenant_id) return err(res, 404, 'NOT_FOUND', 'Notification not found.');
    const c = claims.get(n.claim_id);
    if (n.notification_id !== String(req.params.id) || !c || c.claim_id !== n.claim_id || c.tenant_id !== n.tenant_id) return err(res, 409, 'LINKED_RECORD_REVIEW_REQUIRED', 'The linked claim needs review before wording approval.');
    const digest = notificationDigest(n);
    if (!digest || n.send_disabled !== true || !['draft_requires_human_approval', 'draft_needs_rewording', 'draft_approved_not_sent'].includes(n.status)) return err(res, 409, 'NOTIFICATION_REVIEW_REQUIRED', 'The retained draft needs review. No approval or delivery was recorded.');
    const b = req.body ?? {};
    if (n.status === 'draft_approved_not_sent') {
      if (!validNotificationApproval(n, digest)) return err(res, 409, 'NOTIFICATION_REVIEW_REQUIRED', 'The retained wording approval cannot be verified against this draft. It was not backfilled or replaced.');
      if (n.approved_by !== s.user_id) return err(res, 409, 'NOTIFICATION_ALREADY_APPROVED', 'The original wording approver is retained; a later request cannot replace that reviewer.');
    } else if ([n.approved_by, n.approved_at, n.approved_draft_sha256, n.approval_receipt_sha256].some(v => v !== undefined)) return err(res, 409, 'NOTIFICATION_REVIEW_REQUIRED', 'Inconsistent approval metadata needs review; no approval was inferred.');
    if (b.acknowledged_not_sent !== true || typeof b.expected_draft_sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(b.expected_draft_sha256)) return err(res, 400, 'VALIDATION_ERROR', 'The exact reviewed draft_sha256 and acknowledged_not_sent: true are required.');
    if (b.expected_draft_sha256 !== digest) return err(res, 409, 'NOTIFICATION_DRAFT_CHANGED', 'This draft differs from the reviewed snapshot. Read and review it again; no approval was recorded.');
    // Recompute on the current body, even when legacy cached warnings are empty.
    if (n.status === 'draft_needs_rewording' || n.wording_warnings.length || wordingProblems(n.rendered_body!).length) return err(res, 422, 'WORDING_REVIEW_REQUIRED', 'This draft still needs wording review. Warnings were not cleared and nothing was sent.');
    if (n.status !== 'draft_approved_not_sent') {
      n.approved_by = s.user_id; n.approved_at = now(); n.approved_draft_sha256 = digest;
      n.approval_receipt_sha256 = replayHash([n.notification_id, digest, n.approved_by, n.approved_at]);
      n.status = 'draft_approved_not_sent';
      audit(n.tenant_id, n.claim_id, s.user_id, 'claim.notification_approved', { notification_id: n.notification_id, draft_sha256: digest });
    }
    res.json({ ...publicNotification(n), message: 'Approved wording only. ClaimTrace still never sends it; a person sends it from the insurer\'s own systems.' });
  });

  // 6.2 Get notification status
  r.get('/notifications/:id', (req, res) => {
    const s = authorize(req, res, ['request_documents', 'raise_indicator', 'view_claim_indicators']); if (!s) return;
    if (s.access !== 'yes') return err(res, 403, 'FORBIDDEN', 'Full notification access is required to read claimant-message text; summary access does not expose drafts.');
    const n = notifications.get(String(req.params.id));
    // F-09: another insurer's record answers exactly like a missing one (no existence oracle).
    if (!n || n.tenant_id !== s.tenant_id) return err(res, 404, 'NOT_FOUND', 'Notification not found.');
    res.setHeader('Cache-Control', 'no-store');
    res.json(publicNotification(n));
  });

  // P1-9b: machine-readable API description.
  r.get('/openapi.json', (_req, res) => {
    res.json(openApiSpec());
  });

  return r;
}

// ---- P1-5: document and media forensics ----------------------------------
// Pure per-claim checks at module level (keeps the router closure small).
// Findings are neutral leads with evidence classes; nothing here holds or
// decides a claim. Cross-claim perceptual and signature matches read the
// tenant-scoped document registry.
interface DocFindingsBody {
  pdf_base64?: string;
  image_rgba?: { width: number; height: number; pixels: number[]; document_label?: string };
  doc_dates?: Omit<DocDateFacts, 'claim_id' | 'claim_date_of_death'>;
  serial?: Omit<SerialFacts, 'claim_id'>;
  signature_facts?: SignatureFact[];
  bank_statement?: BankStatementFacts;
}

const recordValue = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const optionalBounded = (v: unknown) => v === undefined || boundedReference(v);
const validDateOnly = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
  && Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v;
const optionalDate = (v: unknown) => v === undefined || validDateOnly(v);
const signatureKey = (f: SignatureFact) => JSON.stringify([f.claim_id, f.doctor_id, claimedDigest(f.signature_hash)]);
const validSignatureFacts = (v: unknown): v is SignatureFact[] => Array.isArray(v) && v.length <= 256
  && v.every(f => recordValue(f) && boundedReference(f.claim_id) && boundedReference(f.doctor_id) && optionalBounded(f.doctor_name) && validSha256(f.signature_hash))
  && new Set(v.map(f => signatureKey(f as SignatureFact))).size === v.length;

// Resource bounds and shape/metadata checks only, not a forensic validation standard.
function validDocFindingsInput(value: unknown): value is DocFindingsBody {
  if (!recordValue(value)) return false;
  const b = value;
  if (b.pdf_base64 !== undefined) {
    if (typeof b.pdf_base64 !== 'string' || !b.pdf_base64.length || b.pdf_base64.length > 1_398_104
      || b.pdf_base64.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(b.pdf_base64)) return false;
    const bytes = Buffer.from(b.pdf_base64, 'base64');
    if (bytes.length > 1_048_576 || bytes.toString('base64') !== b.pdf_base64 || bytes.subarray(0, 5).toString('ascii') !== '%PDF-') return false;
  }
  if (b.image_rgba !== undefined) {
    const i = b.image_rgba;
    if (!recordValue(i) || !Number.isSafeInteger(i.width) || !Number.isSafeInteger(i.height)
      || (i.width as number) < 1 || (i.height as number) < 1 || (i.width as number) * (i.height as number) > 65_536
      || !Array.isArray(i.pixels) || i.pixels.length !== (i.width as number) * (i.height as number) * 4
      || !i.pixels.every(p => Number.isInteger(p) && p >= 0 && p <= 255) || !optionalBounded(i.document_label)) return false;
  }
  if (b.doc_dates !== undefined) {
    const d = b.doc_dates;
    if (!recordValue(d) || !boundedReference(d.document_label) || !optionalDate(d.document_date_of_death) || !optionalDate(d.document_issue_date)
      || (d.document_date_of_death === undefined && d.document_issue_date === undefined)) return false;
  }
  if (b.serial !== undefined) {
    const s = b.serial;
    if (!recordValue(s) || !boundedReference(s.document_label) || !optionalBounded(s.serial_number) || !optionalBounded(s.reference_serial_number)
      || !optionalBounded(s.sa_id_number) || [s.serial_number, s.reference_serial_number, s.sa_id_number].every(v => v === undefined)) return false;
  }
  if (b.signature_facts !== undefined && !validSignatureFacts(b.signature_facts)) return false;
  if (b.bank_statement !== undefined) {
    const f = b.bank_statement;
    if (!recordValue(f) || !boundedReference(f.document_label) || !Number.isSafeInteger(f.opening_balance_cents) || !Number.isSafeInteger(f.closing_balance_cents)
      || !Array.isArray(f.transactions) || f.transactions.length > 4096 || !f.transactions.every(t => recordValue(t) && Number.isSafeInteger(t.amount_cents))) return false;
    let computed = f.opening_balance_cents as number;
    for (const t of f.transactions) { computed += t.amount_cents as number; if (!Number.isSafeInteger(computed)) return false; }
    if (!Number.isSafeInteger((f.closing_balance_cents as number) - computed)) return false;
  }
  return b.pdf_base64 !== undefined || b.image_rgba !== undefined || b.doc_dates !== undefined || b.serial !== undefined
    || (Array.isArray(b.signature_facts) && b.signature_facts.length > 0) || b.bank_statement !== undefined;
}

function runDocumentFindings(c: Claim, b: DocFindingsBody): { findings: DocumentFinding[]; entry: DocRegistryEntry; error?: { code: string; message: string } } {
  const findings: DocumentFinding[] = [];
  const entry: DocRegistryEntry = { entry_id: nid('dreg'), tenant_id: c.tenant_id, claim_id: c.claim_id, document_label: b.image_rgba?.document_label ?? b.doc_dates?.document_label, signatures: [] };
  if (b.pdf_base64) {
    try { findings.push(...scanPdfForEdits(Buffer.from(b.pdf_base64, 'base64')).findings); }
    catch { return { findings, entry, error: { code: 'PDF_UNREADABLE', message: 'The PDF bytes could not be read. Upload the original file.' } }; }
  }
  if (b.image_rgba) {
    let hash: string;
    try { hash = dHashFromRgba(b.image_rgba.width, b.image_rgba.height, b.image_rgba.pixels); }
    catch { return { findings, entry, error: { code: 'IMAGE_UNREADABLE', message: 'The image pixels could not be read. Supply width, height and RGBA pixels.' } }; }
    entry.perceptual_hash = hash;
    for (const o of docRegistry.values()) {
      if (o.tenant_id === c.tenant_id && o.claim_id !== c.claim_id && o.perceptual_hash && /^[0-9a-f]{16}$/i.test(o.perceptual_hash)) {
        const { similar, distance } = perceptualHashesSimilar(o.perceptual_hash, hash);
        if (similar) findings.push(perceptualMatchFinding(o.claim_id, distance));
      }
    }
  }
  if (b.doc_dates) findings.push(...dateConflictFindings({ document_label: b.doc_dates.document_label, document_date_of_death: b.doc_dates.document_date_of_death, document_issue_date: b.doc_dates.document_issue_date, claim_id: c.claim_id, claim_date_of_death: c.date_of_death ?? '', claim_submitted_at: c.submitted_at }));
  if (b.serial) findings.push(...serialFindings({ claim_id: c.claim_id, document_label: b.serial.document_label, serial_number: b.serial.serial_number, reference_serial_number: b.serial.reference_serial_number, sa_id_number: b.serial.sa_id_number }));
  entry.signatures = (b.signature_facts ?? []).map(f => ({ claim_id: c.claim_id, doctor_id: f.doctor_id, ...(f.doctor_name !== undefined ? { doctor_name: f.doctor_name } : {}), signature_hash: 'sha256:' + claimedDigest(f.signature_hash) }));
  const sigFacts = new Map(entry.signatures.map(f => [signatureKey(f), f]));
  const currentHashes = new Set(entry.signatures.map(f => claimedDigest(f.signature_hash)));
  for (const o of docRegistry.values()) if (o.tenant_id === c.tenant_id) for (const f of o.signatures) {
    if (!currentHashes.has(claimedDigest(f.signature_hash))) continue;
    const scoped = { claim_id: o.claim_id, doctor_id: f.doctor_id, signature_hash: 'sha256:' + claimedDigest(f.signature_hash) };
    sigFacts.set(signatureKey(scoped), scoped);
  }
  findings.push(...signatureReuseFindings([...sigFacts.values()]));
  if (b.bank_statement) findings.push(...balanceMathFindings(b.bank_statement));
  return { findings: findings.map(f => ({ ...f, evidence_class: 'inference' })), entry };
}

// ---- P0-5: local persistent store for workspace records -----------------
// Records stay tenant-scoped in the maps above (every route checks
// tenant_id); local snapshots preserve the known collections and scoped replay receipts.
// With a database the snapshot is one PostgreSQL row (server/stateDb.ts); without
// one it is a local file. One writer only (ADR-006). The savings ledger rides along.
let persistFile: string | null = null;

export function initWorkspacePersistence(file?: string) {
  const candidate = file ?? path.resolve('.data', 'workspace-api.json');
  if (stateExists(candidate)) rehydrateWorkspaceState(candidate);
  persistFile = candidate;
}

export function disableWorkspacePersistence() { persistFile = null; }

interface WorkspaceSnapshot {
  version: 1;
  seq: number;
  claims: Claim[]; dupChecks: DupCheck[]; dupSignals: DupSignal[]; evidence: EvidenceItem[];
  adverseActions: AdverseAction[]; appeals: Appeal[]; notifications: Notification[]; auditEvents: AuditEvent[];
  docRegistry: DocRegistryEntry[];
  riskScores: [string, { tenant_id: string; kind: 'agent' | 'provider'; score: IntegrityScore; scored_at: string }][];
  idem: [string, { status: number; body: unknown }][];
  scoped_idem_version?: 1;
  scoped_idem?: [string, ScopedWorkspaceReplay][];
  savings?: savings.SavingsSnapshot;
}

export function persistWorkspaceState(file?: string) {
  const f = file ?? persistFile;
  if (!f) return;
  const snap: WorkspaceSnapshot = {
    version: 1, seq,
    claims: [...claims.values()], dupChecks: [...dupChecks.values()], dupSignals: [...dupSignals.values()],
    evidence: [...evidence.values()], adverseActions: [...adverseActions.values()], appeals: [...appeals.values()],
    notifications: [...notifications.values()], auditEvents: [...auditEvents.values()],
    docRegistry: [...docRegistry.values()], riskScores: [...riskScores.entries()], idem: [...idem.entries()],
    scoped_idem_version: 1, scoped_idem: [...scopedIdem.entries()],
    savings: savings.exportSavingsState(),
  };
  writeState(f, JSON.stringify(snap));
}

// Replaces all in-memory state with the file contents (a simulated restart).
// A corrupt file is quarantined and the workspace starts empty, loudly,
// rather than serving half-loaded records.
export function rehydrateWorkspaceState(file: string) {
  let snap: WorkspaceSnapshot;
  try {
    snap = JSON.parse(readState(file) ?? '') as WorkspaceSnapshot;
    if (snap.version !== 1 || !Array.isArray(snap.claims)) throw new Error('bad snapshot');
  } catch (e) {
    quarantineState(file);
    console.error(`[workspace] persisted state at ${file} was unreadable and was quarantined: ${(e as Error).message}`);
    return;
  }
  // Validate replay metadata BEFORE changing any live collection. Do not quarantine,
  // rewrite, auto-upgrade legacy receipt identity or discard malformed replay history.
  const legacyKeys = new Set<string>();
  if (!Array.isArray(snap.idem) || snap.idem.some(entry => {
    if (!Array.isArray(entry) || entry.length !== 2 || typeof entry[0] !== 'string' || legacyKeys.has(entry[0]) || !entry[1] || !Number.isInteger(entry[1].status) || !Object.hasOwn(entry[1], 'body')) return true;
    legacyKeys.add(entry[0]); return false;
  })) throw Error('Workspace replay history is invalid; original file retained.');
  if ((snap.scoped_idem !== undefined || snap.scoped_idem_version !== undefined)
    && (snap.scoped_idem_version !== 1 || !validScopedReplayEntries(snap.scoped_idem))) throw Error('Workspace scoped replay metadata is invalid; original file retained.');
  if (snap.savings !== undefined && !savings.validSavingsSnapshot(snap.savings)) throw Error('Workspace savings ledger is invalid; original file retained.');
  if (['dupChecks', 'dupSignals', 'evidence', 'adverseActions', 'appeals', 'notifications', 'auditEvents'].some(key => !Array.isArray((snap as unknown as Record<string, unknown>)[key]))) throw Error('Workspace collections are invalid; original file retained.');
  resetWorkspaceStore();
  for (const c of snap.claims) claims.set(c.claim_id, c);
  for (const d of snap.dupChecks) dupChecks.set(d.duplicate_check_id, d);
  for (const d of snap.dupSignals) dupSignals.set(d.duplicate_signal_id, d);
  for (const e of snap.evidence) evidence.set(e.evidence_id, e);
  for (const a of snap.adverseActions) adverseActions.set(a.adverse_action_id, a);
  for (const a of snap.appeals) appeals.set(a.appeal_id, a);
  for (const n of snap.notifications) notifications.set(n.notification_id, n);
  for (const a of snap.auditEvents) auditEvents.set(a.audit_id, a);
  for (const d of snap.docRegistry ?? []) docRegistry.set(d.entry_id, d);
  for (const [k, v] of snap.riskScores ?? []) riskScores.set(k, v);
  for (const [k, v] of snap.idem) idem.set(k, v);
  for (const [k, v] of snap.scoped_idem ?? []) scopedIdem.set(k, v);
  if (snap.savings) savings.importSavingsState(snap.savings); else savings.resetSavingsStore();
  seq = snap.seq;
}

export function resetWorkspaceStore() {
  claims.clear(); dupChecks.clear(); dupSignals.clear(); evidence.clear();
  adverseActions.clear(); appeals.clear(); notifications.clear(); auditEvents.clear(); docRegistry.clear(); riskScores.clear(); idem.clear(); scopedIdem.clear(); seq = 0;
}
// Exported for the duplicate-checks tests that seed claims directly.
export const workspaceStore = { claims, dupSignals, dupChecks, adverseActions, appeals };

// P1-9b: compact OpenAPI 3.0 description of the workspace v1 surface.
export function openApiSpec() {
  const p = (summary: string, caps: string[]) => ({ summary, 'x-required-capabilities': caps, responses: { '200': { description: 'OK' }, '400': { description: 'Validation error' }, '403': { description: 'Forbidden / cross-tenant' }, '404': { description: 'Not found' } } });
  return {
    openapi: '3.0.3',
    info: { title: 'ClaimTrace workspace API', version: 'pilot-ready', description: 'Sample data only. Humans decide; adverse actions need approval; notifications are drafts only; sending is disabled. Money is integer cents.' },
    paths: {
      '/claims': { post: p('Create a claim', ['submit_claim', 'escalate_claim', 'register_claim']), get: p('List claims', ['view_own_claim']) },
      '/claims/{claimId}': { get: p('Get a claim', ['view_own_claim']), patch: p('Patch owner_id/agent_id/channel only', ['escalate_claim']) },
      '/claims/{claimId}/audit': { get: p('Claim audit trail', ['view_audit_log']) },
      '/claims/{claimId}/assignment': { post: p('Assign a claim', ['escalate_claim']) },
      '/claims/{claimId}/notes': { post: p('Add a note', ['view_own_claim']) },
      '/claims/{claimId}/documents': { post: p('Register a document', ['upload_claim_document']) },
      '/claims/{claimId}/clock/pause': { post: p('Pause the PPR clock', ['escalate_claim']) },
      '/claims/{claimId}/clock/resume': { post: p('Resume the PPR clock', ['escalate_claim']) },
      '/claims/{claimId}/checks': { post: p('Run claim checks', ['raise_indicator']) },
      '/claims/{claimId}/decision': { post: p('Record a human decision', ['approve_hold']) },
      '/claims/{claimId}/payment-instruction': { post: p('Record a payment instruction', ['approve_hold']) },
      '/claims/{claimId}/death-corroboration': { post: p('Death corroboration', ['raise_indicator']) },
      '/claims/{claimId}/policy-risk-indicators': { post: p('Consent / insurable-interest indicators', ['raise_indicator']) },
      '/claims/{claimId}/document-findings': { post: p('Document forensics findings', ['raise_indicator']) },
      '/claims/{claimId}/document-findings/{findingId}/second-review': { post: p('Record an independent immutable lead second review, not a report or claim approval', ['raise_indicator']) },
      '/claims/{claimId}/finding-review-evidence': { get: p('Signed full-access same-claim citation candidate IDs, not source verification', ['view_evidence']) },
      '/finding-review-claims': { get: p('Signed same-tenant finding-review claim ID picker, no claim content', ['view_evidence']) },
      '/claims/{claimId}/document-finding-worksheet': { get: p('Prepare a signed full-access read-only DRAFT finding worksheet, not a final report', ['view_evidence']) },
      '/claims/{claimId}/document-finding-reviews': { get: p('Signed full-access finding review history', ['view_evidence']) },
      '/claims/{claimId}/document-findings/{findingId}/review': { post: p('Record an immutable human lead review, not a claim decision', ['raise_indicator']) },
      '/claims/{claimId}/evidence-links': { post: p('Link evidence', ['raise_indicator']) },
      '/duplicate-checks': { post: p('Run a duplicate check', ['raise_indicator']), get: p('List duplicate checks', ['view_claim_indicators']) },
      '/duplicate-checks/{id}': { get: p('Get a duplicate check', ['view_claim_indicators']) },
      '/duplicate-checks/{id}/audit': { get: p('Duplicate check audit', ['view_audit_log']) },
      '/duplicate-signals/{id}/resolution': { post: p('Resolve a duplicate signal', ['raise_indicator']) },
      '/evidence': { post: p('Add evidence (class + sha256 required)', ['upload_claim_document']) },
      '/evidence/{id}': { get: p('Get evidence', ['view_evidence']) },
      '/evidence/{id}/strength': { post: p('Assess evidence strength', ['raise_indicator']) },
      '/adverse-actions': { post: p('Propose an adverse action (approval required, never automatic)', ['hold_claim']) },
      '/adverse-actions/{id}/approval': { post: p('Approve or reject an adverse action', ['approve_hold']) },
      '/appeals': { post: p('Lodge an appeal', ['submit_claim']), get: p('List appeals', ['view_claim_indicators']) },
      '/appeals/{id}': { get: p('Get an appeal', ['view_claim_indicators']) },
      '/appeals/{id}/decision': { post: p('Decide an appeal', ['approve_hold']) },
      '/notifications': { post: p('Draft a notification (sending disabled)', ['request_documents']) },
      '/notifications/{id}': { get: p('Get a full-access notification draft and current fingerprint (never sent)', ['request_documents', 'raise_indicator', 'view_claim_indicators']) },
      '/notifications/{id}/approval': { post: p('Signed exact-draft wording approval: expected_draft_sha256 and acknowledged_not_sent true required (never sent)', ['request_documents', 'raise_indicator']) },
      '/agent-risk/score': { post: p('Agent integrity score (band recommends only)', ['raise_indicator']) },
      '/provider-risk/score': { post: p('Provider integrity score (band recommends only)', ['raise_indicator']) },
      '/agent-risk/leaderboard': { get: p('Agent leaderboard', ['view_claim_indicators']) },
      '/provider-risk/leaderboard': { get: p('Provider leaderboard', ['view_claim_indicators']) },
      '/savings-ledger': { post: p('Propose a savings entry', ['confirm_saving']), get: p('List savings entries', ['view_savings_ledger']) },
      '/savings-ledger/{entryId}/confirm': { post: p('Finance confirms a saving (receipt with sha256)', ['confirm_saving']) },
      '/savings-ledger/{entryId}/reverse': { post: p('Reverse a savings entry', ['confirm_saving']) },
      '/savings-ledger/statements': { get: p('List statements', ['view_savings_ledger']) },
      '/savings-ledger/statements/build': { post: p('Build a monthly statement', ['view_savings_ledger']) },
      '/savings-ledger/statements/{statementId}/freeze': { post: p('Freeze a statement (sha256)', ['confirm_saving']) },
      '/voice/transcribe': { post: p('Redacted transcript preview (no audio, ever)', ['view_own_claim']) },
      '/voice/command': { post: p('Resolve a voice command (confirm-gated)', ['view_own_claim']) },
      '/voice/reply': { post: p('Voice-memo reply draft (send disabled)', ['submit_claim']) },
      '/voice/commands': { get: p('List the 12 voice commands', ['view_own_claim']) },
      '/agents': { get: p('Honest agent registry', ['view_claim_indicators']) },
      '/agents/{agentId}': { get: p('Agent detail', ['view_claim_indicators']) },
      '/agents/{agentId}/chat': { post: p('Chat with an agent', ['raise_indicator']), get: p('Agent chat history', ['view_claim_indicators']) },
      '/agents/{agentId}/audit': { get: p('Agent audit', ['view_audit_log']) },
      '/agents/{agentId}/browser-task': { post: p('CIPC/HPCSA browser task (stop-before-submit or blocked)', ['raise_indicator']) },
      '/agents/{agentId}/voice-task': { post: p('Voice instruction for an agent', ['raise_indicator']) },
      '/agents/{agentId}/scheduled-task': { post: p('Scheduled agent task', ['raise_indicator']) },
      '/agents/integrations/audit': { get: p('Integration auditor matrix', ['manage_integrations']) },
      '/group-chat': { post: p('Group chat with @mentions', ['raise_indicator']) },
    },
  };
}
