import { computeChainHash, computeContentHash, computeMerkleProof, computeMerkleRoot, GENESIS_CHAIN_HASH, sha256Hex, verifyEvidenceChain } from './vault';
import type { EvidenceItemRecord, EvidenceTag, VaultVerificationResult } from './types';
import { parseClaimDate } from './claimsFileIngest';
import { deathCause } from './policyAge';
import type { ClaimRow } from './leakageEngine';

// Intake snapshot and outcome reconciliation.
//
// 1. At first notice every claim gets a frozen intake record: for each field,
//    the value, where it came from, a 0-100 confidence and any human check.
// 2. When the claim is paid, declined or closed, the proven values from the
//    settlement record are compared with intake, field by field, with the
//    rand effect of each difference.
// 3. The roll-up measures ClaimTrace's proposed internal controls: what share
//    of files had a field-level check before assessment, what the
//    low-confidence triggers are, and how often people override them.
//
// Every record is an append-only event sealed in the Evidence Vault format
// (computeChainHash), so the vault's own verifier checks the chain.
// Personal values (claimant identity, beneficiary, bank details) never go into
// a sealed record: the record holds a salted hash reference, and the value is
// kept in a separate table that can be erased without breaking the chain.
// Nothing here estimates or invents a value: figures come from the file and
// from what people record.

export const INTAKE_FIELDS = [
  'claimant_identity',
  'policy_number',
  'event_date',
  'cause',
  'location',
  'beneficiary',
  'bank_details',
  'documents_received',
] as const;
export type IntakeField = (typeof INTAKE_FIELDS)[number];

export const FIELD_LABELS: Record<IntakeField, string> = {
  claimant_identity: 'Claimant identity',
  policy_number: 'Policy number',
  event_date: 'Date of death or incident',
  cause: 'Cause',
  location: 'Location',
  beneficiary: 'Beneficiary',
  bank_details: 'Bank details',
  documents_received: 'Documents received',
};

export const CAPTURE_SOURCES = ['voice', 'chat', 'document', 'portal', 'manual'] as const;
export type CaptureSource = (typeof CAPTURE_SOURCES)[number];

export const REVIEW_ACTIONS = ['confirmed', 'corrected', 'overridden'] as const;
export type ReviewAction = (typeof REVIEW_ACTIONS)[number];

export const OUTCOMES = ['paid', 'declined', 'closed'] as const;
export type Outcome = (typeof OUTCOMES)[number];

/** A field below this confidence is escalated for a human check. */
export const LOW_CONFIDENCE_BELOW = 70;

/** Fields that decide who gets the money. Always checked by a person before assessment. */
export const ROUTING_FIELDS: readonly IntakeField[] = ['claimant_identity', 'beneficiary', 'bank_details'];
/** Fields that decide whether and how much the policy pays. */
export const ELIGIBILITY_FIELDS: readonly IntakeField[] = ['policy_number', 'event_date', 'cause'];
/** Fields kept for accuracy; a difference has no direct rand effect. */
export const ACCURACY_FIELDS: readonly IntakeField[] = ['location', 'documents_received'];
/**
 * Fields that hold personal information: the claimant's ID number or name, the
 * beneficiary's name and the bank account. Their values are never sealed.
 */
export const PERSONAL_FIELDS: readonly IntakeField[] = ['claimant_identity', 'beneficiary', 'bank_details'];
export const isPersonalField = (f: IntakeField) => PERSONAL_FIELDS.includes(f);

export const ESCALATION_TRIGGERS = [
  `Any field captured with confidence below ${LOW_CONFIDENCE_BELOW} out of 100`,
  'Bank details, beneficiary and claimant identity, whatever their confidence',
  'Any field left empty at intake',
];

export type Label = 'uploaded' | 'demo';
export type EventKind = 'intake_captured' | 'field_reviewed' | 'assessment_opened' | 'outcome_recorded';

export type FieldCapture = {
  field: IntakeField;
  value: string; // always '' for a personal field in a sealed record; see value_ref
  value_ref?: string; // salted hash reference to a personal value held outside the chain
  source: CaptureSource;
  confidence: number;
  confidence_basis: 'file' | 'format_check';
  source_basis: 'file' | 'import_default';
};

/** How a personal value reached this view. Only 'shown' is the real value. */
export type ValueState = 'shown' | 'masked' | 'withheld' | 'erased' | 'tampered';

export type IntakePayload = {
  lodged_on: string | null;
  amount_claimed_zar: number;
  product: string;
  source_file: string;
  fields: FieldCapture[];
};
export type ReviewPayload = { field: IntakeField; action: ReviewAction; value: string; reason: string; value_ref?: string; reason_ref?: string };
/** Comparison of a personal field, made on the real values when the outcome is sealed. */
export type PersonalCheck = { intake_matches: boolean; decision_matches: boolean; difference: string };
export type AssessmentPayload = { note: string };
export type OutcomePayload = {
  outcome: Outcome;
  amount_paid_zar: number;
  amount_due_zar: number | null; // proven entitlement; null when the settlement record does not say
  settlement_ref: string;
  decided_on: string;
  proven: Partial<Record<IntakeField, string>>; // never holds a personal field once sealed
  proven_refs?: Partial<Record<IntakeField, string>>;
  personal_checks?: Partial<Record<IntakeField, PersonalCheck>>;
};
export type EventPayload = IntakePayload | ReviewPayload | AssessmentPayload | OutcomePayload;

/** One sealed record. It is an Evidence Vault item plus the reconciliation fields. */
export type ReconEvent = EvidenceItemRecord & {
  seq: number;
  kind: EventKind;
  label: Label;
  actor_role: string;
};

export type EventDraft = {
  claim_ref: string;
  kind: EventKind;
  payload: EventPayload;
  actor_id: string;
  actor_role: string;
};

