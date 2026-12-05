# Prompt 8 — Full-product target production architecture

**PROPOSED_AWAITING_REVIEW — not implemented, approved, deployed or ship-ready.** Prepared 2026-11-29 UTC against `4ab307d83e3a4a491da0b2271a724b7059ba3bd3` on `arena/d4ca1e25-claim-trace`. No refactor, schema migration, infrastructure provisioning, provider/secret use or release change authorised by this design. Prompt 8 explicitly requires ADR review **before implementation**.

## 1. Full-product requirement and decision set

The owner's latest instruction is explicit: **every feature must be built; no MVP**. The full-stack product must support insurer claims-stage work from day one for human-reviewed prevention and recovery of already-paid errors/fraud, with all features contributing to final manager/investigator reporting and a **court-ready submission document/package**. Preserve the six-month historical evaluation, then six-month live pilot, and day-one complete deliverables. No scope reduction, silent feature exclusion or placeholder delivered as production functionality.

This is a product target, not acceptance of missing architecture, case facts, legal authority, actual outcomes, fee terms or runtime. All 34 inventory capabilities remain unaccepted pending working full-feature and report contribution evidence. Required held/missing/native/licence/preview/main-only components must be lawfully resolved/integrated; not skipped. The deliberately retired standalone workforce route retains its working compatibility behaviour, not restoration of a retired page. Maps still get fixed last **before ship**, never shipped broken.

| Proposed ADR | Recommendation | Gate |
|---|---|---|
| [ADR-003](../adr/ADR-003-production-modular-monolith.md) | Modular monolith per insurer with explicit modules and isolated heavy/untrusted workers | Not approved; no major refactor/migration now |
| [ADR-004](../adr/ADR-004-dedicated-insurer-data-planes.md) | Dedicated insurer database service/project and independent full data plane; database ownership/RLS defence in depth | Actual resources/regions/costs and authority unconfirmed |
| [ADR-005](../adr/ADR-005-report-and-court-evidence-pipeline.md) | All-feature contribution ledger → canonical review → immutable snapshots → manager/investigator/counsel-reviewed court artifacts | No actual court document/signature/filing, admissibility or acceptance invented |

The [machine-readable architecture](target-architecture.json) contains 12 module boundaries, 2 proposed data planes, 10 scoped data flows, 20 current-store dispositions, 34 feature/report contributions and 8 unexecuted migration stages. [Report/evidence contract](REPORT_EVIDENCE_CONTRACT.md), [shipment requirement](SHIPMENT_ACCEPTANCE.md), and [verification](PROMPT8-VERIFICATION.md) complete the review pack. Existing ADR-001/002 history is preserved; their legal/topology assertions are not newly certified by these proposals.

## 2. Proposed topology — each insurer has an independent copy

```text
Authorised insurer users                        Approved insurer sources
(browser + named identity/MFA)                  (signed webhook / controlled pull)
             | scoped TLS commands                         |
             v                                              v
  Insurer edge/API modular monolith <---- constrained intake/egress gateway
             |
             +---- scoped PostgreSQL canonical modules
             |       + material events / approvals / receipts
             |       + durable outbox / jobs / leases
             |       + immutable report snapshot metadata
             |
             +---- encrypted private object storage
             |       + quarantined source -> sealed originals
             |       + extracted/annotated derivatives (not original replacement)
             |       + versioned report/annexure/manifest artifacts
             |
             +---- scoped bounded isolated workers
             |       + parsing/rules/media/ASR where lawfully accepted
             |       + constrained tools/browser/model gateway (deny by default)
             |       + report rendering / integrity verification
             |
             +---- insurer-only minimised audit/log/incident plane
             +---- independent keys/secrets + verified backup/restore plane

Separate optional management plane:
  allowlisted non-PII health/version/entitlement/provisioning only
  NO claim IDs, personal hashes, evidence, reports, prompts or data-query keys
```

