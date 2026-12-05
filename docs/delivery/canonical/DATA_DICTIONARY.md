# Canonical data dictionary — generated review proposal

**NOT IMPLEMENTED.** No approved retention periods, migration or PostgreSQL integration. Common metadata repeated intentionally. Immutable event payload restriction/deletion is separate authorised workflow, not ordinary row UPDATE/DELETE.

## insurers

Independent insurer/legal-entity root; exact real entity unapproved. Domain: identity. Retention: **RT-GOV** (owner approval TBD). Versioned projection; restriction/tombstone is not erasure proof.

Primary key: insurer_id.

| Column | PostgreSQL type | Nullable | Meaning / constraints |
|---|---|---|---|
| insurer_id | uuid | no | Explicit insurer ownership, derived from authenticated scope, never a client-selected tenant header. |
| created_at | timestamptz | no | Recorded timestamp with explicit offset; preserve source dates separately. |
| created_by | text | no | Opaque authenticated actor/service reference; bootstrap/import authority must be independently evidenced. |
| authority_ref | text | no | Versioned approved purpose/instruction reference; a string does not create lawful authority. |
| retention_tag | text | no | Approved schedule/hold/restriction policy reference, no invented retention period. |
| record_version | integer | no | Positive optimistic version; immutable events retain version and supersession lineage. Minimum: 1. |
| updated_at | timestamptz | no | updated at; source-verified meaning and scope required. |
| restricted_at | timestamptz | yes | restricted at; source-verified meaning and scope required. |
| deleted_at | timestamptz | yes | Logical restriction/tombstone only; not proof of erasure or permission to delete held evidence. |
| legal_entity_ref | text | no | legal entity ref; source-verified meaning and scope required. |
| environment | text | no | environment; source-verified meaning and scope required. Allowed: synthetic, insurer. |

Unique: (insurer_id, legal_entity_ref, environment).
Index candidates: (insurer_id, created_at). Review actual query plans/cost, do not infer measured performance.
Checks: column/type/key/ownership constraints.

## workspaces

Scoped workspace inside one independent data plane. Domain: identity. Retention: **RT-GOV** (owner approval TBD). Versioned projection; restriction/tombstone is not erasure proof.

Primary key: insurer_id, id.

| Column | PostgreSQL type | Nullable | Meaning / constraints |
|---|---|---|---|
| insurer_id | uuid | no | Explicit insurer ownership, derived from authenticated scope, never a client-selected tenant header. |
| id | uuid | no | Immutable opaque random identifier; never an SA ID, account, email or derived sensitive primary key. |
| created_at | timestamptz | no | Recorded timestamp with explicit offset; preserve source dates separately. |
| created_by | text | no | Opaque authenticated actor/service reference; bootstrap/import authority must be independently evidenced. |
| authority_ref | text | no | Versioned approved purpose/instruction reference; a string does not create lawful authority. |
| retention_tag | text | no | Approved schedule/hold/restriction policy reference, no invented retention period. |
| record_version | integer | no | Positive optimistic version; immutable events retain version and supersession lineage. Minimum: 1. |
| updated_at | timestamptz | no | updated at; source-verified meaning and scope required. |
| restricted_at | timestamptz | yes | restricted at; source-verified meaning and scope required. |
| deleted_at | timestamptz | yes | Logical restriction/tombstone only; not proof of erasure or permission to delete held evidence. |
| workspace_key | text | no | workspace key; source-verified meaning and scope required. |
| mode | text | no | mode; source-verified meaning and scope required. Allowed: synthetic, historical_review, live_pilot. |

Unique: (insurer_id, workspace_key).
Index candidates: (insurer_id, created_at). Review actual query plans/cost, do not infer measured performance.
Checks: column/type/key/ownership constraints.

## users

Opaque IdP subjects; authentication secrets stored outside domain records. Domain: identity. Retention: **RT-IDENTITY** (owner approval TBD). Versioned projection; restriction/tombstone is not erasure proof.

Primary key: insurer_id, id.

| Column | PostgreSQL type | Nullable | Meaning / constraints |
|---|---|---|---|
| insurer_id | uuid | no | Explicit insurer ownership, derived from authenticated scope, never a client-selected tenant header. |
| id | uuid | no | Immutable opaque random identifier; never an SA ID, account, email or derived sensitive primary key. |
| created_at | timestamptz | no | Recorded timestamp with explicit offset; preserve source dates separately. |
| created_by | text | no | Opaque authenticated actor/service reference; bootstrap/import authority must be independently evidenced. |
| authority_ref | text | no | Versioned approved purpose/instruction reference; a string does not create lawful authority. |
| retention_tag | text | no | Approved schedule/hold/restriction policy reference, no invented retention period. |
| record_version | integer | no | Positive optimistic version; immutable events retain version and supersession lineage. Minimum: 1. |
| updated_at | timestamptz | no | updated at; source-verified meaning and scope required. |
| restricted_at | timestamptz | yes | restricted at; source-verified meaning and scope required. |
| deleted_at | timestamptz | yes | Logical restriction/tombstone only; not proof of erasure or permission to delete held evidence. |
| idp_subject | text | no | idp subject; source-verified meaning and scope required. |
| status | text | no | status; source-verified meaning and scope required. Allowed: active, disabled. |

Unique: (insurer_id, idp_subject).
Index candidates: (insurer_id, created_at). Review actual query plans/cost, do not infer measured performance.
Checks: column/type/key/ownership constraints.

## roles

Versioned delegated role definitions, not arbitrary role labels. Domain: identity. Retention: **RT-IDENTITY** (owner approval TBD). Versioned projection; restriction/tombstone is not erasure proof.

Primary key: insurer_id, id.

| Column | PostgreSQL type | Nullable | Meaning / constraints |
|---|---|---|---|
| insurer_id | uuid | no | Explicit insurer ownership, derived from authenticated scope, never a client-selected tenant header. |
| id | uuid | no | Immutable opaque random identifier; never an SA ID, account, email or derived sensitive primary key. |
| created_at | timestamptz | no | Recorded timestamp with explicit offset; preserve source dates separately. |
| created_by | text | no | Opaque authenticated actor/service reference; bootstrap/import authority must be independently evidenced. |
| authority_ref | text | no | Versioned approved purpose/instruction reference; a string does not create lawful authority. |
| retention_tag | text | no | Approved schedule/hold/restriction policy reference, no invented retention period. |
| record_version | integer | no | Positive optimistic version; immutable events retain version and supersession lineage. Minimum: 1. |
| updated_at | timestamptz | no | updated at; source-verified meaning and scope required. |
| restricted_at | timestamptz | yes | restricted at; source-verified meaning and scope required. |
| deleted_at | timestamptz | yes | Logical restriction/tombstone only; not proof of erasure or permission to delete held evidence. |
| role_code | text | no | role code; source-verified meaning and scope required. |
| grant_policy_version | text | no | grant policy version; source-verified meaning and scope required. |

Unique: (insurer_id, role_code, grant_policy_version).
Index candidates: (insurer_id, created_at). Review actual query plans/cost, do not infer measured performance.
Checks: column/type/key/ownership constraints.

## portfolios

Purpose-authorised portfolio grouping, not a second economic claim. Domain: identity. Retention: **RT-CASE** (owner approval TBD). Versioned projection; restriction/tombstone is not erasure proof.

Primary key: insurer_id, id.

| Column | PostgreSQL type | Nullable | Meaning / constraints |
|---|---|---|---|
| insurer_id | uuid | no | Explicit insurer ownership, derived from authenticated scope, never a client-selected tenant header. |
| id | uuid | no | Immutable opaque random identifier; never an SA ID, account, email or derived sensitive primary key. |
| created_at | timestamptz | no | Recorded timestamp with explicit offset; preserve source dates separately. |
| created_by | text | no | Opaque authenticated actor/service reference; bootstrap/import authority must be independently evidenced. |
| authority_ref | text | no | Versioned approved purpose/instruction reference; a string does not create lawful authority. |
| retention_tag | text | no | Approved schedule/hold/restriction policy reference, no invented retention period. |
| record_version | integer | no | Positive optimistic version; immutable events retain version and supersession lineage. Minimum: 1. |
| updated_at | timestamptz | no | updated at; source-verified meaning and scope required. |
| restricted_at | timestamptz | yes | restricted at; source-verified meaning and scope required. |
| deleted_at | timestamptz | yes | Logical restriction/tombstone only; not proof of erasure or permission to delete held evidence. |
| workspace_id | uuid | no | workspace id; source-verified meaning and scope required. Scoped FK → workspaces. |
| portfolio_key | text | no | portfolio key; source-verified meaning and scope required. |

Unique: (insurer_id, workspace_id, portfolio_key).
Index candidates: (insurer_id, created_at); (insurer_id, workspace_id). Review actual query plans/cost, do not infer measured performance.
Checks: column/type/key/ownership constraints.

## user_role_grants

Named actor role authority with expiry/revocation. Domain: identity. Retention: **RT-IDENTITY** (owner approval TBD). Versioned projection; restriction/tombstone is not erasure proof.

Primary key: insurer_id, id.

| Column | PostgreSQL type | Nullable | Meaning / constraints |
|---|---|---|---|
| insurer_id | uuid | no | Explicit insurer ownership, derived from authenticated scope, never a client-selected tenant header. |
| id | uuid | no | Immutable opaque random identifier; never an SA ID, account, email or derived sensitive primary key. |
| created_at | timestamptz | no | Recorded timestamp with explicit offset; preserve source dates separately. |
| created_by | text | no | Opaque authenticated actor/service reference; bootstrap/import authority must be independently evidenced. |
| authority_ref | text | no | Versioned approved purpose/instruction reference; a string does not create lawful authority. |
| retention_tag | text | no | Approved schedule/hold/restriction policy reference, no invented retention period. |
| record_version | integer | no | Positive optimistic version; immutable events retain version and supersession lineage. Minimum: 1. |
| updated_at | timestamptz | no | updated at; source-verified meaning and scope required. |
| restricted_at | timestamptz | yes | restricted at; source-verified meaning and scope required. |
| deleted_at | timestamptz | yes | Logical restriction/tombstone only; not proof of erasure or permission to delete held evidence. |
| user_id | uuid | no | user id; source-verified meaning and scope required. Scoped FK → users. |
| role_id | uuid | no | role id; source-verified meaning and scope required. Scoped FK → roles. |
| scope_ref | text | no | scope ref; source-verified meaning and scope required. |
| expires_at | timestamptz | no | expires at; source-verified meaning and scope required. |
| revoked_at | timestamptz | yes | revoked at; source-verified meaning and scope required. |

Unique: primary key only.
Index candidates: (insurer_id, created_at); (insurer_id, user_id); (insurer_id, role_id). Review actual query plans/cost, do not infer measured performance.
Checks: column/type/key/ownership constraints.

## portfolio_grants

Explicit portfolio access under a named role grant. Domain: identity. Retention: **RT-IDENTITY** (owner approval TBD). Versioned projection; restriction/tombstone is not erasure proof.

Primary key: insurer_id, id.

| Column | PostgreSQL type | Nullable | Meaning / constraints |
|---|---|---|---|
| insurer_id | uuid | no | Explicit insurer ownership, derived from authenticated scope, never a client-selected tenant header. |
| id | uuid | no | Immutable opaque random identifier; never an SA ID, account, email or derived sensitive primary key. |
| created_at | timestamptz | no | Recorded timestamp with explicit offset; preserve source dates separately. |
| created_by | text | no | Opaque authenticated actor/service reference; bootstrap/import authority must be independently evidenced. |
| authority_ref | text | no | Versioned approved purpose/instruction reference; a string does not create lawful authority. |
| retention_tag | text | no | Approved schedule/hold/restriction policy reference, no invented retention period. |
| record_version | integer | no | Positive optimistic version; immutable events retain version and supersession lineage. Minimum: 1. |
| updated_at | timestamptz | no | updated at; source-verified meaning and scope required. |
| restricted_at | timestamptz | yes | restricted at; source-verified meaning and scope required. |
| deleted_at | timestamptz | yes | Logical restriction/tombstone only; not proof of erasure or permission to delete held evidence. |
| portfolio_id | uuid | no | portfolio id; source-verified meaning and scope required. Scoped FK → portfolios. |
| role_grant_id | uuid | no | role grant id; source-verified meaning and scope required. Scoped FK → user_role_grants. |
| purpose_version | text | no | purpose version; source-verified meaning and scope required. |

Unique: (insurer_id, portfolio_id, role_grant_id, purpose_version).
Index candidates: (insurer_id, created_at); (insurer_id, portfolio_id); (insurer_id, role_grant_id). Review actual query plans/cost, do not infer measured performance.
Checks: column/type/key/ownership constraints.

## processing_purposes

Versioned scope/source/recipient/basis assessment; no implied legal approval. Domain: privacy. Retention: **RT-GOV** (owner approval TBD). Versioned projection; restriction/tombstone is not erasure proof.

Primary key: insurer_id, id.

| Column | PostgreSQL type | Nullable | Meaning / constraints |
|---|---|---|---|
| insurer_id | uuid | no | Explicit insurer ownership, derived from authenticated scope, never a client-selected tenant header. |
| id | uuid | no | Immutable opaque random identifier; never an SA ID, account, email or derived sensitive primary key. |
| created_at | timestamptz | no | Recorded timestamp with explicit offset; preserve source dates separately. |
| created_by | text | no | Opaque authenticated actor/service reference; bootstrap/import authority must be independently evidenced. |
| authority_ref | text | no | Versioned approved purpose/instruction reference; a string does not create lawful authority. |
| retention_tag | text | no | Approved schedule/hold/restriction policy reference, no invented retention period. |
| record_version | integer | no | Positive optimistic version; immutable events retain version and supersession lineage. Minimum: 1. |
| updated_at | timestamptz | no | updated at; source-verified meaning and scope required. |
| restricted_at | timestamptz | yes | restricted at; source-verified meaning and scope required. |
| deleted_at | timestamptz | yes | Logical restriction/tombstone only; not proof of erasure or permission to delete held evidence. |
| purpose_code | text | no | purpose code; source-verified meaning and scope required. |
| purpose_version | text | no | purpose version; source-verified meaning and scope required. |
| assessment_object_ref | text | no | assessment object ref; source-verified meaning and scope required. |
| review_status | text | no | review status; source-verified meaning and scope required. Allowed: draft, approved, withdrawn. |

Unique: (insurer_id, purpose_code, purpose_version).
Index candidates: (insurer_id, created_at). Review actual query plans/cost, do not infer measured performance.
Checks: column/type/key/ownership constraints.

## integrations

Purpose-bound source/provider adapter configuration without raw secrets. Domain: integration. Retention: **RT-GOV** (owner approval TBD). Versioned projection; restriction/tombstone is not erasure proof.

Primary key: insurer_id, id.

