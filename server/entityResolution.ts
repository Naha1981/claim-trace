import { createHash } from "node:crypto";

/**
 * ClaimTrace Phase 3 — candidate generation only.
 *
 * Inputs must come from a tenant-scoped PartyStore query. Names are processed
 * in memory and are deliberately not copied into candidate outputs. Contact,
 * bank, address and device overlap are relationship leads, not person identity.
 */
export const ENTITY_RESOLUTION_VERSION = "claimtrace-name-candidates-v1";
export const DEFAULT_NAME_SIMILARITY_THRESHOLD = 0.74;
export const MAX_FOCUS_PARTIES = 100;
export const MAX_COMPARISON_PARTIES = 5_000;

export type IdQuality = "valid" | "invalid" | "missing";

export type EntityResolutionParty = {
  tenant_id: string;
  party_id: string;
  kind: string;
  claim_ref: string;
  role: string;
  name_normalised: string | null;
  id_quality: IdQuality;
  captured_at?: string | null;
};

export type EntityResolutionSignal = {
  code: string;
  explanation: string;
};

export type EntityMatchCandidate = {
  candidate_id: string;
  algorithm_version: typeof ENTITY_RESOLUTION_VERSION;
  party_a: { party_id: string; claim_ref: string; role: string; captured_at: string | null };
  party_b: { party_id: string; claim_ref: string; role: string; captured_at: string | null };
  match_basis: "EXACT_NORMALISED_NAME" | "SIMILAR_NORMALISED_NAME";
  name_similarity: number;
  similarity_explanation: string;
  supporting_signals: EntityResolutionSignal[];
  contradicting_signals: EntityResolutionSignal[];
  data_quality_notes: string[];
  review_state: "PENDING_REVIEW" | "CONTRADICTION_REVIEW";
  human_review_required: true;
  automatic_identity_confirmation_allowed: false;
  automatic_merge_allowed: false;
  automatic_adverse_action_allowed: false;
};

export type EntityResolutionResult = {
  status: "completed" | "not_run";
  reason?: string;
  algorithm_version: typeof ENTITY_RESOLUTION_VERSION;
  candidate_count: number;
  candidates: EntityMatchCandidate[];
  limits: {
    focus_parties: number;
    comparison_parties: number;
    min_name_similarity: number;
  };
};

type Options = {
  min_name_similarity?: number;
  max_focus_parties?: number;
  max_comparison_parties?: number;
};

type PreparedParty = EntityResolutionParty & {
  name: string;
  grams: Set<string>;
};

const PARTY_ID = /^pty_[0-9a-f]{32}$/;
const CLAIM_REF = /^[^\u0000-\u001f]{1,120}$/;

function nameGrams(value: string): Set<string> {
  const padded = `  ${value} `;
  const grams = new Set<string>();
  for (let i = 0; i + 3 <= padded.length; i++) grams.add(padded.slice(i, i + 3));
  return grams;
}

/**
 * Trigram overlap used only to retrieve review candidates. It is not calibrated
 * identity confidence or a fraud score.
 */
export function entityNameSimilarity(left: string, right: string): number {
  const a = nameGrams(left);
  const b = nameGrams(right);
  if (a.size === 0 && b.size === 0) return 1;
  let shared = 0;
  for (const gram of a) if (b.has(gram)) shared += 1;
  const union = a.size + b.size - shared;
  return union === 0 ? 0 : shared / union;
}

function result(
  status: EntityResolutionResult["status"],
  reason: string | undefined,
  focusCount: number,
  comparisonCount: number,
  threshold: number,
  candidates: EntityMatchCandidate[] = [],
): EntityResolutionResult {
  return {
    status,
    ...(reason ? { reason } : {}),
    algorithm_version: ENTITY_RESOLUTION_VERSION,
    candidate_count: candidates.length,
    candidates,
    limits: {
      focus_parties: focusCount,
      comparison_parties: comparisonCount,
      min_name_similarity: threshold,
    },
  };
}

function prepareParty(party: EntityResolutionParty): PreparedParty | null {
  if (
    !party ||
    party.kind !== "person" ||
    !PARTY_ID.test(String(party.party_id ?? "")) ||
    !CLAIM_REF.test(String(party.claim_ref ?? "")) ||
    !String(party.tenant_id ?? "").trim() ||
    !String(party.role ?? "").trim() ||
    !["valid", "invalid", "missing"].includes(party.id_quality)
  ) return null;

  const name = String(party.name_normalised ?? "").normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ");
  if (!name || name.length > 160 || /\d{9,}/.test(name)) return null;
  return { ...party, name, grams: nameGrams(name) };
}

function similarityFromGrams(a: Set<string>, b: Set<string>): number {
  let shared = 0;
  for (const gram of a) if (b.has(gram)) shared += 1;
  const union = a.size + b.size - shared;
  return union === 0 ? 0 : shared / union;
}

function source(p: PreparedParty) {
  return {
    party_id: p.party_id,
    claim_ref: p.claim_ref,
    role: p.role,
    captured_at: p.captured_at ?? null,
  };
}