The diagram is **proposed**, not a claim all current stores already transact together or all features are operational. No browser direct DB/queue/key access. Object URLs require short-lived scoped authority after server-side grant checks. A worker receives only required case/job input and temporary output grants, not a whole-insurer secret/data directory. All returned text/results remain untrusted and revalidated before state/financial/evidence changes.

Approved provider/AI/connector gateways are constrained per insurer; exact endpoint/model/location/operator/purpose accepted before use. No cross-insurer training/linking or model fallback. Models produce explainable leads/drafts; no automatic adverse/payment/beneficiary/contact/recovery/portal action or legal filing. Consequential approvals remain independent, named, case/amount/evidence-version bound and audited.

## 3. Modules and current source evidence

| Module | Current related source (not target implementation proof) |
|---|---|
| M01 — Identity, purpose and portfolio access | `server/auth.ts`; `server/identity.ts`; `server/rbacMatrix.ts` |
| M02 — Source intake and bounded extraction | `server/insurerIntake.ts`; `server/historicalAuditJobs.ts`; `server/documentClaimsParse.ts` |
| M03 — Claims, policy, parties and human decisions | `server/workspaceApi.ts`; `src/lib/engine/sixMonthReview.ts` |
| M04 — Evidence, custody and reviewed annotations | `server/evidenceOriginals.ts`; `src/lib/engine/vault.ts` |
| M05 — Explainable rules, relationships and media leads | `src/lib/engine/leakageEngine.ts`; `server/syntheticGraph.ts`; `server/mediaCheck.ts` |
| M06 — Investigation, representations and recovery | `server/recoveryApi.ts`; `src/lib/engine/legalPack.ts` |
| M07 — Canonical payment, receipts, costs and Finance | `server/savingsLedger.ts`; `src/lib/engine/claimLedger.ts`; `src/lib/engine/ledger.ts` |
| M08 — Manager, investigator and court reporting | `server/historicalAuditJobs.ts`; `server/enterpriseOperations.ts` |
| M09 — Privacy, retention, rights and incidents | `server/popiaApi.ts`; `server/incidentControl.ts` |
| M10 — Constrained agents, tools and integrations | `server/agentsApi.ts`; `server/hostedExecutor.ts`; `server/modelPolicy.ts` |
| M11 — Operations, audit, release and restore | `server/observabilityApi.ts`; `server/durableMirror.ts`; `scripts/evaluation-backup.mjs` |
| M12 — Claims workspace, voice and accessible navigation | `src/App.tsx`; `src/routes.ts`; `server/voiceStore.ts` |

These are **target ownership boundaries**, not newly implemented folders/services. One module owns command/state invariants; other modules use defined commands and immutable scoped projections/events, never direct writes to another module's collections. UI routes/history and source fixtures are preserved through controlled compatibility tests. Full-stack readiness requires UI/API/state/jobs/evidence/export/operations end-to-end, not module names in a document.

## 4. Dedicated database choice, costs and scaling

Recommend dedicated PostgreSQL **database services/projects** for UMA and Liberty plus independent application/worker/configuration/object/key/secret/queue/log/backup/network/service identities. This reduces routine cross-client query/restore/policy/noisy-neighbour blast radius for two insurers; it is not proof of physical hardware isolation or protection from privileged compromise. Separate administration/backup privileges and tested break-glass are still required.

Every tenant-owned table must carry explicit insurer ownership and appropriate object/case/portfolio/purpose/actor/source/version/time/retention/correction metadata, composite ownership constraints and tested database enforcement/RLS in addition to application checks. Runtime DB roles cannot migrate schema/bypass policy; missing/pooled stale scope denies. Canonical money uses integer minor units and decimal-safe rates with explicit currency; independent ledger/receipt identity and reversal logic remain essential. Prompt 9 designs the exact schema/ERD/indexes after review—no migration here.

Shared database with RLS could amortise base compute, but expands policy/session/view/function/job/backup/restore/key/support complexity and correlated leak risk. It is **not authorised**. Future shared mode needs a new reviewed ADR and database/role/pool/function/export/restore ownership tests plus independent insurer acceptance; frontend/query filtering is never enough. Many microservices are likewise not authorised without measured workload/ownership benefits that outweigh distributed transaction/reconciliation/operations cost.