| Column | PostgreSQL type | Nullable | Meaning / constraints |
|---|---|---|---|
| insurer_id | uuid | no | Explicit insurer ownership, derived from authenticated scope, never a client-selected tenant header. |
| id | uuid | no | Immutable opaque random identifier; never an SA ID, account, email or derived sensitive primary key. |
| created_at | timestamptz | no | Recorded timestamp with explicit offset; preserve source dates separately. |
| created_by | text | no | Opaque authenticated actor/service reference; bootstrap/import authority must be independently evidenced. |
| authority_ref | text | no | Versioned approved purpose/instruction reference; a string does not create lawful authority. |
| retention_tag | text | no | Approved schedule/hold/restriction policy reference, no invented retention period. |
| record_version | integer | no | Positive optimistic version; immutable events retain version and supersession lineage. Minimum: 1. |
| updated_at | timestamptz | no | updated at; source-verified meaning and scope required. |
| restricted_at | timestamptz | yes | restricted at; source-verified meaning and scope required. |
| deleted_at | timestamptz | yes | Logical restriction/tombstone only; not proof of erasure or permission to delete held evidence. |
| purpose_id | uuid | no | purpose id; source-verified meaning and scope required. Scoped FK → processing_purposes. |
| source_namespace | text | no | source namespace; source-verified meaning and scope required. |
| configuration_version | text | no | configuration version; source-verified meaning and scope required. |
| secret_reference | text | yes | secret reference; source-verified meaning and scope required. |
| mode | text | no | mode; source-verified meaning and scope required. Allowed: sample, simulated, approved, disabled. |

Unique: (insurer_id, source_namespace, configuration_version).
Index candidates: (insurer_id, created_at); (insurer_id, purpose_id). Review actual query plans/cost, do not infer measured performance.
Checks: column/type/key/ownership constraints.

## versions

Immutable rules/models/parsers/templates/renderer build manifests and rights receipts. Domain: methods. Retention: **RT-METHOD** (owner approval TBD). Append-only history; corrections/compensation by new events.

Primary key: insurer_id, id.

| Column | PostgreSQL type | Nullable | Meaning / constraints |
|---|---|---|---|
| insurer_id | uuid | no | Explicit insurer ownership, derived from authenticated scope, never a client-selected tenant header. |
| id | uuid | no | Immutable opaque random identifier; never an SA ID, account, email or derived sensitive primary key. |
| created_at | timestamptz | no | Recorded timestamp with explicit offset; preserve source dates separately. |
| created_by | text | no | Opaque authenticated actor/service reference; bootstrap/import authority must be independently evidenced. |
| authority_ref | text | no | Versioned approved purpose/instruction reference; a string does not create lawful authority. |
| retention_tag | text | no | Approved schedule/hold/restriction policy reference, no invented retention period. |
| record_version | integer | no | Positive optimistic version; immutable events retain version and supersession lineage. Minimum: 1. |
| kind | text | no | kind; source-verified meaning and scope required. Allowed: rule, model, parser, mapping, policy, template, renderer, build. |
| version_key | text | no | version key; source-verified meaning and scope required. |
| artifact_sha256 | text | no | SHA-256 of exact bytes/versioned canonical serialisation; integrity, not truth or anonymisation. Format: sha256. |
| rights_review_ref | text | no | rights review ref; source-verified meaning and scope required. |

Unique: (insurer_id, kind, version_key).
Index candidates: (insurer_id, created_at). Review actual query plans/cost, do not infer measured performance.
Checks: column/type/key/ownership constraints.

## products

Product identity with no invented policy terms. Domain: claims. Retention: **RT-CASE** (owner approval TBD). Versioned projection; restriction/tombstone is not erasure proof.

Primary key: insurer_id, id.

| Column | PostgreSQL type | Nullable | Meaning / constraints |
|---|---|---|---|
| insurer_id | uuid | no | Explicit insurer ownership, derived from authenticated scope, never a client-selected tenant header. |
| id | uuid | no | Immutable opaque random identifier; never an SA ID, account, email or derived sensitive primary key. |
| created_at | timestamptz | no | Recorded timestamp with explicit offset; preserve source dates separately. |
| created_by | text | no | Opaque authenticated actor/service reference; bootstrap/import authority must be independently evidenced. |
| authority_ref | text | no | Versioned approved purpose/instruction reference; a string does not create lawful authority. |
| retention_tag | text | no | Approved schedule/hold/restriction policy reference, no invented retention period. |
| record_version | integer | no | Positive optimistic version; immutable events retain version and supersession lineage. Minimum: 1. |
| updated_at | timestamptz | no | updated at; source-verified meaning and scope required. |
| restricted_at | timestamptz | yes | restricted at; source-verified meaning and scope required. |
| deleted_at | timestamptz | yes | Logical restriction/tombstone only; not proof of erasure or permission to delete held evidence. |
| product_key | text | no | product key; source-verified meaning and scope required. |

Unique: (insurer_id, product_key).
Index candidates: (insurer_id, created_at). Review actual query plans/cost, do not infer measured performance.
Checks: column/type/key/ownership constraints.

## product_versions

Authorised benefit/policy terms and effective interval. Domain: claims. Retention: **RT-CASE** (owner approval TBD). Versioned projection; restriction/tombstone is not erasure proof.

Primary key: insurer_id, id.

| Column | PostgreSQL type | Nullable | Meaning / constraints |
|---|---|---|---|
| insurer_id | uuid | no | Explicit insurer ownership, derived from authenticated scope, never a client-selected tenant header. |
| id | uuid | no | Immutable opaque random identifier; never an SA ID, account, email or derived sensitive primary key. |
| created_at | timestamptz | no | Recorded timestamp with explicit offset; preserve source dates separately. |
| created_by | text | no | Opaque authenticated actor/service reference; bootstrap/import authority must be independently evidenced. |
| authority_ref | text | no | Versioned approved purpose/instruction reference; a string does not create lawful authority. |
| retention_tag | text | no | Approved schedule/hold/restriction policy reference, no invented retention period. |
| record_version | integer | no | Positive optimistic version; immutable events retain version and supersession lineage. Minimum: 1. |
| updated_at | timestamptz | no | updated at; source-verified meaning and scope required. |
| restricted_at | timestamptz | yes | restricted at; source-verified meaning and scope required. |
| deleted_at | timestamptz | yes | Logical restriction/tombstone only; not proof of erasure or permission to delete held evidence. |
| product_id | uuid | no | product id; source-verified meaning and scope required. Scoped FK → products. |
| method_version_id | uuid | no | method version id; source-verified meaning and scope required. Scoped FK → versions. |
| benefit_code | text | no | benefit code; source-verified meaning and scope required. |
| effective_from | date | no | effective from; source-verified meaning and scope required. |
| effective_to | date | yes | effective to; source-verified meaning and scope required. |

Unique: (insurer_id, product_id, benefit_code, effective_from).
Index candidates: (insurer_id, created_at); (insurer_id, product_id); (insurer_id, method_version_id). Review actual query plans/cost, do not infer measured performance.
Checks: column/type/key/ownership constraints.

## person_refs

Minimised opaque party reference; optional encrypted attributes remain segregated. Domain: parties. Retention: **RT-CASE** (owner approval TBD). Versioned projection; restriction/tombstone is not erasure proof.

Primary key: insurer_id, id.

| Column | PostgreSQL type | Nullable | Meaning / constraints |
|---|---|---|---|
| insurer_id | uuid | no | Explicit insurer ownership, derived from authenticated scope, never a client-selected tenant header. |
| id | uuid | no | Immutable opaque random identifier; never an SA ID, account, email or derived sensitive primary key. |
| created_at | timestamptz | no | Recorded timestamp with explicit offset; preserve source dates separately. |
| created_by | text | no | Opaque authenticated actor/service reference; bootstrap/import authority must be independently evidenced. |
| authority_ref | text | no | Versioned approved purpose/instruction reference; a string does not create lawful authority. |
| retention_tag | text | no | Approved schedule/hold/restriction policy reference, no invented retention period. |
| record_version | integer | no | Positive optimistic version; immutable events retain version and supersession lineage. Minimum: 1. |
| updated_at | timestamptz | no | updated at; source-verified meaning and scope required. |
| restricted_at | timestamptz | yes | restricted at; source-verified meaning and scope required. |
| deleted_at | timestamptz | yes | Logical restriction/tombstone only; not proof of erasure or permission to delete held evidence. |
| attributes_object_ref | text | yes | attributes object ref; source-verified meaning and scope required. |
| verification | text | no | verification; source-verified meaning and scope required. Allowed: unknown, reviewed, disputed. |

Unique: primary key only.
Index candidates: (insurer_id, created_at). Review actual query plans/cost, do not infer measured performance.
Checks: column/type/key/ownership constraints.

## person_tokens

Purpose-scoped keyed token; no raw ID or global/public unsalted identifier hash. Domain: parties. Retention: **RT-PARTY** (owner approval TBD). Versioned projection; restriction/tombstone is not erasure proof.

Primary key: insurer_id, id.

| Column | PostgreSQL type | Nullable | Meaning / constraints |
|---|---|---|---|
| insurer_id | uuid | no | Explicit insurer ownership, derived from authenticated scope, never a client-selected tenant header. |
| id | uuid | no | Immutable opaque random identifier; never an SA ID, account, email or derived sensitive primary key. |
| created_at | timestamptz | no | Recorded timestamp with explicit offset; preserve source dates separately. |
| created_by | text | no | Opaque authenticated actor/service reference; bootstrap/import authority must be independently evidenced. |
| authority_ref | text | no | Versioned approved purpose/instruction reference; a string does not create lawful authority. |
| retention_tag | text | no | Approved schedule/hold/restriction policy reference, no invented retention period. |
| record_version | integer | no | Positive optimistic version; immutable events retain version and supersession lineage. Minimum: 1. |
| updated_at | timestamptz | no | updated at; source-verified meaning and scope required. |
| restricted_at | timestamptz | yes | restricted at; source-verified meaning and scope required. |
| deleted_at | timestamptz | yes | Logical restriction/tombstone only; not proof of erasure or permission to delete held evidence. |
| person_id | uuid | no | person id; source-verified meaning and scope required. Scoped FK → person_refs. |
| purpose_id | uuid | no | purpose id; source-verified meaning and scope required. Scoped FK → processing_purposes. |
| token_namespace | text | no | token namespace; source-verified meaning and scope required. |
| key_version | text | no | key version; source-verified meaning and scope required. |
| token_value | text | no | token value; source-verified meaning and scope required. |

Unique: (insurer_id, person_id, purpose_id, token_namespace, key_version, token_value).
Index candidates: (insurer_id, created_at); (insurer_id, person_id); (insurer_id, purpose_id). Review actual query plans/cost, do not infer measured performance.
Checks: column/type/key/ownership constraints.

## party_relationships

Versioned sourced relationships, not inferred guilt. Domain: parties. Retention: **RT-PARTY** (owner approval TBD). Versioned projection; restriction/tombstone is not erasure proof.

Primary key: insurer_id, id.

| Column | PostgreSQL type | Nullable | Meaning / constraints |
|---|---|---|---|
| insurer_id | uuid | no | Explicit insurer ownership, derived from authenticated scope, never a client-selected tenant header. |
| id | uuid | no | Immutable opaque random identifier; never an SA ID, account, email or derived sensitive primary key. |
| created_at | timestamptz | no | Recorded timestamp with explicit offset; preserve source dates separately. |
| created_by | text | no | Opaque authenticated actor/service reference; bootstrap/import authority must be independently evidenced. |
| authority_ref | text | no | Versioned approved purpose/instruction reference; a string does not create lawful authority. |
| retention_tag | text | no | Approved schedule/hold/restriction policy reference, no invented retention period. |
| record_version | integer | no | Positive optimistic version; immutable events retain version and supersession lineage. Minimum: 1. |
| updated_at | timestamptz | no | updated at; source-verified meaning and scope required. |
| restricted_at | timestamptz | yes | restricted at; source-verified meaning and scope required. |
| deleted_at | timestamptz | yes | Logical restriction/tombstone only; not proof of erasure or permission to delete held evidence. |
| from_person_id | uuid | no | from person id; source-verified meaning and scope required. Scoped FK → person_refs. |
| to_person_id | uuid | no | to person id; source-verified meaning and scope required. Scoped FK → person_refs. |
| relationship_kind | text | no | relationship kind; source-verified meaning and scope required. |
| source_locator | text | no | source locator; source-verified meaning and scope required. |
| effective_from | date | yes | effective from; source-verified meaning and scope required. |
| effective_to | date | yes | effective to; source-verified meaning and scope required. |

Unique: primary key only.
Index candidates: (insurer_id, created_at); (insurer_id, from_person_id); (insurer_id, to_person_id). Review actual query plans/cost, do not infer measured performance.
Checks: column/type/key/ownership constraints.

## policies

Source policy identity with versioned cover and separate source status. Domain: claims. Retention: **RT-CASE** (owner approval TBD). Versioned projection; restriction/tombstone is not erasure proof.

Primary key: insurer_id, id.

| Column | PostgreSQL type | Nullable | Meaning / constraints |
|---|---|---|---|
| insurer_id | uuid | no | Explicit insurer ownership, derived from authenticated scope, never a client-selected tenant header. |
| id | uuid | no | Immutable opaque random identifier; never an SA ID, account, email or derived sensitive primary key. |
| created_at | timestamptz | no | Recorded timestamp with explicit offset; preserve source dates separately. |
| created_by | text | no | Opaque authenticated actor/service reference; bootstrap/import authority must be independently evidenced. |
| authority_ref | text | no | Versioned approved purpose/instruction reference; a string does not create lawful authority. |
| retention_tag | text | no | Approved schedule/hold/restriction policy reference, no invented retention period. |
| record_version | integer | no | Positive optimistic version; immutable events retain version and supersession lineage. Minimum: 1. |
| updated_at | timestamptz | no | updated at; source-verified meaning and scope required. |
| restricted_at | timestamptz | yes | restricted at; source-verified meaning and scope required. |
| deleted_at | timestamptz | yes | Logical restriction/tombstone only; not proof of erasure or permission to delete held evidence. |
| product_version_id | uuid | no | product version id; source-verified meaning and scope required. Scoped FK → product_versions. |
| source_namespace | text | no | source namespace; source-verified meaning and scope required. |
| policy_ref | text | no | policy ref; source-verified meaning and scope required. |
| source_status | text | no | source status; source-verified meaning and scope required. |
| source_status_raw_ref | text | no | source status raw ref; source-verified meaning and scope required. |
| inception_date | date | yes | inception date; source-verified meaning and scope required. |

Unique: (insurer_id, source_namespace, policy_ref).
Index candidates: (insurer_id, created_at); (insurer_id, product_version_id). Review actual query plans/cost, do not infer measured performance.
Checks: column/type/key/ownership constraints.

## policy_parties

Policyholder/insured/proposer/payer/representative roles remain separate. Domain: parties. Retention: **RT-PARTY** (owner approval TBD). Versioned projection; restriction/tombstone is not erasure proof.

Primary key: insurer_id, id.

