# Canonical ERD — generated proposal, not deployed

Every relationship includes insurer ownership. Labels show child FK column; nullable references are optional (see dictionary). Mermaid is a visual index, not proof of enforced policy or cardinality beyond declared keys.

```mermaid
erDiagram
  insurers {
    uuid insurer_id PK
  }
  workspaces {
    uuid insurer_id PK
    uuid id PK
  }
  users {
    uuid insurer_id PK
    uuid id PK
  }
  roles {
    uuid insurer_id PK
    uuid id PK
  }
  portfolios {
    uuid insurer_id PK
    uuid id PK
  }
  user_role_grants {
    uuid insurer_id PK
    uuid id PK
  }
  portfolio_grants {
    uuid insurer_id PK
    uuid id PK
  }
  processing_purposes {
    uuid insurer_id PK
    uuid id PK
  }
  integrations {
    uuid insurer_id PK
    uuid id PK
  }
  versions {
    uuid insurer_id PK
    uuid id PK
  }
  products {
    uuid insurer_id PK
    uuid id PK
  }
  product_versions {
    uuid insurer_id PK
    uuid id PK
  }
  person_refs {
    uuid insurer_id PK
    uuid id PK
  }
  person_tokens {
    uuid insurer_id PK
    uuid id PK
  }
  party_relationships {
    uuid insurer_id PK
    uuid id PK
  }
  policies {
    uuid insurer_id PK
    uuid id PK
  }
  policy_parties {
    uuid insurer_id PK
    uuid id PK
  }
  claims {
    uuid insurer_id PK
    uuid id PK
  }
  claimants {
    uuid insurer_id PK
    uuid id PK
  }
  beneficiaries {
    uuid insurer_id PK
    uuid id PK
  }
  source_batches {
    uuid insurer_id PK
    uuid id PK
  }
  source_records {
    uuid insurer_id PK
    uuid id PK
  }
  evidence_items {
    uuid insurer_id PK
    uuid id PK
  }
  claim_documents {
    uuid insurer_id PK
    uuid id PK
  }
  custody_events {
    uuid insurer_id PK
    uuid id PK
  }
  extractions {
    uuid insurer_id PK
    uuid id PK
  }
  transaction_identities {
    uuid insurer_id PK
    uuid id PK
  }
  transaction_aliases {
    uuid insurer_id PK
    uuid id PK
  }
  payment_events {
    uuid insurer_id PK
    uuid id PK
  }
  loss_allocations {
    uuid insurer_id PK
    uuid id PK
  }
  investigations {
    uuid insurer_id PK
    uuid id PK
  }
  findings {
    uuid insurer_id PK
    uuid id PK
  }
  finding_sources {
    uuid insurer_id PK
    uuid id PK
  }
  graph_nodes {
    uuid insurer_id PK
    uuid id PK
  }
  graph_edges {
    uuid insurer_id PK
    uuid id PK
  }
  review_decisions {
    uuid insurer_id PK
    uuid id PK
  }
  approvals {
    uuid insurer_id PK
    uuid id PK
  }
  adverse_actions {
    uuid insurer_id PK
    uuid id PK
  }
  appeals {
    uuid insurer_id PK
    uuid id PK
  }
  recovery_cases {
    uuid insurer_id PK
    uuid id PK
  }
  recovery_demands {
    uuid insurer_id PK
    uuid id PK
  }
  recovery_receipts {
    uuid insurer_id PK
    uuid id PK
  }
  receipt_allocations {
    uuid insurer_id PK
    uuid id PK
  }
  bank_transactions {
    uuid insurer_id PK
    uuid id PK
  }
  reconciliations {
    uuid insurer_id PK
    uuid id PK
  }
  cost_events {
    uuid insurer_id PK
    uuid id PK
  }
  financial_recognitions {
    uuid insurer_id PK
    uuid id PK
  }
  consent_records {
    uuid insurer_id PK
    uuid id PK
  }
  dsr_requests {
    uuid insurer_id PK
    uuid id PK
  }
  record_restrictions {
    uuid insurer_id PK
    uuid id PK
  }
  legal_holds {
    uuid insurer_id PK
    uuid id PK
  }
  jobs {
    uuid insurer_id PK
    uuid id PK
  }
  command_receipts {
    uuid insurer_id PK
    uuid id PK
  }
  outbox_events {
    uuid insurer_id PK
    uuid id PK
  }
  audit_events {
    uuid insurer_id PK
    uuid id PK
  }
  report_snapshots {
    uuid insurer_id PK
    uuid id PK
  }
  feature_contributions {
    uuid insurer_id PK
    uuid id PK
  }
  report_artifacts {
    uuid insurer_id PK
    uuid id PK
  }
  report_annexures {
    uuid insurer_id PK
    uuid id PK
  }
  report_signatures {
    uuid insurer_id PK
    uuid id PK
  }
  report_status_events {
    uuid insurer_id PK
    uuid id PK
  }
  policy_events {
    uuid insurer_id PK
    uuid id PK
  }
  claim_events {
    uuid insurer_id PK
    uuid id PK
  }
  insurers ||--o{ workspaces : "insurer_id"
  insurers ||--o{ users : "insurer_id"
  insurers ||--o{ roles : "insurer_id"
  insurers ||--o{ portfolios : "insurer_id"
  workspaces ||--o{ portfolios : "insurer_id+workspace_id"
  insurers ||--o{ user_role_grants : "insurer_id"
  users ||--o{ user_role_grants : "insurer_id+user_id"
  roles ||--o{ user_role_grants : "insurer_id+role_id"
  insurers ||--o{ portfolio_grants : "insurer_id"
  portfolios ||--o{ portfolio_grants : "insurer_id+portfolio_id"
  user_role_grants ||--o{ portfolio_grants : "insurer_id+role_grant_id"
  insurers ||--o{ processing_purposes : "insurer_id"
  insurers ||--o{ integrations : "insurer_id"
  processing_purposes ||--o{ integrations : "insurer_id+purpose_id"
  insurers ||--o{ versions : "insurer_id"
  insurers ||--o{ products : "insurer_id"
  insurers ||--o{ product_versions : "insurer_id"
  products ||--o{ product_versions : "insurer_id+product_id"
  versions ||--o{ product_versions : "insurer_id+method_version_id"
  insurers ||--o{ person_refs : "insurer_id"
  insurers ||--o{ person_tokens : "insurer_id"
  person_refs ||--o{ person_tokens : "insurer_id+person_id"
  processing_purposes ||--o{ person_tokens : "insurer_id+purpose_id"
  insurers ||--o{ party_relationships : "insurer_id"
  person_refs ||--o{ party_relationships : "insurer_id+from_person_id"
  person_refs ||--o{ party_relationships : "insurer_id+to_person_id"
  insurers ||--o{ policies : "insurer_id"
  product_versions ||--o{ policies : "insurer_id+product_version_id"
  insurers ||--o{ policy_parties : "insurer_id"
  policies ||--o{ policy_parties : "insurer_id+policy_id"
  person_refs ||--o{ policy_parties : "insurer_id+person_id"
  insurers ||--o{ claims : "insurer_id"
  portfolios ||--o{ claims : "insurer_id+portfolio_id"
  policies ||--o{ claims : "insurer_id+policy_id"
  insurers ||--o{ claimants : "insurer_id"
  claims ||--o{ claimants : "insurer_id+claim_id"
  person_refs ||--o{ claimants : "insurer_id+person_id"
  insurers ||--o{ beneficiaries : "insurer_id"
  claims ||--o{ beneficiaries : "insurer_id+claim_id"
  person_refs ||--o{ beneficiaries : "insurer_id+person_id"
  insurers ||--o{ source_batches : "insurer_id"
  integrations ||--o{ source_batches : "insurer_id+integration_id"
  versions ||--o{ source_batches : "insurer_id+mapping_version_id"
  insurers ||--o{ source_records : "insurer_id"
  source_batches ||--o{ source_records : "insurer_id+batch_id"
  insurers ||--o{ evidence_items : "insurer_id"
  claims ||--o{ evidence_items : "insurer_id+claim_id"
  source_records ||--o{ evidence_items : "insurer_id+source_record_id"
  evidence_items ||--o{ evidence_items : "insurer_id+supersedes_id"
  insurers ||--o{ claim_documents : "insurer_id"
  claims ||--o{ claim_documents : "insurer_id+claim_id"
  evidence_items ||--o{ claim_documents : "insurer_id+evidence_id"
  insurers ||--o{ custody_events : "insurer_id"
  evidence_items ||--o{ custody_events : "insurer_id+evidence_id"
  users ||--o{ custody_events : "insurer_id+actor_user_id"
  insurers ||--o{ extractions : "insurer_id"
  evidence_items ||--o{ extractions : "insurer_id+evidence_id"
  versions ||--o{ extractions : "insurer_id+version_id"
  insurers ||--o{ transaction_identities : "insurer_id"
  source_records ||--o{ transaction_identities : "insurer_id+source_record_id"
  insurers ||--o{ transaction_aliases : "insurer_id"
  transaction_identities ||--o{ transaction_aliases : "insurer_id+transaction_id"
  insurers ||--o{ payment_events : "insurer_id"
  claims ||--o{ payment_events : "insurer_id+claim_id"
  transaction_identities ||--o{ payment_events : "insurer_id+transaction_id"
  payment_events ||--o{ payment_events : "insurer_id+reverses_id"
  insurers ||--o{ loss_allocations : "insurer_id"
  payment_events ||--o{ loss_allocations : "insurer_id+payment_event_id"
  source_records ||--o{ loss_allocations : "insurer_id+source_record_id"
  insurers ||--o{ investigations : "insurer_id"
  claims ||--o{ investigations : "insurer_id+claim_id"
  users ||--o{ investigations : "insurer_id+owner_user_id"
  insurers ||--o{ findings : "insurer_id"
  investigations ||--o{ findings : "insurer_id+investigation_id"
  versions ||--o{ findings : "insurer_id+version_id"
  loss_allocations ||--o{ findings : "insurer_id+loss_allocation_id"
  insurers ||--o{ finding_sources : "insurer_id"
  findings ||--o{ finding_sources : "insurer_id+finding_id"
  source_records ||--o{ finding_sources : "insurer_id+source_record_id"
  evidence_items ||--o{ finding_sources : "insurer_id+evidence_id"
  insurers ||--o{ graph_nodes : "insurer_id"
  investigations ||--o{ graph_nodes : "insurer_id+investigation_id"
  person_refs ||--o{ graph_nodes : "insurer_id+person_id"
  claims ||--o{ graph_nodes : "insurer_id+claim_id"
  evidence_items ||--o{ graph_nodes : "insurer_id+evidence_id"
  insurers ||--o{ graph_edges : "insurer_id"
  investigations ||--o{ graph_edges : "insurer_id+investigation_id"
  graph_nodes ||--o{ graph_edges : "insurer_id+from_node_id"
  graph_nodes ||--o{ graph_edges : "insurer_id+to_node_id"
  source_records ||--o{ graph_edges : "insurer_id+source_record_id"
  insurers ||--o{ review_decisions : "insurer_id"
  claims ||--o{ review_decisions : "insurer_id+claim_id"
  users ||--o{ review_decisions : "insurer_id+reviewer_user_id"
  evidence_items ||--o{ review_decisions : "insurer_id+evidence_id"
  review_decisions ||--o{ review_decisions : "insurer_id+supersedes_id"
  insurers ||--o{ approvals : "insurer_id"
  claims ||--o{ approvals : "insurer_id+claim_id"
  users ||--o{ approvals : "insurer_id+maker_user_id"
  users ||--o{ approvals : "insurer_id+checker_user_id"
  insurers ||--o{ adverse_actions : "insurer_id"
  claims ||--o{ adverse_actions : "insurer_id+claim_id"
  review_decisions ||--o{ adverse_actions : "insurer_id+review_decision_id"
  approvals ||--o{ adverse_actions : "insurer_id+approval_id"
  insurers ||--o{ appeals : "insurer_id"
  claims ||--o{ appeals : "insurer_id+claim_id"
  adverse_actions ||--o{ appeals : "insurer_id+adverse_action_id"
  claimants ||--o{ appeals : "insurer_id+claimant_id"
  users ||--o{ appeals : "insurer_id+reviewer_user_id"
  insurers ||--o{ recovery_cases : "insurer_id"
  claims ||--o{ recovery_cases : "insurer_id+claim_id"
  investigations ||--o{ recovery_cases : "insurer_id+investigation_id"
  insurers ||--o{ recovery_demands : "insurer_id"
  recovery_cases ||--o{ recovery_demands : "insurer_id+recovery_case_id"
  approvals ||--o{ recovery_demands : "insurer_id+approval_id"
  insurers ||--o{ recovery_receipts : "insurer_id"
  recovery_cases ||--o{ recovery_receipts : "insurer_id+recovery_case_id"
  transaction_identities ||--o{ recovery_receipts : "insurer_id+transaction_id"
  source_records ||--o{ recovery_receipts : "insurer_id+source_record_id"
  insurers ||--o{ receipt_allocations : "insurer_id"
  recovery_receipts ||--o{ receipt_allocations : "insurer_id+receipt_id"
  loss_allocations ||--o{ receipt_allocations : "insurer_id+loss_allocation_id"
  insurers ||--o{ bank_transactions : "insurer_id"
  transaction_identities ||--o{ bank_transactions : "insurer_id+transaction_id"
  source_records ||--o{ bank_transactions : "insurer_id+source_record_id"
  insurers ||--o{ reconciliations : "insurer_id"
  recovery_receipts ||--o{ reconciliations : "insurer_id+receipt_id"
  bank_transactions ||--o{ reconciliations : "insurer_id+bank_transaction_id"
  approvals ||--o{ reconciliations : "insurer_id+approval_id"
  insurers ||--o{ cost_events : "insurer_id"
  claims ||--o{ cost_events : "insurer_id+claim_id"
  source_records ||--o{ cost_events : "insurer_id+source_record_id"
  insurers ||--o{ financial_recognitions : "insurer_id"
  claims ||--o{ financial_recognitions : "insurer_id+claim_id"
  loss_allocations ||--o{ financial_recognitions : "insurer_id+loss_allocation_id"
  reconciliations ||--o{ financial_recognitions : "insurer_id+reconciliation_id"
  approvals ||--o{ financial_recognitions : "insurer_id+approval_id"
  financial_recognitions ||--o{ financial_recognitions : "insurer_id+reverses_id"
  insurers ||--o{ consent_records : "insurer_id"
  processing_purposes ||--o{ consent_records : "insurer_id+purpose_id"
  person_refs ||--o{ consent_records : "insurer_id+person_id"
  consent_records ||--o{ consent_records : "insurer_id+supersedes_id"
  insurers ||--o{ dsr_requests : "insurer_id"
  person_refs ||--o{ dsr_requests : "insurer_id+person_id"
  users ||--o{ dsr_requests : "insurer_id+requester_user_id"
  insurers ||--o{ record_restrictions : "insurer_id"
  insurers ||--o{ legal_holds : "insurer_id"
  claims ||--o{ legal_holds : "insurer_id+claim_id"
  insurers ||--o{ jobs : "insurer_id"
  integrations ||--o{ jobs : "insurer_id+integration_id"
  versions ||--o{ jobs : "insurer_id+version_id"
  insurers ||--o{ command_receipts : "insurer_id"
  users ||--o{ command_receipts : "insurer_id+actor_user_id"
  insurers ||--o{ outbox_events : "insurer_id"
  insurers ||--o{ audit_events : "insurer_id"
  users ||--o{ audit_events : "insurer_id+actor_user_id"
  insurers ||--o{ report_snapshots : "insurer_id"
  claims ||--o{ report_snapshots : "insurer_id+claim_id"
  versions ||--o{ report_snapshots : "insurer_id+build_version_id"
  report_snapshots ||--o{ report_snapshots : "insurer_id+supersedes_id"
  insurers ||--o{ feature_contributions : "insurer_id"
  report_snapshots ||--o{ feature_contributions : "insurer_id+snapshot_id"
  versions ||--o{ feature_contributions : "insurer_id+version_id"
  evidence_items ||--o{ feature_contributions : "insurer_id+evidence_id"
  insurers ||--o{ report_artifacts : "insurer_id"
  report_snapshots ||--o{ report_artifacts : "insurer_id+snapshot_id"
  versions ||--o{ report_artifacts : "insurer_id+renderer_version_id"
  insurers ||--o{ report_annexures : "insurer_id"
  report_artifacts ||--o{ report_annexures : "insurer_id+artifact_id"
  evidence_items ||--o{ report_annexures : "insurer_id+evidence_id"
  insurers ||--o{ report_signatures : "insurer_id"
  report_artifacts ||--o{ report_signatures : "insurer_id+artifact_id"
  users ||--o{ report_signatures : "insurer_id+signer_user_id"
  insurers ||--o{ report_status_events : "insurer_id"
  report_artifacts ||--o{ report_status_events : "insurer_id+artifact_id"
  approvals ||--o{ report_status_events : "insurer_id+approval_id"
  insurers ||--o{ policy_events : "insurer_id"
  policies ||--o{ policy_events : "insurer_id+policy_id"
  insurers ||--o{ claim_events : "insurer_id"
  claims ||--o{ claim_events : "insurer_id+claim_id"
```