Dedicated resources increase per-insurer baseline cost/patch/monitor/test effort; templated separate deployments and staged upgrades mitigate drift. No prices, free-tier assurances, hardware capacity, latency, SLO, RPO/RTO or completion date invented. Obtain representative six-month synthetic volumes, concurrency/retention/export/restore measurements and actual approved provider/region quotes before sizing or spending.

## 5. Data flows and failure semantics

| Flow | Data / scope | Failure and audit requirement |
|---|---|---|
| F01 — browser → api | Claim requests/review commands/minimised responses over approved TLS; no browser direct DB/queue/key/object access. **Scope:** Named insurer-bound identity, MFA, purpose/object/portfolio/role and approved origins. | Deny missing/expired/forged/wrong-subject scope; no sample/live fallback. **Audit:** Request/actor/scope/decision IDs; no token or payload in shared logs. |
| F02 — api → database → audit_log | Atomic domain command, immutable original/source references, state/approval/event and outbox entries. **Scope:** Scoped service identity and transaction-bound tenant context; least-privilege DB roles and tested ownership/RLS. | Rollback all changes/events/outbox on validation/persistence failure; no file/memory fallback. **Audit:** Append-only material-event history and receipt with prior/version/config/evidence references. |
| F03 — api → file_storage → database | Quarantined original bytes and hash/size/MIME manifests; sealed originals separate from derived extraction/annotation. **Scope:** Per-insurer bucket/key, case/object grant; scoped short-lived upload/download access after authorisation. | Quarantine/reject mismatched hashes/limits/active content; no public/static storage or replacement original. **Audit:** Collection/transfer/read/correction/disclosure events; all-copy retention/hold tracking. |
| F04 — database → queue → file_storage | Transactional outbox to durable scoped jobs carrying input digests/object IDs, not unrestricted payloads or secrets. **Scope:** Per-insurer worker identity, purpose/portfolio, task schema/version, lease/expiry/approval. | Reauthorise on run/result commit; dedupe retries; timeout/cancel/dead-letter without false-success or duplicate effects. **Audit:** Enqueue/lease/retry/cancel/result hashes and approved workload version. |
| F05 — queue → file_storage → api → database → audit_log | Isolated parser/rule/media/report worker reads approved inputs, returns untrusted structured result/artifact. **Scope:** Non-root job/container scratch with exact object grants; default no network/host/key mount. | Bounded time/memory/input/decompression/output; verify source/result/schema before atomic persistence. **Audit:** Original/extraction location/method/version, rejected/unknown totals, worker and result receipts. |
| F06 — api → queue → ai_provider | Minimised purpose-authorised drafting context only through reviewed provider gateway; no training or cross-client context. **Scope:** Independent per-insurer endpoint/service credential and approved model/operator/location/transfer contract. | Rules-only/no egress default until accepted; deny unknown origin/DNS/redirect/body/region; no public fallback. **Audit:** Model/provider/version/input reference/output hash/limits and human review, without shared prompt logs. |
| F07 — external_connector → api → queue → file_storage | Authorised signed webhook/pull/source receipt using constrained connector gateway and immutable ingestion IDs. **Scope:** Per-source tenant/purpose secret/service identity; nonce/time/digest replay control and approved destinations. | Reject forged/stale/replayed-conflict/private-network/oversize data; no credential forwarding or automatic claim effects. **Audit:** Source/mapping/version/period/input hashes and accepted/rejected rows; no secret logs. |
| F08 — api → database → file_storage → audit_log | Manager/investigator/court report snapshot joins canonical reviewed data and evidence/contribution manifests. **Scope:** Report case/portfolio/purpose/disclosure grant; independent legal/Finance/claims approvals as appropriate. | No accepted final artifact if required feature capability/evidence/authority/signature is missing; preserve draft gaps and contradictions. **Audit:** Snapshot ID, each fact/source locator, included/excluded/redacted items, approvals, annex/page/artifact hashes. |
| F09 — database → file_storage → audit_log → backup | Consistent encrypted per-insurer DB/object/audit/outbox manifests plus approved hold/deletion suppression metadata. **Scope:** Separate backup/restore service identity and key policy; no automatic signing-key/provider-secret file mirror. | Stage restore in isolated empty target; verify hashes/ownership/deletion/reconciliation before activation; no shared fallback. **Audit:** Backup/version/restore validation, measured RPO/RTO and independent owner acceptance. |
| F10 — api → audit_log | Non-PII deployment health/version/licence-entitlement metadata to optional management plane; no case IDs, personal hashes, free text or evidence. **Scope:** Separate management identity/schema allowlist; cannot impersonate or query insurer DB. | Reject unknown/content-bearing fields; plane outage cannot widen grants or merge customer stores. **Audit:** Metadata-only change/release receipts in separate logs; no claimant data. |