| Column | PostgreSQL type | Nullable | Meaning / constraints |
|---|---|---|---|
| insurer_id | uuid | no | Explicit insurer ownership, derived from authenticated scope, never a client-selected tenant header. |
| id | uuid | no | Immutable opaque random identifier; never an SA ID, account, email or derived sensitive primary key. |
| created_at | timestamptz | no | Recorded timestamp with explicit offset; preserve source dates separately. |
| created_by | text | no | Opaque authenticated actor/service reference; bootstrap/import authority must be independently evidenced. |
| authority_ref | text | no | Versioned approved purpose/instruction reference; a string does not create lawful authority. |
| retention_tag | text | no | Approved schedule/hold/restriction policy reference, no invented retention period. |
| record_version | integer | no | Positive optimistic version; immutable events retain version and supersession lineage. Minimum: 1. |
| updated_at | timestamptz | no | updated at; source-verified meaning and scope required. |
| restricted_at | timestamptz | yes | restricted at; source-verified meaning and scope required. |
| deleted_at | timestamptz | yes | Logical restriction/tombstone only; not proof of erasure or permission to delete held evidence. |
| policy_id | uuid | no | policy id; source-verified meaning and scope required. Scoped FK → policies. |
| person_id | uuid | no | person id; source-verified meaning and scope required. Scoped FK → person_refs. |
| party_role | text | no | party role; source-verified meaning and scope required. Allowed: policyholder, insured, proposer, payer, representative. |
| source_locator | text | no | source locator; source-verified meaning and scope required. |

Unique: primary key only.
Index candidates: (insurer_id, created_at); (insurer_id, policy_id); (insurer_id, person_id). Review actual query plans/cost, do not infer measured performance.
Checks: column/type/key/ownership constraints.

## claims

Claim identity, portfolio and policy; source state distinct from reviewed operational state. Domain: claims. Retention: **RT-CASE** (owner approval TBD). Versioned projection; restriction/tombstone is not erasure proof.

Primary key: insurer_id, id.

| Column | PostgreSQL type | Nullable | Meaning / constraints |
|---|---|---|---|
| insurer_id | uuid | no | Explicit insurer ownership, derived from authenticated scope, never a client-selected tenant header. |
| id | uuid | no | Immutable opaque random identifier; never an SA ID, account, email or derived sensitive primary key. |
| created_at | timestamptz | no | Recorded timestamp with explicit offset; preserve source dates separately. |
| created_by | text | no | Opaque authenticated actor/service reference; bootstrap/import authority must be independently evidenced. |
| authority_ref | text | no | Versioned approved purpose/instruction reference; a string does not create lawful authority. |
| retention_tag | text | no | Approved schedule/hold/restriction policy reference, no invented retention period. |
| record_version | integer | no | Positive optimistic version; immutable events retain version and supersession lineage. Minimum: 1. |
| updated_at | timestamptz | no | updated at; source-verified meaning and scope required. |
| restricted_at | timestamptz | yes | restricted at; source-verified meaning and scope required. |
| deleted_at | timestamptz | yes | Logical restriction/tombstone only; not proof of erasure or permission to delete held evidence. |
| portfolio_id | uuid | no | portfolio id; source-verified meaning and scope required. Scoped FK → portfolios. |
| policy_id | uuid | no | policy id; source-verified meaning and scope required. Scoped FK → policies. |
| source_namespace | text | no | source namespace; source-verified meaning and scope required. |
| claim_ref | text | no | claim ref; source-verified meaning and scope required. |
| source_status | text | no | source status; source-verified meaning and scope required. |
| review_state | text | no | review state; source-verified meaning and scope required. Allowed: received, under_review, on_hold, approved, declined, closed. |
| claimed_minor | bigint | yes | Integer minor units as decimal string in JSON; never binary floating point or unknown-as-zero. Minimum: 0. |
| currency | text | no | currency; source-verified meaning and scope required. Format: currency. |
| loss_date | date | yes | loss date; source-verified meaning and scope required. |
| source_date_raw_ref | text | yes | source date raw ref; source-verified meaning and scope required. |

Unique: (insurer_id, source_namespace, claim_ref).
Index candidates: (insurer_id, created_at); (insurer_id, portfolio_id); (insurer_id, policy_id). Review actual query plans/cost, do not infer measured performance.
Checks: column/type/key/ownership constraints.

## claimants

Claimant/representative identity and authority independent from beneficiary. Domain: parties. Retention: **RT-PARTY** (owner approval TBD). Versioned projection; restriction/tombstone is not erasure proof.

Primary key: insurer_id, id.

| Column | PostgreSQL type | Nullable | Meaning / constraints |
|---|---|---|---|
| insurer_id | uuid | no | Explicit insurer ownership, derived from authenticated scope, never a client-selected tenant header. |
| id | uuid | no | Immutable opaque random identifier; never an SA ID, account, email or derived sensitive primary key. |
| created_at | timestamptz | no | Recorded timestamp with explicit offset; preserve source dates separately. |
| created_by | text | no | Opaque authenticated actor/service reference; bootstrap/import authority must be independently evidenced. |
| authority_ref | text | no | Versioned approved purpose/instruction reference; a string does not create lawful authority. |
| retention_tag | text | no | Approved schedule/hold/restriction policy reference, no invented retention period. |
| record_version | integer | no | Positive optimistic version; immutable events retain version and supersession lineage. Minimum: 1. |
| updated_at | timestamptz | no | updated at; source-verified meaning and scope required. |
| restricted_at | timestamptz | yes | restricted at; source-verified meaning and scope required. |
| deleted_at | timestamptz | yes | Logical restriction/tombstone only; not proof of erasure or permission to delete held evidence. |
| claim_id | uuid | no | claim id; source-verified meaning and scope required. Scoped FK → claims. |
| person_id | uuid | no | person id; source-verified meaning and scope required. Scoped FK → person_refs. |
| representation_ref | text | no | representation ref; source-verified meaning and scope required. |

Unique: (insurer_id, claim_id, person_id).
Index candidates: (insurer_id, created_at); (insurer_id, claim_id); (insurer_id, person_id). Review actual query plans/cost, do not infer measured performance.
Checks: column/type/key/ownership constraints.

## beneficiaries

Reviewed beneficiary entitlement relationship, not automatic payment authority. Domain: parties. Retention: **RT-PARTY** (owner approval TBD). Versioned projection; restriction/tombstone is not erasure proof.

Primary key: insurer_id, id.

| Column | PostgreSQL type | Nullable | Meaning / constraints |
|---|---|---|---|
| insurer_id | uuid | no | Explicit insurer ownership, derived from authenticated scope, never a client-selected tenant header. |
| id | uuid | no | Immutable opaque random identifier; never an SA ID, account, email or derived sensitive primary key. |
| created_at | timestamptz | no | Recorded timestamp with explicit offset; preserve source dates separately. |
| created_by | text | no | Opaque authenticated actor/service reference; bootstrap/import authority must be independently evidenced. |
| authority_ref | text | no | Versioned approved purpose/instruction reference; a string does not create lawful authority. |
| retention_tag | text | no | Approved schedule/hold/restriction policy reference, no invented retention period. |
| record_version | integer | no | Positive optimistic version; immutable events retain version and supersession lineage. Minimum: 1. |
| updated_at | timestamptz | no | updated at; source-verified meaning and scope required. |
| restricted_at | timestamptz | yes | restricted at; source-verified meaning and scope required. |
| deleted_at | timestamptz | yes | Logical restriction/tombstone only; not proof of erasure or permission to delete held evidence. |
| claim_id | uuid | no | claim id; source-verified meaning and scope required. Scoped FK → claims. |
| person_id | uuid | no | person id; source-verified meaning and scope required. Scoped FK → person_refs. |
| entitlement_ref | text | no | entitlement ref; source-verified meaning and scope required. |

Unique: (insurer_id, claim_id, person_id).
Index candidates: (insurer_id, created_at); (insurer_id, claim_id); (insurer_id, person_id). Review actual query plans/cost, do not infer measured performance.
Checks: column/type/key/ownership constraints.

## source_batches

Sealed import source bytes, mapping, period and reconciliation. Domain: sources. Retention: **RT-SOURCE** (owner approval TBD). Append-only history; corrections/compensation by new events.

Primary key: insurer_id, id.

| Column | PostgreSQL type | Nullable | Meaning / constraints |
|---|---|---|---|
| insurer_id | uuid | no | Explicit insurer ownership, derived from authenticated scope, never a client-selected tenant header. |
| id | uuid | no | Immutable opaque random identifier; never an SA ID, account, email or derived sensitive primary key. |
| created_at | timestamptz | no | Recorded timestamp with explicit offset; preserve source dates separately. |
| created_by | text | no | Opaque authenticated actor/service reference; bootstrap/import authority must be independently evidenced. |
| authority_ref | text | no | Versioned approved purpose/instruction reference; a string does not create lawful authority. |
| retention_tag | text | no | Approved schedule/hold/restriction policy reference, no invented retention period. |
| record_version | integer | no | Positive optimistic version; immutable events retain version and supersession lineage. Minimum: 1. |
| integration_id | uuid | no | integration id; source-verified meaning and scope required. Scoped FK → integrations. |
| mapping_version_id | uuid | no | mapping version id; source-verified meaning and scope required. Scoped FK → versions. |
| original_sha256 | text | no | SHA-256 of exact bytes/versioned canonical serialisation; integrity, not truth or anonymisation. Format: sha256. |
| original_object_ref | text | no | original object ref; source-verified meaning and scope required. |
| source_rows | integer | no | source rows; source-verified meaning and scope required. Minimum: 0. |
| period_start | date | no | period start; source-verified meaning and scope required. |
| period_end | date | no | period end; source-verified meaning and scope required. |

Unique: primary key only.
Index candidates: (insurer_id, created_at); (insurer_id, integration_id); (insurer_id, mapping_version_id). Review actual query plans/cost, do not infer measured performance.
Checks: column/type/key/ownership constraints.

## source_records

Exact source row/page locator and canonical serialisation digest; original outside DB. Domain: sources. Retention: **RT-SOURCE** (owner approval TBD). Append-only history; corrections/compensation by new events.

Primary key: insurer_id, id.

| Column | PostgreSQL type | Nullable | Meaning / constraints |
|---|---|---|---|
| insurer_id | uuid | no | Explicit insurer ownership, derived from authenticated scope, never a client-selected tenant header. |
| id | uuid | no | Immutable opaque random identifier; never an SA ID, account, email or derived sensitive primary key. |
| created_at | timestamptz | no | Recorded timestamp with explicit offset; preserve source dates separately. |
| created_by | text | no | Opaque authenticated actor/service reference; bootstrap/import authority must be independently evidenced. |
| authority_ref | text | no | Versioned approved purpose/instruction reference; a string does not create lawful authority. |
| retention_tag | text | no | Approved schedule/hold/restriction policy reference, no invented retention period. |
| record_version | integer | no | Positive optimistic version; immutable events retain version and supersession lineage. Minimum: 1. |
| batch_id | uuid | no | batch id; source-verified meaning and scope required. Scoped FK → source_batches. |
| source_locator | text | no | source locator; source-verified meaning and scope required. |
| record_sha256 | text | no | SHA-256 of exact bytes/versioned canonical serialisation; integrity, not truth or anonymisation. Format: sha256. |
| sealed_payload_ref | text | no | sealed payload ref; source-verified meaning and scope required. |

Unique: (insurer_id, batch_id, source_locator).
Index candidates: (insurer_id, created_at); (insurer_id, batch_id). Review actual query plans/cost, do not infer measured performance.
Checks: column/type/key/ownership constraints.

## evidence_items

Original evidence and separate derivative lineage; classification never proves truth. Domain: evidence. Retention: **RT-EVIDENCE** (owner approval TBD). Append-only history; corrections/compensation by new events.

Primary key: insurer_id, id.

| Column | PostgreSQL type | Nullable | Meaning / constraints |
|---|---|---|---|
| insurer_id | uuid | no | Explicit insurer ownership, derived from authenticated scope, never a client-selected tenant header. |
| id | uuid | no | Immutable opaque random identifier; never an SA ID, account, email or derived sensitive primary key. |
| created_at | timestamptz | no | Recorded timestamp with explicit offset; preserve source dates separately. |
| created_by | text | no | Opaque authenticated actor/service reference; bootstrap/import authority must be independently evidenced. |
| authority_ref | text | no | Versioned approved purpose/instruction reference; a string does not create lawful authority. |
| retention_tag | text | no | Approved schedule/hold/restriction policy reference, no invented retention period. |
| record_version | integer | no | Positive optimistic version; immutable events retain version and supersession lineage. Minimum: 1. |
| claim_id | uuid | no | claim id; source-verified meaning and scope required. Scoped FK → claims. |
| source_record_id | uuid | no | source record id; source-verified meaning and scope required. Scoped FK → source_records. |
| original_sha256 | text | no | SHA-256 of exact bytes/versioned canonical serialisation; integrity, not truth or anonymisation. Format: sha256. |
| original_object_ref | text | no | original object ref; source-verified meaning and scope required. |
| evidence_class | text | no | evidence class; source-verified meaning and scope required. Allowed: Verified Fact, Documented Allegation, Inference, Hypothesis, Unknown. |
| supersedes_id | uuid | yes | supersedes id; source-verified meaning and scope required. Scoped FK → evidence_items. |

Unique: primary key only.
Index candidates: (insurer_id, created_at); (insurer_id, claim_id); (insurer_id, source_record_id); (insurer_id, supersedes_id). Review actual query plans/cost, do not infer measured performance.
Checks: column/type/key/ownership constraints.

## claim_documents

Required-document role links to sealed evidence, not duplicate original storage. Domain: evidence. Retention: **RT-EVIDENCE** (owner approval TBD). Versioned projection; restriction/tombstone is not erasure proof.

Primary key: insurer_id, id.

| Column | PostgreSQL type | Nullable | Meaning / constraints |
|---|---|---|---|
| insurer_id | uuid | no | Explicit insurer ownership, derived from authenticated scope, never a client-selected tenant header. |
| id | uuid | no | Immutable opaque random identifier; never an SA ID, account, email or derived sensitive primary key. |
| created_at | timestamptz | no | Recorded timestamp with explicit offset; preserve source dates separately. |
| created_by | text | no | Opaque authenticated actor/service reference; bootstrap/import authority must be independently evidenced. |
| authority_ref | text | no | Versioned approved purpose/instruction reference; a string does not create lawful authority. |
| retention_tag | text | no | Approved schedule/hold/restriction policy reference, no invented retention period. |
| record_version | integer | no | Positive optimistic version; immutable events retain version and supersession lineage. Minimum: 1. |
| updated_at | timestamptz | no | updated at; source-verified meaning and scope required. |
| restricted_at | timestamptz | yes | restricted at; source-verified meaning and scope required. |
| deleted_at | timestamptz | yes | Logical restriction/tombstone only; not proof of erasure or permission to delete held evidence. |
| claim_id | uuid | no | claim id; source-verified meaning and scope required. Scoped FK → claims. |
| evidence_id | uuid | no | evidence id; source-verified meaning and scope required. Scoped FK → evidence_items. |
| document_kind | text | no | document kind; source-verified meaning and scope required. |

Unique: (insurer_id, claim_id, evidence_id, document_kind).
Index candidates: (insurer_id, created_at); (insurer_id, claim_id); (insurer_id, evidence_id). Review actual query plans/cost, do not infer measured performance.
Checks: column/type/key/ownership constraints.

## custody_events

Immutable acquisition/read/transfer/redaction/version custody receipt. Domain: evidence. Retention: **RT-EVIDENCE** (owner approval TBD). Append-only history; corrections/compensation by new events.

Primary key: insurer_id, id.

