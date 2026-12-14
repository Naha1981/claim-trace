import type { ClaimPreviewRecord, EvidenceItemRecord, RecoveryCaseInput } from './types';
import { investigationSurfaceMessage, readInvestigationSurface, planInvestigationPanels, type InvestigationPanel } from './investigationSurface';

export interface InvestigationSources {
  classification: 'CURRENT_WORKSPACE_RECORDS_NOT_ORIGINAL_VERIFICATION';
  synthetic_only: true;
  claim: Pick<ClaimPreviewRecord, 'claim_id' | 'policy_ref' | 'status' | 'submitted_at' | 'avs_r_status' | 'claim_amount'>;
  evidence: Array<Pick<EvidenceItemRecord, 'evidence_id' | 'case_ref' | 'title' | 'content_summary' | 'evidence_tag' | 'source_adapter' | 'sha256_content'> & { original_stored_recorded: boolean }>;
  recovery: Array<Pick<RecoveryCaseInput, 'case_id' | 'claim_ref' | 'policy_ref' | 'original_payout' | 'payout_date'> & { status: string }>;
}
/** A source check that failed: the code stays stable for callers; `source` and `reason` name the record and why, in plain words. */
export type SourceProblem = Error & { source?: string; reason?: string };
const need = (ok: unknown, code: string, source?: string, reason?: string) => { if (!ok) throw Object.assign(Error(code), source ? { source, reason } : {}) as SourceProblem; };
const text = (v: unknown, max = 4000): v is string => typeof v === 'string' && v.length <= max && !/[\uD800-\uDFFF]/u.test(v);
const id = (v: unknown): v is string => text(v, 160) && v.trim().length > 0 && !/[\u0000-\u001f\u007f]/.test(v);
const money = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && Number.isSafeInteger(Math.round(v * 100)) && Math.round(v * 100) / 100 === v;
function unique(rows: unknown[], key: string) {
  const seen = new Set(); for (const row of rows) { const value = (row as Record<string, unknown>)[key]; need(id(value) && !seen.has(value), 'SOURCE_IDENTITY_CONFLICT', id(value) ? `record ${value}` : `a record with no ${key}`, id(value) ? 'it appears twice in this workspace' : `its ${key} is missing`); seen.add(value); }
}
/** Exact claim-reference joins only. No policy-only or other-org evidence join,
 * fabricated original content, model-authored facts or recovery-as-cash totals. */
export function selectInvestigationSources(snapshot: { org_id: string; claims_preview: ClaimPreviewRecord[]; evidence_items: EvidenceItemRecord[]; recovery_cases: RecoveryCaseInput[] }, claimId: string): InvestigationSources {
  need(snapshot && id(snapshot.org_id) && id(claimId) && Array.isArray(snapshot.claims_preview) && Array.isArray(snapshot.evidence_items) && Array.isArray(snapshot.recovery_cases), 'SOURCE_SNAPSHOT_INVALID');
  const claims = snapshot.claims_preview.filter(c => c.claim_id === claimId); need(claims.length === 1, claims.length ? 'SOURCE_IDENTITY_CONFLICT' : 'CLAIM_NOT_FOUND', `claim ${claimId}`, claims.length ? `it is recorded ${claims.length} times in this workspace` : 'it is not in this workspace');
  const c = claims[0], src = `claim ${claimId}`;
  // A claim uploaded without a policy number is still a real claim: the policy shows as "not recorded".
  need(c.policy_ref === '' || c.policy_ref === null || c.policy_ref === undefined || id(c.policy_ref), 'SOURCE_SNAPSHOT_INVALID', src, 'its policy reference is not readable text');
  need(text(c.status, 160), 'SOURCE_SNAPSHOT_INVALID', src, 'its status is missing or too long');
  need(text(c.submitted_at, 80), 'SOURCE_SNAPSHOT_INVALID', src, 'its submitted date is missing');
  need(['MATCHED', 'MISMATCH', 'UNVERIFIED'].includes(c.avs_r_status), 'SOURCE_SNAPSHOT_INVALID', src, 'its bank account check result is not one of matched, mismatch or unverified');
  need(money(c.claim_amount), 'SOURCE_SNAPSHOT_INVALID', src, 'its claim amount is not a valid rand amount');
  const evidence = snapshot.evidence_items.filter(e => e.org_id === snapshot.org_id && e.case_ref === claimId);
  const recovery = snapshot.recovery_cases.filter(r => r.claim_ref === claimId);
  need(evidence.length <= 32, 'SOURCE_LIMIT', `evidence for claim ${claimId}`, `${evidence.length} records are attached; this view reads at most 32`);
  need(recovery.length <= 16, 'SOURCE_LIMIT', `recovery records for claim ${claimId}`, `${recovery.length} records exist; this view reads at most 16`); unique(evidence, 'evidence_id'); unique(recovery, 'case_id');
  const sources: InvestigationSources = { classification: 'CURRENT_WORKSPACE_RECORDS_NOT_ORIGINAL_VERIFICATION', synthetic_only: true,
    claim: { claim_id: c.claim_id, policy_ref: typeof c.policy_ref === 'string' ? c.policy_ref : '', status: c.status, submitted_at: c.submitted_at, avs_r_status: c.avs_r_status, claim_amount: c.claim_amount },
    evidence: evidence.map(e => {
      const es = `evidence ${String(e.evidence_id)}${text(e.title, 80) && e.title ? ` ("${e.title}")` : ''}`;
      need(text(e.title, 400), 'SOURCE_SNAPSHOT_INVALID', es, 'its title is missing or longer than 400 characters');
      need(text(e.content_summary), 'SOURCE_SNAPSHOT_INVALID', es, 'its stored summary is missing or longer than 4000 characters');
      need(text(e.source_adapter, 160), 'SOURCE_SNAPSHOT_INVALID', es, 'the name of the source it came from is missing');
      need(text(e.sha256_content, 64) && (!e.sha256_content || /^[a-f0-9]{64}$/.test(e.sha256_content)), 'SOURCE_SNAPSHOT_INVALID', es, 'its recorded SHA-256 hash is not a valid hash');
      need(['Verified Fact', 'Documented Allegation', 'Inference', 'Hypothesis', 'Unknown'].includes(e.evidence_tag), 'SOURCE_SNAPSHOT_INVALID', es, 'its evidence class is missing or unknown');
      return { evidence_id: e.evidence_id, case_ref: e.case_ref, title: e.title, content_summary: e.content_summary, evidence_tag: e.evidence_tag, source_adapter: e.source_adapter, sha256_content: e.sha256_content, original_stored_recorded: e.original_stored === true };
    }),
    recovery: recovery.map(r => { const rs = `recovery record ${String(r.case_id)}`;
      need(id(r.policy_ref), 'SOURCE_SNAPSHOT_INVALID', rs, 'its policy reference is missing');
      need(text(r.payout_date, 80), 'SOURCE_SNAPSHOT_INVALID', rs, 'its payout date is missing');
      need(money(r.original_payout), 'SOURCE_SNAPSHOT_INVALID', rs, 'its payout amount is not a valid rand amount');
      need(r.status === undefined || text(r.status, 160), 'SOURCE_SNAPSHOT_INVALID', rs, 'its status is too long'); return { case_id: r.case_id, claim_ref: r.claim_ref, policy_ref: r.policy_ref, original_payout: r.original_payout, payout_date: r.payout_date, status: r.status ?? 'Not recorded' }; }),
  };
  need(new TextEncoder().encode(JSON.stringify(sources)).byteLength <= 192 * 1024, 'SOURCE_LIMIT', `sources for claim ${claimId}`, 'together they are larger than the 192 KB this view reads');
  return sources;
}
/** Only enum categories and availability counts go to the layout model. Never
 * the user's raw question, case IDs, text, amounts, hashes or documents. */