const TITLES: Record<EventKind, string> = {
  intake_captured: 'Intake snapshot frozen at first notice',
  field_reviewed: 'Intake field checked by a person',
  assessment_opened: 'Claim opened for assessment',
  outcome_recorded: 'Outcome recorded from the settlement record',
};
const TAGS: Record<EventKind, EvidenceTag> = {
  intake_captured: 'Documented Allegation',
  field_reviewed: 'Documented Allegation',
  assessment_opened: 'Documented Allegation',
  outcome_recorded: 'Verified Fact',
};

/** Canonical content of one record. Key order is fixed, so the hash is stable. */
export function canonicalContent(kind: EventKind, claimRef: string, payload: EventPayload): string {
  return JSON.stringify({ kind, claim_ref: claimRef, payload });
}

/** Seals one record onto the chain, exactly as the Evidence Vault does. */
export function sealEvent(params: {
  tenant_id: string;
  seq: number;
  prev_chain_hash: string;
  event_id: string;
  created_at: string;
  label: Label;
  draft: EventDraft;
}): ReconEvent {
  const { draft } = params;
  if (holdsPersonalValue(draft.kind, draft.payload)) throw Error('PERSONAL_VALUE_IN_SEALED_RECORD: protect the payload before sealing');
  const content_summary = canonicalContent(draft.kind, draft.claim_ref, draft.payload);
  const sha256_content = computeContentHash(content_summary);
  const base = {
    evidence_id: params.event_id,
    org_id: params.tenant_id,
    case_ref: draft.claim_ref,
    evidence_tag: TAGS[draft.kind],
    uploader_id: draft.actor_id,
    created_at: params.created_at,
  };
  const chain_hash = computeChainHash({ ...base, prev_chain_hash: params.prev_chain_hash, sha256_content });
  return {
    ...base,
    title: TITLES[draft.kind],
    content_summary,
    source_adapter: 'intake-reconciliation',
    sha256_content,
    prev_chain_hash: params.prev_chain_hash,
    chain_hash,
    access_authority: 'Claims administration under the insurer contract',
    custody_log: [{ actor: draft.actor_id, action: draft.kind, ts: params.created_at }],
    seq: params.seq,
    kind: draft.kind,
    label: params.label,
    actor_role: draft.actor_role,
  };
}

export type ChainCheck = VaultVerificationResult & { head_hash: string };

/** Checks a tenant's whole chain with the vault verifier. */
export function verifyReconChain(events: ReconEvent[]): ChainCheck {
  const ordered = [...events].sort((a, b) => a.seq - b.seq);
  const result = verifyEvidenceChain(ordered);
  return { ...result, head_hash: ordered.length ? ordered[ordered.length - 1].chain_hash : GENESIS_CHAIN_HASH };
}

/** Merkle proof for each record of one claim, against the root of the whole chain. */
export function claimProofs(events: ReconEvent[], claimRef: string) {
  const ordered = [...events].sort((a, b) => a.seq - b.seq);
  const root = computeMerkleRoot(ordered);
  return {
    merkle_root: root,
    records: ordered
      .filter((e) => e.case_ref === claimRef)
      .map((e) => ({ seq: e.seq, event_id: e.evidence_id, kind: e.kind, created_at: e.created_at, prev_chain_hash: e.prev_chain_hash, chain_hash: e.chain_hash, merkle_proof: computeMerkleProof(ordered, e.evidence_id) ?? [] })),
  };
}

export const payloadOf = <T extends EventPayload>(e: ReconEvent): T => (JSON.parse(e.content_summary) as { payload: T }).payload;

// ---------------- Personal values, kept out of the chain ----------------

export type PersonalPart = 'value' | 'reason';
/** One personal value to store outside the chain. The ref is what gets sealed. */
export type PersonalValue = { ref: string; field: IntakeField; part: PersonalPart; value: string; salt: string };

/**
 * Salted hash reference to a personal value. The salt is random per value and
 * is stored (and erased) with the value, so once a value is erased its ref can
 * no longer be linked to anyone, even by guessing ID numbers.
 */
export function personalRef(salt: string, field: IntakeField, part: PersonalPart, value: string): string {
  return 'pv_' + sha256Hex(`${salt}\u001f${field}\u001f${part}\u001f${value}`);
}

/** True when a payload still carries a personal value that must not be sealed. */
export function holdsPersonalValue(kind: EventKind, payload: EventPayload): boolean {
  if (kind === 'intake_captured') return (payload as IntakePayload).fields.some((f) => isPersonalField(f.field) && f.value !== '');
  if (kind === 'field_reviewed') { const p = payload as ReviewPayload; return isPersonalField(p.field) && (p.value !== '' || p.reason !== ''); }
  if (kind === 'outcome_recorded') return PERSONAL_FIELDS.some((f) => String((payload as OutcomePayload).proven[f] ?? '') !== '');
  return false;
}

/**
 * Takes the personal values out of a payload before it is sealed. Each value
 * is replaced by its salted hash reference and returned for separate storage.
 */
export function protectPayload(kind: EventKind, payload: EventPayload, newSalt: () => string): { payload: EventPayload; personal: PersonalValue[] } {
  const personal: PersonalValue[] = [];
  const take = (field: IntakeField, part: PersonalPart, value: string): string => {
    const salt = newSalt();
    const ref = personalRef(salt, field, part, value);
    personal.push({ ref, field, part, value, salt });
    return ref;
  };
  if (kind === 'intake_captured') {
    const p = payload as IntakePayload;
    return { payload: { ...p, fields: p.fields.map((f) => (isPersonalField(f.field) && f.value ? { ...f, value: '', value_ref: take(f.field, 'value', f.value) } : f)) }, personal };
  }
  if (kind === 'field_reviewed') {
    const p = payload as ReviewPayload;
    if (!isPersonalField(p.field)) return { payload: p, personal };
    const out: ReviewPayload = { ...p, value: '', reason: '' };
    if (p.value) out.value_ref = take(p.field, 'value', p.value);
    if (p.reason) out.reason_ref = take(p.field, 'reason', p.reason);
    return { payload: out, personal };
  }
  if (kind === 'outcome_recorded') {
    const p = payload as OutcomePayload;
    const proven = { ...p.proven };
    const refs: Partial<Record<IntakeField, string>> = {};
    for (const f of PERSONAL_FIELDS) {
      const v = String(proven[f] ?? '');
      delete proven[f];
      if (v) refs[f] = take(f, 'value', v);
    }
    return { payload: { ...p, proven, ...(Object.keys(refs).length ? { proven_refs: refs } : {}) }, personal };
  }
  return { payload, personal };
}