| Column | PostgreSQL type | Nullable | Meaning / constraints |
|---|---|---|---|
| insurer_id | uuid | no | Explicit insurer ownership, derived from authenticated scope, never a client-selected tenant header. |
| id | uuid | no | Immutable opaque random identifier; never an SA ID, account, email or derived sensitive primary key. |
| created_at | timestamptz | no | Recorded timestamp with explicit offset; preserve source dates separately. |
| created_by | text | no | Opaque authenticated actor/service reference; bootstrap/import authority must be independently evidenced. |
| authority_ref | text | no | Versioned approved purpose/instruction reference; a string does not create lawful authority. |
| retention_tag | text | no | Approved schedule/hold/restriction policy reference, no invented retention period. |
| record_version | integer | no | Positive optimistic version; immutable events retain version and supersession lineage. Minimum: 1. |
| evidence_id | uuid | no | evidence id; source-verified meaning and scope required. Scoped FK → evidence_items. |
| actor_user_id | uuid | no | actor user id; source-verified meaning and scope required. Scoped FK → users. |
| event_kind | text | no | event kind; source-verified meaning and scope required. Allowed: acquire, read, transfer, annotate, redact, disclose, restrict. |
| occurred_at | timestamptz | no | occurred at; source-verified meaning and scope required. |
| event_sha256 | text | no | SHA-256 of exact bytes/versioned canonical serialisation; integrity, not truth or anonymisation. Format: sha256. |
| previous_sha256 | text | yes | SHA-256 of exact bytes/versioned canonical serialisation; integrity, not truth or anonymisation. Format: sha256. |
| authority_and_location_ref | text | no | authority and location ref; source-verified meaning and scope required. |

Unique: primary key only.
Index candidates: (insurer_id, created_at); (insurer_id, evidence_id); (insurer_id, actor_user_id). Review actual query plans/cost, do not infer measured performance.
Checks: column/type/key/ownership constraints.

## extractions

Immutable untrusted parser/media/ASR/annotation output with exact method and location. Domain: evidence. Retention: **RT-DERIVED** (owner approval TBD). Append-only history; corrections/compensation by new events.

Primary key: insurer_id, id.

| Column | PostgreSQL type | Nullable | Meaning / constraints |
|---|---|---|---|
| insurer_id | uuid | no | Explicit insurer ownership, derived from authenticated scope, never a client-selected tenant header. |
| id | uuid | no | Immutable opaque random identifier; never an SA ID, account, email or derived sensitive primary key. |
| created_at | timestamptz | no | Recorded timestamp with explicit offset; preserve source dates separately. |
| created_by | text | no | Opaque authenticated actor/service reference; bootstrap/import authority must be independently evidenced. |
| authority_ref | text | no | Versioned approved purpose/instruction reference; a string does not create lawful authority. |
| retention_tag | text | no | Approved schedule/hold/restriction policy reference, no invented retention period. |
| record_version | integer | no | Positive optimistic version; immutable events retain version and supersession lineage. Minimum: 1. |
| evidence_id | uuid | no | evidence id; source-verified meaning and scope required. Scoped FK → evidence_items. |
| version_id | uuid | no | version id; source-verified meaning and scope required. Scoped FK → versions. |
| output_object_ref | text | no | output object ref; source-verified meaning and scope required. |
| output_sha256 | text | no | SHA-256 of exact bytes/versioned canonical serialisation; integrity, not truth or anonymisation. Format: sha256. |
| source_locator | text | no | source locator; source-verified meaning and scope required. |
| review_status | text | no | review status; source-verified meaning and scope required. Allowed: unreviewed, accepted, corrected, rejected. |

Unique: primary key only.
Index candidates: (insurer_id, created_at); (insurer_id, evidence_id); (insurer_id, version_id). Review actual query plans/cost, do not infer measured performance.
Checks: column/type/key/ownership constraints.

## transaction_identities

Canonical economic identity resolved across aliases/imports; not claim/finding/event ID. Domain: finance. Retention: **RT-FINANCE** (owner approval TBD). Append-only history; corrections/compensation by new events.

Primary key: insurer_id, id.

| Column | PostgreSQL type | Nullable | Meaning / constraints |
|---|---|---|---|
| insurer_id | uuid | no | Explicit insurer ownership, derived from authenticated scope, never a client-selected tenant header. |
| id | uuid | no | Immutable opaque random identifier; never an SA ID, account, email or derived sensitive primary key. |
| created_at | timestamptz | no | Recorded timestamp with explicit offset; preserve source dates separately. |
| created_by | text | no | Opaque authenticated actor/service reference; bootstrap/import authority must be independently evidenced. |
| authority_ref | text | no | Versioned approved purpose/instruction reference; a string does not create lawful authority. |
| retention_tag | text | no | Approved schedule/hold/restriction policy reference, no invented retention period. |
| record_version | integer | no | Positive optimistic version; immutable events retain version and supersession lineage. Minimum: 1. |
| direction | text | no | direction; source-verified meaning and scope required. Allowed: outgoing, incoming. |
| source_namespace | text | no | source namespace; source-verified meaning and scope required. |
| canonical_reference | text | no | canonical reference; source-verified meaning and scope required. |
| currency | text | no | currency; source-verified meaning and scope required. Format: currency. |
| principal_minor | bigint | no | Integer minor units as decimal string in JSON; never binary floating point or unknown-as-zero. Minimum: 0. |
| source_record_id | uuid | no | source record id; source-verified meaning and scope required. Scoped FK → source_records. |

Unique: (insurer_id, direction, source_namespace, canonical_reference).
Index candidates: (insurer_id, created_at); (insurer_id, source_record_id). Review actual query plans/cost, do not infer measured performance.
Checks: column/type/key/ownership constraints.

## transaction_aliases

Immutable source alias to canonical transaction; collisions require reviewed resolution. Domain: finance. Retention: **RT-FINANCE** (owner approval TBD). Append-only history; corrections/compensation by new events.

Primary key: insurer_id, id.

| Column | PostgreSQL type | Nullable | Meaning / constraints |
|---|---|---|---|
| insurer_id | uuid | no | Explicit insurer ownership, derived from authenticated scope, never a client-selected tenant header. |
| id | uuid | no | Immutable opaque random identifier; never an SA ID, account, email or derived sensitive primary key. |
| created_at | timestamptz | no | Recorded timestamp with explicit offset; preserve source dates separately. |
| created_by | text | no | Opaque authenticated actor/service reference; bootstrap/import authority must be independently evidenced. |
| authority_ref | text | no | Versioned approved purpose/instruction reference; a string does not create lawful authority. |
| retention_tag | text | no | Approved schedule/hold/restriction policy reference, no invented retention period. |
| record_version | integer | no | Positive optimistic version; immutable events retain version and supersession lineage. Minimum: 1. |
| transaction_id | uuid | no | transaction id; source-verified meaning and scope required. Scoped FK → transaction_identities. |
| alias_namespace | text | no | alias namespace; source-verified meaning and scope required. |
| alias_reference | text | no | alias reference; source-verified meaning and scope required. |
| normalisation_version | text | no | normalisation version; source-verified meaning and scope required. |

Unique: (insurer_id, alias_namespace, alias_reference, normalisation_version).
Index candidates: (insurer_id, created_at); (insurer_id, transaction_id). Review actual query plans/cost, do not infer measured performance.
Checks: column/type/key/ownership constraints.

## payment_events

Outgoing payment/instruction/reversal facts; instruction never equals settlement. Domain: finance. Retention: **RT-FINANCE** (owner approval TBD). Append-only history; corrections/compensation by new events.

Primary key: insurer_id, id.

| Column | PostgreSQL type | Nullable | Meaning / constraints |
|---|---|---|---|
| insurer_id | uuid | no | Explicit insurer ownership, derived from authenticated scope, never a client-selected tenant header. |
| id | uuid | no | Immutable opaque random identifier; never an SA ID, account, email or derived sensitive primary key. |
| created_at | timestamptz | no | Recorded timestamp with explicit offset; preserve source dates separately. |
| created_by | text | no | Opaque authenticated actor/service reference; bootstrap/import authority must be independently evidenced. |
| authority_ref | text | no | Versioned approved purpose/instruction reference; a string does not create lawful authority. |
| retention_tag | text | no | Approved schedule/hold/restriction policy reference, no invented retention period. |
| record_version | integer | no | Positive optimistic version; immutable events retain version and supersession lineage. Minimum: 1. |
| claim_id | uuid | no | claim id; source-verified meaning and scope required. Scoped FK → claims. |
| transaction_id | uuid | no | transaction id; source-verified meaning and scope required. Scoped FK → transaction_identities. |
| event_kind | text | no | event kind; source-verified meaning and scope required. Allowed: instruction, settled, reversal. |
| amount_minor | bigint | no | Integer minor units as decimal string in JSON; never binary floating point or unknown-as-zero. Minimum: 0. |
| currency | text | no | currency; source-verified meaning and scope required. Format: currency. |
| source_event_key | text | no | source event key; source-verified meaning and scope required. |
| reverses_id | uuid | yes | reverses id; source-verified meaning and scope required. Scoped FK → payment_events. |
| occurred_at | timestamptz | no | occurred at; source-verified meaning and scope required. |

Unique: (insurer_id, transaction_id, source_event_key).
Index candidates: (insurer_id, created_at); (insurer_id, claim_id); (insurer_id, transaction_id); (insurer_id, reverses_id). Review actual query plans/cost, do not infer measured performance.
Checks: amount_minor > 0.

## loss_allocations

Unique reviewed incorrect principal allocation; multiple findings share it. Domain: finance. Retention: **RT-FINANCE** (owner approval TBD). Append-only history; corrections/compensation by new events.

Primary key: insurer_id, id.

| Column | PostgreSQL type | Nullable | Meaning / constraints |
|---|---|---|---|
| insurer_id | uuid | no | Explicit insurer ownership, derived from authenticated scope, never a client-selected tenant header. |
| id | uuid | no | Immutable opaque random identifier; never an SA ID, account, email or derived sensitive primary key. |
| created_at | timestamptz | no | Recorded timestamp with explicit offset; preserve source dates separately. |
| created_by | text | no | Opaque authenticated actor/service reference; bootstrap/import authority must be independently evidenced. |
| authority_ref | text | no | Versioned approved purpose/instruction reference; a string does not create lawful authority. |
| retention_tag | text | no | Approved schedule/hold/restriction policy reference, no invented retention period. |
| record_version | integer | no | Positive optimistic version; immutable events retain version and supersession lineage. Minimum: 1. |
| payment_event_id | uuid | no | payment event id; source-verified meaning and scope required. Scoped FK → payment_events. |
| incorrect_minor | bigint | no | Integer minor units as decimal string in JSON; never binary floating point or unknown-as-zero. Minimum: 0. |
| allocation_key | text | no | allocation key; source-verified meaning and scope required. |
| source_record_id | uuid | no | source record id; source-verified meaning and scope required. Scoped FK → source_records. |

Unique: (insurer_id, payment_event_id, allocation_key).
Index candidates: (insurer_id, created_at); (insurer_id, payment_event_id); (insurer_id, source_record_id). Review actual query plans/cost, do not infer measured performance.
Checks: incorrect_minor > 0.

## investigations

Human-owned investigation and next-step state, not a fraud verdict. Domain: investigation. Retention: **RT-CASE** (owner approval TBD). Versioned projection; restriction/tombstone is not erasure proof.

Primary key: insurer_id, id.

| Column | PostgreSQL type | Nullable | Meaning / constraints |
|---|---|---|---|
| insurer_id | uuid | no | Explicit insurer ownership, derived from authenticated scope, never a client-selected tenant header. |
| id | uuid | no | Immutable opaque random identifier; never an SA ID, account, email or derived sensitive primary key. |
| created_at | timestamptz | no | Recorded timestamp with explicit offset; preserve source dates separately. |
| created_by | text | no | Opaque authenticated actor/service reference; bootstrap/import authority must be independently evidenced. |
| authority_ref | text | no | Versioned approved purpose/instruction reference; a string does not create lawful authority. |
| retention_tag | text | no | Approved schedule/hold/restriction policy reference, no invented retention period. |
| record_version | integer | no | Positive optimistic version; immutable events retain version and supersession lineage. Minimum: 1. |
| updated_at | timestamptz | no | updated at; source-verified meaning and scope required. |
| restricted_at | timestamptz | yes | restricted at; source-verified meaning and scope required. |
| deleted_at | timestamptz | yes | Logical restriction/tombstone only; not proof of erasure or permission to delete held evidence. |
| claim_id | uuid | no | claim id; source-verified meaning and scope required. Scoped FK → claims. |
| owner_user_id | uuid | no | owner user id; source-verified meaning and scope required. Scoped FK → users. |
| status | text | no | status; source-verified meaning and scope required. Allowed: open, investigating, cleared, escalated, closed. |

Unique: primary key only.
Index candidates: (insurer_id, created_at); (insurer_id, claim_id); (insurer_id, owner_user_id). Review actual query plans/cost, do not infer measured performance.
Checks: column/type/key/ownership constraints.

## findings

Immutable explainable lead with sources, innocent alternatives and limits. Domain: investigation. Retention: **RT-CASE** (owner approval TBD). Append-only history; corrections/compensation by new events.

Primary key: insurer_id, id.

| Column | PostgreSQL type | Nullable | Meaning / constraints |
|---|---|---|---|
| insurer_id | uuid | no | Explicit insurer ownership, derived from authenticated scope, never a client-selected tenant header. |
| id | uuid | no | Immutable opaque random identifier; never an SA ID, account, email or derived sensitive primary key. |
| created_at | timestamptz | no | Recorded timestamp with explicit offset; preserve source dates separately. |
| created_by | text | no | Opaque authenticated actor/service reference; bootstrap/import authority must be independently evidenced. |
| authority_ref | text | no | Versioned approved purpose/instruction reference; a string does not create lawful authority. |
| retention_tag | text | no | Approved schedule/hold/restriction policy reference, no invented retention period. |
| record_version | integer | no | Positive optimistic version; immutable events retain version and supersession lineage. Minimum: 1. |
| investigation_id | uuid | no | investigation id; source-verified meaning and scope required. Scoped FK → investigations. |
| version_id | uuid | no | version id; source-verified meaning and scope required. Scoped FK → versions. |
| loss_allocation_id | uuid | yes | loss allocation id; source-verified meaning and scope required. Scoped FK → loss_allocations. |
| evidence_class | text | no | evidence class; source-verified meaning and scope required. Allowed: Verified Fact, Documented Allegation, Inference, Hypothesis, Unknown. |
| explanation_ref | text | no | explanation ref; source-verified meaning and scope required. |
| innocent_alternatives_ref | text | no | innocent alternatives ref; source-verified meaning and scope required. |
| limitations_ref | text | no | limitations ref; source-verified meaning and scope required. |

Unique: primary key only.
Index candidates: (insurer_id, created_at); (insurer_id, investigation_id); (insurer_id, version_id); (insurer_id, loss_allocation_id). Review actual query plans/cost, do not infer measured performance.
Checks: column/type/key/ownership constraints.

## finding_sources

Many findings can reference same evidence/source without multiplying loss. Domain: investigation. Retention: **RT-CASE** (owner approval TBD). Append-only history; corrections/compensation by new events.

Primary key: insurer_id, id.

