import test from "node:test";
import assert from "node:assert/strict";
import {
  buildEntityMatchCandidates,
  entityNameSimilarity,
  type EntityResolutionParty,
} from "./entityResolution";

const party = (overrides: Partial<EntityResolutionParty> = {}): EntityResolutionParty => ({
  tenant_id: "tenant_alpha",
  party_id: "pty_00000000000000000000000000000001",
  kind: "person",
  claim_ref: "CLAIM-001",
  role: "claimant",
  name_normalised: "thabo naha",
  id_quality: "missing",
  captured_at: "2026-12-01T10:00:00.000Z",
  ...overrides,
});

test("exact name across different claims creates a review candidate, not an identity decision", () => {
  const focus = party();
  const other = party({
    party_id: "pty_00000000000000000000000000000002",
    claim_ref: "CLAIM-002",
    role: "beneficiary",
  });
  const result = buildEntityMatchCandidates([focus], [other]);

  assert.equal(result.status, "completed");
  assert.equal(result.candidate_count, 1);
  const [candidate] = result.candidates;
  assert.equal(candidate.match_basis, "EXACT_NORMALISED_NAME");
  assert.equal(candidate.name_similarity, 1);
  assert.equal(candidate.review_state, "PENDING_REVIEW");
  assert.equal(candidate.human_review_required, true);
  assert.equal(candidate.automatic_identity_confirmation_allowed, false);
  assert.equal(candidate.automatic_merge_allowed, false);
  assert.equal(candidate.automatic_adverse_action_allowed, false);
  assert.equal(candidate.party_a.party_id < candidate.party_b.party_id, true);
  assert.equal(candidate.party_a.role === candidate.party_b.role, false);
  assert.doesNotMatch(JSON.stringify(candidate), /thabo naha/i);
});

test("a close spelling variation creates a candidate with a string similarity label only", () => {
  const focus = party({ name_normalised: "mpho dlamini" });
  const other = party({
    party_id: "pty_00000000000000000000000000000003",
    claim_ref: "CLAIM-003",
    name_normalised: "mpho dlaminii",
  });
  const result = buildEntityMatchCandidates([focus], [other]);

  assert.equal(result.candidate_count, 1);
  assert.equal(result.candidates[0].match_basis, "SIMILAR_NORMALISED_NAME");
  assert.ok(result.candidates[0].name_similarity >= 0.74);
  assert.match(result.candidates[0].similarity_explanation, /not a probability/i);
  assert.equal(entityNameSimilarity("mpho dlamini", "mpho dlaminii"), result.candidates[0].name_similarity);
});

test("two distinct checksum-valid ID numbers are surfaced as a contradiction, never merged", () => {
  const focus = party({ id_quality: "valid" });
  const other = party({
    party_id: "pty_00000000000000000000000000000004",
    claim_ref: "CLAIM-004",
    id_quality: "valid",
  });
  const result = buildEntityMatchCandidates([focus], [other]);
  const candidate = result.candidates[0];

  assert.equal(candidate.review_state, "CONTRADICTION_REVIEW");
  assert.deepEqual(candidate.contradicting_signals.map((s) => s.code), ["DISTINCT_VALID_ID_NUMBERS"]);
  assert.equal(candidate.automatic_merge_allowed, false);
});

test("invalid ID data is a quality caution, not a same-person or different-person verdict", () => {
  const focus = party({ id_quality: "invalid" });
  const other = party({
    party_id: "pty_00000000000000000000000000000005",
    claim_ref: "CLAIM-005",
    id_quality: "missing",
  });
  const result = buildEntityMatchCandidates([focus], [other]);
  const candidate = result.candidates[0];

  assert.equal(candidate.review_state, "PENDING_REVIEW");
  assert.match(candidate.data_quality_notes.join(" "), /failed its check digit/i);
  assert.equal(candidate.contradicting_signals.length, 0);
});

test("the same party, same claim, and non-person contact points are not identity candidates", () => {
  const focus = party();
  const sameParty = party({ claim_ref: "CLAIM-002" });
  const sameClaim = party({
    party_id: "pty_00000000000000000000000000000006",
    role: "beneficiary",
  });
  const phone = party({
    party_id: "pty_00000000000000000000000000000007",
    claim_ref: "CLAIM-008",
    kind: "phone",
  });
  const bank = party({
    party_id: "pty_00000000000000000000000000000008",
    claim_ref: "CLAIM-009",
    kind: "bank_account",
  });
  const result = buildEntityMatchCandidates([focus], [sameParty, sameClaim, phone, bank]);

  assert.equal(result.candidate_count, 0);
});

test("tenant-mixed input fails closed instead of comparing across insurers", () => {
  const result = buildEntityMatchCandidates(
    [party()],
    [party({
      tenant_id: "tenant_beta",
      party_id: "pty_00000000000000000000000000000009",
      claim_ref: "CLAIM-010",
    })],
  );
  assert.equal(result.status, "not_run");
  assert.equal(result.reason, "TENANT_SCOPE_MISMATCH");
  assert.equal(result.candidates.length, 0);
});

test("a focus claim must be one claim and oversized batches fail closed", () => {
  const multiClaimFocus = buildEntityMatchCandidates(
    [party(), party({ party_id: "pty_00000000000000000000000000000010", claim_ref: "CLAIM-011" })],
    [party({ party_id: "pty_00000000000000000000000000000011", claim_ref: "CLAIM-012" })],
  );
  assert.equal(multiClaimFocus.reason, "FOCUS_MUST_BE_ONE_CLAIM");

  const tooMany = buildEntityMatchCandidates([party()], [party()], { max_comparison_parties: 1, max_focus_parties: 1 });
  assert.equal(tooMany.status, "completed");
  const oversized = buildEntityMatchCandidates([party()], [party(), party({ party_id: "pty_00000000000000000000000000000012", claim_ref: "CLAIM-013" })], { max_comparison_parties: 1 });
  assert.equal(oversized.status, "not_run");
  assert.equal(oversized.reason, "INPUT_LIMIT_EXCEEDED_REQUIRES_BOUNDED_BATCH");
});

test("same tenant and same party pair produce a stable scoped candidate ID", () => {
  const a = party();
  const b = party({ party_id: "pty_00000000000000000000000000000013", claim_ref: "CLAIM-014" });
  const first = buildEntityMatchCandidates([a], [b]).candidates[0];
  const second = buildEntityMatchCandidates([b], [a]).candidates[0];
  assert.equal(first.candidate_id, second.candidate_id);
  assert.match(first.candidate_id, /^emc_[0-9a-f]{32}$/);
  const otherTenant = buildEntityMatchCandidates(
    [party({ tenant_id: "tenant_other" })],
    [party({
      tenant_id: "tenant_other",
      party_id: "pty_00000000000000000000000000000013",
      claim_ref: "CLAIM-014",
    })],
  ).candidates[0];
  assert.notEqual(first.candidate_id, otherTenant.candidate_id);
});