/** Looks up a personal value by its ref. What comes back depends on who is asking. */
export type PersonalResolver = (ref: string, field: IntakeField, part: PersonalPart) => { value: string; state: ValueState };
/** Resolver that reveals nothing: used where values are not needed (lists, roll-ups). */
export const withholdPersonal: PersonalResolver = () => ({ value: '', state: 'withheld' });

/** Initials for a name, last four digits for an ID number or account. */
export function maskPersonal(field: IntakeField, v: string): string {
  const s = String(v ?? '').trim();
  if (!s) return '';
  if (field === 'bank_details') return maskBank(s);
  const d = s.replace(/\D/g, '');
  if (d.length >= 6) return '•••• ' + d.slice(-4);
  if (s.startsWith('•')) return s;
  return s.split(/\s+/).filter(Boolean).map((w) => `${w[0].toUpperCase()}.`).join(' ');
}

// ---------------- Confidence at intake ----------------

const digits = (s: string) => s.replace(/\D/g, '');
const words = (s: string) => s.trim().split(/\s+/).filter(Boolean);

function saIdValid(id: string): boolean {
  if (!/^\d{13}$/.test(id)) return false;
  let sum = 0;
  for (let i = 0; i < 13; i++) {
    let d = Number(id[12 - i]);
    if (i % 2 === 1) { d *= 2; if (d > 9) d -= 9; }
    sum += d;
  }
  return sum % 10 === 0;
}

/**
 * Format confidence, used when the file carries no confidence column. It is a
 * plain rule on the shape of the value (valid ID check digit, real date,
 * account digits), not a model score. Empty is always 0.
 */
export function formatConfidence(field: IntakeField, raw: string, lodgedOn: string | null): number {
  const v = String(raw ?? '').trim();
  if (!v) return 0;
  switch (field) {
    case 'claimant_identity': {
      const d = digits(v);
      if (d.length === 13) return saIdValid(d) ? 95 : 40;
      return words(v).length >= 2 ? 75 : 50;
    }
    case 'policy_number':
      return /^[A-Za-z0-9][A-Za-z0-9\-/]{3,24}$/.test(v) ? 90 : 50;
    case 'event_date': {
      const iso = parseClaimDate(v);
      if (!iso) return 20;
      if (lodgedOn && iso > lodgedOn) return 30;
      return 95;
    }
    case 'cause':
      return deathCause(v) === 'not_stated' ? 55 : 85;
    case 'location':
      return words(v).length >= 2 || v.includes(',') ? 80 : 60;
    case 'beneficiary':
      return words(v).length >= 2 ? 85 : 55;
    case 'bank_details': {
      const d = digits(v);
      return d.length >= 6 && d.length <= 13 && d.length === v.replace(/[\s-]/g, '').length ? 90 : 40;
    }
    case 'documents_received':
      return splitDocs(v).length ? 85 : 0;
  }
}

const splitDocs = (v: string) => [...new Set(String(v ?? '').split(/[;,|]/).map((s) => s.trim().toLowerCase()).filter(Boolean))].sort();

function sourceOf(raw: string | undefined, fallback: CaptureSource): CaptureSource {
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s) return fallback;
  if (/voice|call|phone|ivr/.test(s)) return 'voice';
  if (/chat|whatsapp|sms|bot/.test(s)) return 'chat';
  if (/doc|scan|pdf|form|ocr|email/.test(s)) return 'document';
  if (/portal|web|online|app|api|system|file/.test(s)) return 'portal';
  if (/manual|branch|agent|staff|walk/.test(s)) return 'manual';
  return fallback;
}

// Intake-only columns that the shared claims-file ingest does not keep.
// Read from the raw file by header; nothing is guessed when a column is absent.
const normHeader = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, '');
const EXTRA_ALIASES: Record<string, string[]> = {
  claimant_id: ['claimantid', 'claimantidnumber', 'claimantidno', 'claimantidentitynumber', 'claimantsaid', 'claimantsaidnumber'],
  location: ['location', 'placeofdeath', 'deathplace', 'placeofincident', 'incidentlocation', 'lossaddress', 'lossplace', 'address', 'town', 'city', 'suburb', 'area'],
  documents_received: ['documentsreceived', 'documents', 'docsreceived', 'documentsonfile', 'documentslist', 'receiveddocuments'],
  capture_source: ['channel', 'source', 'capturesource', 'intakechannel', 'lodgedvia', 'submissionchannel', 'claimchannel', 'notificationchannel'],
};
const FIELD_HEADER_KEYS: Record<IntakeField, string[]> = {
  claimant_identity: ['claimantidentity', 'claimant'],
  policy_number: ['policynumber', 'policy'],
  event_date: ['eventdate', 'dateofdeath', 'incidentdate'],
  cause: ['cause', 'causeofdeath'],
  location: ['location'],
  beneficiary: ['beneficiary'],
  bank_details: ['bankdetails', 'bank', 'bankaccount'],
  documents_received: ['documentsreceived', 'documents'],
};

export type IntakeExtras = Record<string, string>;