| Column | PostgreSQL type | Nullable | Meaning / constraints |
|---|---|---|---|
| insurer_id | uuid | no | Explicit insurer ownership, derived from authenticated scope, never a client-selected tenant header. |
| id | uuid | no | Immutable opaque random identifier; never an SA ID, account, email or derived sensitive primary key. |
| created_at | timestamptz | no | Recorded timestamp with explicit offset; preserve source dates separately. |
| created_by | text | no | Opaque authenticated actor/service reference; bootstrap/import authority must be independently evidenced. |
| authority_ref | text | no | Versioned approved purpose/instruction reference; a string does not create lawful authority. |
| retention_tag | text | no | Approved schedule/hold/restriction policy reference, no invented retention period. |
| record_version | integer | no | Positive optimistic version; immutable events retain version and supersession lineage. Minimum: 1. |
| finding_id | uuid | no | finding id; source-verified meaning and scope required. Scoped FK → findings. |
| source_record_id | uuid | no | source record id; source-verified meaning and scope required. Scoped FK → source_records. |
| evidence_id | uuid | no | evidence id; source-verified meaning and scope required. Scoped FK → evidence_items. |

Unique: (insurer_id, finding_id, source_record_id, evidence_id).
Index candidates: (insurer_id, created_at); (insurer_id, finding_id); (insurer_id, source_record_id); (insurer_id, evidence_id). Review actual query plans/cost, do not infer measured performance.
Checks: column/type/key/ownership constraints.

## graph_nodes

Scoped derived node with explicit typed person/claim/evidence reference, no global identifier. Domain: investigation. Retention: **RT-DERIVED** (owner approval TBD). Versioned projection; restriction/tombstone is not erasure proof.

Primary key: insurer_id, id.

| Column | PostgreSQL type | Nullable | Meaning / constraints |
|---|---|---|---|
| insurer_id | uuid | no | Explicit insurer ownership, derived from authenticated scope, never a client-selected tenant header. |
| id | uuid | no | Immutable opaque random identifier; never an SA ID, account, email or derived sensitive primary key. |
| created_at | timestamptz | no | Recorded timestamp with explicit offset; preserve source dates separately. |
| created_by | text | no | Opaque authenticated actor/service reference; bootstrap/import authority must be independently evidenced. |
| authority_ref | text | no | Versioned approved purpose/instruction reference; a string does not create lawful authority. |
| retention_tag | text | no | Approved schedule/hold/restriction policy reference, no invented retention period. |
| record_version | integer | no | Positive optimistic version; immutable events retain version and supersession lineage. Minimum: 1. |
| updated_at | timestamptz | no | updated at; source-verified meaning and scope required. |
| restricted_at | timestamptz | yes | restricted at; source-verified meaning and scope required. |
| deleted_at | timestamptz | yes | Logical restriction/tombstone only; not proof of erasure or permission to delete held evidence. |
| investigation_id | uuid | no | investigation id; source-verified meaning and scope required. Scoped FK → investigations. |
| node_kind | text | no | node kind; source-verified meaning and scope required. |
| person_id | uuid | yes | person id; source-verified meaning and scope required. Scoped FK → person_refs. |
| claim_id | uuid | yes | claim id; source-verified meaning and scope required. Scoped FK → claims. |
| evidence_id | uuid | yes | evidence id; source-verified meaning and scope required. Scoped FK → evidence_items. |

Unique: primary key only.
Index candidates: (insurer_id, created_at); (insurer_id, investigation_id); (insurer_id, person_id); (insurer_id, claim_id); (insurer_id, evidence_id). Review actual query plans/cost, do not infer measured performance.
Checks: ((person_id IS NOT NULL)::integer + (claim_id IS NOT NULL)::integer + (evidence_id IS NOT NULL)::integer) = 1.

## graph_edges

Sourced scoped relationship edge; endpoints must share investigation. Domain: investigation. Retention: **RT-DERIVED** (owner approval TBD). Versioned projection; restriction/tombstone is not erasure proof.

Primary key: insurer_id, id.

| Column | PostgreSQL type | Nullable | Meaning / constraints |
|---|---|---|---|
| insurer_id | uuid | no | Explicit insurer ownership, derived from authenticated scope, never a client-selected tenant header. |
| id | uuid | no | Immutable opaque random identifier; never an SA ID, account, email or derived sensitive primary key. |
| created_at | timestamptz | no | Recorded timestamp with explicit offset; preserve source dates separately. |
| created_by | text | no | Opaque authenticated actor/service reference; bootstrap/import authority must be independently evidenced. |
| authority_ref | text | no | Versioned approved purpose/instruction reference; a string does not create lawful authority. |
| retention_tag | text | no | Approved schedule/hold/restriction policy reference, no invented retention period. |
| record_version | integer | no | Positive optimistic version; immutable events retain version and supersession lineage. Minimum: 1. |
| updated_at | timestamptz | no | updated at; source-verified meaning and scope required. |
| restricted_at | timestamptz | yes | restricted at; source-verified meaning and scope required. |
| deleted_at | timestamptz | yes | Logical restriction/tombstone only; not proof of erasure or permission to delete held evidence. |
| investigation_id | uuid | no | investigation id; source-verified meaning and scope required. Scoped FK → investigations. |
| from_node_id | uuid | no | from node id; source-verified meaning and scope required. Scoped FK → graph_nodes. |
| to_node_id | uuid | no | to node id; source-verified meaning and scope required. Scoped FK → graph_nodes. |
| source_record_id | uuid | no | source record id; source-verified meaning and scope required. Scoped FK → source_records. |
| relationship_kind | text | no | relationship kind; source-verified meaning and scope required. |

Unique: primary key only.
Index candidates: (insurer_id, created_at); (insurer_id, investigation_id); (insurer_id, from_node_id); (insurer_id, to_node_id); (insurer_id, source_record_id). Review actual query plans/cost, do not infer measured performance.
Checks: column/type/key/ownership constraints.

## review_decisions

Append-only meaningful human decision, source/evidence version and reason. Domain: review. Retention: **RT-CASE** (owner approval TBD). Append-only history; corrections/compensation by new events.

Primary key: insurer_id, id.

| Column | PostgreSQL type | Nullable | Meaning / constraints |
|---|---|---|---|
| insurer_id | uuid | no | Explicit insurer ownership, derived from authenticated scope, never a client-selected tenant header. |
| id | uuid | no | Immutable opaque random identifier; never an SA ID, account, email or derived sensitive primary key. |
| created_at | timestamptz | no | Recorded timestamp with explicit offset; preserve source dates separately. |
| created_by | text | no | Opaque authenticated actor/service reference; bootstrap/import authority must be independently evidenced. |
| authority_ref | text | no | Versioned approved purpose/instruction reference; a string does not create lawful authority. |
| retention_tag | text | no | Approved schedule/hold/restriction policy reference, no invented retention period. |
| record_version | integer | no | Positive optimistic version; immutable events retain version and supersession lineage. Minimum: 1. |
| claim_id | uuid | no | claim id; source-verified meaning and scope required. Scoped FK → claims. |
| reviewer_user_id | uuid | no | reviewer user id; source-verified meaning and scope required. Scoped FK → users. |
| evidence_id | uuid | no | evidence id; source-verified meaning and scope required. Scoped FK → evidence_items. |
| decision | text | no | decision; source-verified meaning and scope required. Allowed: accept, reject, escalate, correct. |
| rationale_ref | text | no | rationale ref; source-verified meaning and scope required. |
| supersedes_id | uuid | yes | supersedes id; source-verified meaning and scope required. Scoped FK → review_decisions. |

Unique: primary key only.
Index candidates: (insurer_id, created_at); (insurer_id, claim_id); (insurer_id, reviewer_user_id); (insurer_id, evidence_id); (insurer_id, supersedes_id). Review actual query plans/cost, do not infer measured performance.
Checks: column/type/key/ownership constraints.

## approvals

Independent named maker/checker scoped to exact object/version/digest, not body labels. Domain: review. Retention: **RT-CASE** (owner approval TBD). Append-only history; corrections/compensation by new events.

Primary key: insurer_id, id.

| Column | PostgreSQL type | Nullable | Meaning / constraints |
|---|---|---|---|
| insurer_id | uuid | no | Explicit insurer ownership, derived from authenticated scope, never a client-selected tenant header. |
| id | uuid | no | Immutable opaque random identifier; never an SA ID, account, email or derived sensitive primary key. |
| created_at | timestamptz | no | Recorded timestamp with explicit offset; preserve source dates separately. |
| created_by | text | no | Opaque authenticated actor/service reference; bootstrap/import authority must be independently evidenced. |
| authority_ref | text | no | Versioned approved purpose/instruction reference; a string does not create lawful authority. |
| retention_tag | text | no | Approved schedule/hold/restriction policy reference, no invented retention period. |
| record_version | integer | no | Positive optimistic version; immutable events retain version and supersession lineage. Minimum: 1. |
| claim_id | uuid | no | claim id; source-verified meaning and scope required. Scoped FK → claims. |
| maker_user_id | uuid | no | maker user id; source-verified meaning and scope required. Scoped FK → users. |
| checker_user_id | uuid | no | checker user id; source-verified meaning and scope required. Scoped FK → users. |
| target_kind | text | no | target kind; source-verified meaning and scope required. |
| target_id | uuid | no | target id; source-verified meaning and scope required. |
| target_sha256 | text | no | SHA-256 of exact bytes/versioned canonical serialisation; integrity, not truth or anonymisation. Format: sha256. |
| delegation_ref | text | no | delegation ref; source-verified meaning and scope required. |
| decision | text | no | decision; source-verified meaning and scope required. Allowed: approve, reject. |
| expires_at | timestamptz | no | expires at; source-verified meaning and scope required. |

Unique: primary key only.
Index candidates: (insurer_id, created_at); (insurer_id, claim_id); (insurer_id, maker_user_id); (insurer_id, checker_user_id). Review actual query plans/cost, do not infer measured performance.
Checks: maker_user_id <> checker_user_id.

## adverse_actions

Approved proposal/application history under claim authority; no automatic score effect. Domain: review. Retention: **RT-CASE** (owner approval TBD). Versioned projection; restriction/tombstone is not erasure proof.

Primary key: insurer_id, id.

| Column | PostgreSQL type | Nullable | Meaning / constraints |
|---|---|---|---|
| insurer_id | uuid | no | Explicit insurer ownership, derived from authenticated scope, never a client-selected tenant header. |
| id | uuid | no | Immutable opaque random identifier; never an SA ID, account, email or derived sensitive primary key. |
| created_at | timestamptz | no | Recorded timestamp with explicit offset; preserve source dates separately. |
| created_by | text | no | Opaque authenticated actor/service reference; bootstrap/import authority must be independently evidenced. |
| authority_ref | text | no | Versioned approved purpose/instruction reference; a string does not create lawful authority. |
| retention_tag | text | no | Approved schedule/hold/restriction policy reference, no invented retention period. |
| record_version | integer | no | Positive optimistic version; immutable events retain version and supersession lineage. Minimum: 1. |
| updated_at | timestamptz | no | updated at; source-verified meaning and scope required. |
| restricted_at | timestamptz | yes | restricted at; source-verified meaning and scope required. |
| deleted_at | timestamptz | yes | Logical restriction/tombstone only; not proof of erasure or permission to delete held evidence. |
| claim_id | uuid | no | claim id; source-verified meaning and scope required. Scoped FK → claims. |
| review_decision_id | uuid | no | review decision id; source-verified meaning and scope required. Scoped FK → review_decisions. |
| approval_id | uuid | yes | approval id; source-verified meaning and scope required. Scoped FK → approvals. |
| action | text | no | action; source-verified meaning and scope required. Allowed: hold, decline, reduce. |
| status | text | no | status; source-verified meaning and scope required. Allowed: proposed, active, rejected, reversed. |
| approved_minor | bigint | yes | Integer minor units as decimal string in JSON; never binary floating point or unknown-as-zero. Minimum: 0. |

Unique: primary key only.
Index candidates: (insurer_id, created_at); (insurer_id, claim_id); (insurer_id, review_decision_id); (insurer_id, approval_id). Review actual query plans/cost, do not infer measured performance.
Checks: column/type/key/ownership constraints.

## appeals

Representations and independent reviewer/action linkage; no automatic payment on overturn. Domain: review. Retention: **RT-CASE** (owner approval TBD). Versioned projection; restriction/tombstone is not erasure proof.

Primary key: insurer_id, id.

| Column | PostgreSQL type | Nullable | Meaning / constraints |
|---|---|---|---|
| insurer_id | uuid | no | Explicit insurer ownership, derived from authenticated scope, never a client-selected tenant header. |
| id | uuid | no | Immutable opaque random identifier; never an SA ID, account, email or derived sensitive primary key. |
| created_at | timestamptz | no | Recorded timestamp with explicit offset; preserve source dates separately. |
| created_by | text | no | Opaque authenticated actor/service reference; bootstrap/import authority must be independently evidenced. |
| authority_ref | text | no | Versioned approved purpose/instruction reference; a string does not create lawful authority. |
| retention_tag | text | no | Approved schedule/hold/restriction policy reference, no invented retention period. |
| record_version | integer | no | Positive optimistic version; immutable events retain version and supersession lineage. Minimum: 1. |
| updated_at | timestamptz | no | updated at; source-verified meaning and scope required. |
| restricted_at | timestamptz | yes | restricted at; source-verified meaning and scope required. |
| deleted_at | timestamptz | yes | Logical restriction/tombstone only; not proof of erasure or permission to delete held evidence. |
| claim_id | uuid | no | claim id; source-verified meaning and scope required. Scoped FK → claims. |
| adverse_action_id | uuid | no | adverse action id; source-verified meaning and scope required. Scoped FK → adverse_actions. |
| claimant_id | uuid | no | claimant id; source-verified meaning and scope required. Scoped FK → claimants. |
| reviewer_user_id | uuid | yes | reviewer user id; source-verified meaning and scope required. Scoped FK → users. |
| status | text | no | status; source-verified meaning and scope required. Allowed: received, under_review, upheld, overturned. |
| representation_ref | text | no | representation ref; source-verified meaning and scope required. |

Unique: primary key only.
Index candidates: (insurer_id, created_at); (insurer_id, claim_id); (insurer_id, adverse_action_id); (insurer_id, claimant_id); (insurer_id, reviewer_user_id). Review actual query plans/cost, do not infer measured performance.
Checks: column/type/key/ownership constraints.

## recovery_cases

Human/legal scoped pursuit and valuation status separate from cash. Domain: recovery. Retention: **RT-CASE** (owner approval TBD). Versioned projection; restriction/tombstone is not erasure proof.

Primary key: insurer_id, id.

