# Source-connected investigation increment

Prepared 2026-11-29. Implementing-agent engineering record, **not independent approval, insurer acceptance, production deployment proof or completion of issue #47**.

## What is now connected

Open **Claims → selected claim → Investigate the selected claim → Load sources and assemble view**. The Evidence & value investigation surface links to this workflow; its earlier ledger-only local planner remains correctly labelled and separate.

The new `POST /api/claims/:claimId/investigation-surface` is an explicit, read-only request. POST keeps the question out of URL/history/query strings; the endpoint does not save it. The selected current workspace supplies the claim, exact-claim/same-org evidence records, and exact-claim recovery records. Policy-only evidence is deliberately excluded. Missing, duplicate/conflicting, malformed, over-limit or changed snapshots are refused, never replaced with a different fixture.

Five host-rendered panels now have a common source-bound response:

1. **Overview:** claim/policy/status/submission fields, exact-claim record coverage and a digest of the bounded record projection. This digest is not an authenticated original-byte receipt or an atomic canonical snapshot.
2. **Explanation:** cites the actual claim AVS field and evidence record IDs, recorded adapter/classification/hash and original-stored metadata. No model-authored facts or calibrated confidence is implied. Innocent alternatives and corroboration need human review.
3. **Comparison:** the investigator selects two loaded stored summaries. A deterministic, cited, line-level text diff distinguishes absent versus changed lines. This does **not** extract or verify original document fields, establish identity, compare authentic documents semantically, or conclude wrongdoing. It requires two records; the application does not fabricate a second document when the current seed has fewer.
4. **Relationships:** displays only explicit claim `policy_ref`, evidence `case_ref` and recovery `claim_ref` links. It does not infer bank ownership, beneficiary identity, personal connections or culpability. The existing relationship workbench remains accessible.
5. **Recovery:** displays linked source records and each recorded original-payout field separately. No aggregate, cash recovery, legally recoverable balance, financial recognition or incremental prevention is calculated. Existing recovery/reconciliation tools remain accessible.

Original vault, document intelligence, maps/address, SIM/RICA, agents, human review and existing functionality are not removed. Existing explicit agent-analysis/proposal review remains a separate workflow; assembling a view does not silently invoke it.

## What AI does—and does not do

The handler calls the **existing** model chain only when the existing model policy allows execution. It does not enable an endpoint, external egress or credentials.

- `rules_only`: no model call. The UI explicitly says so.
- Allowed configured model: receives a fixed instruction, allowlisted intent category tokens derived locally from the request, and evidence/recovery counts. **No raw question, claim ID, email, source text, amount, hash or original is passed to the layout model.** It returns only a panel-enum array. Requested coverage and catalogue/schema limits are validated before a host-owned A2UI message is constructed.
- Unavailable, blocked, malformed, unsupported or incomplete output: a visibly labelled rules-only fallback. Arbitrary facts, prose, actions, URLs, HTML, bindings and decisions are not accepted.

The configured-model path is exercised with injected model responses, **not a live approved AI-provider execution or acceptance test**. This uses ClaimTrace's constrained application-owned A2UI receiver, not the upstream SDK/full-protocol renderer. The SDK's earlier dependency/security objection remains unchanged.

## Boundaries and engineering review

- Route mounted after unchanged login, signed scope, identity-session and workspace-isolation middleware; no new visitor login exemption or download bypass. Login-required installations require authentication for this POST.
- The signed account's role wins over simultaneous sample-tenant/display-role hints. The route permits investigation/legal/compliance actors and denies Finance/underwriter source expansion. Fictional visitor roles are not production claim-assignment authorisation.
- Insurer-data mode is explicitly blocked before and after awaiting the model. No real-data integration approval is inferred.
- Before disclosure, identity-session revocation, actor/workspace/role and the projection digest are checked again. Two reads are **not** an atomic canonical barrier or protection against every possible concurrent change.
- One in-flight request per process-local workspace/actor lease, bounded global capacity. This is not distributed throttling, a quota/billing system or model-service availability assurance.
- Selected claim/role remounts, abort/sequence guards and session/workspace events clear stale responses. Browser helper tokens are neither exported nor logged by this component. Browser validation is rendering defence, not server authority.
- Response uses private/no-store. No store commands, run/proposal creation, financial changes, audit append or source verification is performed. Actual store before/after tests check the no-write property.
- Storage schemas, migrations, secrets, model policy, dependencies, source adapters, original-vault and financial/decision engines are unchanged. Persistence-readiness source inventory has an additive implementing-agent re-review; every previous risk/acceptance hold stays open. Older PR53 pinned evidence remains historical and is not rewritten to imply this later change was already reviewed.

## Validation

See `source-connected-investigation-evidence.json` for measured results and pinned inputs. Browser comparison uses an explicitly synthetic two-summary projection fixture; the other new browser scenarios call the actual local backend. None prove public preview access or Render deployment. The local preview uses an isolated synthetic data root and rules-only mode.

## Finite shipment dependencies—not a new MVP or reduced scope

This closes the disconnected selected-claim source/view path in the sample workspace. It does **not** complete the fully AI-driven, live-source insurer product. Issue #47's seven release packages remain open:

| Package | Remaining release evidence/dependency |
| --- | --- |
| Design/contracts | Approved source/authority/canonical/report contracts; named domain and independent review. |
| Canonical persistence/planes | Approved migrations and authoritative transactional snapshots/outbox; tenant assignment/RLS, independently tested insurer planes, concurrency/rollback/restore. Migration remains held. |
| All-feature source/runtime rights | Real insurer/source connections, purpose/access/rights, trustworthy original retrieval/extraction/citations, meaningful verified document comparison and relationship/entity facts; approved model runtime. All 34 features remain in scope. |
| Prevention/recovery/Finance | Bank-grounded receipts/reversals, accepted monetary classifications/costs, prevention counterfactuals and independent Finance proof; no source record is promoted into cash. |
| Reports/court/release | Approved runtime authority/source adapters into report generation, all-feature manager/investigator reports, counsel-reviewed court package and trusted release receipts. Offline ports are not approved runtime adapters. |
| Operational/privacy/security/insurer acceptance | Information Officer/POPIA, compliance, security, legal, claims/forensics/underwriting, Finance and operational approvals; rights lifecycle, incident/backup/restore tests and named insurer acceptance. |
| Maps-last/rehearsal/pilot/deployment | Final maps checks, six-month historical review into live pilot, release rehearsal and verified deployment/access in the selected Render environment. Owner-reported Render repair is not independently verified here. |

No validated shipment date or percentage is asserted. These dependencies are release criteria for the requested full product, not claims that the user needs to prove demand or payment again.