export function investigationLayoutPrompt(question: string, sources: InvestigationSources) {
  const requested = planInvestigationPanels(question);
  return JSON.stringify({ task: 'Choose a read-only investigation layout, never facts or decisions. Return only JSON with one panels array. Use each allowed panel at most once, overview first. Include the requested categories. No actions, text, HTML, URLs or data bindings.',
    allowed_panels: ['overview', 'explanation', 'comparison', 'relationships', 'recovery'], requested_categories: requested,
    source_availability: { evidence_records: sources.evidence.length, recovery_records: sources.recovery.length } });
}
export function validatedModelLayout(text: string, surfaceId: string, required: readonly InvestigationPanel[]): string {
  need(typeof text === 'string' && new TextEncoder().encode(text).byteLength <= 2048, 'MODEL_LAYOUT_INVALID');
  const value = JSON.parse(text);
  need(value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === 1 && Object.hasOwn(value, 'panels') && Array.isArray(value.panels), 'MODEL_LAYOUT_INVALID');
  const wire = investigationSurfaceMessage(surfaceId, value.panels); const panels = readInvestigationSurface(wire, surfaceId);
  need(required.every(p => panels.includes(p)), 'MODEL_LAYOUT_INVALID'); return wire;
}
export interface SourceInvestigationReply {
  version: 1; claim_id: string; request_id: string; scope_fingerprint: string; snapshot_sha256: string;
  execution: { mode: 'model' | 'rules_only' | 'fallback'; provider: string; model: string; reason: string };
  layout_wire: string; sources: InvestigationSources;
  release_authorised: false; real_outcome_proven: false;
}
/** Compare selected stored summaries only, not originals/extracted document
 * fields, identity truth, or a calibrated forensic/semantic comparison. */
export function compareEvidenceSummaries(sources: InvestigationSources, leftId: string, rightId: string) {
  const left = sources.evidence.find(e => e.evidence_id === leftId), right = sources.evidence.find(e => e.evidence_id === rightId);
  if (!left || !right || left === right) throw Error('Choose two different loaded evidence records');
  const lines = (s: string) => s.replace(/\r\n/g, '\n').split('\n'); const a = lines(left.content_summary), b = lines(right.content_summary);
  return { left, right, rows: Array.from({ length: Math.max(a.length, b.length) }, (_, index) => ({ line: index + 1, left: a[index] ?? null, right: b[index] ?? null, different: a[index] !== b[index] })) };
}