| Column | PostgreSQL type | Nullable | Meaning / constraints |
|---|---|---|---|
| insurer_id | uuid | no | Explicit insurer ownership, derived from authenticated scope, never a client-selected tenant header. |
| id | uuid | no | Immutable opaque random identifier; never an SA ID, account, email or derived sensitive primary key. |
| created_at | timestamptz | no | Recorded timestamp with explicit offset; preserve source dates separately. |
| created_by | text | no | Opaque authenticated actor/service reference; bootstrap/import authority must be independently evidenced. |
| authority_ref | text | no | Versioned approved purpose/instruction reference; a string does not create lawful authority. |
| retention_tag | text | no | Approved schedule/hold/restriction policy reference, no invented retention period. |
| record_version | integer | no | Positive optimistic version; immutable events retain version and supersession lineage. Minimum: 1. |
| updated_at | timestamptz | no | updated at; source-verified meaning and scope required. |
| restricted_at | timestamptz | yes | restricted at; source-verified meaning and scope required. |
| deleted_at | timestamptz | yes | Logical restriction/tombstone only; not proof of erasure or permission to delete held evidence. |
| claim_id | uuid | no | claim id; source-verified meaning and scope required. Scoped FK → claims. |
| investigation_id | uuid | no | investigation id; source-verified meaning and scope required. Scoped FK → investigations. |
| status | text | no | status; source-verified meaning and scope required. Allowed: open, investigating, pending_approval, pursuing, closed_recovered, closed_written_off. |
| route_ref | text | yes | route ref; source-verified meaning and scope required. |

Unique: primary key only.
Index candidates: (insurer_id, created_at); (insurer_id, claim_id); (insurer_id, investigation_id). Review actual query plans/cost, do not infer measured performance.
Checks: column/type/key/ownership constraints.

## recovery_demands

Unique draft/issued/withdrawn demand with reviewed document and authority. Domain: recovery. Retention: **RT-LEGAL** (owner approval TBD). Append-only history; corrections/compensation by new events.

Primary key: insurer_id, id.

| Column | PostgreSQL type | Nullable | Meaning / constraints |
|---|---|---|---|
| insurer_id | uuid | no | Explicit insurer ownership, derived from authenticated scope, never a client-selected tenant header. |
| id | uuid | no | Immutable opaque random identifier; never an SA ID, account, email or derived sensitive primary key. |
| created_at | timestamptz | no | Recorded timestamp with explicit offset; preserve source dates separately. |
| created_by | text | no | Opaque authenticated actor/service reference; bootstrap/import authority must be independently evidenced. |
| authority_ref | text | no | Versioned approved purpose/instruction reference; a string does not create lawful authority. |
| retention_tag | text | no | Approved schedule/hold/restriction policy reference, no invented retention period. |
| record_version | integer | no | Positive optimistic version; immutable events retain version and supersession lineage. Minimum: 1. |
| recovery_case_id | uuid | no | recovery case id; source-verified meaning and scope required. Scoped FK → recovery_cases. |
| approval_id | uuid | yes | approval id; source-verified meaning and scope required. Scoped FK → approvals. |
| demand_key | text | no | demand key; source-verified meaning and scope required. |
| principal_minor | bigint | no | Integer minor units as decimal string in JSON; never binary floating point or unknown-as-zero. Minimum: 0. |
| currency | text | no | currency; source-verified meaning and scope required. Format: currency. |
| status | text | no | status; source-verified meaning and scope required. Allowed: draft, approved, issued, withdrawn. |
| document_object_ref | text | no | document object ref; source-verified meaning and scope required. |
| issuance_evidence_ref | text | yes | issuance evidence ref; source-verified meaning and scope required. |

Unique: (insurer_id, recovery_case_id, demand_key).
Index candidates: (insurer_id, created_at); (insurer_id, recovery_case_id); (insurer_id, approval_id). Review actual query plans/cost, do not infer measured performance.
Checks: column/type/key/ownership constraints.

## recovery_receipts

One incoming economic transaction per evidenced receipt; cannot be rebooked with new event ID. Domain: finance. Retention: **RT-FINANCE** (owner approval TBD). Append-only history; corrections/compensation by new events.

Primary key: insurer_id, id.

| Column | PostgreSQL type | Nullable | Meaning / constraints |
|---|---|---|---|
| insurer_id | uuid | no | Explicit insurer ownership, derived from authenticated scope, never a client-selected tenant header. |
| id | uuid | no | Immutable opaque random identifier; never an SA ID, account, email or derived sensitive primary key. |
| created_at | timestamptz | no | Recorded timestamp with explicit offset; preserve source dates separately. |
| created_by | text | no | Opaque authenticated actor/service reference; bootstrap/import authority must be independently evidenced. |
| authority_ref | text | no | Versioned approved purpose/instruction reference; a string does not create lawful authority. |
| retention_tag | text | no | Approved schedule/hold/restriction policy reference, no invented retention period. |
| record_version | integer | no | Positive optimistic version; immutable events retain version and supersession lineage. Minimum: 1. |
| recovery_case_id | uuid | no | recovery case id; source-verified meaning and scope required. Scoped FK → recovery_cases. |
| transaction_id | uuid | no | transaction id; source-verified meaning and scope required. Scoped FK → transaction_identities. |
| amount_minor | bigint | no | Integer minor units as decimal string in JSON; never binary floating point or unknown-as-zero. Minimum: 0. |
| currency | text | no | currency; source-verified meaning and scope required. Format: currency. |
| source_record_id | uuid | no | source record id; source-verified meaning and scope required. Scoped FK → source_records. |

Unique: (insurer_id, transaction_id).
Index candidates: (insurer_id, created_at); (insurer_id, recovery_case_id); (insurer_id, transaction_id); (insurer_id, source_record_id). Review actual query plans/cost, do not infer measured performance.
Checks: amount_minor > 0.

## receipt_allocations

Unique allocations of a receipt to verified incorrect principal; aggregate caps mandatory. Domain: finance. Retention: **RT-FINANCE** (owner approval TBD). Append-only history; corrections/compensation by new events.

Primary key: insurer_id, id.

| Column | PostgreSQL type | Nullable | Meaning / constraints |
|---|---|---|---|
| insurer_id | uuid | no | Explicit insurer ownership, derived from authenticated scope, never a client-selected tenant header. |
| id | uuid | no | Immutable opaque random identifier; never an SA ID, account, email or derived sensitive primary key. |
| created_at | timestamptz | no | Recorded timestamp with explicit offset; preserve source dates separately. |
| created_by | text | no | Opaque authenticated actor/service reference; bootstrap/import authority must be independently evidenced. |
| authority_ref | text | no | Versioned approved purpose/instruction reference; a string does not create lawful authority. |
| retention_tag | text | no | Approved schedule/hold/restriction policy reference, no invented retention period. |
| record_version | integer | no | Positive optimistic version; immutable events retain version and supersession lineage. Minimum: 1. |
| receipt_id | uuid | no | receipt id; source-verified meaning and scope required. Scoped FK → recovery_receipts. |
| loss_allocation_id | uuid | no | loss allocation id; source-verified meaning and scope required. Scoped FK → loss_allocations. |
| amount_minor | bigint | no | Integer minor units as decimal string in JSON; never binary floating point or unknown-as-zero. Minimum: 0. |

Unique: (insurer_id, receipt_id, loss_allocation_id).
Index candidates: (insurer_id, created_at); (insurer_id, receipt_id); (insurer_id, loss_allocation_id). Review actual query plans/cost, do not infer measured performance.
Checks: amount_minor > 0.

## bank_transactions

Distinct original bank transaction identity; no caller-cleared assertion as proof. Domain: finance. Retention: **RT-FINANCE** (owner approval TBD). Append-only history; corrections/compensation by new events.

Primary key: insurer_id, id.

| Column | PostgreSQL type | Nullable | Meaning / constraints |
|---|---|---|---|
| insurer_id | uuid | no | Explicit insurer ownership, derived from authenticated scope, never a client-selected tenant header. |
| id | uuid | no | Immutable opaque random identifier; never an SA ID, account, email or derived sensitive primary key. |
| created_at | timestamptz | no | Recorded timestamp with explicit offset; preserve source dates separately. |
| created_by | text | no | Opaque authenticated actor/service reference; bootstrap/import authority must be independently evidenced. |
| authority_ref | text | no | Versioned approved purpose/instruction reference; a string does not create lawful authority. |
| retention_tag | text | no | Approved schedule/hold/restriction policy reference, no invented retention period. |
| record_version | integer | no | Positive optimistic version; immutable events retain version and supersession lineage. Minimum: 1. |
| transaction_id | uuid | no | transaction id; source-verified meaning and scope required. Scoped FK → transaction_identities. |
| source_record_id | uuid | no | source record id; source-verified meaning and scope required. Scoped FK → source_records. |
| statement_sha256 | text | no | SHA-256 of exact bytes/versioned canonical serialisation; integrity, not truth or anonymisation. Format: sha256. |
| bank_line_locator | text | no | bank line locator; source-verified meaning and scope required. |
| amount_minor | bigint | no | Integer minor units as decimal string in JSON; never binary floating point or unknown-as-zero. Minimum: 0. |
| currency | text | no | currency; source-verified meaning and scope required. Format: currency. |

Unique: (insurer_id, transaction_id).
Index candidates: (insurer_id, created_at); (insurer_id, transaction_id); (insurer_id, source_record_id). Review actual query plans/cost, do not infer measured performance.
Checks: column/type/key/ownership constraints.

## reconciliations

Independent bank/receipt match allocation, not an unreviewed suggestion. Domain: finance. Retention: **RT-FINANCE** (owner approval TBD). Append-only history; corrections/compensation by new events.

Primary key: insurer_id, id.

| Column | PostgreSQL type | Nullable | Meaning / constraints |
|---|---|---|---|
| insurer_id | uuid | no | Explicit insurer ownership, derived from authenticated scope, never a client-selected tenant header. |
| id | uuid | no | Immutable opaque random identifier; never an SA ID, account, email or derived sensitive primary key. |
| created_at | timestamptz | no | Recorded timestamp with explicit offset; preserve source dates separately. |
| created_by | text | no | Opaque authenticated actor/service reference; bootstrap/import authority must be independently evidenced. |
| authority_ref | text | no | Versioned approved purpose/instruction reference; a string does not create lawful authority. |
| retention_tag | text | no | Approved schedule/hold/restriction policy reference, no invented retention period. |
| record_version | integer | no | Positive optimistic version; immutable events retain version and supersession lineage. Minimum: 1. |
| receipt_id | uuid | no | receipt id; source-verified meaning and scope required. Scoped FK → recovery_receipts. |
| bank_transaction_id | uuid | no | bank transaction id; source-verified meaning and scope required. Scoped FK → bank_transactions. |
| approval_id | uuid | no | approval id; source-verified meaning and scope required. Scoped FK → approvals. |
| amount_minor | bigint | no | Integer minor units as decimal string in JSON; never binary floating point or unknown-as-zero. Minimum: 0. |
| status | text | no | status; source-verified meaning and scope required. Allowed: proposed, cleared, reversed. |

Unique: (insurer_id, receipt_id, bank_transaction_id).
Index candidates: (insurer_id, created_at); (insurer_id, receipt_id); (insurer_id, bank_transaction_id); (insurer_id, approval_id). Review actual query plans/cost, do not infer measured performance.
Checks: amount_minor > 0.

## cost_events

Actual attributable cost/fee principal separate from gross cash; no default contract rate. Domain: finance. Retention: **RT-FINANCE** (owner approval TBD). Append-only history; corrections/compensation by new events.

Primary key: insurer_id, id.

| Column | PostgreSQL type | Nullable | Meaning / constraints |
|---|---|---|---|
| insurer_id | uuid | no | Explicit insurer ownership, derived from authenticated scope, never a client-selected tenant header. |
| id | uuid | no | Immutable opaque random identifier; never an SA ID, account, email or derived sensitive primary key. |
| created_at | timestamptz | no | Recorded timestamp with explicit offset; preserve source dates separately. |
| created_by | text | no | Opaque authenticated actor/service reference; bootstrap/import authority must be independently evidenced. |
| authority_ref | text | no | Versioned approved purpose/instruction reference; a string does not create lawful authority. |
| retention_tag | text | no | Approved schedule/hold/restriction policy reference, no invented retention period. |
| record_version | integer | no | Positive optimistic version; immutable events retain version and supersession lineage. Minimum: 1. |
| claim_id | uuid | no | claim id; source-verified meaning and scope required. Scoped FK → claims. |
| source_record_id | uuid | no | source record id; source-verified meaning and scope required. Scoped FK → source_records. |
| cost_key | text | no | cost key; source-verified meaning and scope required. |
| amount_minor | bigint | no | Integer minor units as decimal string in JSON; never binary floating point or unknown-as-zero. Minimum: 0. |
| currency | text | no | currency; source-verified meaning and scope required. Format: currency. |
| agreed_rate | numeric(18,8) | yes | Decimal rate string with explicit approved basis; null means unagreed, never sample default. Minimum: 0. Maximum: 1. |

Unique: (insurer_id, claim_id, cost_key).
Index candidates: (insurer_id, created_at); (insurer_id, claim_id); (insurer_id, source_record_id). Review actual query plans/cost, do not infer measured performance.
Checks: column/type/key/ownership constraints.

## financial_recognitions

Approved prevented/reconciled recognition event; not a second economic ledger. Domain: finance. Retention: **RT-FINANCE** (owner approval TBD). Append-only history; corrections/compensation by new events.

Primary key: insurer_id, id.

| Column | PostgreSQL type | Nullable | Meaning / constraints |
|---|---|---|---|
| insurer_id | uuid | no | Explicit insurer ownership, derived from authenticated scope, never a client-selected tenant header. |
| id | uuid | no | Immutable opaque random identifier; never an SA ID, account, email or derived sensitive primary key. |
| created_at | timestamptz | no | Recorded timestamp with explicit offset; preserve source dates separately. |
| created_by | text | no | Opaque authenticated actor/service reference; bootstrap/import authority must be independently evidenced. |
| authority_ref | text | no | Versioned approved purpose/instruction reference; a string does not create lawful authority. |
| retention_tag | text | no | Approved schedule/hold/restriction policy reference, no invented retention period. |
| record_version | integer | no | Positive optimistic version; immutable events retain version and supersession lineage. Minimum: 1. |
| claim_id | uuid | no | claim id; source-verified meaning and scope required. Scoped FK → claims. |
| loss_allocation_id | uuid | yes | loss allocation id; source-verified meaning and scope required. Scoped FK → loss_allocations. |
| reconciliation_id | uuid | yes | reconciliation id; source-verified meaning and scope required. Scoped FK → reconciliations. |
| approval_id | uuid | no | approval id; source-verified meaning and scope required. Scoped FK → approvals. |
| kind | text | no | kind; source-verified meaning and scope required. Allowed: prevented, bank_reconciled, reversal. |
| recognition_key | text | no | recognition key; source-verified meaning and scope required. |
| amount_minor | bigint | no | Integer minor units as decimal string in JSON; never binary floating point or unknown-as-zero. Minimum: 0. |
| currency | text | no | currency; source-verified meaning and scope required. Format: currency. |
| reverses_id | uuid | yes | reverses id; source-verified meaning and scope required. Scoped FK → financial_recognitions. |

Unique: (insurer_id, recognition_key).
Index candidates: (insurer_id, created_at); (insurer_id, claim_id); (insurer_id, loss_allocation_id); (insurer_id, reconciliation_id); (insurer_id, approval_id); (insurer_id, reverses_id). Review actual query plans/cost, do not infer measured performance.
Checks: amount_minor > 0.

## consent_records

Scoped consent where applicable with notice/representation and withdrawal history, not sole lawful basis. Domain: privacy. Retention: **RT-PRIVACY** (owner approval TBD). Append-only history; corrections/compensation by new events.

Primary key: insurer_id, id.