/** Builds a reader for the intake-only columns of one file. */
export function intakeExtrasReader(headers: string[]): (raw: Record<string, string>) => IntakeExtras {
  const byNorm = new Map<string, string>();
  for (const h of headers) if (!byNorm.has(normHeader(h))) byNorm.set(normHeader(h), h);
  const pick: Record<string, string> = {};
  for (const [key, aliases] of Object.entries(EXTRA_ALIASES)) {
    const hit = aliases.find((a) => byNorm.has(a));
    if (hit) pick[key] = byNorm.get(hit)!;
  }
  for (const f of INTAKE_FIELDS) {
    for (const suffix of ['confidence', 'source'] as const) {
      const hit = FIELD_HEADER_KEYS[f].flatMap((k) => [k + suffix, suffix + k]).find((a) => byNorm.has(a));
      if (hit) pick[`${f}_${suffix}`] = byNorm.get(hit)!;
    }
  }
  return (raw) => Object.fromEntries(Object.entries(pick).map(([k, h]) => [k, String(raw[h] ?? '').trim()]));
}

/** Value of each intake field from a mapped claims-file row plus its intake-only columns. */
export function fieldValueFromRow(field: IntakeField, row: ClaimRow, extras: IntakeExtras = {}): string {
  const g = (k: string) => String(row[k] ?? '').trim();
  const x = (k: string) => String(extras[k] ?? '').trim();
  switch (field) {
    case 'claimant_identity': return x('claimant_id') || g('claimant_name');
    case 'policy_number': return g('policy_ref');
    // Step 3: the event date is the date of death when the file carries it; claim date only as fallback.
    case 'event_date': return g('date_of_death') || g('claim_date');
    case 'cause': return g('cause_of_death');
    case 'location': return x('location');
    case 'beneficiary': return g('beneficiary_name');
    case 'bank_details': return g('bank_account');
    case 'documents_received': return x('documents_received');
  }
}

/** Builds the frozen intake payload for one mapped row. */
export function intakeFromRow(row: ClaimRow, opts: { source_file: string; fallback_source: CaptureSource; extras?: IntakeExtras }): IntakePayload {
  const extras = opts.extras ?? {};
  const lodged = parseClaimDate(String(row.report_date || '')) ?? null;
  const amount = Number(String(row.amount_zar ?? '').replace(/[^0-9.]/g, ''));
  return {
    lodged_on: lodged,
    amount_claimed_zar: Number.isFinite(amount) ? Math.round(amount * 100) / 100 : 0,
    product: String(row.product || '').trim().slice(0, 80),
    source_file: opts.source_file.slice(0, 200),
    fields: INTAKE_FIELDS.map((field) => buildCapture(field, fieldValueFromRow(field, row, extras), lodged, {
      confidence: extras[`${field}_confidence`], source: extras[`${field}_source`] || extras.capture_source, fallback_source: opts.fallback_source,
    })),
  };
}

/** One field capture. A confidence from the file wins; otherwise the format check applies. */
export function buildCapture(field: IntakeField, rawValue: string, lodgedOn: string | null, opts: { confidence?: string; source?: string; fallback_source: CaptureSource }): FieldCapture {
  const value = String(rawValue ?? '').trim().slice(0, 300);
  const c = String(opts.confidence ?? '').trim().replace(/%$/, '');
  const n = Number(c);
  const fromFile = c !== '' && Number.isFinite(n) && n >= 0 && n <= 100;
  const sourceGiven = String(opts.source ?? '').trim() !== '';
  return {
    field,
    value,
    source: sourceOf(opts.source, opts.fallback_source),
    confidence: fromFile ? Math.round(n) : formatConfidence(field, value, lodgedOn),
    confidence_basis: fromFile ? 'file' : 'format_check',
    source_basis: sourceGiven ? 'file' : 'import_default',
  };
}

// ---------------- Comparing intake with the outcome ----------------

/** Normalised value for comparison only. The stored value is never changed. */
export function normaliseValue(field: IntakeField, raw: string): string {
  const v = String(raw ?? '').trim();
  if (!v) return '';
  switch (field) {
    case 'claimant_identity':
    case 'policy_number':
      return v.toUpperCase().replace(/[^A-Z0-9]/g, '');
    case 'event_date':
      return parseClaimDate(v) ?? v.toLowerCase();
    case 'cause': {
      const c = deathCause(v);
      return c === 'not_stated' ? v.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() : c;
    }
    case 'bank_details':
      return digits(v);
    case 'documents_received':
      return splitDocs(v).join('|');
    default:
      return v.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  }
}

export function describeDifference(field: IntakeField, from: string, to: string): string {
  if (normaliseValue(field, from) === normaliseValue(field, to)) return 'Same';
  if (!String(from).trim()) return 'Missing at intake';
  if (!String(to).trim()) return 'Not in the settlement record';
  if (field === 'event_date') {
    const a = parseClaimDate(from);
    const b = parseClaimDate(to);
    if (a && b) {
      const d = Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
      return `${d > 0 ? '+' : '−'}${Math.abs(d)} day${Math.abs(d) === 1 ? '' : 's'}`;
    }
  }
  if (field === 'cause') {
    const a = deathCause(from);
    const b = deathCause(to);
    if (a !== 'not_stated' && b !== 'not_stated' && a !== b) return `${a} → ${b}`;
  }
  if (field === 'documents_received') {
    const a = splitDocs(from);
    const b = splitDocs(to);
    const missing = b.filter((x) => !a.includes(x));
    const extra = a.filter((x) => !b.includes(x));
    return [missing.length ? `not at intake: ${missing.join(', ')}` : '', extra.length ? `not proven: ${extra.join(', ')}` : ''].filter(Boolean).join('; ') || 'Changed';
  }
  return 'Changed';
}

/**
 * clean: intake matched the outcome.
 * corrected: a person put it right before the decision, or nothing was paid.
 * leakage: paid on a value the outcome does not support, with a rand effect shown.
 * unexplained: paid on a mismatched value, but no rand effect can be shown.
 * not_proven: the settlement record does not state the field.
 */