All flow regions/transfer assessments remain **unverified**. Preserve SA-region design intent but verify actual API/TLS/CDN/cache/DB/storage/worker/provider/log/backup/support locations and operator/subprocessor contracts, not just primary compute labels. Information Officer/legal assessments and exact purpose authority remain separate. Current domain/front-door/origin/source/served SHA conflict is unresolved; no deployment/DNS action here.

## 6. Current persistence boundaries and target migration dispositions

Twenty inventory boundaries include local JSON/core optional PostgreSQL, versioned collections, identity, SQLite historical/enterprise jobs, private originals, agent/map/telco/observability state, recovery/rights/scheduler memory, voice/browser drafts, portal/media files, mirror/backup and absent runtime. `target-architecture.json.legacy_store_migration` records each source path/observed boundary and proposed target disposition; **all migration_executed values are false**.

This is not automatic conversion. Reconcile source identities/aliases, rows/amounts/currency/status/history, original hashes, economic principal/receipt allocation, approvals, audit, retention/holds/deletion and export versions. Never create fake decisions, consent, cash, fee entitlement or ledger migration balances to make totals agree. Preserve rejected/unknown/conflicting sources and map them explicitly.

Do not equate periodic whole-directory mirroring with canonical transactions or live DR. Address inherited DB TLS/hash/secret-copy/WAL/state consistency risks identified in P7. Recovery/POPIA/scheduler in-memory maps and multiple ledger surfaces need durable canonical acceptance, not merely a new backup filename. Immutable original/evidence history and legally approved restriction/deletion/hold policy must coexist without blanket permanent PII retention.

## 7. Gated migration and rollback stages — none executed