| Column | PostgreSQL type | Nullable | Meaning / constraints |
|---|---|---|---|
| insurer_id | uuid | no | Explicit insurer ownership, derived from authenticated scope, never a client-selected tenant header. |
| id | uuid | no | Immutable opaque random identifier; never an SA ID, account, email or derived sensitive primary key. |
| created_at | timestamptz | no | Recorded timestamp with explicit offset; preserve source dates separately. |
| created_by | text | no | Opaque authenticated actor/service reference; bootstrap/import authority must be independently evidenced. |
| authority_ref | text | no | Versioned approved purpose/instruction reference; a string does not create lawful authority. |
| retention_tag | text | no | Approved schedule/hold/restriction policy reference, no invented retention period. |
| record_version | integer | no | Positive optimistic version; immutable events retain version and supersession lineage. Minimum: 1. |
| purpose_id | uuid | no | purpose id; source-verified meaning and scope required. Scoped FK → processing_purposes. |
| person_id | uuid | no | person id; source-verified meaning and scope required. Scoped FK → person_refs. |
| notice_version | text | no | notice version; source-verified meaning and scope required. |
| status | text | no | status; source-verified meaning and scope required. Allowed: captured, withdrawn, expired, disputed. |
| proof_object_ref | text | no | proof object ref; source-verified meaning and scope required. |
| supersedes_id | uuid | yes | supersedes id; source-verified meaning and scope required. Scoped FK → consent_records. |

Unique: primary key only.
Index candidates: (insurer_id, created_at); (insurer_id, purpose_id); (insurer_id, person_id); (insurer_id, supersedes_id). Review actual query plans/cost, do not infer measured performance.
Checks: column/type/key/ownership constraints.

## dsr_requests

Verified request/representation and fulfilment record; completion not proof of erasure. Domain: privacy. Retention: **RT-PRIVACY** (owner approval TBD). Versioned projection; restriction/tombstone is not erasure proof.

Primary key: insurer_id, id.

| Column | PostgreSQL type | Nullable | Meaning / constraints |
|---|---|---|---|
| insurer_id | uuid | no | Explicit insurer ownership, derived from authenticated scope, never a client-selected tenant header. |
| id | uuid | no | Immutable opaque random identifier; never an SA ID, account, email or derived sensitive primary key. |
| created_at | timestamptz | no | Recorded timestamp with explicit offset; preserve source dates separately. |
| created_by | text | no | Opaque authenticated actor/service reference; bootstrap/import authority must be independently evidenced. |
| authority_ref | text | no | Versioned approved purpose/instruction reference; a string does not create lawful authority. |
| retention_tag | text | no | Approved schedule/hold/restriction policy reference, no invented retention period. |
| record_version | integer | no | Positive optimistic version; immutable events retain version and supersession lineage. Minimum: 1. |
| updated_at | timestamptz | no | updated at; source-verified meaning and scope required. |
| restricted_at | timestamptz | yes | restricted at; source-verified meaning and scope required. |
| deleted_at | timestamptz | yes | Logical restriction/tombstone only; not proof of erasure or permission to delete held evidence. |
| person_id | uuid | no | person id; source-verified meaning and scope required. Scoped FK → person_refs. |
| requester_user_id | uuid | no | requester user id; source-verified meaning and scope required. Scoped FK → users. |
| request_kind | text | no | request kind; source-verified meaning and scope required. Allowed: access, correction, deletion, objection. |
| status | text | no | status; source-verified meaning and scope required. Allowed: received, verified, in_progress, completed, rejected_with_reason. |
| verification_ref | text | yes | verification ref; source-verified meaning and scope required. |
| fulfilment_ref | text | yes | fulfilment ref; source-verified meaning and scope required. |

Unique: primary key only.
Index candidates: (insurer_id, created_at); (insurer_id, person_id); (insurer_id, requester_user_id). Review actual query plans/cost, do not infer measured performance.
Checks: column/type/key/ownership constraints.

## record_restrictions

Append-only record/payload restriction/deletion review events, including immutable-log payload references. Domain: privacy. Retention: **RT-PRIVACY** (owner approval TBD). Append-only history; corrections/compensation by new events.

Primary key: insurer_id, id.

| Column | PostgreSQL type | Nullable | Meaning / constraints |
|---|---|---|---|
| insurer_id | uuid | no | Explicit insurer ownership, derived from authenticated scope, never a client-selected tenant header. |
| id | uuid | no | Immutable opaque random identifier; never an SA ID, account, email or derived sensitive primary key. |
| created_at | timestamptz | no | Recorded timestamp with explicit offset; preserve source dates separately. |
| created_by | text | no | Opaque authenticated actor/service reference; bootstrap/import authority must be independently evidenced. |
| authority_ref | text | no | Versioned approved purpose/instruction reference; a string does not create lawful authority. |
| retention_tag | text | no | Approved schedule/hold/restriction policy reference, no invented retention period. |
| record_version | integer | no | Positive optimistic version; immutable events retain version and supersession lineage. Minimum: 1. |
| target_table | text | no | target table; source-verified meaning and scope required. |
| target_id | uuid | no | target id; source-verified meaning and scope required. |
| action | text | no | action; source-verified meaning and scope required. Allowed: restrict, release, erase_payload, tombstone. |
| authority_and_proof_ref | text | no | authority and proof ref; source-verified meaning and scope required. |

Unique: primary key only.
Index candidates: (insurer_id, created_at). Review actual query plans/cost, do not infer measured performance.
Checks: column/type/key/ownership constraints.

## legal_holds

Scoped hold/expiry/release version, no invented permanent retention. Domain: privacy. Retention: **RT-LEGAL** (owner approval TBD). Versioned projection; restriction/tombstone is not erasure proof.

Primary key: insurer_id, id.

| Column | PostgreSQL type | Nullable | Meaning / constraints |
|---|---|---|---|
| insurer_id | uuid | no | Explicit insurer ownership, derived from authenticated scope, never a client-selected tenant header. |
| id | uuid | no | Immutable opaque random identifier; never an SA ID, account, email or derived sensitive primary key. |
| created_at | timestamptz | no | Recorded timestamp with explicit offset; preserve source dates separately. |
| created_by | text | no | Opaque authenticated actor/service reference; bootstrap/import authority must be independently evidenced. |
| authority_ref | text | no | Versioned approved purpose/instruction reference; a string does not create lawful authority. |
| retention_tag | text | no | Approved schedule/hold/restriction policy reference, no invented retention period. |
| record_version | integer | no | Positive optimistic version; immutable events retain version and supersession lineage. Minimum: 1. |
| updated_at | timestamptz | no | updated at; source-verified meaning and scope required. |
| restricted_at | timestamptz | yes | restricted at; source-verified meaning and scope required. |
| deleted_at | timestamptz | yes | Logical restriction/tombstone only; not proof of erasure or permission to delete held evidence. |
| claim_id | uuid | no | claim id; source-verified meaning and scope required. Scoped FK → claims. |
| legal_instruction_ref | text | no | legal instruction ref; source-verified meaning and scope required. |
| status | text | no | status; source-verified meaning and scope required. Allowed: active, released. |
| review_due_at | timestamptz | no | review due at; source-verified meaning and scope required. |

Unique: primary key only.
Index candidates: (insurer_id, created_at); (insurer_id, claim_id). Review actual query plans/cost, do not infer measured performance.
Checks: column/type/key/ownership constraints.

## jobs

Purpose/version/input-bound durable job projection; no ambient secret payloads. Domain: operations. Retention: **RT-OPS** (owner approval TBD). Versioned projection; restriction/tombstone is not erasure proof.

Primary key: insurer_id, id.

| Column | PostgreSQL type | Nullable | Meaning / constraints |
|---|---|---|---|
| insurer_id | uuid | no | Explicit insurer ownership, derived from authenticated scope, never a client-selected tenant header. |
| id | uuid | no | Immutable opaque random identifier; never an SA ID, account, email or derived sensitive primary key. |
| created_at | timestamptz | no | Recorded timestamp with explicit offset; preserve source dates separately. |
| created_by | text | no | Opaque authenticated actor/service reference; bootstrap/import authority must be independently evidenced. |
| authority_ref | text | no | Versioned approved purpose/instruction reference; a string does not create lawful authority. |
| retention_tag | text | no | Approved schedule/hold/restriction policy reference, no invented retention period. |
| record_version | integer | no | Positive optimistic version; immutable events retain version and supersession lineage. Minimum: 1. |
| updated_at | timestamptz | no | updated at; source-verified meaning and scope required. |
| restricted_at | timestamptz | yes | restricted at; source-verified meaning and scope required. |
| deleted_at | timestamptz | yes | Logical restriction/tombstone only; not proof of erasure or permission to delete held evidence. |
| integration_id | uuid | no | integration id; source-verified meaning and scope required. Scoped FK → integrations. |
| version_id | uuid | no | version id; source-verified meaning and scope required. Scoped FK → versions. |
| input_sha256 | text | no | SHA-256 of exact bytes/versioned canonical serialisation; integrity, not truth or anonymisation. Format: sha256. |
| input_object_ref | text | no | input object ref; source-verified meaning and scope required. |
| job_key | text | no | job key; source-verified meaning and scope required. |
| status | text | no | status; source-verified meaning and scope required. Allowed: queued, leased, completed, failed, cancelled. |
| lease_expires_at | timestamptz | yes | lease expires at; source-verified meaning and scope required. |

Unique: (insurer_id, job_key).
Index candidates: (insurer_id, created_at); (insurer_id, integration_id); (insurer_id, version_id). Review actual query plans/cost, do not infer measured performance.
Checks: column/type/key/ownership constraints.

## command_receipts

Durable identity/route/key/payload-bound retry receipt distinct from economic dedupe. Domain: operations. Retention: **RT-OPS** (owner approval TBD). Append-only history; corrections/compensation by new events.

Primary key: insurer_id, id.

| Column | PostgreSQL type | Nullable | Meaning / constraints |
|---|---|---|---|
| insurer_id | uuid | no | Explicit insurer ownership, derived from authenticated scope, never a client-selected tenant header. |
| id | uuid | no | Immutable opaque random identifier; never an SA ID, account, email or derived sensitive primary key. |
| created_at | timestamptz | no | Recorded timestamp with explicit offset; preserve source dates separately. |
| created_by | text | no | Opaque authenticated actor/service reference; bootstrap/import authority must be independently evidenced. |
| authority_ref | text | no | Versioned approved purpose/instruction reference; a string does not create lawful authority. |
| retention_tag | text | no | Approved schedule/hold/restriction policy reference, no invented retention period. |
| record_version | integer | no | Positive optimistic version; immutable events retain version and supersession lineage. Minimum: 1. |
| actor_user_id | uuid | no | actor user id; source-verified meaning and scope required. Scoped FK → users. |
| command_kind | text | no | command kind; source-verified meaning and scope required. |
| retry_key | text | no | retry key; source-verified meaning and scope required. |
| payload_sha256 | text | no | SHA-256 of exact bytes/versioned canonical serialisation; integrity, not truth or anonymisation. Format: sha256. |
| result_object_ref | text | no | result object ref; source-verified meaning and scope required. |

Unique: (insurer_id, actor_user_id, command_kind, retry_key).
Index candidates: (insurer_id, created_at); (insurer_id, actor_user_id). Review actual query plans/cost, do not infer measured performance.
Checks: column/type/key/ownership constraints.

## outbox_events

Atomically committed bounded event/job intent; no direct external sends. Domain: operations. Retention: **RT-OPS** (owner approval TBD). Append-only history; corrections/compensation by new events.

Primary key: insurer_id, id.

| Column | PostgreSQL type | Nullable | Meaning / constraints |
|---|---|---|---|
| insurer_id | uuid | no | Explicit insurer ownership, derived from authenticated scope, never a client-selected tenant header. |
| id | uuid | no | Immutable opaque random identifier; never an SA ID, account, email or derived sensitive primary key. |
| created_at | timestamptz | no | Recorded timestamp with explicit offset; preserve source dates separately. |
| created_by | text | no | Opaque authenticated actor/service reference; bootstrap/import authority must be independently evidenced. |
| authority_ref | text | no | Versioned approved purpose/instruction reference; a string does not create lawful authority. |
| retention_tag | text | no | Approved schedule/hold/restriction policy reference, no invented retention period. |
| record_version | integer | no | Positive optimistic version; immutable events retain version and supersession lineage. Minimum: 1. |
| event_key | text | no | event key; source-verified meaning and scope required. |
| aggregate_kind | text | no | aggregate kind; source-verified meaning and scope required. |
| aggregate_id | uuid | no | aggregate id; source-verified meaning and scope required. |
| payload_sha256 | text | no | SHA-256 of exact bytes/versioned canonical serialisation; integrity, not truth or anonymisation. Format: sha256. |
| payload_object_ref | text | no | payload object ref; source-verified meaning and scope required. |

Unique: (insurer_id, event_key).
Index candidates: (insurer_id, created_at). Review actual query plans/cost, do not infer measured performance.
Checks: column/type/key/ownership constraints.

## audit_events

Material read/change/approval/correction/disclosure history with minimal encrypted payload refs. Domain: audit. Retention: **RT-AUDIT** (owner approval TBD). Append-only history; corrections/compensation by new events.

Primary key: insurer_id, id.

| Column | PostgreSQL type | Nullable | Meaning / constraints |
|---|---|---|---|
| insurer_id | uuid | no | Explicit insurer ownership, derived from authenticated scope, never a client-selected tenant header. |
| id | uuid | no | Immutable opaque random identifier; never an SA ID, account, email or derived sensitive primary key. |
| created_at | timestamptz | no | Recorded timestamp with explicit offset; preserve source dates separately. |
| created_by | text | no | Opaque authenticated actor/service reference; bootstrap/import authority must be independently evidenced. |
| authority_ref | text | no | Versioned approved purpose/instruction reference; a string does not create lawful authority. |
| retention_tag | text | no | Approved schedule/hold/restriction policy reference, no invented retention period. |
| record_version | integer | no | Positive optimistic version; immutable events retain version and supersession lineage. Minimum: 1. |
| actor_user_id | uuid | no | actor user id; source-verified meaning and scope required. Scoped FK → users. |
| action | text | no | action; source-verified meaning and scope required. |
| object_kind | text | no | object kind; source-verified meaning and scope required. |
| object_id | uuid | no | object id; source-verified meaning and scope required. |
| details_object_ref | text | yes | details object ref; source-verified meaning and scope required. |
| event_sha256 | text | no | SHA-256 of exact bytes/versioned canonical serialisation; integrity, not truth or anonymisation. Format: sha256. |
| previous_sha256 | text | yes | SHA-256 of exact bytes/versioned canonical serialisation; integrity, not truth or anonymisation. Format: sha256. |
| occurred_at | timestamptz | no | occurred at; source-verified meaning and scope required. |

Unique: primary key only.
Index candidates: (insurer_id, created_at); (insurer_id, actor_user_id). Review actual query plans/cost, do not infer measured performance.
Checks: column/type/key/ownership constraints.

## report_snapshots

Immutable reviewed case/period/method snapshot, never live cross-store joins. Domain: reporting. Retention: **RT-REPORT** (owner approval TBD). Append-only history; corrections/compensation by new events.