export type VarianceClass = 'clean' | 'corrected' | 'leakage' | 'unexplained' | 'not_proven';

export type FieldReview = ReviewPayload & { actor_id: string; actor_role: string; at: string; event_id: string; value_state: ValueState };

export type FieldState = {
  field: IntakeField;
  label: string;
  intake: FieldCapture & { value_state: ValueState };
  present: boolean; // a value was captured at intake (true even when the value is withheld or erased)
  low_confidence: boolean;
  needs_check: boolean; // an escalation trigger applies
  reviews: FieldReview[];
  current_value: string;
};

export type FieldVariance = {
  field: IntakeField;
  label: string;
  intake_value: string;
  decision_value: string; // the value the claim was decided on (intake, or a person's change)
  proven_value: string;
  personal: boolean;
  value_state: ValueState; // of the intake value; personal values may be masked or erased
  source: CaptureSource;
  confidence: number;
  review: FieldReview | null;
  difference: string;
  class: VarianceClass;
  rand_found_zar: number;
  rand_protected_zar: number;
  basis: string;
};

export type ClaimVariance = {
  fields: FieldVariance[];
  variances: number;
  clean: number;
  corrected: number;
  leakage: number;
  unexplained: number;
  not_proven: number;
  any_variance: boolean;
  rand_found_zar: number;
  rand_protected_zar: number;
};

export type ClaimStatus = 'open' | 'in_assessment' | 'paid' | 'declined' | 'closed';

export type ClaimState = {
  claim_ref: string;
  label: Label;
  captured_at: string;
  captured_by: string;
  lodged_on: string | null;
  amount_claimed_zar: number;
  product: string;
  source_file: string;
  fields: FieldState[];
  assessment_opened_at: string | null;
  assessment_opened_by: string | null;
  outcome: (OutcomePayload & { recorded_at: string; recorded_by: string }) | null;
  status: ClaimStatus;
  checked_before_assessment: boolean | null; // null until the file reaches assessment
  intake_chain_hash: string;
  variance: ClaimVariance | null;
};

const round2 = (n: number) => Math.round(n * 100) / 100;
/** "R 1 250 000", the format used across ClaimTrace. Whole rand. */
export const fmtR = (n: number) => 'R ' + Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

/** The value a claim was decided on: intake, unless a person changed it by the given time. */
function decisionOf(f: FieldState, at: string | null): { review: FieldReview | null; value: string; present: boolean } {
  const review = [...f.reviews].filter((r) => at === null || r.at <= at).pop() ?? null;
  if (review && review.action !== 'confirmed') return { review, value: review.value, present: true };
  return { review, value: f.intake.value, present: f.present };
}

/** Field comparison on real values. Shared by sealing (personal fields) and classify (other fields). */
function compareValues(field: IntakeField, intakeValue: string, decisionValue: string, provenValue: string): PersonalCheck {
  const n = (v: string) => normaliseValue(field, v);
  return { intake_matches: n(intakeValue) === n(provenValue), decision_matches: n(decisionValue) === n(provenValue), difference: describeDifference(field, intakeValue, provenValue) };
}

/**
 * Compares the personal fields when an outcome is sealed. Needs the claim with
 * its real values; the results are sealed instead of the values themselves.
 * Returns the fields it could not compare because a value is not available.
 */
export function personalChecks(claim: Pick<ClaimState, 'fields'>, proven: Partial<Record<IntakeField, string>>): { checks: Partial<Record<IntakeField, PersonalCheck>>; unavailable: IntakeField[] } {
  const checks: Partial<Record<IntakeField, PersonalCheck>> = {};
  const unavailable: IntakeField[] = [];
  for (const f of claim.fields) {
    if (!isPersonalField(f.field)) continue;
    const provenValue = String(proven[f.field] ?? '').trim();
    if (!provenValue) continue;
    const d = decisionOf(f, null);
    const intakeOk = !f.present || f.intake.value_state === 'shown';
    const decisionOk = !d.review || d.review.action === 'confirmed' || d.review.value_state === 'shown';
    if (!intakeOk || !decisionOk) { unavailable.push(f.field); continue; }
    checks[f.field] = compareValues(f.field, f.intake.value, d.value, provenValue);
  }
  return { checks, unavailable };
}