function makeCandidate(
  tenant: string,
  a: PreparedParty,
  b: PreparedParty,
  similarity: number,
): EntityMatchCandidate {
  const [left, right] = a.party_id < b.party_id ? [a, b] : [b, a];
  const exact = left.name === right.name;
  const contradicting: EntityResolutionSignal[] = [];
  const dataQuality: string[] = [];

  // Distinct party IDs plus two checksum-valid SA IDs mean the sources contain
  // different verified identifiers. Surface the contradiction; do not merge.
  if (left.id_quality === "valid" && right.id_quality === "valid") {
    contradicting.push({
      code: "DISTINCT_VALID_ID_NUMBERS",
      explanation: "The records contain different checksum-valid ID numbers. This contradicts a same-person hypothesis; verify the source records before any identity decision.",
    });
  }
  if (left.id_quality === "invalid" || right.id_quality === "invalid") {
    dataQuality.push("At least one source ID number failed its check digit or format validation.");
  }
  if (left.role !== right.role) {
    dataQuality.push("The same person may appear in different claim roles. Review the role and source context.");
  }

  const pairDigest = createHash("sha256")
    .update([tenant, left.party_id, right.party_id, ENTITY_RESOLUTION_VERSION].join("\u001f"))
    .digest("hex")
    .slice(0, 32);

  return {
    candidate_id: `emc_${pairDigest}`,
    algorithm_version: ENTITY_RESOLUTION_VERSION,
    party_a: source(left),
    party_b: source(right),
    match_basis: exact ? "EXACT_NORMALISED_NAME" : "SIMILAR_NORMALISED_NAME",
    name_similarity: Number(similarity.toFixed(4)),
    similarity_explanation: "Name-string similarity is a candidate-retrieval heuristic, not a probability that these records belong to the same person.",
    supporting_signals: [{
      code: exact ? "EXACT_NORMALISED_NAME" : "SIMILAR_NORMALISED_NAME",
      explanation: exact
        ? "The normalised names match exactly across different claim records."
        : "The normalised names are similar enough to request a human comparison.",
    }],
    contradicting_signals: contradicting,
    data_quality_notes: dataQuality,
    review_state: contradicting.length ? "CONTRADICTION_REVIEW" : "PENDING_REVIEW",
    human_review_required: true,
    automatic_identity_confirmation_allowed: false,
    automatic_merge_allowed: false,
    automatic_adverse_action_allowed: false,
  };
}

/**
 * Compare the people recorded on one focus claim with people on other claims
 * belonging to the same insurer workspace. The caller must obtain both arrays
 * through the same PartyStore tenant-scoped transaction.
 *
 * Deliberately excluded from identity matching: shared phone, email, bank
 * account, address, household, device, provider or document. Those are
 * separate relationship/collision signals and must never merge people.
 */
export function buildEntityMatchCandidates(
  focus: readonly EntityResolutionParty[],
  comparison: readonly EntityResolutionParty[],
  options: Options = {},
): EntityResolutionResult {
  const threshold = options.min_name_similarity ?? DEFAULT_NAME_SIMILARITY_THRESHOLD;
  const maxFocus = options.max_focus_parties ?? MAX_FOCUS_PARTIES;
  const maxComparison = options.max_comparison_parties ?? MAX_COMPARISON_PARTIES;
  if (!Number.isFinite(threshold) || threshold < 0.5 || threshold > 1) {
    return result("not_run", "INVALID_SIMILARITY_THRESHOLD", focus.length, comparison.length, DEFAULT_NAME_SIMILARITY_THRESHOLD);
  }
  if (!Number.isInteger(maxFocus) || maxFocus < 1 || !Number.isInteger(maxComparison) || maxComparison < 1) {
    return result("not_run", "INVALID_INPUT_LIMIT", focus.length, comparison.length, threshold);
  }
  if (focus.length > maxFocus || comparison.length > maxComparison) {
    return result("not_run", "INPUT_LIMIT_EXCEEDED_REQUIRES_BOUNDED_BATCH", focus.length, comparison.length, threshold);
  }

  const all = [...focus, ...comparison];
  const tenants = new Set(all.map((p) => String(p?.tenant_id ?? "").trim()).filter(Boolean));
  const hasMissingTenant = all.some((p) => !String(p?.tenant_id ?? "").trim());
  if (hasMissingTenant || tenants.size > 1 || (all.length > 0 && tenants.size !== 1)) {
    return result("not_run", "TENANT_SCOPE_MISMATCH", focus.length, comparison.length, threshold);
  }
  const focusClaims = new Set(focus.map((p) => String(p?.claim_ref ?? "")));
  if (focusClaims.size > 1) {
    return result("not_run", "FOCUS_MUST_BE_ONE_CLAIM", focus.length, comparison.length, threshold);
  }
  if (focus.length === 0 || comparison.length === 0) {
    return result("completed", undefined, focus.length, comparison.length, threshold);
  }

  const tenant = [...tenants][0];
  const preparedFocus = focus.map(prepareParty).filter((p): p is PreparedParty => !!p);
  const preparedComparison = comparison.map(prepareParty).filter((p): p is PreparedParty => !!p);
  const byPair = new Map<string, EntityMatchCandidate>();

  for (const left of preparedFocus) {
    for (const right of preparedComparison) {
      if (left.tenant_id !== right.tenant_id || left.claim_ref === right.claim_ref || left.party_id === right.party_id) continue;
      const score = similarityFromGrams(left.grams, right.grams);
      if (score < threshold) continue;
      const pairKey = [left.party_id, right.party_id].sort().join(":");
      if (!byPair.has(pairKey)) byPair.set(pairKey, makeCandidate(tenant, left, right, score));
    }
  }

  const candidates = [...byPair.values()].sort((a, b) => a.candidate_id.localeCompare(b.candidate_id));
  return result("completed", undefined, focus.length, comparison.length, threshold, candidates);
}