Primary key: insurer_id, id.

| Column | PostgreSQL type | Nullable | Meaning / constraints |
|---|---|---|---|
| insurer_id | uuid | no | Explicit insurer ownership, derived from authenticated scope, never a client-selected tenant header. |
| id | uuid | no | Immutable opaque random identifier; never an SA ID, account, email or derived sensitive primary key. |
| created_at | timestamptz | no | Recorded timestamp with explicit offset; preserve source dates separately. |
| created_by | text | no | Opaque authenticated actor/service reference; bootstrap/import authority must be independently evidenced. |
| authority_ref | text | no | Versioned approved purpose/instruction reference; a string does not create lawful authority. |
| retention_tag | text | no | Approved schedule/hold/restriction policy reference, no invented retention period. |
| record_version | integer | no | Positive optimistic version; immutable events retain version and supersession lineage. Minimum: 1. |
| claim_id | uuid | no | claim id; source-verified meaning and scope required. Scoped FK → claims. |
| build_version_id | uuid | no | build version id; source-verified meaning and scope required. Scoped FK → versions. |
| snapshot_sha256 | text | no | SHA-256 of exact bytes/versioned canonical serialisation; integrity, not truth or anonymisation. Format: sha256. |
| snapshot_object_ref | text | no | snapshot object ref; source-verified meaning and scope required. |
| supersedes_id | uuid | yes | supersedes id; source-verified meaning and scope required. Scoped FK → report_snapshots. |

Unique: primary key only.
Index candidates: (insurer_id, created_at); (insurer_id, claim_id); (insurer_id, build_version_id); (insurer_id, supersedes_id). Review actual query plans/cost, do not infer measured performance.
Checks: column/type/key/ownership constraints.

## feature_contributions

Explicit contribution ledger for all 34 required features; not-run never equals delivered feature. Domain: reporting. Retention: **RT-REPORT** (owner approval TBD). Append-only history; corrections/compensation by new events.

Primary key: insurer_id, id.

| Column | PostgreSQL type | Nullable | Meaning / constraints |
|---|---|---|---|
| insurer_id | uuid | no | Explicit insurer ownership, derived from authenticated scope, never a client-selected tenant header. |
| id | uuid | no | Immutable opaque random identifier; never an SA ID, account, email or derived sensitive primary key. |
| created_at | timestamptz | no | Recorded timestamp with explicit offset; preserve source dates separately. |
| created_by | text | no | Opaque authenticated actor/service reference; bootstrap/import authority must be independently evidenced. |
| authority_ref | text | no | Versioned approved purpose/instruction reference; a string does not create lawful authority. |
| retention_tag | text | no | Approved schedule/hold/restriction policy reference, no invented retention period. |
| record_version | integer | no | Positive optimistic version; immutable events retain version and supersession lineage. Minimum: 1. |
| snapshot_id | uuid | no | snapshot id; source-verified meaning and scope required. Scoped FK → report_snapshots. |
| feature_id | text | no | feature id; source-verified meaning and scope required. |
| version_id | uuid | no | version id; source-verified meaning and scope required. Scoped FK → versions. |
| evidence_id | uuid | yes | evidence id; source-verified meaning and scope required. Scoped FK → evidence_items. |
| mode | text | no | mode; source-verified meaning and scope required. Allowed: observed, sample, simulated, not_run, not_applicable. |
| review_status | text | no | review status; source-verified meaning and scope required. Allowed: unreviewed, accepted, rejected. |
| contribution_object_ref | text | no | contribution object ref; source-verified meaning and scope required. |
| contribution_sha256 | text | no | SHA-256 of exact bytes/versioned canonical serialisation; integrity, not truth or anonymisation. Format: sha256. |

Unique: (insurer_id, snapshot_id, feature_id).
Index candidates: (insurer_id, created_at); (insurer_id, snapshot_id); (insurer_id, version_id); (insurer_id, evidence_id). Review actual query plans/cost, do not infer measured performance.
Checks: column/type/key/ownership constraints.

## report_artifacts

Versioned report/court document/bundle derivative with sealed manifest. Domain: reporting. Retention: **RT-REPORT** (owner approval TBD). Append-only history; corrections/compensation by new events.

Primary key: insurer_id, id.

| Column | PostgreSQL type | Nullable | Meaning / constraints |
|---|---|---|---|
| insurer_id | uuid | no | Explicit insurer ownership, derived from authenticated scope, never a client-selected tenant header. |
| id | uuid | no | Immutable opaque random identifier; never an SA ID, account, email or derived sensitive primary key. |
| created_at | timestamptz | no | Recorded timestamp with explicit offset; preserve source dates separately. |
| created_by | text | no | Opaque authenticated actor/service reference; bootstrap/import authority must be independently evidenced. |
| authority_ref | text | no | Versioned approved purpose/instruction reference; a string does not create lawful authority. |
| retention_tag | text | no | Approved schedule/hold/restriction policy reference, no invented retention period. |
| record_version | integer | no | Positive optimistic version; immutable events retain version and supersession lineage. Minimum: 1. |
| snapshot_id | uuid | no | snapshot id; source-verified meaning and scope required. Scoped FK → report_snapshots. |
| kind | text | no | kind; source-verified meaning and scope required. Allowed: manager, investigator, court. |
| renderer_version_id | uuid | no | renderer version id; source-verified meaning and scope required. Scoped FK → versions. |
| artifact_sha256 | text | no | SHA-256 of exact bytes/versioned canonical serialisation; integrity, not truth or anonymisation. Format: sha256. |
| artifact_object_ref | text | no | artifact object ref; source-verified meaning and scope required. |
| manifest_sha256 | text | no | SHA-256 of exact bytes/versioned canonical serialisation; integrity, not truth or anonymisation. Format: sha256. |
| manifest_object_ref | text | no | manifest object ref; source-verified meaning and scope required. |

Unique: primary key only.
Index candidates: (insurer_id, created_at); (insurer_id, snapshot_id); (insurer_id, renderer_version_id). Review actual query plans/cost, do not infer measured performance.
Checks: column/type/key/ownership constraints.

## report_annexures

Indexed original/derivative evidence link and disclosure/redaction authority. Domain: reporting. Retention: **RT-LEGAL** (owner approval TBD). Append-only history; corrections/compensation by new events.

Primary key: insurer_id, id.

| Column | PostgreSQL type | Nullable | Meaning / constraints |
|---|---|---|---|
| insurer_id | uuid | no | Explicit insurer ownership, derived from authenticated scope, never a client-selected tenant header. |
| id | uuid | no | Immutable opaque random identifier; never an SA ID, account, email or derived sensitive primary key. |
| created_at | timestamptz | no | Recorded timestamp with explicit offset; preserve source dates separately. |
| created_by | text | no | Opaque authenticated actor/service reference; bootstrap/import authority must be independently evidenced. |
| authority_ref | text | no | Versioned approved purpose/instruction reference; a string does not create lawful authority. |
| retention_tag | text | no | Approved schedule/hold/restriction policy reference, no invented retention period. |
| record_version | integer | no | Positive optimistic version; immutable events retain version and supersession lineage. Minimum: 1. |
| artifact_id | uuid | no | artifact id; source-verified meaning and scope required. Scoped FK → report_artifacts. |
| evidence_id | uuid | no | evidence id; source-verified meaning and scope required. Scoped FK → evidence_items. |
| annexure_key | text | no | annexure key; source-verified meaning and scope required. |
| page_locator | text | no | page locator; source-verified meaning and scope required. |
| disclosure_authority_ref | text | no | disclosure authority ref; source-verified meaning and scope required. |
| included_sha256 | text | no | SHA-256 of exact bytes/versioned canonical serialisation; integrity, not truth or anonymisation. Format: sha256. |

Unique: (insurer_id, artifact_id, annexure_key).
Index candidates: (insurer_id, created_at); (insurer_id, artifact_id); (insurer_id, evidence_id). Review actual query plans/cost, do not infer measured performance.
Checks: column/type/key/ownership constraints.

## report_signatures

Actual human/deponent/expert/counsel signature receipts bound to final artifact/manifest. Domain: reporting. Retention: **RT-LEGAL** (owner approval TBD). Append-only history; corrections/compensation by new events.

Primary key: insurer_id, id.

| Column | PostgreSQL type | Nullable | Meaning / constraints |
|---|---|---|---|
| insurer_id | uuid | no | Explicit insurer ownership, derived from authenticated scope, never a client-selected tenant header. |
| id | uuid | no | Immutable opaque random identifier; never an SA ID, account, email or derived sensitive primary key. |
| created_at | timestamptz | no | Recorded timestamp with explicit offset; preserve source dates separately. |
| created_by | text | no | Opaque authenticated actor/service reference; bootstrap/import authority must be independently evidenced. |
| authority_ref | text | no | Versioned approved purpose/instruction reference; a string does not create lawful authority. |
| retention_tag | text | no | Approved schedule/hold/restriction policy reference, no invented retention period. |
| record_version | integer | no | Positive optimistic version; immutable events retain version and supersession lineage. Minimum: 1. |
| artifact_id | uuid | no | artifact id; source-verified meaning and scope required. Scoped FK → report_artifacts. |
| signer_user_id | uuid | no | signer user id; source-verified meaning and scope required. Scoped FK → users. |
| signer_role | text | no | signer role; source-verified meaning and scope required. Allowed: investigator, custodian, finance, deponent, expert, counsel. |
| signed_artifact_sha256 | text | no | SHA-256 of exact bytes/versioned canonical serialisation; integrity, not truth or anonymisation. Format: sha256. |
| signed_manifest_sha256 | text | no | SHA-256 of exact bytes/versioned canonical serialisation; integrity, not truth or anonymisation. Format: sha256. |
| verified_signature_object_ref | text | no | verified signature object ref; source-verified meaning and scope required. |

Unique: (insurer_id, artifact_id, signer_user_id, signer_role).
Index candidates: (insurer_id, created_at); (insurer_id, artifact_id); (insurer_id, signer_user_id). Review actual query plans/cost, do not infer measured performance.
Checks: column/type/key/ownership constraints.

## report_status_events

Append-only draft/approval/release/supersession states; finality requires scoped case-specific proof. Domain: reporting. Retention: **RT-LEGAL** (owner approval TBD). Append-only history; corrections/compensation by new events.

Primary key: insurer_id, id.

| Column | PostgreSQL type | Nullable | Meaning / constraints |
|---|---|---|---|
| insurer_id | uuid | no | Explicit insurer ownership, derived from authenticated scope, never a client-selected tenant header. |
| id | uuid | no | Immutable opaque random identifier; never an SA ID, account, email or derived sensitive primary key. |
| created_at | timestamptz | no | Recorded timestamp with explicit offset; preserve source dates separately. |
| created_by | text | no | Opaque authenticated actor/service reference; bootstrap/import authority must be independently evidenced. |
| authority_ref | text | no | Versioned approved purpose/instruction reference; a string does not create lawful authority. |
| retention_tag | text | no | Approved schedule/hold/restriction policy reference, no invented retention period. |
| record_version | integer | no | Positive optimistic version; immutable events retain version and supersession lineage. Minimum: 1. |
| artifact_id | uuid | no | artifact id; source-verified meaning and scope required. Scoped FK → report_artifacts. |
| status | text | no | status; source-verified meaning and scope required. Allowed: draft, reviewed, released, superseded, withdrawn. |
| approval_id | uuid | yes | approval id; source-verified meaning and scope required. Scoped FK → approvals. |
| case_forum_and_disclosure_ref | text | yes | case forum and disclosure ref; source-verified meaning and scope required. |
| readiness_verification_ref | text | yes | readiness verification ref; source-verified meaning and scope required. |

Unique: primary key only.
Index candidates: (insurer_id, created_at); (insurer_id, artifact_id); (insurer_id, approval_id). Review actual query plans/cost, do not infer measured performance.
Checks: column/type/key/ownership constraints.

## policy_events

Append-only material policie transition history; projection and event must commit atomically. Domain: claims. Retention: **RT-CASE** (owner approval TBD). Append-only history; corrections/compensation by new events.

Primary key: insurer_id, id.

| Column | PostgreSQL type | Nullable | Meaning / constraints |
|---|---|---|---|
| insurer_id | uuid | no | Explicit insurer ownership, derived from authenticated scope, never a client-selected tenant header. |
| id | uuid | no | Immutable opaque random identifier; never an SA ID, account, email or derived sensitive primary key. |
| created_at | timestamptz | no | Recorded timestamp with explicit offset; preserve source dates separately. |
| created_by | text | no | Opaque authenticated actor/service reference; bootstrap/import authority must be independently evidenced. |
| authority_ref | text | no | Versioned approved purpose/instruction reference; a string does not create lawful authority. |
| retention_tag | text | no | Approved schedule/hold/restriction policy reference, no invented retention period. |
| record_version | integer | no | Positive optimistic version; immutable events retain version and supersession lineage. Minimum: 1. |
| policy_id | uuid | no | Same-insurer aggregate reference. Scoped FK → policies. |
| event_kind | text | no | Versioned approved command/event kind; not a free-form model instruction. |
| previous_version | integer | no | Prior optimistic aggregate version. Minimum: 0. |
| new_version | integer | no | New version must be greater than previous and unique per aggregate. Minimum: 1. |
| payload_object_ref | text | no | Minimised encrypted before/after/source/authority references, not raw personal data in global logs. |

Unique: (insurer_id, policy_id, new_version).
Index candidates: (insurer_id, created_at); (insurer_id, policy_id, new_version). Review actual query plans/cost, do not infer measured performance.
Checks: new_version > previous_version.

## claim_events

Append-only material claim transition history; projection and event must commit atomically. Domain: claims. Retention: **RT-CASE** (owner approval TBD). Append-only history; corrections/compensation by new events.

Primary key: insurer_id, id.

| Column | PostgreSQL type | Nullable | Meaning / constraints |
|---|---|---|---|
| insurer_id | uuid | no | Explicit insurer ownership, derived from authenticated scope, never a client-selected tenant header. |
| id | uuid | no | Immutable opaque random identifier; never an SA ID, account, email or derived sensitive primary key. |
| created_at | timestamptz | no | Recorded timestamp with explicit offset; preserve source dates separately. |
| created_by | text | no | Opaque authenticated actor/service reference; bootstrap/import authority must be independently evidenced. |
| authority_ref | text | no | Versioned approved purpose/instruction reference; a string does not create lawful authority. |
| retention_tag | text | no | Approved schedule/hold/restriction policy reference, no invented retention period. |
| record_version | integer | no | Positive optimistic version; immutable events retain version and supersession lineage. Minimum: 1. |
| claim_id | uuid | no | Same-insurer aggregate reference. Scoped FK → claims. |
| event_kind | text | no | Versioned approved command/event kind; not a free-form model instruction. |
| previous_version | integer | no | Prior optimistic aggregate version. Minimum: 0. |
| new_version | integer | no | New version must be greater than previous and unique per aggregate. Minimum: 1. |
| payload_object_ref | text | no | Minimised encrypted before/after/source/authority references, not raw personal data in global logs. |

Unique: (insurer_id, claim_id, new_version).
Index candidates: (insurer_id, created_at); (insurer_id, claim_id, new_version). Review actual query plans/cost, do not infer measured performance.
Checks: new_version > previous_version.