function classify(f: FieldState, proven: string | undefined, outcome: OutcomePayload & { recorded_at: string }, claimed: number): FieldVariance {
  const intakeValue = f.intake.value;
  const d = decisionOf(f, outcome.recorded_at);
  const lastBeforeDecision = d.review;
  const decisionValue = d.value;
  const provenValue = String(proven ?? '').trim();
  const personal = isPersonalField(f.field);
  const sealedCheck = personal ? outcome.personal_checks?.[f.field] : undefined;
  const base = {
    field: f.field, label: f.label, intake_value: intakeValue, decision_value: decisionValue, proven_value: provenValue,
    personal, value_state: f.intake.value_state, source: f.intake.source, confidence: f.intake.confidence, review: lastBeforeDecision,
  };
  // A personal field is compared on the check sealed with the outcome. Without
  // one, it is compared only when the real values are in hand (never masked ones).
  const comparable = !personal || (f.intake.value_state === 'shown' && (!lastBeforeDecision || lastBeforeDecision.value_state === 'shown'));
  const provenGiven = sealedCheck !== undefined || (comparable && provenValue !== '');
  if (!provenGiven) {
    return { ...base, difference: 'Not in the settlement record', class: 'not_proven', rand_found_zar: 0, rand_protected_zar: 0, basis: 'The settlement record does not state this field, so it is not compared.' };
  }
  const cmp = sealedCheck ?? compareValues(f.field, intakeValue, decisionValue, provenValue);
  const intakeRight = cmp.intake_matches;
  const decisionRight = cmp.decision_matches;
  const paid = outcome.outcome === 'paid' && outcome.amount_paid_zar > 0;
  const routing = ROUTING_FIELDS.includes(f.field);
  const eligibility = ELIGIBILITY_FIELDS.includes(f.field);
  const difference = cmp.difference;

  if (intakeRight && decisionRight) {
    return { ...base, difference: 'Same', class: 'clean', rand_found_zar: 0, rand_protected_zar: 0, basis: 'Intake matched the settlement record.' };
  }
  if (decisionRight || !paid) {
    // Put right by a person before the decision, or the claim was not paid.
    let protectedZar = 0;
    let why = 'No direct rand effect: this field is kept for accuracy.';
    if (routing && paid) { protectedZar = outcome.amount_paid_zar; why = `The payment of ${fmtR(outcome.amount_paid_zar)} went to the proven person or account, not the one captured at intake.`; }
    else if (eligibility) { protectedZar = Math.max(0, claimed - (paid ? outcome.amount_paid_zar : 0)); why = protectedZar > 0 ? `Claimed ${fmtR(claimed)}, paid ${fmtR(paid ? outcome.amount_paid_zar : 0)} after this field was put right. Upper bound: other reasons may share the reduction.` : 'Put right with no change to the amount.'; }
    const who = decisionRight && !intakeRight ? 'A person corrected intake before the decision.' : 'Caught before any payment was made.';
    return { ...base, difference: intakeRight ? 'Changed at review' : difference, class: 'corrected', rand_found_zar: 0, rand_protected_zar: round2(protectedZar), basis: `${who} ${why}` };
  }
  // Paid on a value the settlement record does not support. It is leakage only
  // when a rand effect can be shown; otherwise it is unexplained.
  let found = 0;
  let why = 'No rand effect can be shown: this field is kept for accuracy.';
  if (routing) { found = outcome.amount_paid_zar; why = `${fmtR(outcome.amount_paid_zar)} was paid using a value the settlement record does not support.`; }
  else if (eligibility) {
    if (outcome.amount_due_zar === null) why = 'No proven entitlement was entered, so no rand effect can be shown.';
    else {
      found = Math.max(0, outcome.amount_paid_zar - outcome.amount_due_zar);
      why = found > 0 ? `Paid ${fmtR(outcome.amount_paid_zar)} against a proven entitlement of ${fmtR(outcome.amount_due_zar)}.` : `Paid ${fmtR(outcome.amount_paid_zar)}, within the proven entitlement of ${fmtR(outcome.amount_due_zar)}, so no rand effect is shown.`;
    }
  }
  const changedAway = intakeRight ? ' Intake was right; the value was changed at review.' : '';
  const cls: VarianceClass = found > 0 ? 'leakage' : 'unexplained';
  return { ...base, difference: intakeRight ? 'Changed at review' : difference, class: cls, rand_found_zar: round2(found), rand_protected_zar: 0, basis: `Not put right before payment.${changedAway} ${why}` };
}

export function computeVariance(claim: Pick<ClaimState, 'fields' | 'amount_claimed_zar'>, outcome: OutcomePayload & { recorded_at: string }): ClaimVariance {
  const fields = claim.fields.map((f) => classify(f, outcome.proven[f.field], outcome, claim.amount_claimed_zar));
  const count = (c: VarianceClass) => fields.filter((f) => f.class === c).length;
  // One payment cannot be found or protected twice: take the largest field effect, capped at the claim.
  const found = Math.min(outcome.amount_paid_zar, Math.max(0, ...fields.map((f) => f.rand_found_zar)));
  const prot = Math.min(Math.max(claim.amount_claimed_zar, outcome.amount_paid_zar), Math.max(0, ...fields.map((f) => f.rand_protected_zar)));
  const variances = count('corrected') + count('leakage') + count('unexplained');
  return { fields, variances, clean: count('clean'), corrected: count('corrected'), leakage: count('leakage'), unexplained: count('unexplained'), not_proven: count('not_proven'), any_variance: variances > 0, rand_found_zar: round2(found), rand_protected_zar: round2(prot) };
}

/** Rebuilds the state of every claim from its sealed records. */
export function deriveClaims(events: ReconEvent[], resolve: PersonalResolver = withholdPersonal): ClaimState[] {
  const open = (field: IntakeField, part: PersonalPart, value: string, ref: string | undefined): { value: string; state: ValueState } =>
    ref ? resolve(ref, field, part) : { value, state: 'shown' };
  const ordered = [...events].sort((a, b) => a.seq - b.seq);
  const claims = new Map<string, ClaimState>();
  for (const e of ordered) {
    if (e.kind === 'intake_captured') {
      if (claims.has(e.case_ref)) continue; // the first snapshot is the frozen one
      const p = payloadOf<IntakePayload>(e);
      claims.set(e.case_ref, {
        claim_ref: e.case_ref, label: e.label, captured_at: e.created_at, captured_by: e.uploader_id, lodged_on: p.lodged_on,
        amount_claimed_zar: p.amount_claimed_zar, product: p.product, source_file: p.source_file,
        fields: p.fields.map((c) => {
          const v = open(c.field, 'value', c.value, c.value_ref);
          const present = Boolean(c.value_ref) || c.value !== '';
          return {
            field: c.field, label: FIELD_LABELS[c.field], intake: { ...c, value: v.value, value_state: v.state }, present,
            low_confidence: c.confidence < LOW_CONFIDENCE_BELOW,
            needs_check: c.confidence < LOW_CONFIDENCE_BELOW || ROUTING_FIELDS.includes(c.field) || !present,
            reviews: [], current_value: v.value,
          };
        }),
        assessment_opened_at: null, assessment_opened_by: null, outcome: null, status: 'open', checked_before_assessment: null,
        intake_chain_hash: e.chain_hash, variance: null,
      });
      continue;
    }
    const c = claims.get(e.case_ref);
    if (!c) continue;
    if (e.kind === 'field_reviewed') {
      const p = payloadOf<ReviewPayload>(e);
      const f = c.fields.find((x) => x.field === p.field);
      if (!f) continue;
      const v = open(p.field, 'value', p.value, p.value_ref);
      const why = open(p.field, 'reason', p.reason, p.reason_ref);
      f.reviews.push({ ...p, value: v.value, reason: why.value, value_state: v.state, actor_id: e.uploader_id, actor_role: e.actor_role, at: e.created_at, event_id: e.evidence_id });
      if (p.action !== 'confirmed') f.current_value = v.value;
    } else if (e.kind === 'assessment_opened') {
      if (!c.assessment_opened_at) { c.assessment_opened_at = e.created_at; c.assessment_opened_by = e.uploader_id; }
      if (c.status === 'open') c.status = 'in_assessment';
    } else if (e.kind === 'outcome_recorded' && !c.outcome) {
      const p = payloadOf<OutcomePayload>(e);
      const proven = { ...p.proven };
      for (const [f, ref] of Object.entries(p.proven_refs ?? {}) as Array<[IntakeField, string]>) proven[f] = open(f, 'value', '', ref).value;
      c.outcome = { ...p, proven, recorded_at: e.created_at, recorded_by: e.uploader_id };
      c.status = p.outcome;
    }
  }
  for (const c of claims.values()) {
    // A decision without an explicit assessment step counts as the assessment.
    const assessedAt = c.assessment_opened_at ?? c.outcome?.recorded_at ?? null;
    c.checked_before_assessment = assessedAt === null ? null : c.fields.filter((f) => f.needs_check).every((f) => f.reviews.some((r) => r.at < assessedAt));
    c.variance = c.outcome ? computeVariance(c, c.outcome) : null;
  }
  return [...claims.values()];
}

