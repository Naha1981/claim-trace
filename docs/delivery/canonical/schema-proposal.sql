-- GENERATED DESIGN ONLY. NOT a versioned migration; never applied by this tool.
-- Must pass architecture/schema/privacy/Finance/legal review and disposable PostgreSQL integration first.
BEGIN;
DO $$ BEGIN RAISE EXCEPTION 'DESIGN_ONLY_NOT_APPROVED: no migration authorised'; END; $$;
CREATE SCHEMA "claimtrace_proposal";
-- Independent insurer/legal-entity root; exact real entity unapproved.
CREATE TABLE "claimtrace_proposal"."insurers" (
  "insurer_id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL,
  "created_by" text NOT NULL,
  "authority_ref" text NOT NULL,
  "retention_tag" text NOT NULL,
  "record_version" integer NOT NULL CHECK ("record_version" >= 1),
  "updated_at" timestamptz NOT NULL,
  "restricted_at" timestamptz,
  "deleted_at" timestamptz,
  "legal_entity_ref" text NOT NULL,
  "environment" text NOT NULL CHECK ("environment" IN ('synthetic', 'insurer')),
  PRIMARY KEY ("insurer_id"),
  UNIQUE ("insurer_id", "legal_entity_ref", "environment")
);
-- Scoped workspace inside one independent data plane.
CREATE TABLE "claimtrace_proposal"."workspaces" (
  "insurer_id" uuid NOT NULL,
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL,
  "created_by" text NOT NULL,
  "authority_ref" text NOT NULL,
  "retention_tag" text NOT NULL,
  "record_version" integer NOT NULL CHECK ("record_version" >= 1),
  "updated_at" timestamptz NOT NULL,
  "restricted_at" timestamptz,
  "deleted_at" timestamptz,
  "workspace_key" text NOT NULL,
  "mode" text NOT NULL CHECK ("mode" IN ('synthetic', 'historical_review', 'live_pilot')),
  PRIMARY KEY ("insurer_id", "id"),
  UNIQUE ("insurer_id", "workspace_key")
);
-- Opaque IdP subjects; authentication secrets stored outside domain records.
CREATE TABLE "claimtrace_proposal"."users" (
  "insurer_id" uuid NOT NULL,
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL,
  "created_by" text NOT NULL,
  "authority_ref" text NOT NULL,
  "retention_tag" text NOT NULL,
  "record_version" integer NOT NULL CHECK ("record_version" >= 1),
  "updated_at" timestamptz NOT NULL,
  "restricted_at" timestamptz,
  "deleted_at" timestamptz,
  "idp_subject" text NOT NULL,
  "status" text NOT NULL CHECK ("status" IN ('active', 'disabled')),
  PRIMARY KEY ("insurer_id", "id"),
  UNIQUE ("insurer_id", "idp_subject")
);
-- Versioned delegated role definitions, not arbitrary role labels.
CREATE TABLE "claimtrace_proposal"."roles" (
  "insurer_id" uuid NOT NULL,
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL,
  "created_by" text NOT NULL,
  "authority_ref" text NOT NULL,
  "retention_tag" text NOT NULL,
  "record_version" integer NOT NULL CHECK ("record_version" >= 1),
  "updated_at" timestamptz NOT NULL,
  "restricted_at" timestamptz,
  "deleted_at" timestamptz,
  "role_code" text NOT NULL,
  "grant_policy_version" text NOT NULL,
  PRIMARY KEY ("insurer_id", "id"),
  UNIQUE ("insurer_id", "role_code", "grant_policy_version")
);
-- Purpose-authorised portfolio grouping, not a second economic claim.
CREATE TABLE "claimtrace_proposal"."portfolios" (
  "insurer_id" uuid NOT NULL,
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL,
  "created_by" text NOT NULL,
  "authority_ref" text NOT NULL,
  "retention_tag" text NOT NULL,
  "record_version" integer NOT NULL CHECK ("record_version" >= 1),
  "updated_at" timestamptz NOT NULL,
  "restricted_at" timestamptz,
  "deleted_at" timestamptz,
  "workspace_id" uuid NOT NULL,
  "portfolio_key" text NOT NULL,
  PRIMARY KEY ("insurer_id", "id"),
  UNIQUE ("insurer_id", "workspace_id", "portfolio_key")
);
-- Named actor role authority with expiry/revocation.
CREATE TABLE "claimtrace_proposal"."user_role_grants" (
  "insurer_id" uuid NOT NULL,
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL,
  "created_by" text NOT NULL,
  "authority_ref" text NOT NULL,
  "retention_tag" text NOT NULL,
  "record_version" integer NOT NULL CHECK ("record_version" >= 1),
  "updated_at" timestamptz NOT NULL,
  "restricted_at" timestamptz,
  "deleted_at" timestamptz,
  "user_id" uuid NOT NULL,
  "role_id" uuid NOT NULL,
  "scope_ref" text NOT NULL,
  "expires_at" timestamptz NOT NULL,
  "revoked_at" timestamptz,
  PRIMARY KEY ("insurer_id", "id")
);
-- Explicit portfolio access under a named role grant.
CREATE TABLE "claimtrace_proposal"."portfolio_grants" (
  "insurer_id" uuid NOT NULL,
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL,
  "created_by" text NOT NULL,
  "authority_ref" text NOT NULL,
  "retention_tag" text NOT NULL,
  "record_version" integer NOT NULL CHECK ("record_version" >= 1),
  "updated_at" timestamptz NOT NULL,
  "restricted_at" timestamptz,
  "deleted_at" timestamptz,
  "portfolio_id" uuid NOT NULL,
  "role_grant_id" uuid NOT NULL,
  "purpose_version" text NOT NULL,
  PRIMARY KEY ("insurer_id", "id"),
  UNIQUE ("insurer_id", "portfolio_id", "role_grant_id", "purpose_version")
);
-- Versioned scope/source/recipient/basis assessment; no implied legal approval.
CREATE TABLE "claimtrace_proposal"."processing_purposes" (
  "insurer_id" uuid NOT NULL,
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL,
  "created_by" text NOT NULL,
  "authority_ref" text NOT NULL,
  "retention_tag" text NOT NULL,
  "record_version" integer NOT NULL CHECK ("record_version" >= 1),
  "updated_at" timestamptz NOT NULL,
  "restricted_at" timestamptz,
  "deleted_at" timestamptz,
  "purpose_code" text NOT NULL,
  "purpose_version" text NOT NULL,
  "assessment_object_ref" text NOT NULL,
  "review_status" text NOT NULL CHECK ("review_status" IN ('draft', 'approved', 'withdrawn')),
  PRIMARY KEY ("insurer_id", "id"),
  UNIQUE ("insurer_id", "purpose_code", "purpose_version")
);
-- Purpose-bound source/provider adapter configuration without raw secrets.
CREATE TABLE "claimtrace_proposal"."integrations" (
  "insurer_id" uuid NOT NULL,
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL,
  "created_by" text NOT NULL,
  "authority_ref" text NOT NULL,
  "retention_tag" text NOT NULL,
  "record_version" integer NOT NULL CHECK ("record_version" >= 1),
  "updated_at" timestamptz NOT NULL,
  "restricted_at" timestamptz,
  "deleted_at" timestamptz,
  "purpose_id" uuid NOT NULL,
  "source_namespace" text NOT NULL,
  "configuration_version" text NOT NULL,
  "secret_reference" text,
  "mode" text NOT NULL CHECK ("mode" IN ('sample', 'simulated', 'approved', 'disabled')),
  PRIMARY KEY ("insurer_id", "id"),
  UNIQUE ("insurer_id", "source_namespace", "configuration_version")
);
-- Immutable rules/models/parsers/templates/renderer build manifests and rights receipts.
CREATE TABLE "claimtrace_proposal"."versions" (
  "insurer_id" uuid NOT NULL,
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL,
  "created_by" text NOT NULL,
  "authority_ref" text NOT NULL,
  "retention_tag" text NOT NULL,
  "record_version" integer NOT NULL CHECK ("record_version" >= 1),
  "kind" text NOT NULL CHECK ("kind" IN ('rule', 'model', 'parser', 'mapping', 'policy', 'template', 'renderer', 'build')),
  "version_key" text NOT NULL,
  "artifact_sha256" text NOT NULL CHECK ("artifact_sha256" ~ '^[a-f0-9]{64}$'),
  "rights_review_ref" text NOT NULL,
  PRIMARY KEY ("insurer_id", "id"),
  UNIQUE ("insurer_id", "kind", "version_key")
);
-- Product identity with no invented policy terms.
CREATE TABLE "claimtrace_proposal"."products" (
  "insurer_id" uuid NOT NULL,
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL,
  "created_by" text NOT NULL,
  "authority_ref" text NOT NULL,
  "retention_tag" text NOT NULL,
  "record_version" integer NOT NULL CHECK ("record_version" >= 1),
  "updated_at" timestamptz NOT NULL,
  "restricted_at" timestamptz,
  "deleted_at" timestamptz,
  "product_key" text NOT NULL,
  PRIMARY KEY ("insurer_id", "id"),
  UNIQUE ("insurer_id", "product_key")
);
-- Authorised benefit/policy terms and effective interval.
CREATE TABLE "claimtrace_proposal"."product_versions" (
  "insurer_id" uuid NOT NULL,
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL,
  "created_by" text NOT NULL,
  "authority_ref" text NOT NULL,
  "retention_tag" text NOT NULL,
  "record_version" integer NOT NULL CHECK ("record_version" >= 1),
  "updated_at" timestamptz NOT NULL,
  "restricted_at" timestamptz,
  "deleted_at" timestamptz,
  "product_id" uuid NOT NULL,
  "method_version_id" uuid NOT NULL,
  "benefit_code" text NOT NULL,
  "effective_from" date NOT NULL,
  "effective_to" date,
  PRIMARY KEY ("insurer_id", "id"),
  UNIQUE ("insurer_id", "product_id", "benefit_code", "effective_from")
);
-- Minimised opaque party reference; optional encrypted attributes remain segregated.
CREATE TABLE "claimtrace_proposal"."person_refs" (
  "insurer_id" uuid NOT NULL,
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL,
  "created_by" text NOT NULL,
  "authority_ref" text NOT NULL,
  "retention_tag" text NOT NULL,
  "record_version" integer NOT NULL CHECK ("record_version" >= 1),
  "updated_at" timestamptz NOT NULL,
  "restricted_at" timestamptz,
  "deleted_at" timestamptz,
  "attributes_object_ref" text,
  "verification" text NOT NULL CHECK ("verification" IN ('unknown', 'reviewed', 'disputed')),
  PRIMARY KEY ("insurer_id", "id")
);
-- Purpose-scoped keyed token; no raw ID or global/public unsalted identifier hash.
CREATE TABLE "claimtrace_proposal"."person_tokens" (
  "insurer_id" uuid NOT NULL,
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL,
  "created_by" text NOT NULL,
  "authority_ref" text NOT NULL,
  "retention_tag" text NOT NULL,
  "record_version" integer NOT NULL CHECK ("record_version" >= 1),
  "updated_at" timestamptz NOT NULL,
  "restricted_at" timestamptz,
  "deleted_at" timestamptz,
  "person_id" uuid NOT NULL,
  "purpose_id" uuid NOT NULL,
  "token_namespace" text NOT NULL,
  "key_version" text NOT NULL,
  "token_value" text NOT NULL,
  PRIMARY KEY ("insurer_id", "id"),
  UNIQUE ("insurer_id", "person_id", "purpose_id", "token_namespace", "key_version", "token_value")
);
-- Versioned sourced relationships, not inferred guilt.
CREATE TABLE "claimtrace_proposal"."party_relationships" (
  "insurer_id" uuid NOT NULL,
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL,
  "created_by" text NOT NULL,
  "authority_ref" text NOT NULL,
  "retention_tag" text NOT NULL,
  "record_version" integer NOT NULL CHECK ("record_version" >= 1),
  "updated_at" timestamptz NOT NULL,
  "restricted_at" timestamptz,
  "deleted_at" timestamptz,
  "from_person_id" uuid NOT NULL,
  "to_person_id" uuid NOT NULL,
  "relationship_kind" text NOT NULL,
  "source_locator" text NOT NULL,
  "effective_from" date,
  "effective_to" date,
  PRIMARY KEY ("insurer_id", "id")
);
-- Source policy identity with versioned cover and separate source status.
CREATE TABLE "claimtrace_proposal"."policies" (
  "insurer_id" uuid NOT NULL,
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL,
  "created_by" text NOT NULL,
  "authority_ref" text NOT NULL,
  "retention_tag" text NOT NULL,
  "record_version" integer NOT NULL CHECK ("record_version" >= 1),
  "updated_at" timestamptz NOT NULL,
  "restricted_at" timestamptz,
  "deleted_at" timestamptz,
  "product_version_id" uuid NOT NULL,
  "source_namespace" text NOT NULL,
  "policy_ref" text NOT NULL,
  "source_status" text NOT NULL,
  "source_status_raw_ref" text NOT NULL,
  "inception_date" date,
  PRIMARY KEY ("insurer_id", "id"),
  UNIQUE ("insurer_id", "source_namespace", "policy_ref")
);
-- Policyholder/insured/proposer/payer/representative roles remain separate.
CREATE TABLE "claimtrace_proposal"."policy_parties" (
  "insurer_id" uuid NOT NULL,
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL,
  "created_by" text NOT NULL,
  "authority_ref" text NOT NULL,
  "retention_tag" text NOT NULL,
  "record_version" integer NOT NULL CHECK ("record_version" >= 1),
  "updated_at" timestamptz NOT NULL,
  "restricted_at" timestamptz,
  "deleted_at" timestamptz,
  "policy_id" uuid NOT NULL,
  "person_id" uuid NOT NULL,
  "party_role" text NOT NULL CHECK ("party_role" IN ('policyholder', 'insured', 'proposer', 'payer', 'representative')),
  "source_locator" text NOT NULL,
  PRIMARY KEY ("insurer_id", "id")
);
-- Claim identity, portfolio and policy; source state distinct from reviewed operational state.
CREATE TABLE "claimtrace_proposal"."claims" (
  "insurer_id" uuid NOT NULL,
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL,
  "created_by" text NOT NULL,
  "authority_ref" text NOT NULL,
  "retention_tag" text NOT NULL,
  "record_version" integer NOT NULL CHECK ("record_version" >= 1),
  "updated_at" timestamptz NOT NULL,
  "restricted_at" timestamptz,
  "deleted_at" timestamptz,
  "portfolio_id" uuid NOT NULL,
  "policy_id" uuid NOT NULL,
  "source_namespace" text NOT NULL,
  "claim_ref" text NOT NULL,
  "source_status" text NOT NULL,
  "review_state" text NOT NULL CHECK ("review_state" IN ('received', 'under_review', 'on_hold', 'approved', 'declined', 'closed')),
  "claimed_minor" bigint CHECK ("claimed_minor" >= 0),
  "currency" text NOT NULL CHECK ("currency" ~ '^[A-Z]{3}$'),
  "loss_date" date,
  "source_date_raw_ref" text,
  PRIMARY KEY ("insurer_id", "id"),
  UNIQUE ("insurer_id", "source_namespace", "claim_ref")
);
-- Claimant/representative identity and authority independent from beneficiary.
CREATE TABLE "claimtrace_proposal"."claimants" (
  "insurer_id" uuid NOT NULL,
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL,
  "created_by" text NOT NULL,
  "authority_ref" text NOT NULL,
  "retention_tag" text NOT NULL,
  "record_version" integer NOT NULL CHECK ("record_version" >= 1),
  "updated_at" timestamptz NOT NULL,
  "restricted_at" timestamptz,
  "deleted_at" timestamptz,
  "claim_id" uuid NOT NULL,
  "person_id" uuid NOT NULL,
  "representation_ref" text NOT NULL,
  PRIMARY KEY ("insurer_id", "id"),
  UNIQUE ("insurer_id", "claim_id", "person_id")
);
-- Reviewed beneficiary entitlement relationship, not automatic payment authority.
CREATE TABLE "claimtrace_proposal"."beneficiaries" (
  "insurer_id" uuid NOT NULL,
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL,
  "created_by" text NOT NULL,
  "authority_ref" text NOT NULL,
  "retention_tag" text NOT NULL,
  "record_version" integer NOT NULL CHECK ("record_version" >= 1),
  "updated_at" timestamptz NOT NULL,
  "restricted_at" timestamptz,
  "deleted_at" timestamptz,
  "claim_id" uuid NOT NULL,
  "person_id" uuid NOT NULL,
  "entitlement_ref" text NOT NULL,
  PRIMARY KEY ("insurer_id", "id"),
  UNIQUE ("insurer_id", "claim_id", "person_id")
);
-- Sealed import source bytes, mapping, period and reconciliation.
CREATE TABLE "claimtrace_proposal"."source_batches" (
  "insurer_id" uuid NOT NULL,
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL,
  "created_by" text NOT NULL,
  "authority_ref" text NOT NULL,
  "retention_tag" text NOT NULL,
  "record_version" integer NOT NULL CHECK ("record_version" >= 1),
  "integration_id" uuid NOT NULL,
  "mapping_version_id" uuid NOT NULL,
  "original_sha256" text NOT NULL CHECK ("original_sha256" ~ '^[a-f0-9]{64}$'),
  "original_object_ref" text NOT NULL,
  "source_rows" integer NOT NULL CHECK ("source_rows" >= 0),
  "period_start" date NOT NULL,
  "period_end" date NOT NULL,
  PRIMARY KEY ("insurer_id", "id")
);
-- Exact source row/page locator and canonical serialisation digest; original outside DB.
CREATE TABLE "claimtrace_proposal"."source_records" (
  "insurer_id" uuid NOT NULL,
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL,
  "created_by" text NOT NULL,
  "authority_ref" text NOT NULL,
  "retention_tag" text NOT NULL,
  "record_version" integer NOT NULL CHECK ("record_version" >= 1),
  "batch_id" uuid NOT NULL,
  "source_locator" text NOT NULL,
  "record_sha256" text NOT NULL CHECK ("record_sha256" ~ '^[a-f0-9]{64}$'),
  "sealed_payload_ref" text NOT NULL,
  PRIMARY KEY ("insurer_id", "id"),
  UNIQUE ("insurer_id", "batch_id", "source_locator")
);
-- Original evidence and separate derivative lineage; classification never proves truth.
CREATE TABLE "claimtrace_proposal"."evidence_items" (
  "insurer_id" uuid NOT NULL,
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL,
  "created_by" text NOT NULL,
  "authority_ref" text NOT NULL,
  "retention_tag" text NOT NULL,
  "record_version" integer NOT NULL CHECK ("record_version" >= 1),
  "claim_id" uuid NOT NULL,
  "source_record_id" uuid NOT NULL,
  "original_sha256" text NOT NULL CHECK ("original_sha256" ~ '^[a-f0-9]{64}$'),
  "original_object_ref" text NOT NULL,
  "evidence_class" text NOT NULL CHECK ("evidence_class" IN ('Verified Fact', 'Documented Allegation', 'Inference', 'Hypothesis', 'Unknown')),
  "supersedes_id" uuid,
  PRIMARY KEY ("insurer_id", "id")
);
-- Required-document role links to sealed evidence, not duplicate original storage.
CREATE TABLE "claimtrace_proposal"."claim_documents" (
  "insurer_id" uuid NOT NULL,
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL,
  "created_by" text NOT NULL,
  "authority_ref" text NOT NULL,
  "retention_tag" text NOT NULL,
  "record_version" integer NOT NULL CHECK ("record_version" >= 1),
  "updated_at" timestamptz NOT NULL,
  "restricted_at" timestamptz,
  "deleted_at" timestamptz,
  "claim_id" uuid NOT NULL,
  "evidence_id" uuid NOT NULL,
  "document_kind" text NOT NULL,
  PRIMARY KEY ("insurer_id", "id"),
  UNIQUE ("insurer_id", "claim_id", "evidence_id", "document_kind")
);
-- Immutable acquisition/read/transfer/redaction/version custody receipt.
CREATE TABLE "claimtrace_proposal"."custody_events" (
  "insurer_id" uuid NOT NULL,
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL,
  "created_by" text NOT NULL,
  "authority_ref" text NOT NULL,
  "retention_tag" text NOT NULL,
  "record_version" integer NOT NULL CHECK ("record_version" >= 1),
  "evidence_id" uuid NOT NULL,
  "actor_user_id" uuid NOT NULL,
  "event_kind" text NOT NULL CHECK ("event_kind" IN ('acquire', 'read', 'transfer', 'annotate', 'redact', 'disclose', 'restrict')),
  "occurred_at" timestamptz NOT NULL,
  "event_sha256" text NOT NULL CHECK ("event_sha256" ~ '^[a-f0-9]{64}$'),
  "previous_sha256" text CHECK ("previous_sha256" ~ '^[a-f0-9]{64}$'),
  "authority_and_location_ref" text NOT NULL,
  PRIMARY KEY ("insurer_id", "id")
);
-- Immutable untrusted parser/media/ASR/annotation output with exact method and location.
CREATE TABLE "claimtrace_proposal"."extractions" (
  "insurer_id" uuid NOT NULL,
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL,
  "created_by" text NOT NULL,
  "authority_ref" text NOT NULL,
  "retention_tag" text NOT NULL,
  "record_version" integer NOT NULL CHECK ("record_version" >= 1),
  "evidence_id" uuid NOT NULL,
  "version_id" uuid NOT NULL,
  "output_object_ref" text NOT NULL,
  "output_sha256" text NOT NULL CHECK ("output_sha256" ~ '^[a-f0-9]{64}$'),
  "source_locator" text NOT NULL,
  "review_status" text NOT NULL CHECK ("review_status" IN ('unreviewed', 'accepted', 'corrected', 'rejected')),
  PRIMARY KEY ("insurer_id", "id")
);
-- Canonical economic identity resolved across aliases/imports; not claim/finding/event ID.
CREATE TABLE "claimtrace_proposal"."transaction_identities" (
  "insurer_id" uuid NOT NULL,
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL,
  "created_by" text NOT NULL,
  "authority_ref" text NOT NULL,
  "retention_tag" text NOT NULL,
  "record_version" integer NOT NULL CHECK ("record_version" >= 1),
  "direction" text NOT NULL CHECK ("direction" IN ('outgoing', 'incoming')),
  "source_namespace" text NOT NULL,
  "canonical_reference" text NOT NULL,
  "currency" text NOT NULL CHECK ("currency" ~ '^[A-Z]{3}$'),
  "principal_minor" bigint NOT NULL CHECK ("principal_minor" >= 0),
  "source_record_id" uuid NOT NULL,
  PRIMARY KEY ("insurer_id", "id"),
  UNIQUE ("insurer_id", "direction", "source_namespace", "canonical_reference")
);
-- Immutable source alias to canonical transaction; collisions require reviewed resolution.
CREATE TABLE "claimtrace_proposal"."transaction_aliases" (
  "insurer_id" uuid NOT NULL,
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL,
  "created_by" text NOT NULL,
  "authority_ref" text NOT NULL,
  "retention_tag" text NOT NULL,
  "record_version" integer NOT NULL CHECK ("record_version" >= 1),
  "transaction_id" uuid NOT NULL,
  "alias_namespace" text NOT NULL,
  "alias_reference" text NOT NULL,
  "normalisation_version" text NOT NULL,
  PRIMARY KEY ("insurer_id", "id"),
  UNIQUE ("insurer_id", "alias_namespace", "alias_reference", "normalisation_version")
);
-- Outgoing payment/instruction/reversal facts; instruction never equals settlement.
CREATE TABLE "claimtrace_proposal"."payment_events" (
  "insurer_id" uuid NOT NULL,
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL,
  "created_by" text NOT NULL,
  "authority_ref" text NOT NULL,
  "retention_tag" text NOT NULL,
  "record_version" integer NOT NULL CHECK ("record_version" >= 1),
  "claim_id" uuid NOT NULL,
  "transaction_id" uuid NOT NULL,
  "event_kind" text NOT NULL CHECK ("event_kind" IN ('instruction', 'settled', 'reversal')),
  "amount_minor" bigint NOT NULL CHECK ("amount_minor" >= 0),
  "currency" text NOT NULL CHECK ("currency" ~ '^[A-Z]{3}$'),
  "source_event_key" text NOT NULL,
  "reverses_id" uuid,
  "occurred_at" timestamptz NOT NULL,
  PRIMARY KEY ("insurer_id", "id"),
  UNIQUE ("insurer_id", "transaction_id", "source_event_key"),
  CHECK (amount_minor > 0)
);
-- Unique reviewed incorrect principal allocation; multiple findings share it.
CREATE TABLE "claimtrace_proposal"."loss_allocations" (
  "insurer_id" uuid NOT NULL,
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL,
  "created_by" text NOT NULL,
  "authority_ref" text NOT NULL,
  "retention_tag" text NOT NULL,
  "record_version" integer NOT NULL CHECK ("record_version" >= 1),
  "payment_event_id" uuid NOT NULL,
  "incorrect_minor" bigint NOT NULL CHECK ("incorrect_minor" >= 0),
  "allocation_key" text NOT NULL,
  "source_record_id" uuid NOT NULL,
  PRIMARY KEY ("insurer_id", "id"),
  UNIQUE ("insurer_id", "payment_event_id", "allocation_key"),
  CHECK (incorrect_minor > 0)
);
-- Human-owned investigation and next-step state, not a fraud verdict.
CREATE TABLE "claimtrace_proposal"."investigations" (
  "insurer_id" uuid NOT NULL,
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL,
  "created_by" text NOT NULL,
  "authority_ref" text NOT NULL,
  "retention_tag" text NOT NULL,
  "record_version" integer NOT NULL CHECK ("record_version" >= 1),
  "updated_at" timestamptz NOT NULL,
  "restricted_at" timestamptz,
  "deleted_at" timestamptz,
  "claim_id" uuid NOT NULL,
  "owner_user_id" uuid NOT NULL,
  "status" text NOT NULL CHECK ("status" IN ('open', 'investigating', 'cleared', 'escalated', 'closed')),
  PRIMARY KEY ("insurer_id", "id")
);
-- Immutable explainable lead with sources, innocent alternatives and limits.
CREATE TABLE "claimtrace_proposal"."findings" (
  "insurer_id" uuid NOT NULL,
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL,
  "created_by" text NOT NULL,
  "authority_ref" text NOT NULL,
  "retention_tag" text NOT NULL,
  "record_version" integer NOT NULL CHECK ("record_version" >= 1),
  "investigation_id" uuid NOT NULL,
  "version_id" uuid NOT NULL,
  "loss_allocation_id" uuid,
  "evidence_class" text NOT NULL CHECK ("evidence_class" IN ('Verified Fact', 'Documented Allegation', 'Inference', 'Hypothesis', 'Unknown')),
  "explanation_ref" text NOT NULL,
  "innocent_alternatives_ref" text NOT NULL,
  "limitations_ref" text NOT NULL,
  PRIMARY KEY ("insurer_id", "id")
);
-- Many findings can reference same evidence/source without multiplying loss.
CREATE TABLE "claimtrace_proposal"."finding_sources" (
  "insurer_id" uuid NOT NULL,
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL,
  "created_by" text NOT NULL,
  "authority_ref" text NOT NULL,
  "retention_tag" text NOT NULL,
  "record_version" integer NOT NULL CHECK ("record_version" >= 1),
  "finding_id" uuid NOT NULL,
  "source_record_id" uuid NOT NULL,
  "evidence_id" uuid NOT NULL,
  PRIMARY KEY ("insurer_id", "id"),
  UNIQUE ("insurer_id", "finding_id", "source_record_id", "evidence_id")
);
-- Scoped derived node with explicit typed person/claim/evidence reference, no global identifier.
CREATE TABLE "claimtrace_proposal"."graph_nodes" (
  "insurer_id" uuid NOT NULL,
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL,
  "created_by" text NOT NULL,
  "authority_ref" text NOT NULL,
  "retention_tag" text NOT NULL,
  "record_version" integer NOT NULL CHECK ("record_version" >= 1),
  "updated_at" timestamptz NOT NULL,
  "restricted_at" timestamptz,
  "deleted_at" timestamptz,
  "investigation_id" uuid NOT NULL,
  "node_kind" text NOT NULL,
  "person_id" uuid,
  "claim_id" uuid,
  "evidence_id" uuid,
  PRIMARY KEY ("insurer_id", "id"),
  CHECK (((person_id IS NOT NULL)::integer + (claim_id IS NOT NULL)::integer + (evidence_id IS NOT NULL)::integer) = 1)
);
-- Sourced scoped relationship edge; endpoints must share investigation.
CREATE TABLE "claimtrace_proposal"."graph_edges" (
  "insurer_id" uuid NOT NULL,
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL,
  "created_by" text NOT NULL,
  "authority_ref" text NOT NULL,
  "retention_tag" text NOT NULL,
  "record_version" integer NOT NULL CHECK ("record_version" >= 1),
  "updated_at" timestamptz NOT NULL,
  "restricted_at" timestamptz,
  "deleted_at" timestamptz,
  "investigation_id" uuid NOT NULL,
  "from_node_id" uuid NOT NULL,
  "to_node_id" uuid NOT NULL,
  "source_record_id" uuid NOT NULL,
  "relationship_kind" text NOT NULL,
  PRIMARY KEY ("insurer_id", "id")
);
-- Append-only meaningful human decision, source/evidence version and reason.
CREATE TABLE "claimtrace_proposal"."review_decisions" (
  "insurer_id" uuid NOT NULL,
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL,
  "created_by" text NOT NULL,
  "authority_ref" text NOT NULL,
  "retention_tag" text NOT NULL,
  "record_version" integer NOT NULL CHECK ("record_version" >= 1),
  "claim_id" uuid NOT NULL,
  "reviewer_user_id" uuid NOT NULL,
  "evidence_id" uuid NOT NULL,
  "decision" text NOT NULL CHECK ("decision" IN ('accept', 'reject', 'escalate', 'correct')),
  "rationale_ref" text NOT NULL,
  "supersedes_id" uuid,
  PRIMARY KEY ("insurer_id", "id")
);
-- Independent named maker/checker scoped to exact object/version/digest, not body labels.
CREATE TABLE "claimtrace_proposal"."approvals" (
  "insurer_id" uuid NOT NULL,
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL,
  "created_by" text NOT NULL,
  "authority_ref" text NOT NULL,
  "retention_tag" text NOT NULL,
  "record_version" integer NOT NULL CHECK ("record_version" >= 1),
  "claim_id" uuid NOT NULL,
  "maker_user_id" uuid NOT NULL,
  "checker_user_id" uuid NOT NULL,
  "target_kind" text NOT NULL,
  "target_id" uuid NOT NULL,
  "target_sha256" text NOT NULL CHECK ("target_sha256" ~ '^[a-f0-9]{64}$'),
  "delegation_ref" text NOT NULL,
  "decision" text NOT NULL CHECK ("decision" IN ('approve', 'reject')),
  "expires_at" timestamptz NOT NULL,
  PRIMARY KEY ("insurer_id", "id"),
  CHECK (maker_user_id <> checker_user_id)
);
-- Approved proposal/application history under claim authority; no automatic score effect.
CREATE TABLE "claimtrace_proposal"."adverse_actions" (
  "insurer_id" uuid NOT NULL,
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL,
  "created_by" text NOT NULL,
  "authority_ref" text NOT NULL,
  "retention_tag" text NOT NULL,
  "record_version" integer NOT NULL CHECK ("record_version" >= 1),
  "updated_at" timestamptz NOT NULL,
  "restricted_at" timestamptz,
  "deleted_at" timestamptz,
  "claim_id" uuid NOT NULL,
  "review_decision_id" uuid NOT NULL,
  "approval_id" uuid,
  "action" text NOT NULL CHECK ("action" IN ('hold', 'decline', 'reduce')),
  "status" text NOT NULL CHECK ("status" IN ('proposed', 'active', 'rejected', 'reversed')),
  "approved_minor" bigint CHECK ("approved_minor" >= 0),
  PRIMARY KEY ("insurer_id", "id")
);
-- Representations and independent reviewer/action linkage; no automatic payment on overturn.
CREATE TABLE "claimtrace_proposal"."appeals" (
  "insurer_id" uuid NOT NULL,
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL,
  "created_by" text NOT NULL,
  "authority_ref" text NOT NULL,
  "retention_tag" text NOT NULL,
  "record_version" integer NOT NULL CHECK ("record_version" >= 1),
  "updated_at" timestamptz NOT NULL,
  "restricted_at" timestamptz,
  "deleted_at" timestamptz,
  "claim_id" uuid NOT NULL,
  "adverse_action_id" uuid NOT NULL,
  "claimant_id" uuid NOT NULL,
  "reviewer_user_id" uuid,
  "status" text NOT NULL CHECK ("status" IN ('received', 'under_review', 'upheld', 'overturned')),
  "representation_ref" text NOT NULL,
  PRIMARY KEY ("insurer_id", "id")
);
-- Human/legal scoped pursuit and valuation status separate from cash.
CREATE TABLE "claimtrace_proposal"."recovery_cases" (
  "insurer_id" uuid NOT NULL,
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL,
  "created_by" text NOT NULL,
  "authority_ref" text NOT NULL,
  "retention_tag" text NOT NULL,
  "record_version" integer NOT NULL CHECK ("record_version" >= 1),
  "updated_at" timestamptz NOT NULL,
  "restricted_at" timestamptz,
  "deleted_at" timestamptz,
  "claim_id" uuid NOT NULL,
  "investigation_id" uuid NOT NULL,
  "status" text NOT NULL CHECK ("status" IN ('open', 'investigating', 'pending_approval', 'pursuing', 'closed_recovered', 'closed_written_off')),
  "route_ref" text,
  PRIMARY KEY ("insurer_id", "id")
);
-- Unique draft/issued/withdrawn demand with reviewed document and authority.
CREATE TABLE "claimtrace_proposal"."recovery_demands" (
  "insurer_id" uuid NOT NULL,
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL,
  "created_by" text NOT NULL,
  "authority_ref" text NOT NULL,
  "retention_tag" text NOT NULL,
  "record_version" integer NOT NULL CHECK ("record_version" >= 1),
  "recovery_case_id" uuid NOT NULL,
  "approval_id" uuid,
  "demand_key" text NOT NULL,
  "principal_minor" bigint NOT NULL CHECK ("principal_minor" >= 0),
  "currency" text NOT NULL CHECK ("currency" ~ '^[A-Z]{3}$'),
  "status" text NOT NULL CHECK ("status" IN ('draft', 'approved', 'issued', 'withdrawn')),
  "document_object_ref" text NOT NULL,
  "issuance_evidence_ref" text,
  PRIMARY KEY ("insurer_id", "id"),
  UNIQUE ("insurer_id", "recovery_case_id", "demand_key")
);
-- One incoming economic transaction per evidenced receipt; cannot be rebooked with new event ID.
CREATE TABLE "claimtrace_proposal"."recovery_receipts" (
  "insurer_id" uuid NOT NULL,
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL,
  "created_by" text NOT NULL,
  "authority_ref" text NOT NULL,
  "retention_tag" text NOT NULL,
  "record_version" integer NOT NULL CHECK ("record_version" >= 1),
  "recovery_case_id" uuid NOT NULL,
  "transaction_id" uuid NOT NULL,
  "amount_minor" bigint NOT NULL CHECK ("amount_minor" >= 0),
  "currency" text NOT NULL CHECK ("currency" ~ '^[A-Z]{3}$'),
  "source_record_id" uuid NOT NULL,
  PRIMARY KEY ("insurer_id", "id"),
  UNIQUE ("insurer_id", "transaction_id"),
  CHECK (amount_minor > 0)
);
-- Unique allocations of a receipt to verified incorrect principal; aggregate caps mandatory.
CREATE TABLE "claimtrace_proposal"."receipt_allocations" (
  "insurer_id" uuid NOT NULL,
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL,
  "created_by" text NOT NULL,
  "authority_ref" text NOT NULL,
  "retention_tag" text NOT NULL,
  "record_version" integer NOT NULL CHECK ("record_version" >= 1),
  "receipt_id" uuid NOT NULL,
  "loss_allocation_id" uuid NOT NULL,
  "amount_minor" bigint NOT NULL CHECK ("amount_minor" >= 0),
  PRIMARY KEY ("insurer_id", "id"),
  UNIQUE ("insurer_id", "receipt_id", "loss_allocation_id"),
  CHECK (amount_minor > 0)
);
-- Distinct original bank transaction identity; no caller-cleared assertion as proof.
CREATE TABLE "claimtrace_proposal"."bank_transactions" (
  "insurer_id" uuid NOT NULL,
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL,
  "created_by" text NOT NULL,
  "authority_ref" text NOT NULL,
  "retention_tag" text NOT NULL,
  "record_version" integer NOT NULL CHECK ("record_version" >= 1),
  "transaction_id" uuid NOT NULL,
  "source_record_id" uuid NOT NULL,
  "statement_sha256" text NOT NULL CHECK ("statement_sha256" ~ '^[a-f0-9]{64}$'),
  "bank_line_locator" text NOT NULL,
  "amount_minor" bigint NOT NULL CHECK ("amount_minor" >= 0),
  "currency" text NOT NULL CHECK ("currency" ~ '^[A-Z]{3}$'),
  PRIMARY KEY ("insurer_id", "id"),
  UNIQUE ("insurer_id", "transaction_id")
);
-- Independent bank/receipt match allocation, not an unreviewed suggestion.
CREATE TABLE "claimtrace_proposal"."reconciliations" (
  "insurer_id" uuid NOT NULL,
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL,
  "created_by" text NOT NULL,
  "authority_ref" text NOT NULL,
  "retention_tag" text NOT NULL,
  "record_version" integer NOT NULL CHECK ("record_version" >= 1),
  "receipt_id" uuid NOT NULL,
  "bank_transaction_id" uuid NOT NULL,
  "approval_id" uuid NOT NULL,
  "amount_minor" bigint NOT NULL CHECK ("amount_minor" >= 0),
  "status" text NOT NULL CHECK ("status" IN ('proposed', 'cleared', 'reversed')),
  PRIMARY KEY ("insurer_id", "id"),
  UNIQUE ("insurer_id", "receipt_id", "bank_transaction_id"),
  CHECK (amount_minor > 0)
);
-- Actual attributable cost/fee principal separate from gross cash; no default contract rate.
CREATE TABLE "claimtrace_proposal"."cost_events" (
  "insurer_id" uuid NOT NULL,
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL,
  "created_by" text NOT NULL,
  "authority_ref" text NOT NULL,
  "retention_tag" text NOT NULL,
  "record_version" integer NOT NULL CHECK ("record_version" >= 1),
  "claim_id" uuid NOT NULL,
  "source_record_id" uuid NOT NULL,
  "cost_key" text NOT NULL,
  "amount_minor" bigint NOT NULL CHECK ("amount_minor" >= 0),
  "currency" text NOT NULL CHECK ("currency" ~ '^[A-Z]{3}$'),
  "agreed_rate" numeric(18,8) CHECK ("agreed_rate" >= 0 AND "agreed_rate" <= 1),
  PRIMARY KEY ("insurer_id", "id"),
  UNIQUE ("insurer_id", "claim_id", "cost_key")
);
-- Approved prevented/reconciled recognition event; not a second economic ledger.
CREATE TABLE "claimtrace_proposal"."financial_recognitions" (
  "insurer_id" uuid NOT NULL,
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL,
  "created_by" text NOT NULL,
  "authority_ref" text NOT NULL,
  "retention_tag" text NOT NULL,
  "record_version" integer NOT NULL CHECK ("record_version" >= 1),
  "claim_id" uuid NOT NULL,
  "loss_allocation_id" uuid,
  "reconciliation_id" uuid,
  "approval_id" uuid NOT NULL,
  "kind" text NOT NULL CHECK ("kind" IN ('prevented', 'bank_reconciled', 'reversal')),
  "recognition_key" text NOT NULL,
  "amount_minor" bigint NOT NULL CHECK ("amount_minor" >= 0),
  "currency" text NOT NULL CHECK ("currency" ~ '^[A-Z]{3}$'),
  "reverses_id" uuid,
  PRIMARY KEY ("insurer_id", "id"),
  UNIQUE ("insurer_id", "recognition_key"),
  CHECK (amount_minor > 0)
);
-- Scoped consent where applicable with notice/representation and withdrawal history, not sole lawful basis.
CREATE TABLE "claimtrace_proposal"."consent_records" (
  "insurer_id" uuid NOT NULL,
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL,
  "created_by" text NOT NULL,
  "authority_ref" text NOT NULL,
  "retention_tag" text NOT NULL,
  "record_version" integer NOT NULL CHECK ("record_version" >= 1),
  "purpose_id" uuid NOT NULL,
  "person_id" uuid NOT NULL,
  "notice_version" text NOT NULL,
  "status" text NOT NULL CHECK ("status" IN ('captured', 'withdrawn', 'expired', 'disputed')),
  "proof_object_ref" text NOT NULL,
  "supersedes_id" uuid,
  PRIMARY KEY ("insurer_id", "id")
);
-- Verified request/representation and fulfilment record; completion not proof of erasure.
CREATE TABLE "claimtrace_proposal"."dsr_requests" (
  "insurer_id" uuid NOT NULL,
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL,
  "created_by" text NOT NULL,
  "authority_ref" text NOT NULL,
  "retention_tag" text NOT NULL,
  "record_version" integer NOT NULL CHECK ("record_version" >= 1),
  "updated_at" timestamptz NOT NULL,
  "restricted_at" timestamptz,
  "deleted_at" timestamptz,
  "person_id" uuid NOT NULL,
  "requester_user_id" uuid NOT NULL,
  "request_kind" text NOT NULL CHECK ("request_kind" IN ('access', 'correction', 'deletion', 'objection')),
  "status" text NOT NULL CHECK ("status" IN ('received', 'verified', 'in_progress', 'completed', 'rejected_with_reason')),
  "verification_ref" text,
  "fulfilment_ref" text,
  PRIMARY KEY ("insurer_id", "id")
);
-- Append-only record/payload restriction/deletion review events, including immutable-log payload references.
CREATE TABLE "claimtrace_proposal"."record_restrictions" (
  "insurer_id" uuid NOT NULL,
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL,
  "created_by" text NOT NULL,
  "authority_ref" text NOT NULL,
  "retention_tag" text NOT NULL,
  "record_version" integer NOT NULL CHECK ("record_version" >= 1),
  "target_table" text NOT NULL,
  "target_id" uuid NOT NULL,
  "action" text NOT NULL CHECK ("action" IN ('restrict', 'release', 'erase_payload', 'tombstone')),
  "authority_and_proof_ref" text NOT NULL,
  PRIMARY KEY ("insurer_id", "id")
);
-- Scoped hold/expiry/release version, no invented permanent retention.
CREATE TABLE "claimtrace_proposal"."legal_holds" (
  "insurer_id" uuid NOT NULL,
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL,
  "created_by" text NOT NULL,
  "authority_ref" text NOT NULL,
  "retention_tag" text NOT NULL,
  "record_version" integer NOT NULL CHECK ("record_version" >= 1),
  "updated_at" timestamptz NOT NULL,
  "restricted_at" timestamptz,
  "deleted_at" timestamptz,
  "claim_id" uuid NOT NULL,
  "legal_instruction_ref" text NOT NULL,
  "status" text NOT NULL CHECK ("status" IN ('active', 'released')),
  "review_due_at" timestamptz NOT NULL,
  PRIMARY KEY ("insurer_id", "id")
);
-- Purpose/version/input-bound durable job projection; no ambient secret payloads.
CREATE TABLE "claimtrace_proposal"."jobs" (
  "insurer_id" uuid NOT NULL,
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL,
  "created_by" text NOT NULL,
  "authority_ref" text NOT NULL,
  "retention_tag" text NOT NULL,
  "record_version" integer NOT NULL CHECK ("record_version" >= 1),
  "updated_at" timestamptz NOT NULL,
  "restricted_at" timestamptz,
  "deleted_at" timestamptz,
  "integration_id" uuid NOT NULL,
  "version_id" uuid NOT NULL,
  "input_sha256" text NOT NULL CHECK ("input_sha256" ~ '^[a-f0-9]{64}$'),
  "input_object_ref" text NOT NULL,
  "job_key" text NOT NULL,
  "status" text NOT NULL CHECK ("status" IN ('queued', 'leased', 'completed', 'failed', 'cancelled')),
  "lease_expires_at" timestamptz,
  PRIMARY KEY ("insurer_id", "id"),
  UNIQUE ("insurer_id", "job_key")
);
-- Durable identity/route/key/payload-bound retry receipt distinct from economic dedupe.
CREATE TABLE "claimtrace_proposal"."command_receipts" (
  "insurer_id" uuid NOT NULL,
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL,
  "created_by" text NOT NULL,
  "authority_ref" text NOT NULL,
  "retention_tag" text NOT NULL,
  "record_version" integer NOT NULL CHECK ("record_version" >= 1),
  "actor_user_id" uuid NOT NULL,
  "command_kind" text NOT NULL,
  "retry_key" text NOT NULL,
  "payload_sha256" text NOT NULL CHECK ("payload_sha256" ~ '^[a-f0-9]{64}$'),
  "result_object_ref" text NOT NULL,
  PRIMARY KEY ("insurer_id", "id"),
  UNIQUE ("insurer_id", "actor_user_id", "command_kind", "retry_key")
);
-- Atomically committed bounded event/job intent; no direct external sends.
CREATE TABLE "claimtrace_proposal"."outbox_events" (
  "insurer_id" uuid NOT NULL,
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL,
  "created_by" text NOT NULL,
  "authority_ref" text NOT NULL,
  "retention_tag" text NOT NULL,
  "record_version" integer NOT NULL CHECK ("record_version" >= 1),
  "event_key" text NOT NULL,
  "aggregate_kind" text NOT NULL,
  "aggregate_id" uuid NOT NULL,
  "payload_sha256" text NOT NULL CHECK ("payload_sha256" ~ '^[a-f0-9]{64}$'),
  "payload_object_ref" text NOT NULL,
  PRIMARY KEY ("insurer_id", "id"),
  UNIQUE ("insurer_id", "event_key")
);
-- Material read/change/approval/correction/disclosure history with minimal encrypted payload refs.
CREATE TABLE "claimtrace_proposal"."audit_events" (
  "insurer_id" uuid NOT NULL,
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL,
  "created_by" text NOT NULL,
  "authority_ref" text NOT NULL,
  "retention_tag" text NOT NULL,
  "record_version" integer NOT NULL CHECK ("record_version" >= 1),
  "actor_user_id" uuid NOT NULL,
  "action" text NOT NULL,
  "object_kind" text NOT NULL,
  "object_id" uuid NOT NULL,
  "details_object_ref" text,
  "event_sha256" text NOT NULL CHECK ("event_sha256" ~ '^[a-f0-9]{64}$'),
  "previous_sha256" text CHECK ("previous_sha256" ~ '^[a-f0-9]{64}$'),
  "occurred_at" timestamptz NOT NULL,
  PRIMARY KEY ("insurer_id", "id")
);
-- Immutable reviewed case/period/method snapshot, never live cross-store joins.
CREATE TABLE "claimtrace_proposal"."report_snapshots" (
  "insurer_id" uuid NOT NULL,
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL,
  "created_by" text NOT NULL,
  "authority_ref" text NOT NULL,
  "retention_tag" text NOT NULL,
  "record_version" integer NOT NULL CHECK ("record_version" >= 1),
  "claim_id" uuid NOT NULL,
  "build_version_id" uuid NOT NULL,
  "snapshot_sha256" text NOT NULL CHECK ("snapshot_sha256" ~ '^[a-f0-9]{64}$'),
  "snapshot_object_ref" text NOT NULL,
  "supersedes_id" uuid,
  PRIMARY KEY ("insurer_id", "id")
);
-- Explicit contribution ledger for all 34 required features; not-run never equals delivered feature.
CREATE TABLE "claimtrace_proposal"."feature_contributions" (
  "insurer_id" uuid NOT NULL,
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL,
  "created_by" text NOT NULL,
  "authority_ref" text NOT NULL,
  "retention_tag" text NOT NULL,
  "record_version" integer NOT NULL CHECK ("record_version" >= 1),
  "snapshot_id" uuid NOT NULL,
  "feature_id" text NOT NULL,
  "version_id" uuid NOT NULL,
  "evidence_id" uuid,
  "mode" text NOT NULL CHECK ("mode" IN ('observed', 'sample', 'simulated', 'not_run', 'not_applicable')),
  "review_status" text NOT NULL CHECK ("review_status" IN ('unreviewed', 'accepted', 'rejected')),
  "contribution_object_ref" text NOT NULL,
  "contribution_sha256" text NOT NULL CHECK ("contribution_sha256" ~ '^[a-f0-9]{64}$'),
  PRIMARY KEY ("insurer_id", "id"),
  UNIQUE ("insurer_id", "snapshot_id", "feature_id")
);
-- Versioned report/court document/bundle derivative with sealed manifest.
CREATE TABLE "claimtrace_proposal"."report_artifacts" (
  "insurer_id" uuid NOT NULL,
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL,
  "created_by" text NOT NULL,
  "authority_ref" text NOT NULL,
  "retention_tag" text NOT NULL,
  "record_version" integer NOT NULL CHECK ("record_version" >= 1),
  "snapshot_id" uuid NOT NULL,
  "kind" text NOT NULL CHECK ("kind" IN ('manager', 'investigator', 'court')),
  "renderer_version_id" uuid NOT NULL,
  "artifact_sha256" text NOT NULL CHECK ("artifact_sha256" ~ '^[a-f0-9]{64}$'),
  "artifact_object_ref" text NOT NULL,
  "manifest_sha256" text NOT NULL CHECK ("manifest_sha256" ~ '^[a-f0-9]{64}$'),
  "manifest_object_ref" text NOT NULL,
  PRIMARY KEY ("insurer_id", "id")
);
-- Indexed original/derivative evidence link and disclosure/redaction authority.
CREATE TABLE "claimtrace_proposal"."report_annexures" (
  "insurer_id" uuid NOT NULL,
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL,
  "created_by" text NOT NULL,
  "authority_ref" text NOT NULL,
  "retention_tag" text NOT NULL,
  "record_version" integer NOT NULL CHECK ("record_version" >= 1),
  "artifact_id" uuid NOT NULL,
  "evidence_id" uuid NOT NULL,
  "annexure_key" text NOT NULL,
  "page_locator" text NOT NULL,
  "disclosure_authority_ref" text NOT NULL,
  "included_sha256" text NOT NULL CHECK ("included_sha256" ~ '^[a-f0-9]{64}$'),
  PRIMARY KEY ("insurer_id", "id"),
  UNIQUE ("insurer_id", "artifact_id", "annexure_key")
);
-- Actual human/deponent/expert/counsel signature receipts bound to final artifact/manifest.
CREATE TABLE "claimtrace_proposal"."report_signatures" (
  "insurer_id" uuid NOT NULL,
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL,
  "created_by" text NOT NULL,
  "authority_ref" text NOT NULL,
  "retention_tag" text NOT NULL,
  "record_version" integer NOT NULL CHECK ("record_version" >= 1),
  "artifact_id" uuid NOT NULL,
  "signer_user_id" uuid NOT NULL,
  "signer_role" text NOT NULL CHECK ("signer_role" IN ('investigator', 'custodian', 'finance', 'deponent', 'expert', 'counsel')),
  "signed_artifact_sha256" text NOT NULL CHECK ("signed_artifact_sha256" ~ '^[a-f0-9]{64}$'),
  "signed_manifest_sha256" text NOT NULL CHECK ("signed_manifest_sha256" ~ '^[a-f0-9]{64}$'),
  "verified_signature_object_ref" text NOT NULL,
  PRIMARY KEY ("insurer_id", "id"),
  UNIQUE ("insurer_id", "artifact_id", "signer_user_id", "signer_role")
);
-- Append-only draft/approval/release/supersession states; finality requires scoped case-specific proof.
CREATE TABLE "claimtrace_proposal"."report_status_events" (
  "insurer_id" uuid NOT NULL,
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL,
  "created_by" text NOT NULL,
  "authority_ref" text NOT NULL,
  "retention_tag" text NOT NULL,
  "record_version" integer NOT NULL CHECK ("record_version" >= 1),
  "artifact_id" uuid NOT NULL,
  "status" text NOT NULL CHECK ("status" IN ('draft', 'reviewed', 'released', 'superseded', 'withdrawn')),
  "approval_id" uuid,
  "case_forum_and_disclosure_ref" text,
  "readiness_verification_ref" text,
  PRIMARY KEY ("insurer_id", "id")
);
-- Append-only material policie transition history; projection and event must commit atomically.
CREATE TABLE "claimtrace_proposal"."policy_events" (
  "insurer_id" uuid NOT NULL,
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL,
  "created_by" text NOT NULL,
  "authority_ref" text NOT NULL,
  "retention_tag" text NOT NULL,
  "record_version" integer NOT NULL CHECK ("record_version" >= 1),
  "policy_id" uuid NOT NULL,
  "event_kind" text NOT NULL,
  "previous_version" integer NOT NULL CHECK ("previous_version" >= 0),
  "new_version" integer NOT NULL CHECK ("new_version" >= 1),
  "payload_object_ref" text NOT NULL,
  PRIMARY KEY ("insurer_id", "id"),
  UNIQUE ("insurer_id", "policy_id", "new_version"),
  CHECK (new_version > previous_version)
);
-- Append-only material claim transition history; projection and event must commit atomically.
CREATE TABLE "claimtrace_proposal"."claim_events" (
  "insurer_id" uuid NOT NULL,
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL,
  "created_by" text NOT NULL,
  "authority_ref" text NOT NULL,
  "retention_tag" text NOT NULL,
  "record_version" integer NOT NULL CHECK ("record_version" >= 1),
  "claim_id" uuid NOT NULL,
  "event_kind" text NOT NULL,
  "previous_version" integer NOT NULL CHECK ("previous_version" >= 0),
  "new_version" integer NOT NULL CHECK ("new_version" >= 1),
  "payload_object_ref" text NOT NULL,
  PRIMARY KEY ("insurer_id", "id"),
  UNIQUE ("insurer_id", "claim_id", "new_version"),
  CHECK (new_version > previous_version)
);
CREATE INDEX "ix_insurers_0" ON "claimtrace_proposal"."insurers" ("insurer_id", "created_at");
ALTER TABLE "claimtrace_proposal"."insurers" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "claimtrace_proposal"."insurers" FORCE ROW LEVEL SECURITY;
CREATE POLICY insurer_scope ON "claimtrace_proposal"."insurers" USING (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid) WITH CHECK (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid);
ALTER TABLE "claimtrace_proposal"."workspaces" ADD CONSTRAINT "fk_workspaces_0" FOREIGN KEY ("insurer_id") REFERENCES "claimtrace_proposal"."insurers" ("insurer_id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX "ix_workspaces_0" ON "claimtrace_proposal"."workspaces" ("insurer_id", "created_at");
ALTER TABLE "claimtrace_proposal"."workspaces" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "claimtrace_proposal"."workspaces" FORCE ROW LEVEL SECURITY;
CREATE POLICY insurer_scope ON "claimtrace_proposal"."workspaces" USING (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid) WITH CHECK (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid);
ALTER TABLE "claimtrace_proposal"."users" ADD CONSTRAINT "fk_users_0" FOREIGN KEY ("insurer_id") REFERENCES "claimtrace_proposal"."insurers" ("insurer_id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX "ix_users_0" ON "claimtrace_proposal"."users" ("insurer_id", "created_at");
ALTER TABLE "claimtrace_proposal"."users" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "claimtrace_proposal"."users" FORCE ROW LEVEL SECURITY;
CREATE POLICY insurer_scope ON "claimtrace_proposal"."users" USING (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid) WITH CHECK (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid);
ALTER TABLE "claimtrace_proposal"."roles" ADD CONSTRAINT "fk_roles_0" FOREIGN KEY ("insurer_id") REFERENCES "claimtrace_proposal"."insurers" ("insurer_id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX "ix_roles_0" ON "claimtrace_proposal"."roles" ("insurer_id", "created_at");
ALTER TABLE "claimtrace_proposal"."roles" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "claimtrace_proposal"."roles" FORCE ROW LEVEL SECURITY;
CREATE POLICY insurer_scope ON "claimtrace_proposal"."roles" USING (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid) WITH CHECK (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid);
ALTER TABLE "claimtrace_proposal"."portfolios" ADD CONSTRAINT "fk_portfolios_0" FOREIGN KEY ("insurer_id") REFERENCES "claimtrace_proposal"."insurers" ("insurer_id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."portfolios" ADD CONSTRAINT "fk_portfolios_1" FOREIGN KEY ("insurer_id", "workspace_id") REFERENCES "claimtrace_proposal"."workspaces" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX "ix_portfolios_0" ON "claimtrace_proposal"."portfolios" ("insurer_id", "created_at");
CREATE INDEX "ix_portfolios_1" ON "claimtrace_proposal"."portfolios" ("insurer_id", "workspace_id");
ALTER TABLE "claimtrace_proposal"."portfolios" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "claimtrace_proposal"."portfolios" FORCE ROW LEVEL SECURITY;
CREATE POLICY insurer_scope ON "claimtrace_proposal"."portfolios" USING (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid) WITH CHECK (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid);
ALTER TABLE "claimtrace_proposal"."user_role_grants" ADD CONSTRAINT "fk_user_role_grants_0" FOREIGN KEY ("insurer_id") REFERENCES "claimtrace_proposal"."insurers" ("insurer_id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."user_role_grants" ADD CONSTRAINT "fk_user_role_grants_1" FOREIGN KEY ("insurer_id", "user_id") REFERENCES "claimtrace_proposal"."users" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."user_role_grants" ADD CONSTRAINT "fk_user_role_grants_2" FOREIGN KEY ("insurer_id", "role_id") REFERENCES "claimtrace_proposal"."roles" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX "ix_user_role_grants_0" ON "claimtrace_proposal"."user_role_grants" ("insurer_id", "created_at");
CREATE INDEX "ix_user_role_grants_1" ON "claimtrace_proposal"."user_role_grants" ("insurer_id", "user_id");
CREATE INDEX "ix_user_role_grants_2" ON "claimtrace_proposal"."user_role_grants" ("insurer_id", "role_id");
ALTER TABLE "claimtrace_proposal"."user_role_grants" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "claimtrace_proposal"."user_role_grants" FORCE ROW LEVEL SECURITY;
CREATE POLICY insurer_scope ON "claimtrace_proposal"."user_role_grants" USING (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid) WITH CHECK (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid);
ALTER TABLE "claimtrace_proposal"."portfolio_grants" ADD CONSTRAINT "fk_portfolio_grants_0" FOREIGN KEY ("insurer_id") REFERENCES "claimtrace_proposal"."insurers" ("insurer_id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."portfolio_grants" ADD CONSTRAINT "fk_portfolio_grants_1" FOREIGN KEY ("insurer_id", "portfolio_id") REFERENCES "claimtrace_proposal"."portfolios" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."portfolio_grants" ADD CONSTRAINT "fk_portfolio_grants_2" FOREIGN KEY ("insurer_id", "role_grant_id") REFERENCES "claimtrace_proposal"."user_role_grants" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX "ix_portfolio_grants_0" ON "claimtrace_proposal"."portfolio_grants" ("insurer_id", "created_at");
CREATE INDEX "ix_portfolio_grants_1" ON "claimtrace_proposal"."portfolio_grants" ("insurer_id", "portfolio_id");
CREATE INDEX "ix_portfolio_grants_2" ON "claimtrace_proposal"."portfolio_grants" ("insurer_id", "role_grant_id");
ALTER TABLE "claimtrace_proposal"."portfolio_grants" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "claimtrace_proposal"."portfolio_grants" FORCE ROW LEVEL SECURITY;
CREATE POLICY insurer_scope ON "claimtrace_proposal"."portfolio_grants" USING (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid) WITH CHECK (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid);
ALTER TABLE "claimtrace_proposal"."processing_purposes" ADD CONSTRAINT "fk_processing_purposes_0" FOREIGN KEY ("insurer_id") REFERENCES "claimtrace_proposal"."insurers" ("insurer_id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX "ix_processing_purposes_0" ON "claimtrace_proposal"."processing_purposes" ("insurer_id", "created_at");
ALTER TABLE "claimtrace_proposal"."processing_purposes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "claimtrace_proposal"."processing_purposes" FORCE ROW LEVEL SECURITY;
CREATE POLICY insurer_scope ON "claimtrace_proposal"."processing_purposes" USING (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid) WITH CHECK (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid);
ALTER TABLE "claimtrace_proposal"."integrations" ADD CONSTRAINT "fk_integrations_0" FOREIGN KEY ("insurer_id") REFERENCES "claimtrace_proposal"."insurers" ("insurer_id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."integrations" ADD CONSTRAINT "fk_integrations_1" FOREIGN KEY ("insurer_id", "purpose_id") REFERENCES "claimtrace_proposal"."processing_purposes" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX "ix_integrations_0" ON "claimtrace_proposal"."integrations" ("insurer_id", "created_at");
CREATE INDEX "ix_integrations_1" ON "claimtrace_proposal"."integrations" ("insurer_id", "purpose_id");
ALTER TABLE "claimtrace_proposal"."integrations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "claimtrace_proposal"."integrations" FORCE ROW LEVEL SECURITY;
CREATE POLICY insurer_scope ON "claimtrace_proposal"."integrations" USING (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid) WITH CHECK (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid);
ALTER TABLE "claimtrace_proposal"."versions" ADD CONSTRAINT "fk_versions_0" FOREIGN KEY ("insurer_id") REFERENCES "claimtrace_proposal"."insurers" ("insurer_id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX "ix_versions_0" ON "claimtrace_proposal"."versions" ("insurer_id", "created_at");
ALTER TABLE "claimtrace_proposal"."versions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "claimtrace_proposal"."versions" FORCE ROW LEVEL SECURITY;
CREATE POLICY insurer_scope ON "claimtrace_proposal"."versions" USING (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid) WITH CHECK (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid);
ALTER TABLE "claimtrace_proposal"."products" ADD CONSTRAINT "fk_products_0" FOREIGN KEY ("insurer_id") REFERENCES "claimtrace_proposal"."insurers" ("insurer_id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX "ix_products_0" ON "claimtrace_proposal"."products" ("insurer_id", "created_at");
ALTER TABLE "claimtrace_proposal"."products" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "claimtrace_proposal"."products" FORCE ROW LEVEL SECURITY;
CREATE POLICY insurer_scope ON "claimtrace_proposal"."products" USING (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid) WITH CHECK (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid);
ALTER TABLE "claimtrace_proposal"."product_versions" ADD CONSTRAINT "fk_product_versions_0" FOREIGN KEY ("insurer_id") REFERENCES "claimtrace_proposal"."insurers" ("insurer_id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."product_versions" ADD CONSTRAINT "fk_product_versions_1" FOREIGN KEY ("insurer_id", "product_id") REFERENCES "claimtrace_proposal"."products" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."product_versions" ADD CONSTRAINT "fk_product_versions_2" FOREIGN KEY ("insurer_id", "method_version_id") REFERENCES "claimtrace_proposal"."versions" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX "ix_product_versions_0" ON "claimtrace_proposal"."product_versions" ("insurer_id", "created_at");
CREATE INDEX "ix_product_versions_1" ON "claimtrace_proposal"."product_versions" ("insurer_id", "product_id");
CREATE INDEX "ix_product_versions_2" ON "claimtrace_proposal"."product_versions" ("insurer_id", "method_version_id");
ALTER TABLE "claimtrace_proposal"."product_versions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "claimtrace_proposal"."product_versions" FORCE ROW LEVEL SECURITY;
CREATE POLICY insurer_scope ON "claimtrace_proposal"."product_versions" USING (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid) WITH CHECK (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid);
ALTER TABLE "claimtrace_proposal"."person_refs" ADD CONSTRAINT "fk_person_refs_0" FOREIGN KEY ("insurer_id") REFERENCES "claimtrace_proposal"."insurers" ("insurer_id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX "ix_person_refs_0" ON "claimtrace_proposal"."person_refs" ("insurer_id", "created_at");
ALTER TABLE "claimtrace_proposal"."person_refs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "claimtrace_proposal"."person_refs" FORCE ROW LEVEL SECURITY;
CREATE POLICY insurer_scope ON "claimtrace_proposal"."person_refs" USING (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid) WITH CHECK (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid);
ALTER TABLE "claimtrace_proposal"."person_tokens" ADD CONSTRAINT "fk_person_tokens_0" FOREIGN KEY ("insurer_id") REFERENCES "claimtrace_proposal"."insurers" ("insurer_id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."person_tokens" ADD CONSTRAINT "fk_person_tokens_1" FOREIGN KEY ("insurer_id", "person_id") REFERENCES "claimtrace_proposal"."person_refs" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."person_tokens" ADD CONSTRAINT "fk_person_tokens_2" FOREIGN KEY ("insurer_id", "purpose_id") REFERENCES "claimtrace_proposal"."processing_purposes" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX "ix_person_tokens_0" ON "claimtrace_proposal"."person_tokens" ("insurer_id", "created_at");
CREATE INDEX "ix_person_tokens_1" ON "claimtrace_proposal"."person_tokens" ("insurer_id", "person_id");
CREATE INDEX "ix_person_tokens_2" ON "claimtrace_proposal"."person_tokens" ("insurer_id", "purpose_id");
ALTER TABLE "claimtrace_proposal"."person_tokens" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "claimtrace_proposal"."person_tokens" FORCE ROW LEVEL SECURITY;
CREATE POLICY insurer_scope ON "claimtrace_proposal"."person_tokens" USING (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid) WITH CHECK (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid);
ALTER TABLE "claimtrace_proposal"."party_relationships" ADD CONSTRAINT "fk_party_relationships_0" FOREIGN KEY ("insurer_id") REFERENCES "claimtrace_proposal"."insurers" ("insurer_id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."party_relationships" ADD CONSTRAINT "fk_party_relationships_1" FOREIGN KEY ("insurer_id", "from_person_id") REFERENCES "claimtrace_proposal"."person_refs" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."party_relationships" ADD CONSTRAINT "fk_party_relationships_2" FOREIGN KEY ("insurer_id", "to_person_id") REFERENCES "claimtrace_proposal"."person_refs" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX "ix_party_relationships_0" ON "claimtrace_proposal"."party_relationships" ("insurer_id", "created_at");
CREATE INDEX "ix_party_relationships_1" ON "claimtrace_proposal"."party_relationships" ("insurer_id", "from_person_id");
CREATE INDEX "ix_party_relationships_2" ON "claimtrace_proposal"."party_relationships" ("insurer_id", "to_person_id");
ALTER TABLE "claimtrace_proposal"."party_relationships" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "claimtrace_proposal"."party_relationships" FORCE ROW LEVEL SECURITY;
CREATE POLICY insurer_scope ON "claimtrace_proposal"."party_relationships" USING (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid) WITH CHECK (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid);
ALTER TABLE "claimtrace_proposal"."policies" ADD CONSTRAINT "fk_policies_0" FOREIGN KEY ("insurer_id") REFERENCES "claimtrace_proposal"."insurers" ("insurer_id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."policies" ADD CONSTRAINT "fk_policies_1" FOREIGN KEY ("insurer_id", "product_version_id") REFERENCES "claimtrace_proposal"."product_versions" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX "ix_policies_0" ON "claimtrace_proposal"."policies" ("insurer_id", "created_at");
CREATE INDEX "ix_policies_1" ON "claimtrace_proposal"."policies" ("insurer_id", "product_version_id");
ALTER TABLE "claimtrace_proposal"."policies" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "claimtrace_proposal"."policies" FORCE ROW LEVEL SECURITY;
CREATE POLICY insurer_scope ON "claimtrace_proposal"."policies" USING (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid) WITH CHECK (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid);
ALTER TABLE "claimtrace_proposal"."policy_parties" ADD CONSTRAINT "fk_policy_parties_0" FOREIGN KEY ("insurer_id") REFERENCES "claimtrace_proposal"."insurers" ("insurer_id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."policy_parties" ADD CONSTRAINT "fk_policy_parties_1" FOREIGN KEY ("insurer_id", "policy_id") REFERENCES "claimtrace_proposal"."policies" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."policy_parties" ADD CONSTRAINT "fk_policy_parties_2" FOREIGN KEY ("insurer_id", "person_id") REFERENCES "claimtrace_proposal"."person_refs" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX "ix_policy_parties_0" ON "claimtrace_proposal"."policy_parties" ("insurer_id", "created_at");
CREATE INDEX "ix_policy_parties_1" ON "claimtrace_proposal"."policy_parties" ("insurer_id", "policy_id");
CREATE INDEX "ix_policy_parties_2" ON "claimtrace_proposal"."policy_parties" ("insurer_id", "person_id");
ALTER TABLE "claimtrace_proposal"."policy_parties" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "claimtrace_proposal"."policy_parties" FORCE ROW LEVEL SECURITY;
CREATE POLICY insurer_scope ON "claimtrace_proposal"."policy_parties" USING (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid) WITH CHECK (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid);
ALTER TABLE "claimtrace_proposal"."claims" ADD CONSTRAINT "fk_claims_0" FOREIGN KEY ("insurer_id") REFERENCES "claimtrace_proposal"."insurers" ("insurer_id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."claims" ADD CONSTRAINT "fk_claims_1" FOREIGN KEY ("insurer_id", "portfolio_id") REFERENCES "claimtrace_proposal"."portfolios" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."claims" ADD CONSTRAINT "fk_claims_2" FOREIGN KEY ("insurer_id", "policy_id") REFERENCES "claimtrace_proposal"."policies" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX "ix_claims_0" ON "claimtrace_proposal"."claims" ("insurer_id", "created_at");
CREATE INDEX "ix_claims_1" ON "claimtrace_proposal"."claims" ("insurer_id", "portfolio_id");
CREATE INDEX "ix_claims_2" ON "claimtrace_proposal"."claims" ("insurer_id", "policy_id");
ALTER TABLE "claimtrace_proposal"."claims" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "claimtrace_proposal"."claims" FORCE ROW LEVEL SECURITY;
CREATE POLICY insurer_scope ON "claimtrace_proposal"."claims" USING (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid) WITH CHECK (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid);
ALTER TABLE "claimtrace_proposal"."claimants" ADD CONSTRAINT "fk_claimants_0" FOREIGN KEY ("insurer_id") REFERENCES "claimtrace_proposal"."insurers" ("insurer_id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."claimants" ADD CONSTRAINT "fk_claimants_1" FOREIGN KEY ("insurer_id", "claim_id") REFERENCES "claimtrace_proposal"."claims" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."claimants" ADD CONSTRAINT "fk_claimants_2" FOREIGN KEY ("insurer_id", "person_id") REFERENCES "claimtrace_proposal"."person_refs" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX "ix_claimants_0" ON "claimtrace_proposal"."claimants" ("insurer_id", "created_at");
CREATE INDEX "ix_claimants_1" ON "claimtrace_proposal"."claimants" ("insurer_id", "claim_id");
CREATE INDEX "ix_claimants_2" ON "claimtrace_proposal"."claimants" ("insurer_id", "person_id");
ALTER TABLE "claimtrace_proposal"."claimants" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "claimtrace_proposal"."claimants" FORCE ROW LEVEL SECURITY;
CREATE POLICY insurer_scope ON "claimtrace_proposal"."claimants" USING (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid) WITH CHECK (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid);
ALTER TABLE "claimtrace_proposal"."beneficiaries" ADD CONSTRAINT "fk_beneficiaries_0" FOREIGN KEY ("insurer_id") REFERENCES "claimtrace_proposal"."insurers" ("insurer_id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."beneficiaries" ADD CONSTRAINT "fk_beneficiaries_1" FOREIGN KEY ("insurer_id", "claim_id") REFERENCES "claimtrace_proposal"."claims" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."beneficiaries" ADD CONSTRAINT "fk_beneficiaries_2" FOREIGN KEY ("insurer_id", "person_id") REFERENCES "claimtrace_proposal"."person_refs" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX "ix_beneficiaries_0" ON "claimtrace_proposal"."beneficiaries" ("insurer_id", "created_at");
CREATE INDEX "ix_beneficiaries_1" ON "claimtrace_proposal"."beneficiaries" ("insurer_id", "claim_id");
CREATE INDEX "ix_beneficiaries_2" ON "claimtrace_proposal"."beneficiaries" ("insurer_id", "person_id");
ALTER TABLE "claimtrace_proposal"."beneficiaries" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "claimtrace_proposal"."beneficiaries" FORCE ROW LEVEL SECURITY;
CREATE POLICY insurer_scope ON "claimtrace_proposal"."beneficiaries" USING (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid) WITH CHECK (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid);
ALTER TABLE "claimtrace_proposal"."source_batches" ADD CONSTRAINT "fk_source_batches_0" FOREIGN KEY ("insurer_id") REFERENCES "claimtrace_proposal"."insurers" ("insurer_id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."source_batches" ADD CONSTRAINT "fk_source_batches_1" FOREIGN KEY ("insurer_id", "integration_id") REFERENCES "claimtrace_proposal"."integrations" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."source_batches" ADD CONSTRAINT "fk_source_batches_2" FOREIGN KEY ("insurer_id", "mapping_version_id") REFERENCES "claimtrace_proposal"."versions" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX "ix_source_batches_0" ON "claimtrace_proposal"."source_batches" ("insurer_id", "created_at");
CREATE INDEX "ix_source_batches_1" ON "claimtrace_proposal"."source_batches" ("insurer_id", "integration_id");
CREATE INDEX "ix_source_batches_2" ON "claimtrace_proposal"."source_batches" ("insurer_id", "mapping_version_id");
ALTER TABLE "claimtrace_proposal"."source_batches" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "claimtrace_proposal"."source_batches" FORCE ROW LEVEL SECURITY;
CREATE POLICY insurer_scope ON "claimtrace_proposal"."source_batches" USING (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid) WITH CHECK (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid);
ALTER TABLE "claimtrace_proposal"."source_records" ADD CONSTRAINT "fk_source_records_0" FOREIGN KEY ("insurer_id") REFERENCES "claimtrace_proposal"."insurers" ("insurer_id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."source_records" ADD CONSTRAINT "fk_source_records_1" FOREIGN KEY ("insurer_id", "batch_id") REFERENCES "claimtrace_proposal"."source_batches" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX "ix_source_records_0" ON "claimtrace_proposal"."source_records" ("insurer_id", "created_at");
CREATE INDEX "ix_source_records_1" ON "claimtrace_proposal"."source_records" ("insurer_id", "batch_id");
ALTER TABLE "claimtrace_proposal"."source_records" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "claimtrace_proposal"."source_records" FORCE ROW LEVEL SECURITY;
CREATE POLICY insurer_scope ON "claimtrace_proposal"."source_records" USING (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid) WITH CHECK (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid);
ALTER TABLE "claimtrace_proposal"."evidence_items" ADD CONSTRAINT "fk_evidence_items_0" FOREIGN KEY ("insurer_id") REFERENCES "claimtrace_proposal"."insurers" ("insurer_id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."evidence_items" ADD CONSTRAINT "fk_evidence_items_1" FOREIGN KEY ("insurer_id", "claim_id") REFERENCES "claimtrace_proposal"."claims" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."evidence_items" ADD CONSTRAINT "fk_evidence_items_2" FOREIGN KEY ("insurer_id", "source_record_id") REFERENCES "claimtrace_proposal"."source_records" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."evidence_items" ADD CONSTRAINT "fk_evidence_items_3" FOREIGN KEY ("insurer_id", "supersedes_id") REFERENCES "claimtrace_proposal"."evidence_items" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX "ix_evidence_items_0" ON "claimtrace_proposal"."evidence_items" ("insurer_id", "created_at");
CREATE INDEX "ix_evidence_items_1" ON "claimtrace_proposal"."evidence_items" ("insurer_id", "claim_id");
CREATE INDEX "ix_evidence_items_2" ON "claimtrace_proposal"."evidence_items" ("insurer_id", "source_record_id");
CREATE INDEX "ix_evidence_items_3" ON "claimtrace_proposal"."evidence_items" ("insurer_id", "supersedes_id");
ALTER TABLE "claimtrace_proposal"."evidence_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "claimtrace_proposal"."evidence_items" FORCE ROW LEVEL SECURITY;
CREATE POLICY insurer_scope ON "claimtrace_proposal"."evidence_items" USING (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid) WITH CHECK (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid);
ALTER TABLE "claimtrace_proposal"."claim_documents" ADD CONSTRAINT "fk_claim_documents_0" FOREIGN KEY ("insurer_id") REFERENCES "claimtrace_proposal"."insurers" ("insurer_id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."claim_documents" ADD CONSTRAINT "fk_claim_documents_1" FOREIGN KEY ("insurer_id", "claim_id") REFERENCES "claimtrace_proposal"."claims" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."claim_documents" ADD CONSTRAINT "fk_claim_documents_2" FOREIGN KEY ("insurer_id", "evidence_id") REFERENCES "claimtrace_proposal"."evidence_items" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX "ix_claim_documents_0" ON "claimtrace_proposal"."claim_documents" ("insurer_id", "created_at");
CREATE INDEX "ix_claim_documents_1" ON "claimtrace_proposal"."claim_documents" ("insurer_id", "claim_id");
CREATE INDEX "ix_claim_documents_2" ON "claimtrace_proposal"."claim_documents" ("insurer_id", "evidence_id");
ALTER TABLE "claimtrace_proposal"."claim_documents" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "claimtrace_proposal"."claim_documents" FORCE ROW LEVEL SECURITY;
CREATE POLICY insurer_scope ON "claimtrace_proposal"."claim_documents" USING (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid) WITH CHECK (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid);
ALTER TABLE "claimtrace_proposal"."custody_events" ADD CONSTRAINT "fk_custody_events_0" FOREIGN KEY ("insurer_id") REFERENCES "claimtrace_proposal"."insurers" ("insurer_id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."custody_events" ADD CONSTRAINT "fk_custody_events_1" FOREIGN KEY ("insurer_id", "evidence_id") REFERENCES "claimtrace_proposal"."evidence_items" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."custody_events" ADD CONSTRAINT "fk_custody_events_2" FOREIGN KEY ("insurer_id", "actor_user_id") REFERENCES "claimtrace_proposal"."users" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX "ix_custody_events_0" ON "claimtrace_proposal"."custody_events" ("insurer_id", "created_at");
CREATE INDEX "ix_custody_events_1" ON "claimtrace_proposal"."custody_events" ("insurer_id", "evidence_id");
CREATE INDEX "ix_custody_events_2" ON "claimtrace_proposal"."custody_events" ("insurer_id", "actor_user_id");
ALTER TABLE "claimtrace_proposal"."custody_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "claimtrace_proposal"."custody_events" FORCE ROW LEVEL SECURITY;
CREATE POLICY insurer_scope ON "claimtrace_proposal"."custody_events" USING (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid) WITH CHECK (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid);
ALTER TABLE "claimtrace_proposal"."extractions" ADD CONSTRAINT "fk_extractions_0" FOREIGN KEY ("insurer_id") REFERENCES "claimtrace_proposal"."insurers" ("insurer_id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."extractions" ADD CONSTRAINT "fk_extractions_1" FOREIGN KEY ("insurer_id", "evidence_id") REFERENCES "claimtrace_proposal"."evidence_items" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."extractions" ADD CONSTRAINT "fk_extractions_2" FOREIGN KEY ("insurer_id", "version_id") REFERENCES "claimtrace_proposal"."versions" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX "ix_extractions_0" ON "claimtrace_proposal"."extractions" ("insurer_id", "created_at");
CREATE INDEX "ix_extractions_1" ON "claimtrace_proposal"."extractions" ("insurer_id", "evidence_id");
CREATE INDEX "ix_extractions_2" ON "claimtrace_proposal"."extractions" ("insurer_id", "version_id");
ALTER TABLE "claimtrace_proposal"."extractions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "claimtrace_proposal"."extractions" FORCE ROW LEVEL SECURITY;
CREATE POLICY insurer_scope ON "claimtrace_proposal"."extractions" USING (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid) WITH CHECK (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid);
ALTER TABLE "claimtrace_proposal"."transaction_identities" ADD CONSTRAINT "fk_transaction_identities_0" FOREIGN KEY ("insurer_id") REFERENCES "claimtrace_proposal"."insurers" ("insurer_id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."transaction_identities" ADD CONSTRAINT "fk_transaction_identities_1" FOREIGN KEY ("insurer_id", "source_record_id") REFERENCES "claimtrace_proposal"."source_records" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX "ix_transaction_identities_0" ON "claimtrace_proposal"."transaction_identities" ("insurer_id", "created_at");
CREATE INDEX "ix_transaction_identities_1" ON "claimtrace_proposal"."transaction_identities" ("insurer_id", "source_record_id");
ALTER TABLE "claimtrace_proposal"."transaction_identities" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "claimtrace_proposal"."transaction_identities" FORCE ROW LEVEL SECURITY;
CREATE POLICY insurer_scope ON "claimtrace_proposal"."transaction_identities" USING (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid) WITH CHECK (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid);
ALTER TABLE "claimtrace_proposal"."transaction_aliases" ADD CONSTRAINT "fk_transaction_aliases_0" FOREIGN KEY ("insurer_id") REFERENCES "claimtrace_proposal"."insurers" ("insurer_id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."transaction_aliases" ADD CONSTRAINT "fk_transaction_aliases_1" FOREIGN KEY ("insurer_id", "transaction_id") REFERENCES "claimtrace_proposal"."transaction_identities" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX "ix_transaction_aliases_0" ON "claimtrace_proposal"."transaction_aliases" ("insurer_id", "created_at");
CREATE INDEX "ix_transaction_aliases_1" ON "claimtrace_proposal"."transaction_aliases" ("insurer_id", "transaction_id");
ALTER TABLE "claimtrace_proposal"."transaction_aliases" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "claimtrace_proposal"."transaction_aliases" FORCE ROW LEVEL SECURITY;
CREATE POLICY insurer_scope ON "claimtrace_proposal"."transaction_aliases" USING (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid) WITH CHECK (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid);
ALTER TABLE "claimtrace_proposal"."payment_events" ADD CONSTRAINT "fk_payment_events_0" FOREIGN KEY ("insurer_id") REFERENCES "claimtrace_proposal"."insurers" ("insurer_id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."payment_events" ADD CONSTRAINT "fk_payment_events_1" FOREIGN KEY ("insurer_id", "claim_id") REFERENCES "claimtrace_proposal"."claims" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."payment_events" ADD CONSTRAINT "fk_payment_events_2" FOREIGN KEY ("insurer_id", "transaction_id") REFERENCES "claimtrace_proposal"."transaction_identities" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."payment_events" ADD CONSTRAINT "fk_payment_events_3" FOREIGN KEY ("insurer_id", "reverses_id") REFERENCES "claimtrace_proposal"."payment_events" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX "ix_payment_events_0" ON "claimtrace_proposal"."payment_events" ("insurer_id", "created_at");
CREATE INDEX "ix_payment_events_1" ON "claimtrace_proposal"."payment_events" ("insurer_id", "claim_id");
CREATE INDEX "ix_payment_events_2" ON "claimtrace_proposal"."payment_events" ("insurer_id", "transaction_id");
CREATE INDEX "ix_payment_events_3" ON "claimtrace_proposal"."payment_events" ("insurer_id", "reverses_id");
ALTER TABLE "claimtrace_proposal"."payment_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "claimtrace_proposal"."payment_events" FORCE ROW LEVEL SECURITY;
CREATE POLICY insurer_scope ON "claimtrace_proposal"."payment_events" USING (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid) WITH CHECK (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid);
ALTER TABLE "claimtrace_proposal"."loss_allocations" ADD CONSTRAINT "fk_loss_allocations_0" FOREIGN KEY ("insurer_id") REFERENCES "claimtrace_proposal"."insurers" ("insurer_id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."loss_allocations" ADD CONSTRAINT "fk_loss_allocations_1" FOREIGN KEY ("insurer_id", "payment_event_id") REFERENCES "claimtrace_proposal"."payment_events" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."loss_allocations" ADD CONSTRAINT "fk_loss_allocations_2" FOREIGN KEY ("insurer_id", "source_record_id") REFERENCES "claimtrace_proposal"."source_records" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX "ix_loss_allocations_0" ON "claimtrace_proposal"."loss_allocations" ("insurer_id", "created_at");
CREATE INDEX "ix_loss_allocations_1" ON "claimtrace_proposal"."loss_allocations" ("insurer_id", "payment_event_id");
CREATE INDEX "ix_loss_allocations_2" ON "claimtrace_proposal"."loss_allocations" ("insurer_id", "source_record_id");
ALTER TABLE "claimtrace_proposal"."loss_allocations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "claimtrace_proposal"."loss_allocations" FORCE ROW LEVEL SECURITY;
CREATE POLICY insurer_scope ON "claimtrace_proposal"."loss_allocations" USING (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid) WITH CHECK (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid);
ALTER TABLE "claimtrace_proposal"."investigations" ADD CONSTRAINT "fk_investigations_0" FOREIGN KEY ("insurer_id") REFERENCES "claimtrace_proposal"."insurers" ("insurer_id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."investigations" ADD CONSTRAINT "fk_investigations_1" FOREIGN KEY ("insurer_id", "claim_id") REFERENCES "claimtrace_proposal"."claims" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."investigations" ADD CONSTRAINT "fk_investigations_2" FOREIGN KEY ("insurer_id", "owner_user_id") REFERENCES "claimtrace_proposal"."users" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX "ix_investigations_0" ON "claimtrace_proposal"."investigations" ("insurer_id", "created_at");
CREATE INDEX "ix_investigations_1" ON "claimtrace_proposal"."investigations" ("insurer_id", "claim_id");
CREATE INDEX "ix_investigations_2" ON "claimtrace_proposal"."investigations" ("insurer_id", "owner_user_id");
ALTER TABLE "claimtrace_proposal"."investigations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "claimtrace_proposal"."investigations" FORCE ROW LEVEL SECURITY;
CREATE POLICY insurer_scope ON "claimtrace_proposal"."investigations" USING (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid) WITH CHECK (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid);
ALTER TABLE "claimtrace_proposal"."findings" ADD CONSTRAINT "fk_findings_0" FOREIGN KEY ("insurer_id") REFERENCES "claimtrace_proposal"."insurers" ("insurer_id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."findings" ADD CONSTRAINT "fk_findings_1" FOREIGN KEY ("insurer_id", "investigation_id") REFERENCES "claimtrace_proposal"."investigations" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."findings" ADD CONSTRAINT "fk_findings_2" FOREIGN KEY ("insurer_id", "version_id") REFERENCES "claimtrace_proposal"."versions" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."findings" ADD CONSTRAINT "fk_findings_3" FOREIGN KEY ("insurer_id", "loss_allocation_id") REFERENCES "claimtrace_proposal"."loss_allocations" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX "ix_findings_0" ON "claimtrace_proposal"."findings" ("insurer_id", "created_at");
CREATE INDEX "ix_findings_1" ON "claimtrace_proposal"."findings" ("insurer_id", "investigation_id");
CREATE INDEX "ix_findings_2" ON "claimtrace_proposal"."findings" ("insurer_id", "version_id");
CREATE INDEX "ix_findings_3" ON "claimtrace_proposal"."findings" ("insurer_id", "loss_allocation_id");
ALTER TABLE "claimtrace_proposal"."findings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "claimtrace_proposal"."findings" FORCE ROW LEVEL SECURITY;
CREATE POLICY insurer_scope ON "claimtrace_proposal"."findings" USING (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid) WITH CHECK (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid);
ALTER TABLE "claimtrace_proposal"."finding_sources" ADD CONSTRAINT "fk_finding_sources_0" FOREIGN KEY ("insurer_id") REFERENCES "claimtrace_proposal"."insurers" ("insurer_id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."finding_sources" ADD CONSTRAINT "fk_finding_sources_1" FOREIGN KEY ("insurer_id", "finding_id") REFERENCES "claimtrace_proposal"."findings" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."finding_sources" ADD CONSTRAINT "fk_finding_sources_2" FOREIGN KEY ("insurer_id", "source_record_id") REFERENCES "claimtrace_proposal"."source_records" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."finding_sources" ADD CONSTRAINT "fk_finding_sources_3" FOREIGN KEY ("insurer_id", "evidence_id") REFERENCES "claimtrace_proposal"."evidence_items" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX "ix_finding_sources_0" ON "claimtrace_proposal"."finding_sources" ("insurer_id", "created_at");
CREATE INDEX "ix_finding_sources_1" ON "claimtrace_proposal"."finding_sources" ("insurer_id", "finding_id");
CREATE INDEX "ix_finding_sources_2" ON "claimtrace_proposal"."finding_sources" ("insurer_id", "source_record_id");
CREATE INDEX "ix_finding_sources_3" ON "claimtrace_proposal"."finding_sources" ("insurer_id", "evidence_id");
ALTER TABLE "claimtrace_proposal"."finding_sources" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "claimtrace_proposal"."finding_sources" FORCE ROW LEVEL SECURITY;
CREATE POLICY insurer_scope ON "claimtrace_proposal"."finding_sources" USING (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid) WITH CHECK (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid);
ALTER TABLE "claimtrace_proposal"."graph_nodes" ADD CONSTRAINT "fk_graph_nodes_0" FOREIGN KEY ("insurer_id") REFERENCES "claimtrace_proposal"."insurers" ("insurer_id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."graph_nodes" ADD CONSTRAINT "fk_graph_nodes_1" FOREIGN KEY ("insurer_id", "investigation_id") REFERENCES "claimtrace_proposal"."investigations" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."graph_nodes" ADD CONSTRAINT "fk_graph_nodes_2" FOREIGN KEY ("insurer_id", "person_id") REFERENCES "claimtrace_proposal"."person_refs" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."graph_nodes" ADD CONSTRAINT "fk_graph_nodes_3" FOREIGN KEY ("insurer_id", "claim_id") REFERENCES "claimtrace_proposal"."claims" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."graph_nodes" ADD CONSTRAINT "fk_graph_nodes_4" FOREIGN KEY ("insurer_id", "evidence_id") REFERENCES "claimtrace_proposal"."evidence_items" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX "ix_graph_nodes_0" ON "claimtrace_proposal"."graph_nodes" ("insurer_id", "created_at");
CREATE INDEX "ix_graph_nodes_1" ON "claimtrace_proposal"."graph_nodes" ("insurer_id", "investigation_id");
CREATE INDEX "ix_graph_nodes_2" ON "claimtrace_proposal"."graph_nodes" ("insurer_id", "person_id");
CREATE INDEX "ix_graph_nodes_3" ON "claimtrace_proposal"."graph_nodes" ("insurer_id", "claim_id");
CREATE INDEX "ix_graph_nodes_4" ON "claimtrace_proposal"."graph_nodes" ("insurer_id", "evidence_id");
ALTER TABLE "claimtrace_proposal"."graph_nodes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "claimtrace_proposal"."graph_nodes" FORCE ROW LEVEL SECURITY;
CREATE POLICY insurer_scope ON "claimtrace_proposal"."graph_nodes" USING (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid) WITH CHECK (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid);
ALTER TABLE "claimtrace_proposal"."graph_edges" ADD CONSTRAINT "fk_graph_edges_0" FOREIGN KEY ("insurer_id") REFERENCES "claimtrace_proposal"."insurers" ("insurer_id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."graph_edges" ADD CONSTRAINT "fk_graph_edges_1" FOREIGN KEY ("insurer_id", "investigation_id") REFERENCES "claimtrace_proposal"."investigations" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."graph_edges" ADD CONSTRAINT "fk_graph_edges_2" FOREIGN KEY ("insurer_id", "from_node_id") REFERENCES "claimtrace_proposal"."graph_nodes" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."graph_edges" ADD CONSTRAINT "fk_graph_edges_3" FOREIGN KEY ("insurer_id", "to_node_id") REFERENCES "claimtrace_proposal"."graph_nodes" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."graph_edges" ADD CONSTRAINT "fk_graph_edges_4" FOREIGN KEY ("insurer_id", "source_record_id") REFERENCES "claimtrace_proposal"."source_records" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX "ix_graph_edges_0" ON "claimtrace_proposal"."graph_edges" ("insurer_id", "created_at");
CREATE INDEX "ix_graph_edges_1" ON "claimtrace_proposal"."graph_edges" ("insurer_id", "investigation_id");
CREATE INDEX "ix_graph_edges_2" ON "claimtrace_proposal"."graph_edges" ("insurer_id", "from_node_id");
CREATE INDEX "ix_graph_edges_3" ON "claimtrace_proposal"."graph_edges" ("insurer_id", "to_node_id");
CREATE INDEX "ix_graph_edges_4" ON "claimtrace_proposal"."graph_edges" ("insurer_id", "source_record_id");
ALTER TABLE "claimtrace_proposal"."graph_edges" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "claimtrace_proposal"."graph_edges" FORCE ROW LEVEL SECURITY;
CREATE POLICY insurer_scope ON "claimtrace_proposal"."graph_edges" USING (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid) WITH CHECK (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid);
ALTER TABLE "claimtrace_proposal"."review_decisions" ADD CONSTRAINT "fk_review_decisions_0" FOREIGN KEY ("insurer_id") REFERENCES "claimtrace_proposal"."insurers" ("insurer_id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."review_decisions" ADD CONSTRAINT "fk_review_decisions_1" FOREIGN KEY ("insurer_id", "claim_id") REFERENCES "claimtrace_proposal"."claims" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."review_decisions" ADD CONSTRAINT "fk_review_decisions_2" FOREIGN KEY ("insurer_id", "reviewer_user_id") REFERENCES "claimtrace_proposal"."users" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."review_decisions" ADD CONSTRAINT "fk_review_decisions_3" FOREIGN KEY ("insurer_id", "evidence_id") REFERENCES "claimtrace_proposal"."evidence_items" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."review_decisions" ADD CONSTRAINT "fk_review_decisions_4" FOREIGN KEY ("insurer_id", "supersedes_id") REFERENCES "claimtrace_proposal"."review_decisions" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX "ix_review_decisions_0" ON "claimtrace_proposal"."review_decisions" ("insurer_id", "created_at");
CREATE INDEX "ix_review_decisions_1" ON "claimtrace_proposal"."review_decisions" ("insurer_id", "claim_id");
CREATE INDEX "ix_review_decisions_2" ON "claimtrace_proposal"."review_decisions" ("insurer_id", "reviewer_user_id");
CREATE INDEX "ix_review_decisions_3" ON "claimtrace_proposal"."review_decisions" ("insurer_id", "evidence_id");
CREATE INDEX "ix_review_decisions_4" ON "claimtrace_proposal"."review_decisions" ("insurer_id", "supersedes_id");
ALTER TABLE "claimtrace_proposal"."review_decisions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "claimtrace_proposal"."review_decisions" FORCE ROW LEVEL SECURITY;
CREATE POLICY insurer_scope ON "claimtrace_proposal"."review_decisions" USING (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid) WITH CHECK (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid);
ALTER TABLE "claimtrace_proposal"."approvals" ADD CONSTRAINT "fk_approvals_0" FOREIGN KEY ("insurer_id") REFERENCES "claimtrace_proposal"."insurers" ("insurer_id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."approvals" ADD CONSTRAINT "fk_approvals_1" FOREIGN KEY ("insurer_id", "claim_id") REFERENCES "claimtrace_proposal"."claims" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."approvals" ADD CONSTRAINT "fk_approvals_2" FOREIGN KEY ("insurer_id", "maker_user_id") REFERENCES "claimtrace_proposal"."users" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."approvals" ADD CONSTRAINT "fk_approvals_3" FOREIGN KEY ("insurer_id", "checker_user_id") REFERENCES "claimtrace_proposal"."users" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX "ix_approvals_0" ON "claimtrace_proposal"."approvals" ("insurer_id", "created_at");
CREATE INDEX "ix_approvals_1" ON "claimtrace_proposal"."approvals" ("insurer_id", "claim_id");
CREATE INDEX "ix_approvals_2" ON "claimtrace_proposal"."approvals" ("insurer_id", "maker_user_id");
CREATE INDEX "ix_approvals_3" ON "claimtrace_proposal"."approvals" ("insurer_id", "checker_user_id");
ALTER TABLE "claimtrace_proposal"."approvals" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "claimtrace_proposal"."approvals" FORCE ROW LEVEL SECURITY;
CREATE POLICY insurer_scope ON "claimtrace_proposal"."approvals" USING (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid) WITH CHECK (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid);
ALTER TABLE "claimtrace_proposal"."adverse_actions" ADD CONSTRAINT "fk_adverse_actions_0" FOREIGN KEY ("insurer_id") REFERENCES "claimtrace_proposal"."insurers" ("insurer_id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."adverse_actions" ADD CONSTRAINT "fk_adverse_actions_1" FOREIGN KEY ("insurer_id", "claim_id") REFERENCES "claimtrace_proposal"."claims" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."adverse_actions" ADD CONSTRAINT "fk_adverse_actions_2" FOREIGN KEY ("insurer_id", "review_decision_id") REFERENCES "claimtrace_proposal"."review_decisions" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."adverse_actions" ADD CONSTRAINT "fk_adverse_actions_3" FOREIGN KEY ("insurer_id", "approval_id") REFERENCES "claimtrace_proposal"."approvals" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX "ix_adverse_actions_0" ON "claimtrace_proposal"."adverse_actions" ("insurer_id", "created_at");
CREATE INDEX "ix_adverse_actions_1" ON "claimtrace_proposal"."adverse_actions" ("insurer_id", "claim_id");
CREATE INDEX "ix_adverse_actions_2" ON "claimtrace_proposal"."adverse_actions" ("insurer_id", "review_decision_id");
CREATE INDEX "ix_adverse_actions_3" ON "claimtrace_proposal"."adverse_actions" ("insurer_id", "approval_id");
ALTER TABLE "claimtrace_proposal"."adverse_actions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "claimtrace_proposal"."adverse_actions" FORCE ROW LEVEL SECURITY;
CREATE POLICY insurer_scope ON "claimtrace_proposal"."adverse_actions" USING (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid) WITH CHECK (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid);
ALTER TABLE "claimtrace_proposal"."appeals" ADD CONSTRAINT "fk_appeals_0" FOREIGN KEY ("insurer_id") REFERENCES "claimtrace_proposal"."insurers" ("insurer_id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."appeals" ADD CONSTRAINT "fk_appeals_1" FOREIGN KEY ("insurer_id", "claim_id") REFERENCES "claimtrace_proposal"."claims" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."appeals" ADD CONSTRAINT "fk_appeals_2" FOREIGN KEY ("insurer_id", "adverse_action_id") REFERENCES "claimtrace_proposal"."adverse_actions" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."appeals" ADD CONSTRAINT "fk_appeals_3" FOREIGN KEY ("insurer_id", "claimant_id") REFERENCES "claimtrace_proposal"."claimants" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."appeals" ADD CONSTRAINT "fk_appeals_4" FOREIGN KEY ("insurer_id", "reviewer_user_id") REFERENCES "claimtrace_proposal"."users" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX "ix_appeals_0" ON "claimtrace_proposal"."appeals" ("insurer_id", "created_at");
CREATE INDEX "ix_appeals_1" ON "claimtrace_proposal"."appeals" ("insurer_id", "claim_id");
CREATE INDEX "ix_appeals_2" ON "claimtrace_proposal"."appeals" ("insurer_id", "adverse_action_id");
CREATE INDEX "ix_appeals_3" ON "claimtrace_proposal"."appeals" ("insurer_id", "claimant_id");
CREATE INDEX "ix_appeals_4" ON "claimtrace_proposal"."appeals" ("insurer_id", "reviewer_user_id");
ALTER TABLE "claimtrace_proposal"."appeals" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "claimtrace_proposal"."appeals" FORCE ROW LEVEL SECURITY;
CREATE POLICY insurer_scope ON "claimtrace_proposal"."appeals" USING (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid) WITH CHECK (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid);
ALTER TABLE "claimtrace_proposal"."recovery_cases" ADD CONSTRAINT "fk_recovery_cases_0" FOREIGN KEY ("insurer_id") REFERENCES "claimtrace_proposal"."insurers" ("insurer_id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."recovery_cases" ADD CONSTRAINT "fk_recovery_cases_1" FOREIGN KEY ("insurer_id", "claim_id") REFERENCES "claimtrace_proposal"."claims" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."recovery_cases" ADD CONSTRAINT "fk_recovery_cases_2" FOREIGN KEY ("insurer_id", "investigation_id") REFERENCES "claimtrace_proposal"."investigations" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX "ix_recovery_cases_0" ON "claimtrace_proposal"."recovery_cases" ("insurer_id", "created_at");
CREATE INDEX "ix_recovery_cases_1" ON "claimtrace_proposal"."recovery_cases" ("insurer_id", "claim_id");
CREATE INDEX "ix_recovery_cases_2" ON "claimtrace_proposal"."recovery_cases" ("insurer_id", "investigation_id");
ALTER TABLE "claimtrace_proposal"."recovery_cases" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "claimtrace_proposal"."recovery_cases" FORCE ROW LEVEL SECURITY;
CREATE POLICY insurer_scope ON "claimtrace_proposal"."recovery_cases" USING (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid) WITH CHECK (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid);
ALTER TABLE "claimtrace_proposal"."recovery_demands" ADD CONSTRAINT "fk_recovery_demands_0" FOREIGN KEY ("insurer_id") REFERENCES "claimtrace_proposal"."insurers" ("insurer_id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."recovery_demands" ADD CONSTRAINT "fk_recovery_demands_1" FOREIGN KEY ("insurer_id", "recovery_case_id") REFERENCES "claimtrace_proposal"."recovery_cases" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."recovery_demands" ADD CONSTRAINT "fk_recovery_demands_2" FOREIGN KEY ("insurer_id", "approval_id") REFERENCES "claimtrace_proposal"."approvals" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX "ix_recovery_demands_0" ON "claimtrace_proposal"."recovery_demands" ("insurer_id", "created_at");
CREATE INDEX "ix_recovery_demands_1" ON "claimtrace_proposal"."recovery_demands" ("insurer_id", "recovery_case_id");
CREATE INDEX "ix_recovery_demands_2" ON "claimtrace_proposal"."recovery_demands" ("insurer_id", "approval_id");
ALTER TABLE "claimtrace_proposal"."recovery_demands" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "claimtrace_proposal"."recovery_demands" FORCE ROW LEVEL SECURITY;
CREATE POLICY insurer_scope ON "claimtrace_proposal"."recovery_demands" USING (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid) WITH CHECK (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid);
ALTER TABLE "claimtrace_proposal"."recovery_receipts" ADD CONSTRAINT "fk_recovery_receipts_0" FOREIGN KEY ("insurer_id") REFERENCES "claimtrace_proposal"."insurers" ("insurer_id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."recovery_receipts" ADD CONSTRAINT "fk_recovery_receipts_1" FOREIGN KEY ("insurer_id", "recovery_case_id") REFERENCES "claimtrace_proposal"."recovery_cases" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."recovery_receipts" ADD CONSTRAINT "fk_recovery_receipts_2" FOREIGN KEY ("insurer_id", "transaction_id") REFERENCES "claimtrace_proposal"."transaction_identities" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."recovery_receipts" ADD CONSTRAINT "fk_recovery_receipts_3" FOREIGN KEY ("insurer_id", "source_record_id") REFERENCES "claimtrace_proposal"."source_records" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX "ix_recovery_receipts_0" ON "claimtrace_proposal"."recovery_receipts" ("insurer_id", "created_at");
CREATE INDEX "ix_recovery_receipts_1" ON "claimtrace_proposal"."recovery_receipts" ("insurer_id", "recovery_case_id");
CREATE INDEX "ix_recovery_receipts_2" ON "claimtrace_proposal"."recovery_receipts" ("insurer_id", "transaction_id");
CREATE INDEX "ix_recovery_receipts_3" ON "claimtrace_proposal"."recovery_receipts" ("insurer_id", "source_record_id");
ALTER TABLE "claimtrace_proposal"."recovery_receipts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "claimtrace_proposal"."recovery_receipts" FORCE ROW LEVEL SECURITY;
CREATE POLICY insurer_scope ON "claimtrace_proposal"."recovery_receipts" USING (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid) WITH CHECK (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid);
ALTER TABLE "claimtrace_proposal"."receipt_allocations" ADD CONSTRAINT "fk_receipt_allocations_0" FOREIGN KEY ("insurer_id") REFERENCES "claimtrace_proposal"."insurers" ("insurer_id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."receipt_allocations" ADD CONSTRAINT "fk_receipt_allocations_1" FOREIGN KEY ("insurer_id", "receipt_id") REFERENCES "claimtrace_proposal"."recovery_receipts" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."receipt_allocations" ADD CONSTRAINT "fk_receipt_allocations_2" FOREIGN KEY ("insurer_id", "loss_allocation_id") REFERENCES "claimtrace_proposal"."loss_allocations" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX "ix_receipt_allocations_0" ON "claimtrace_proposal"."receipt_allocations" ("insurer_id", "created_at");
CREATE INDEX "ix_receipt_allocations_1" ON "claimtrace_proposal"."receipt_allocations" ("insurer_id", "receipt_id");
CREATE INDEX "ix_receipt_allocations_2" ON "claimtrace_proposal"."receipt_allocations" ("insurer_id", "loss_allocation_id");
ALTER TABLE "claimtrace_proposal"."receipt_allocations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "claimtrace_proposal"."receipt_allocations" FORCE ROW LEVEL SECURITY;
CREATE POLICY insurer_scope ON "claimtrace_proposal"."receipt_allocations" USING (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid) WITH CHECK (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid);
ALTER TABLE "claimtrace_proposal"."bank_transactions" ADD CONSTRAINT "fk_bank_transactions_0" FOREIGN KEY ("insurer_id") REFERENCES "claimtrace_proposal"."insurers" ("insurer_id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."bank_transactions" ADD CONSTRAINT "fk_bank_transactions_1" FOREIGN KEY ("insurer_id", "transaction_id") REFERENCES "claimtrace_proposal"."transaction_identities" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."bank_transactions" ADD CONSTRAINT "fk_bank_transactions_2" FOREIGN KEY ("insurer_id", "source_record_id") REFERENCES "claimtrace_proposal"."source_records" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX "ix_bank_transactions_0" ON "claimtrace_proposal"."bank_transactions" ("insurer_id", "created_at");
CREATE INDEX "ix_bank_transactions_1" ON "claimtrace_proposal"."bank_transactions" ("insurer_id", "transaction_id");
CREATE INDEX "ix_bank_transactions_2" ON "claimtrace_proposal"."bank_transactions" ("insurer_id", "source_record_id");
ALTER TABLE "claimtrace_proposal"."bank_transactions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "claimtrace_proposal"."bank_transactions" FORCE ROW LEVEL SECURITY;
CREATE POLICY insurer_scope ON "claimtrace_proposal"."bank_transactions" USING (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid) WITH CHECK (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid);
ALTER TABLE "claimtrace_proposal"."reconciliations" ADD CONSTRAINT "fk_reconciliations_0" FOREIGN KEY ("insurer_id") REFERENCES "claimtrace_proposal"."insurers" ("insurer_id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."reconciliations" ADD CONSTRAINT "fk_reconciliations_1" FOREIGN KEY ("insurer_id", "receipt_id") REFERENCES "claimtrace_proposal"."recovery_receipts" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."reconciliations" ADD CONSTRAINT "fk_reconciliations_2" FOREIGN KEY ("insurer_id", "bank_transaction_id") REFERENCES "claimtrace_proposal"."bank_transactions" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."reconciliations" ADD CONSTRAINT "fk_reconciliations_3" FOREIGN KEY ("insurer_id", "approval_id") REFERENCES "claimtrace_proposal"."approvals" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX "ix_reconciliations_0" ON "claimtrace_proposal"."reconciliations" ("insurer_id", "created_at");
CREATE INDEX "ix_reconciliations_1" ON "claimtrace_proposal"."reconciliations" ("insurer_id", "receipt_id");
CREATE INDEX "ix_reconciliations_2" ON "claimtrace_proposal"."reconciliations" ("insurer_id", "bank_transaction_id");
CREATE INDEX "ix_reconciliations_3" ON "claimtrace_proposal"."reconciliations" ("insurer_id", "approval_id");
ALTER TABLE "claimtrace_proposal"."reconciliations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "claimtrace_proposal"."reconciliations" FORCE ROW LEVEL SECURITY;
CREATE POLICY insurer_scope ON "claimtrace_proposal"."reconciliations" USING (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid) WITH CHECK (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid);
ALTER TABLE "claimtrace_proposal"."cost_events" ADD CONSTRAINT "fk_cost_events_0" FOREIGN KEY ("insurer_id") REFERENCES "claimtrace_proposal"."insurers" ("insurer_id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."cost_events" ADD CONSTRAINT "fk_cost_events_1" FOREIGN KEY ("insurer_id", "claim_id") REFERENCES "claimtrace_proposal"."claims" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."cost_events" ADD CONSTRAINT "fk_cost_events_2" FOREIGN KEY ("insurer_id", "source_record_id") REFERENCES "claimtrace_proposal"."source_records" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX "ix_cost_events_0" ON "claimtrace_proposal"."cost_events" ("insurer_id", "created_at");
CREATE INDEX "ix_cost_events_1" ON "claimtrace_proposal"."cost_events" ("insurer_id", "claim_id");
CREATE INDEX "ix_cost_events_2" ON "claimtrace_proposal"."cost_events" ("insurer_id", "source_record_id");
ALTER TABLE "claimtrace_proposal"."cost_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "claimtrace_proposal"."cost_events" FORCE ROW LEVEL SECURITY;
CREATE POLICY insurer_scope ON "claimtrace_proposal"."cost_events" USING (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid) WITH CHECK (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid);
ALTER TABLE "claimtrace_proposal"."financial_recognitions" ADD CONSTRAINT "fk_financial_recognitions_0" FOREIGN KEY ("insurer_id") REFERENCES "claimtrace_proposal"."insurers" ("insurer_id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."financial_recognitions" ADD CONSTRAINT "fk_financial_recognitions_1" FOREIGN KEY ("insurer_id", "claim_id") REFERENCES "claimtrace_proposal"."claims" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."financial_recognitions" ADD CONSTRAINT "fk_financial_recognitions_2" FOREIGN KEY ("insurer_id", "loss_allocation_id") REFERENCES "claimtrace_proposal"."loss_allocations" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."financial_recognitions" ADD CONSTRAINT "fk_financial_recognitions_3" FOREIGN KEY ("insurer_id", "reconciliation_id") REFERENCES "claimtrace_proposal"."reconciliations" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."financial_recognitions" ADD CONSTRAINT "fk_financial_recognitions_4" FOREIGN KEY ("insurer_id", "approval_id") REFERENCES "claimtrace_proposal"."approvals" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."financial_recognitions" ADD CONSTRAINT "fk_financial_recognitions_5" FOREIGN KEY ("insurer_id", "reverses_id") REFERENCES "claimtrace_proposal"."financial_recognitions" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX "ix_financial_recognitions_0" ON "claimtrace_proposal"."financial_recognitions" ("insurer_id", "created_at");
CREATE INDEX "ix_financial_recognitions_1" ON "claimtrace_proposal"."financial_recognitions" ("insurer_id", "claim_id");
CREATE INDEX "ix_financial_recognitions_2" ON "claimtrace_proposal"."financial_recognitions" ("insurer_id", "loss_allocation_id");
CREATE INDEX "ix_financial_recognitions_3" ON "claimtrace_proposal"."financial_recognitions" ("insurer_id", "reconciliation_id");
CREATE INDEX "ix_financial_recognitions_4" ON "claimtrace_proposal"."financial_recognitions" ("insurer_id", "approval_id");
CREATE INDEX "ix_financial_recognitions_5" ON "claimtrace_proposal"."financial_recognitions" ("insurer_id", "reverses_id");
ALTER TABLE "claimtrace_proposal"."financial_recognitions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "claimtrace_proposal"."financial_recognitions" FORCE ROW LEVEL SECURITY;
CREATE POLICY insurer_scope ON "claimtrace_proposal"."financial_recognitions" USING (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid) WITH CHECK (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid);
ALTER TABLE "claimtrace_proposal"."consent_records" ADD CONSTRAINT "fk_consent_records_0" FOREIGN KEY ("insurer_id") REFERENCES "claimtrace_proposal"."insurers" ("insurer_id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."consent_records" ADD CONSTRAINT "fk_consent_records_1" FOREIGN KEY ("insurer_id", "purpose_id") REFERENCES "claimtrace_proposal"."processing_purposes" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."consent_records" ADD CONSTRAINT "fk_consent_records_2" FOREIGN KEY ("insurer_id", "person_id") REFERENCES "claimtrace_proposal"."person_refs" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."consent_records" ADD CONSTRAINT "fk_consent_records_3" FOREIGN KEY ("insurer_id", "supersedes_id") REFERENCES "claimtrace_proposal"."consent_records" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX "ix_consent_records_0" ON "claimtrace_proposal"."consent_records" ("insurer_id", "created_at");
CREATE INDEX "ix_consent_records_1" ON "claimtrace_proposal"."consent_records" ("insurer_id", "purpose_id");
CREATE INDEX "ix_consent_records_2" ON "claimtrace_proposal"."consent_records" ("insurer_id", "person_id");
CREATE INDEX "ix_consent_records_3" ON "claimtrace_proposal"."consent_records" ("insurer_id", "supersedes_id");
ALTER TABLE "claimtrace_proposal"."consent_records" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "claimtrace_proposal"."consent_records" FORCE ROW LEVEL SECURITY;
CREATE POLICY insurer_scope ON "claimtrace_proposal"."consent_records" USING (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid) WITH CHECK (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid);
ALTER TABLE "claimtrace_proposal"."dsr_requests" ADD CONSTRAINT "fk_dsr_requests_0" FOREIGN KEY ("insurer_id") REFERENCES "claimtrace_proposal"."insurers" ("insurer_id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."dsr_requests" ADD CONSTRAINT "fk_dsr_requests_1" FOREIGN KEY ("insurer_id", "person_id") REFERENCES "claimtrace_proposal"."person_refs" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."dsr_requests" ADD CONSTRAINT "fk_dsr_requests_2" FOREIGN KEY ("insurer_id", "requester_user_id") REFERENCES "claimtrace_proposal"."users" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX "ix_dsr_requests_0" ON "claimtrace_proposal"."dsr_requests" ("insurer_id", "created_at");
CREATE INDEX "ix_dsr_requests_1" ON "claimtrace_proposal"."dsr_requests" ("insurer_id", "person_id");
CREATE INDEX "ix_dsr_requests_2" ON "claimtrace_proposal"."dsr_requests" ("insurer_id", "requester_user_id");
ALTER TABLE "claimtrace_proposal"."dsr_requests" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "claimtrace_proposal"."dsr_requests" FORCE ROW LEVEL SECURITY;
CREATE POLICY insurer_scope ON "claimtrace_proposal"."dsr_requests" USING (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid) WITH CHECK (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid);
ALTER TABLE "claimtrace_proposal"."record_restrictions" ADD CONSTRAINT "fk_record_restrictions_0" FOREIGN KEY ("insurer_id") REFERENCES "claimtrace_proposal"."insurers" ("insurer_id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX "ix_record_restrictions_0" ON "claimtrace_proposal"."record_restrictions" ("insurer_id", "created_at");
ALTER TABLE "claimtrace_proposal"."record_restrictions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "claimtrace_proposal"."record_restrictions" FORCE ROW LEVEL SECURITY;
CREATE POLICY insurer_scope ON "claimtrace_proposal"."record_restrictions" USING (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid) WITH CHECK (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid);
ALTER TABLE "claimtrace_proposal"."legal_holds" ADD CONSTRAINT "fk_legal_holds_0" FOREIGN KEY ("insurer_id") REFERENCES "claimtrace_proposal"."insurers" ("insurer_id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."legal_holds" ADD CONSTRAINT "fk_legal_holds_1" FOREIGN KEY ("insurer_id", "claim_id") REFERENCES "claimtrace_proposal"."claims" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX "ix_legal_holds_0" ON "claimtrace_proposal"."legal_holds" ("insurer_id", "created_at");
CREATE INDEX "ix_legal_holds_1" ON "claimtrace_proposal"."legal_holds" ("insurer_id", "claim_id");
ALTER TABLE "claimtrace_proposal"."legal_holds" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "claimtrace_proposal"."legal_holds" FORCE ROW LEVEL SECURITY;
CREATE POLICY insurer_scope ON "claimtrace_proposal"."legal_holds" USING (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid) WITH CHECK (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid);
ALTER TABLE "claimtrace_proposal"."jobs" ADD CONSTRAINT "fk_jobs_0" FOREIGN KEY ("insurer_id") REFERENCES "claimtrace_proposal"."insurers" ("insurer_id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."jobs" ADD CONSTRAINT "fk_jobs_1" FOREIGN KEY ("insurer_id", "integration_id") REFERENCES "claimtrace_proposal"."integrations" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."jobs" ADD CONSTRAINT "fk_jobs_2" FOREIGN KEY ("insurer_id", "version_id") REFERENCES "claimtrace_proposal"."versions" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX "ix_jobs_0" ON "claimtrace_proposal"."jobs" ("insurer_id", "created_at");
CREATE INDEX "ix_jobs_1" ON "claimtrace_proposal"."jobs" ("insurer_id", "integration_id");
CREATE INDEX "ix_jobs_2" ON "claimtrace_proposal"."jobs" ("insurer_id", "version_id");
ALTER TABLE "claimtrace_proposal"."jobs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "claimtrace_proposal"."jobs" FORCE ROW LEVEL SECURITY;
CREATE POLICY insurer_scope ON "claimtrace_proposal"."jobs" USING (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid) WITH CHECK (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid);
ALTER TABLE "claimtrace_proposal"."command_receipts" ADD CONSTRAINT "fk_command_receipts_0" FOREIGN KEY ("insurer_id") REFERENCES "claimtrace_proposal"."insurers" ("insurer_id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."command_receipts" ADD CONSTRAINT "fk_command_receipts_1" FOREIGN KEY ("insurer_id", "actor_user_id") REFERENCES "claimtrace_proposal"."users" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX "ix_command_receipts_0" ON "claimtrace_proposal"."command_receipts" ("insurer_id", "created_at");
CREATE INDEX "ix_command_receipts_1" ON "claimtrace_proposal"."command_receipts" ("insurer_id", "actor_user_id");
ALTER TABLE "claimtrace_proposal"."command_receipts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "claimtrace_proposal"."command_receipts" FORCE ROW LEVEL SECURITY;
CREATE POLICY insurer_scope ON "claimtrace_proposal"."command_receipts" USING (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid) WITH CHECK (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid);
ALTER TABLE "claimtrace_proposal"."outbox_events" ADD CONSTRAINT "fk_outbox_events_0" FOREIGN KEY ("insurer_id") REFERENCES "claimtrace_proposal"."insurers" ("insurer_id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX "ix_outbox_events_0" ON "claimtrace_proposal"."outbox_events" ("insurer_id", "created_at");
ALTER TABLE "claimtrace_proposal"."outbox_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "claimtrace_proposal"."outbox_events" FORCE ROW LEVEL SECURITY;
CREATE POLICY insurer_scope ON "claimtrace_proposal"."outbox_events" USING (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid) WITH CHECK (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid);
ALTER TABLE "claimtrace_proposal"."audit_events" ADD CONSTRAINT "fk_audit_events_0" FOREIGN KEY ("insurer_id") REFERENCES "claimtrace_proposal"."insurers" ("insurer_id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."audit_events" ADD CONSTRAINT "fk_audit_events_1" FOREIGN KEY ("insurer_id", "actor_user_id") REFERENCES "claimtrace_proposal"."users" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX "ix_audit_events_0" ON "claimtrace_proposal"."audit_events" ("insurer_id", "created_at");
CREATE INDEX "ix_audit_events_1" ON "claimtrace_proposal"."audit_events" ("insurer_id", "actor_user_id");
ALTER TABLE "claimtrace_proposal"."audit_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "claimtrace_proposal"."audit_events" FORCE ROW LEVEL SECURITY;
CREATE POLICY insurer_scope ON "claimtrace_proposal"."audit_events" USING (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid) WITH CHECK (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid);
ALTER TABLE "claimtrace_proposal"."report_snapshots" ADD CONSTRAINT "fk_report_snapshots_0" FOREIGN KEY ("insurer_id") REFERENCES "claimtrace_proposal"."insurers" ("insurer_id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."report_snapshots" ADD CONSTRAINT "fk_report_snapshots_1" FOREIGN KEY ("insurer_id", "claim_id") REFERENCES "claimtrace_proposal"."claims" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."report_snapshots" ADD CONSTRAINT "fk_report_snapshots_2" FOREIGN KEY ("insurer_id", "build_version_id") REFERENCES "claimtrace_proposal"."versions" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."report_snapshots" ADD CONSTRAINT "fk_report_snapshots_3" FOREIGN KEY ("insurer_id", "supersedes_id") REFERENCES "claimtrace_proposal"."report_snapshots" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX "ix_report_snapshots_0" ON "claimtrace_proposal"."report_snapshots" ("insurer_id", "created_at");
CREATE INDEX "ix_report_snapshots_1" ON "claimtrace_proposal"."report_snapshots" ("insurer_id", "claim_id");
CREATE INDEX "ix_report_snapshots_2" ON "claimtrace_proposal"."report_snapshots" ("insurer_id", "build_version_id");
CREATE INDEX "ix_report_snapshots_3" ON "claimtrace_proposal"."report_snapshots" ("insurer_id", "supersedes_id");
ALTER TABLE "claimtrace_proposal"."report_snapshots" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "claimtrace_proposal"."report_snapshots" FORCE ROW LEVEL SECURITY;
CREATE POLICY insurer_scope ON "claimtrace_proposal"."report_snapshots" USING (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid) WITH CHECK (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid);
ALTER TABLE "claimtrace_proposal"."feature_contributions" ADD CONSTRAINT "fk_feature_contributions_0" FOREIGN KEY ("insurer_id") REFERENCES "claimtrace_proposal"."insurers" ("insurer_id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."feature_contributions" ADD CONSTRAINT "fk_feature_contributions_1" FOREIGN KEY ("insurer_id", "snapshot_id") REFERENCES "claimtrace_proposal"."report_snapshots" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."feature_contributions" ADD CONSTRAINT "fk_feature_contributions_2" FOREIGN KEY ("insurer_id", "version_id") REFERENCES "claimtrace_proposal"."versions" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."feature_contributions" ADD CONSTRAINT "fk_feature_contributions_3" FOREIGN KEY ("insurer_id", "evidence_id") REFERENCES "claimtrace_proposal"."evidence_items" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX "ix_feature_contributions_0" ON "claimtrace_proposal"."feature_contributions" ("insurer_id", "created_at");
CREATE INDEX "ix_feature_contributions_1" ON "claimtrace_proposal"."feature_contributions" ("insurer_id", "snapshot_id");
CREATE INDEX "ix_feature_contributions_2" ON "claimtrace_proposal"."feature_contributions" ("insurer_id", "version_id");
CREATE INDEX "ix_feature_contributions_3" ON "claimtrace_proposal"."feature_contributions" ("insurer_id", "evidence_id");
ALTER TABLE "claimtrace_proposal"."feature_contributions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "claimtrace_proposal"."feature_contributions" FORCE ROW LEVEL SECURITY;
CREATE POLICY insurer_scope ON "claimtrace_proposal"."feature_contributions" USING (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid) WITH CHECK (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid);
ALTER TABLE "claimtrace_proposal"."report_artifacts" ADD CONSTRAINT "fk_report_artifacts_0" FOREIGN KEY ("insurer_id") REFERENCES "claimtrace_proposal"."insurers" ("insurer_id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."report_artifacts" ADD CONSTRAINT "fk_report_artifacts_1" FOREIGN KEY ("insurer_id", "snapshot_id") REFERENCES "claimtrace_proposal"."report_snapshots" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."report_artifacts" ADD CONSTRAINT "fk_report_artifacts_2" FOREIGN KEY ("insurer_id", "renderer_version_id") REFERENCES "claimtrace_proposal"."versions" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX "ix_report_artifacts_0" ON "claimtrace_proposal"."report_artifacts" ("insurer_id", "created_at");
CREATE INDEX "ix_report_artifacts_1" ON "claimtrace_proposal"."report_artifacts" ("insurer_id", "snapshot_id");
CREATE INDEX "ix_report_artifacts_2" ON "claimtrace_proposal"."report_artifacts" ("insurer_id", "renderer_version_id");
ALTER TABLE "claimtrace_proposal"."report_artifacts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "claimtrace_proposal"."report_artifacts" FORCE ROW LEVEL SECURITY;
CREATE POLICY insurer_scope ON "claimtrace_proposal"."report_artifacts" USING (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid) WITH CHECK (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid);
ALTER TABLE "claimtrace_proposal"."report_annexures" ADD CONSTRAINT "fk_report_annexures_0" FOREIGN KEY ("insurer_id") REFERENCES "claimtrace_proposal"."insurers" ("insurer_id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."report_annexures" ADD CONSTRAINT "fk_report_annexures_1" FOREIGN KEY ("insurer_id", "artifact_id") REFERENCES "claimtrace_proposal"."report_artifacts" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."report_annexures" ADD CONSTRAINT "fk_report_annexures_2" FOREIGN KEY ("insurer_id", "evidence_id") REFERENCES "claimtrace_proposal"."evidence_items" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX "ix_report_annexures_0" ON "claimtrace_proposal"."report_annexures" ("insurer_id", "created_at");
CREATE INDEX "ix_report_annexures_1" ON "claimtrace_proposal"."report_annexures" ("insurer_id", "artifact_id");
CREATE INDEX "ix_report_annexures_2" ON "claimtrace_proposal"."report_annexures" ("insurer_id", "evidence_id");
ALTER TABLE "claimtrace_proposal"."report_annexures" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "claimtrace_proposal"."report_annexures" FORCE ROW LEVEL SECURITY;
CREATE POLICY insurer_scope ON "claimtrace_proposal"."report_annexures" USING (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid) WITH CHECK (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid);
ALTER TABLE "claimtrace_proposal"."report_signatures" ADD CONSTRAINT "fk_report_signatures_0" FOREIGN KEY ("insurer_id") REFERENCES "claimtrace_proposal"."insurers" ("insurer_id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."report_signatures" ADD CONSTRAINT "fk_report_signatures_1" FOREIGN KEY ("insurer_id", "artifact_id") REFERENCES "claimtrace_proposal"."report_artifacts" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."report_signatures" ADD CONSTRAINT "fk_report_signatures_2" FOREIGN KEY ("insurer_id", "signer_user_id") REFERENCES "claimtrace_proposal"."users" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX "ix_report_signatures_0" ON "claimtrace_proposal"."report_signatures" ("insurer_id", "created_at");
CREATE INDEX "ix_report_signatures_1" ON "claimtrace_proposal"."report_signatures" ("insurer_id", "artifact_id");
CREATE INDEX "ix_report_signatures_2" ON "claimtrace_proposal"."report_signatures" ("insurer_id", "signer_user_id");
ALTER TABLE "claimtrace_proposal"."report_signatures" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "claimtrace_proposal"."report_signatures" FORCE ROW LEVEL SECURITY;
CREATE POLICY insurer_scope ON "claimtrace_proposal"."report_signatures" USING (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid) WITH CHECK (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid);
ALTER TABLE "claimtrace_proposal"."report_status_events" ADD CONSTRAINT "fk_report_status_events_0" FOREIGN KEY ("insurer_id") REFERENCES "claimtrace_proposal"."insurers" ("insurer_id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."report_status_events" ADD CONSTRAINT "fk_report_status_events_1" FOREIGN KEY ("insurer_id", "artifact_id") REFERENCES "claimtrace_proposal"."report_artifacts" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."report_status_events" ADD CONSTRAINT "fk_report_status_events_2" FOREIGN KEY ("insurer_id", "approval_id") REFERENCES "claimtrace_proposal"."approvals" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX "ix_report_status_events_0" ON "claimtrace_proposal"."report_status_events" ("insurer_id", "created_at");
CREATE INDEX "ix_report_status_events_1" ON "claimtrace_proposal"."report_status_events" ("insurer_id", "artifact_id");
CREATE INDEX "ix_report_status_events_2" ON "claimtrace_proposal"."report_status_events" ("insurer_id", "approval_id");
ALTER TABLE "claimtrace_proposal"."report_status_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "claimtrace_proposal"."report_status_events" FORCE ROW LEVEL SECURITY;
CREATE POLICY insurer_scope ON "claimtrace_proposal"."report_status_events" USING (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid) WITH CHECK (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid);
ALTER TABLE "claimtrace_proposal"."policy_events" ADD CONSTRAINT "fk_policy_events_0" FOREIGN KEY ("insurer_id") REFERENCES "claimtrace_proposal"."insurers" ("insurer_id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."policy_events" ADD CONSTRAINT "fk_policy_events_1" FOREIGN KEY ("insurer_id", "policy_id") REFERENCES "claimtrace_proposal"."policies" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX "ix_policy_events_0" ON "claimtrace_proposal"."policy_events" ("insurer_id", "created_at");
CREATE INDEX "ix_policy_events_1" ON "claimtrace_proposal"."policy_events" ("insurer_id", "policy_id", "new_version");
ALTER TABLE "claimtrace_proposal"."policy_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "claimtrace_proposal"."policy_events" FORCE ROW LEVEL SECURITY;
CREATE POLICY insurer_scope ON "claimtrace_proposal"."policy_events" USING (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid) WITH CHECK (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid);
ALTER TABLE "claimtrace_proposal"."claim_events" ADD CONSTRAINT "fk_claim_events_0" FOREIGN KEY ("insurer_id") REFERENCES "claimtrace_proposal"."insurers" ("insurer_id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "claimtrace_proposal"."claim_events" ADD CONSTRAINT "fk_claim_events_1" FOREIGN KEY ("insurer_id", "claim_id") REFERENCES "claimtrace_proposal"."claims" ("insurer_id", "id") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX "ix_claim_events_0" ON "claimtrace_proposal"."claim_events" ("insurer_id", "created_at");
CREATE INDEX "ix_claim_events_1" ON "claimtrace_proposal"."claim_events" ("insurer_id", "claim_id", "new_version");
ALTER TABLE "claimtrace_proposal"."claim_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "claimtrace_proposal"."claim_events" FORCE ROW LEVEL SECURITY;
CREATE POLICY insurer_scope ON "claimtrace_proposal"."claim_events" USING (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid) WITH CHECK (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid);
CREATE FUNCTION "claimtrace_proposal".deny_event_mutation() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Append-only record: use authorised compensating/superseding event'; END; $$;
CREATE TRIGGER immutable_event BEFORE UPDATE OR DELETE ON "claimtrace_proposal"."versions" FOR EACH ROW EXECUTE FUNCTION "claimtrace_proposal".deny_event_mutation();
CREATE TRIGGER immutable_event BEFORE UPDATE OR DELETE ON "claimtrace_proposal"."source_batches" FOR EACH ROW EXECUTE FUNCTION "claimtrace_proposal".deny_event_mutation();
CREATE TRIGGER immutable_event BEFORE UPDATE OR DELETE ON "claimtrace_proposal"."source_records" FOR EACH ROW EXECUTE FUNCTION "claimtrace_proposal".deny_event_mutation();
CREATE TRIGGER immutable_event BEFORE UPDATE OR DELETE ON "claimtrace_proposal"."evidence_items" FOR EACH ROW EXECUTE FUNCTION "claimtrace_proposal".deny_event_mutation();
CREATE TRIGGER immutable_event BEFORE UPDATE OR DELETE ON "claimtrace_proposal"."custody_events" FOR EACH ROW EXECUTE FUNCTION "claimtrace_proposal".deny_event_mutation();
CREATE TRIGGER immutable_event BEFORE UPDATE OR DELETE ON "claimtrace_proposal"."extractions" FOR EACH ROW EXECUTE FUNCTION "claimtrace_proposal".deny_event_mutation();
CREATE TRIGGER immutable_event BEFORE UPDATE OR DELETE ON "claimtrace_proposal"."transaction_identities" FOR EACH ROW EXECUTE FUNCTION "claimtrace_proposal".deny_event_mutation();
CREATE TRIGGER immutable_event BEFORE UPDATE OR DELETE ON "claimtrace_proposal"."transaction_aliases" FOR EACH ROW EXECUTE FUNCTION "claimtrace_proposal".deny_event_mutation();
CREATE TRIGGER immutable_event BEFORE UPDATE OR DELETE ON "claimtrace_proposal"."payment_events" FOR EACH ROW EXECUTE FUNCTION "claimtrace_proposal".deny_event_mutation();
CREATE TRIGGER immutable_event BEFORE UPDATE OR DELETE ON "claimtrace_proposal"."loss_allocations" FOR EACH ROW EXECUTE FUNCTION "claimtrace_proposal".deny_event_mutation();
CREATE TRIGGER immutable_event BEFORE UPDATE OR DELETE ON "claimtrace_proposal"."findings" FOR EACH ROW EXECUTE FUNCTION "claimtrace_proposal".deny_event_mutation();
CREATE TRIGGER immutable_event BEFORE UPDATE OR DELETE ON "claimtrace_proposal"."finding_sources" FOR EACH ROW EXECUTE FUNCTION "claimtrace_proposal".deny_event_mutation();
CREATE TRIGGER immutable_event BEFORE UPDATE OR DELETE ON "claimtrace_proposal"."review_decisions" FOR EACH ROW EXECUTE FUNCTION "claimtrace_proposal".deny_event_mutation();
CREATE TRIGGER immutable_event BEFORE UPDATE OR DELETE ON "claimtrace_proposal"."approvals" FOR EACH ROW EXECUTE FUNCTION "claimtrace_proposal".deny_event_mutation();
CREATE TRIGGER immutable_event BEFORE UPDATE OR DELETE ON "claimtrace_proposal"."recovery_demands" FOR EACH ROW EXECUTE FUNCTION "claimtrace_proposal".deny_event_mutation();
CREATE TRIGGER immutable_event BEFORE UPDATE OR DELETE ON "claimtrace_proposal"."recovery_receipts" FOR EACH ROW EXECUTE FUNCTION "claimtrace_proposal".deny_event_mutation();
CREATE TRIGGER immutable_event BEFORE UPDATE OR DELETE ON "claimtrace_proposal"."receipt_allocations" FOR EACH ROW EXECUTE FUNCTION "claimtrace_proposal".deny_event_mutation();
CREATE TRIGGER immutable_event BEFORE UPDATE OR DELETE ON "claimtrace_proposal"."bank_transactions" FOR EACH ROW EXECUTE FUNCTION "claimtrace_proposal".deny_event_mutation();
CREATE TRIGGER immutable_event BEFORE UPDATE OR DELETE ON "claimtrace_proposal"."reconciliations" FOR EACH ROW EXECUTE FUNCTION "claimtrace_proposal".deny_event_mutation();
CREATE TRIGGER immutable_event BEFORE UPDATE OR DELETE ON "claimtrace_proposal"."cost_events" FOR EACH ROW EXECUTE FUNCTION "claimtrace_proposal".deny_event_mutation();
CREATE TRIGGER immutable_event BEFORE UPDATE OR DELETE ON "claimtrace_proposal"."financial_recognitions" FOR EACH ROW EXECUTE FUNCTION "claimtrace_proposal".deny_event_mutation();
CREATE TRIGGER immutable_event BEFORE UPDATE OR DELETE ON "claimtrace_proposal"."consent_records" FOR EACH ROW EXECUTE FUNCTION "claimtrace_proposal".deny_event_mutation();
CREATE TRIGGER immutable_event BEFORE UPDATE OR DELETE ON "claimtrace_proposal"."record_restrictions" FOR EACH ROW EXECUTE FUNCTION "claimtrace_proposal".deny_event_mutation();
CREATE TRIGGER immutable_event BEFORE UPDATE OR DELETE ON "claimtrace_proposal"."command_receipts" FOR EACH ROW EXECUTE FUNCTION "claimtrace_proposal".deny_event_mutation();
CREATE TRIGGER immutable_event BEFORE UPDATE OR DELETE ON "claimtrace_proposal"."outbox_events" FOR EACH ROW EXECUTE FUNCTION "claimtrace_proposal".deny_event_mutation();
CREATE TRIGGER immutable_event BEFORE UPDATE OR DELETE ON "claimtrace_proposal"."audit_events" FOR EACH ROW EXECUTE FUNCTION "claimtrace_proposal".deny_event_mutation();
CREATE TRIGGER immutable_event BEFORE UPDATE OR DELETE ON "claimtrace_proposal"."report_snapshots" FOR EACH ROW EXECUTE FUNCTION "claimtrace_proposal".deny_event_mutation();
CREATE TRIGGER immutable_event BEFORE UPDATE OR DELETE ON "claimtrace_proposal"."feature_contributions" FOR EACH ROW EXECUTE FUNCTION "claimtrace_proposal".deny_event_mutation();
CREATE TRIGGER immutable_event BEFORE UPDATE OR DELETE ON "claimtrace_proposal"."report_artifacts" FOR EACH ROW EXECUTE FUNCTION "claimtrace_proposal".deny_event_mutation();
CREATE TRIGGER immutable_event BEFORE UPDATE OR DELETE ON "claimtrace_proposal"."report_annexures" FOR EACH ROW EXECUTE FUNCTION "claimtrace_proposal".deny_event_mutation();
CREATE TRIGGER immutable_event BEFORE UPDATE OR DELETE ON "claimtrace_proposal"."report_signatures" FOR EACH ROW EXECUTE FUNCTION "claimtrace_proposal".deny_event_mutation();
CREATE TRIGGER immutable_event BEFORE UPDATE OR DELETE ON "claimtrace_proposal"."report_status_events" FOR EACH ROW EXECUTE FUNCTION "claimtrace_proposal".deny_event_mutation();
CREATE TRIGGER immutable_event BEFORE UPDATE OR DELETE ON "claimtrace_proposal"."policy_events" FOR EACH ROW EXECUTE FUNCTION "claimtrace_proposal".deny_event_mutation();
CREATE TRIGGER immutable_event BEFORE UPDATE OR DELETE ON "claimtrace_proposal"."claim_events" FOR EACH ROW EXECUTE FUNCTION "claimtrace_proposal".deny_event_mutation();
-- No runtime roles/grants or subject/purpose policy acceptance supplied. No production authority.
ROLLBACK;