| Stage | Entry gate | Exit proof / rollback |
|---|---|---|
| MIG-0 — Architecture and full-feature/court acceptance design review (UNEXECUTED) | Owner full-product scope and all feature/report dependencies recorded; Security/Information Officer/Finance/claims/legal review identified | **Exit:** ADRs and all module/plane/report boundaries reviewed with named evidence; Court forum/collection/retention/disclosure and report requirements agreed. **Rollback:** No implementation/migration permitted; update proposal only, preserve all current code/data/licences. |
| MIG-1 — Canonical schema, identity, purpose and storage contracts (UNEXECUTED) | Approved ADRs and implementation scope; Prompt 9 canonical-model review and source-ID/alias/correction design accepted | **Exit:** Approved schema/repository/command/outbox tests and two-plane infrastructure plan; No collision/loss/double-counting and authorised purpose/portfolio scope. **Rollback:** Revert additive candidate schema/code in isolated synthetic environment; do not overwrite current stores. |
| MIG-2 — Reproducible synthetic environments and bounded workers (UNEXECUTED) | Reviewed rights/SBOM/native inputs and threat remediations; Scoped infrastructure provisioning approval, synthetic fixtures only | **Exit:** Independent UMA/Liberty synthetic DB/object/key/queue/log/identity/backup proofs; Worker egress/limits, negative access, reliable jobs and verified restore tests. **Rollback:** Destroy only explicitly approved disposable synthetic resources by reviewed plan; no production changes or live fallback. |
| MIG-3 — Map legacy stores and reconcile shadow reads (UNEXECUTED) | Approved legacy/source mapping and period/currency/ID semantics; Verified immutable backup and shadow-read comparison protocol | **Exit:** Every legacy boundary reconciled for counts/amounts/relationships/evidence hashes/approvals; Unmapped/corrupt/duplicate/unknown records quarantined with no invented values. **Rollback:** Stop candidate shadow readers; retain original bytes/stores/backups and discrepancy report; no dual-writer cutover. |
| MIG-4 — Feature-complete report and court pipeline acceptance (UNEXECUTED) | All required feature implementations and lawfully resolved components present; Canonical ledgers/states, evidence, review and immutable contribution snapshot contracts proven | **Exit:** All 34 capability/report contribution requirements accepted end-to-end with actual modes/limitations; Manager/investigator/court bundle tamper/missing-source/contradiction/signature/reproducibility negatives pass. **Rollback:** Keep release blocked and retain last verified snapshot; invalidate affected candidate exports via append-only supersession, never replace originals. |
| MIG-5 — Independent six-month historical evaluation (UNEXECUTED) | Exact insurer/source/environment/purpose/processing authority and release controls accepted; Complete shipped capability/operations/reporting package, mappings and frozen evaluation protocol | **Exit:** Insurer-review ground truth/denominators/benign controls and accepted retrospective reports; No cross-insurer access, hidden truncation, unverified savings or label leakage. **Rollback:** Pause intake and return to last accepted build under approved plan; retain authorised originals/audit and exact reconciliation, no customer deletion. |
| MIG-6 — Controlled live pilot cutover and six-month operation (UNEXECUTED) | Explicit independent live-pilot/build/environment approval plus accepted historical evaluation; All P0/P1/rights/privacy/native/browser/Finance/restore and day-one feature/report gates closed | **Exit:** Single-writer cutover and all money/evidence/approval/job states reconciled; Measured operations/claims impact, representations, Finance and interim/final reporting acceptance. **Rollback:** Quiesce new writes/jobs, snapshot and reconcile in-flight commands/approvals/outbox; approved rollback must not replay financial/external effects or lose decisions. |
| MIG-7 — Validated scale, restore and future topology review (UNEXECUTED) | Accepted pilot/ship operation and measured workload/SLO/cost evidence; Reviewed retention/hold/deletion and restore/upgrade plan | **Exit:** Independent restore/upgrade/incident evidence at accepted RPO/RTO and workloads; Any later shared mode/service split is a new reviewed ADR with no cross-insurer data reuse. **Rollback:** Do not split/share on theory; roll back versioned candidate only after consistent snapshots and in-flight reconciliation, preserving exact audit history. |

Each machine-readable stage includes explicit entry/exit evidence and rollback. No dual-writer financial migration by default. Before a later live switch: quiesce writes/jobs, snapshot/reconcile commands/approvals/outbox/money/evidence and verify replay/correction/export semantics. Rollback cannot blindly restore stale state, repeat external effects, erase a claimant representation or reissue financial events. Existing source/data/licences/history stay intact now.

## 8. Review gate and next boundary

Architecture/source/store/module/report contract tests validate **design completeness only**, not a working implementation, database isolation, cloud geography, full report renderer or court acceptance. [Verification](PROMPT8-VERIFICATION.md) states exact new/fresh/historical tests and blockers. Prompt 8 review candidate can be complete while architecture approval and shipment remain BLOCKED.

Required decisions: approve ADR boundaries and accountable reviewers; independently accept insurer data-plane/identity/purpose requirements; resolve canonical ledgers/states and actual native/licence/model/browser features; agree all-feature report/court source/counsel/signature/disclosure acceptance; choose measured capacity/operations/restore/cost plan; then authorise separately bounded implementation. Prompt 9 canonical data model is next design work, not an executed migration or implicit ADR approval. No human review/signoff, production connection, legal admissibility, fraud-detection result, prevented loss/recovery or payment guaranteed.