// ---------------- Portfolio and proof ----------------

/** Money only: mismatches with no rand effect (unexplained) are not in the trend. */
export type TrendRow = { month: string; files_closed: number; files_with_rand_effect: number; leakage: number; rand_found_zar: number; rand_protected_zar: number };

export type Proof = {
  low_confidence_below: number;
  escalation_triggers: string[];
  files: number;
  fields_captured: number;
  low_confidence_fields: number;
  low_confidence_reviewed: number;
  low_confidence_confirmed: number;
  low_confidence_corrected: number;
  low_confidence_overridden: number;
  override_rate: number | null; // (corrected + overridden) / reviewed low-confidence fields
  confirmed_then_proved_wrong: number; // low-confidence fields a person confirmed that the outcome later contradicted
  files_assessed: number;
  files_checked_before_assessment: number;
  checked_share: number | null;
  portfolio: {
    files_closed: number;
    files_with_variance: number;
    share_with_variance: number | null;
    field_variances: number;
    corrected: number;
    leakage: number; // fields with a rand effect shown
    unexplained: number; // mismatches with no rand effect shown
    rand_found_zar: number;
    rand_protected_zar: number;
  };
  trend: TrendRow[];
};

const share = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);

export function buildProof(claims: ClaimState[]): Proof {
  let lowFields = 0, lowReviewed = 0, lowConfirmed = 0, lowCorrected = 0, lowOverridden = 0, confirmedWrong = 0, fields = 0;
  for (const c of claims) {
    for (const f of c.fields) {
      fields++;
      if (!f.low_confidence) continue;
      lowFields++;
      const last = f.reviews[f.reviews.length - 1];
      if (!last) continue;
      lowReviewed++;
      if (last.action === 'confirmed') lowConfirmed++;
      if (last.action === 'corrected') lowCorrected++;
      if (last.action === 'overridden') lowOverridden++;
      const v = c.variance?.fields.find((x) => x.field === f.field);
      if (last.action === 'confirmed' && v && v.class !== 'clean' && v.class !== 'not_proven') confirmedWrong++;
    }
  }
  const assessed = claims.filter((c) => c.checked_before_assessment !== null);
  const closed = claims.filter((c) => c.variance);
  const withVariance = closed.filter((c) => c.variance!.any_variance);
  const sum = (k: 'rand_found_zar' | 'rand_protected_zar' | 'variances' | 'corrected' | 'leakage' | 'unexplained', list = closed) => list.reduce((t, c) => t + (c.variance![k] as number), 0);

  const months = new Map<string, TrendRow>();
  for (const c of closed) {
    const d = /^\d{4}-\d{2}-\d{2}$/.test(c.outcome!.decided_on) ? c.outcome!.decided_on : c.outcome!.recorded_at.slice(0, 10);
    const key = d.slice(0, 7);
    if (!months.has(key)) months.set(key, { month: key, files_closed: 0, files_with_rand_effect: 0, leakage: 0, rand_found_zar: 0, rand_protected_zar: 0 });
    const m = months.get(key)!;
    m.files_closed++;
    if (c.variance!.rand_found_zar > 0 || c.variance!.rand_protected_zar > 0) m.files_with_rand_effect++;
    m.leakage += c.variance!.leakage;
    m.rand_found_zar = round2(m.rand_found_zar + c.variance!.rand_found_zar);
    m.rand_protected_zar = round2(m.rand_protected_zar + c.variance!.rand_protected_zar);
  }

  return {
    low_confidence_below: LOW_CONFIDENCE_BELOW,
    escalation_triggers: ESCALATION_TRIGGERS,
    files: claims.length,
    fields_captured: fields,
    low_confidence_fields: lowFields,
    low_confidence_reviewed: lowReviewed,
    low_confidence_confirmed: lowConfirmed,
    low_confidence_corrected: lowCorrected,
    low_confidence_overridden: lowOverridden,
    override_rate: share(lowCorrected + lowOverridden, lowReviewed),
    confirmed_then_proved_wrong: confirmedWrong,
    files_assessed: assessed.length,
    files_checked_before_assessment: assessed.filter((c) => c.checked_before_assessment).length,
    checked_share: share(assessed.filter((c) => c.checked_before_assessment).length, assessed.length),
    portfolio: {
      files_closed: closed.length,
      files_with_variance: withVariance.length,
      share_with_variance: share(withVariance.length, closed.length),
      field_variances: sum('variances'),
      corrected: sum('corrected'),
      leakage: sum('leakage'),
      unexplained: sum('unexplained'),
      rand_found_zar: round2(sum('rand_found_zar')),
      rand_protected_zar: round2(sum('rand_protected_zar')),
    },
    trend: [...months.values()].sort((a, b) => a.month.localeCompare(b.month)),
  };
}

// ---------------- Validation of what a person records ----------------

export function validateReview(body: unknown): { ok: true; value: ReviewPayload } | { ok: false; error: string } {
  const b = (body ?? {}) as Record<string, unknown>;
  const field = String(b.field ?? '') as IntakeField;
  const action = String(b.action ?? '') as ReviewAction;
  if (!INTAKE_FIELDS.includes(field)) return { ok: false, error: 'Choose one of the intake fields.' };
  if (!REVIEW_ACTIONS.includes(action)) return { ok: false, error: 'Choose confirm, correct or override.' };
  const value = String(b.value ?? '').trim().slice(0, 300);
  const reason = String(b.reason ?? '').trim().slice(0, 500);
  if (action !== 'confirmed' && !value) return { ok: false, error: 'Enter the value you are putting in place.' };
  if (action !== 'confirmed' && reason.length < 5) return { ok: false, error: 'Say why, in a few words. A change without a reason is not recorded.' };
  return { ok: true, value: { field, action, value: action === 'confirmed' ? '' : value, reason } };
}

export function validateOutcome(body: unknown, today: string): { ok: true; value: OutcomePayload } | { ok: false; error: string } {
  const b = (body ?? {}) as Record<string, unknown>;
  const outcome = String(b.outcome ?? '') as Outcome;
  if (!OUTCOMES.includes(outcome)) return { ok: false, error: 'Choose paid, declined or closed.' };
  const num = (v: unknown) => (v === '' || v === null || v === undefined ? null : Number(String(v).replace(/[^0-9.\-]/g, '')));
  const paid = num(b.amount_paid_zar) ?? 0;
  const due = num(b.amount_due_zar);
  if (!Number.isFinite(paid) || paid < 0) return { ok: false, error: 'The amount paid must be a number of rand, 0 or more.' };
  if (due !== null && (!Number.isFinite(due) || due < 0)) return { ok: false, error: 'The proven entitlement must be a number of rand, 0 or more.' };
  if (outcome === 'paid' && paid <= 0) return { ok: false, error: 'A paid claim needs the amount paid.' };
  if (outcome !== 'paid' && paid > 0) return { ok: false, error: 'Only a paid claim has an amount paid. Choose paid, or enter 0.' };
  const decided = parseClaimDate(String(b.decided_on ?? '')) ?? '';
  if (!decided) return { ok: false, error: 'Enter the decision date from the settlement record.' };
  if (decided > today) return { ok: false, error: 'The decision date cannot be in the future.' };
  const provenIn = (b.proven ?? {}) as Record<string, unknown>;
  const proven: Partial<Record<IntakeField, string>> = {};
  for (const f of INTAKE_FIELDS) {
    const v = String(provenIn[f] ?? '').trim().slice(0, 300);
    if (v) proven[f] = v;
  }
  return {
    ok: true,
    value: { outcome, amount_paid_zar: round2(paid), amount_due_zar: due === null ? null : round2(due), settlement_ref: String(b.settlement_ref ?? '').trim().slice(0, 80), decided_on: decided, proven },
  };
}

export const CLAIM_REF_RE = /^[A-Za-z0-9][A-Za-z0-9 ._\-/]{0,79}$/;

/** A single claim lodged by hand on the intake page. */
export function validateLodge(body: unknown, today: string, actorId: string): { ok: true; claim_ref: string; value: IntakePayload } | { ok: false; error: string } {
  const b = (body ?? {}) as Record<string, unknown>;
  const ref = String(b.claim_ref ?? '').trim();
  if (!CLAIM_REF_RE.test(ref)) return { ok: false, error: 'Enter a claim number: letters, digits, dashes or slashes, up to 80 characters.' };
  const source = String(b.source ?? 'manual') as CaptureSource;
  if (!CAPTURE_SOURCES.includes(source)) return { ok: false, error: 'Choose how the claim came in: voice, chat, document, portal or manual.' };
  const lodged = parseClaimDate(String(b.lodged_on ?? '')) ?? today;
  if (lodged > today) return { ok: false, error: 'The lodged date cannot be in the future.' };
  const amount = Number(String(b.amount_claimed_zar ?? '').replace(/[^0-9.]/g, ''));
  if (!Number.isFinite(amount) || amount <= 0) return { ok: false, error: 'Enter the amount claimed in rand.' };
  const fieldsIn = (b.fields ?? {}) as Record<string, unknown>;
  const fields = INTAKE_FIELDS.map((f) => buildCapture(f, String(fieldsIn[f] ?? ''), lodged, { source, fallback_source: source }));
  if (!fields.some((f) => f.value)) return { ok: false, error: 'Fill in at least one intake field.' };
  return {
    ok: true,
    claim_ref: ref,
    value: { lodged_on: lodged, amount_claimed_zar: round2(amount), product: String(b.product ?? '').trim().slice(0, 80), source_file: `Lodged on screen by ${actorId}`.slice(0, 200), fields },
  };
}

/** Bank details shown as the last four digits only. The sealed record never holds the account. */
export function maskBank(v: string): string {
  const d = String(v ?? '').replace(/\D/g, '');
  if (!d) return String(v ?? '').trim() ? '••••' : '';
  return '•••• ' + d.slice(-4);
}
