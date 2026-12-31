# ClaimTrace — Architecture Report (existing-system baseline)

_Date: 2026-12-24 · Baseline commit: `f5f11fd6` (branch `arena/81bbfd0f-claim-trace`) ·
Method: direct code inspection + Graphify code-only AST graph (18,754 nodes /
45,526 edges over 1,876 files, local extraction, no LLM pass). No code was
changed for this report._

## 1. System shape

ClaimTrace (NahaShield) is a TypeScript monorepo: a React/Vite frontend and an
Express server in one deployable, with a deterministic rules engine, file/SQLite/
Postgres persistence options, and an evidence vault built on a hash chain plus
content-addressed originals. It runs synthetic-data-only unless deliberately
started in insurer mode with a verified database and strong secrets.

```mermaid
flowchart TB
  subgraph client["Browser (React + Vite)"]
    ui["v2 screens: triage, claims, workspace,<br/>consent review, evidence vault, board"]
    classic["classic screens + section screens"]
  end
  subgraph server["ClaimTrace server (single Node process)"]
    s1["server.ts — composition root<br/>111 route registrations, middleware chain"]
    mw["same-origin POST guard · rate limits<br/>session/identity enforcement · audit actor"]
    iso["workspace isolation (AsyncLocalStorage)<br/>per-tenant scoped stores"]
    routers["~50 router modules: intake, vault,<br/>routing, consent, agents, research…"]
    store["NahaShieldStore — commands, audit log,<br/>hash-chained evidence append"]
    engine["src/lib/engine — pure TS rules:<br/>16 qualification checks, RAG lights,<br/>consent, collision, document checks"]
    orig["EvidenceOriginals — SHA-256 content-<br/>addressed files, outside public tree"]
    wb["Workbench (in #180): compiler +<br/>in-process synthetic snapshot engine"]
  end
  subgraph data["Persistence"]
    pg[("PostgreSQL (insurer mode)<br/>21 migrations, RLS, append-only audit")]
    fs[("Local state files + SQLite side stores<br/>(synthetic/demo mode)")]
  end
  ui --> s1
  classic --> s1
  s1 --> mw --> iso
  iso --> routers --> store
  store --> engine
  store --> orig
  store --> pg
  store --> fs
  routers --> wb
```

## 2. Component inventory (tracked files)

| Area | Files | Notes |
|---|---|---|
| `src/` | 610 | 280 under `src/components/` (v2 screens + classic + enterprise) |
| `server/` | 354 | composition, routers, stores, gates; ~50 `express.Router()` modules |
| `tests/` | 119 | incl. `tests/ci-gates/` delivery-contract specs |
| `db/` | 22 | 21 migrations + seeds |
| `scripts/` | 71 | delivery manifests, readiness/inventory generators, test baseline runner |

Genuine hubs (Graphify degree): `server.ts`, `server/store.ts`,
`src/lib/engine/types.ts`, `server/workspaceApi.ts`. Largest risk concentration
is expected there — `server.ts` is a 2,079-line composition root.

## 3. Database map (21 migrations, `db/migrations/`)

- Identity & tenancy: `001` initial schema, `004` identity workspaces,
  `005` workspace key, `015` extra roles, `018` pending-role approval.
- Evidence: `002` evidence originals; chain integrity is application-level
  (hash-chained appends verified before every write).
- Security structure: `006` core-table RLS, `012` reconciliation RLS,
  `013` audit append-only.
- Domain: `003` reconciliation, `008` party cards, `009`–`010`/`014`
  collision/network rules, `011` claim routing, `016` routing source,
  `017` sample book, `019` profile erasure, `020` consent facts nullable,
  `021` consent conflict review.
- Relationships that matter: claims → evidence (`case_ref`), claims →
  consent policies (`policy_ref`), tenants → workspaces → scoped stores.
  **There is no foreign key from `evidence_items.case_ref` to a claim** —
  binding is enforced in application code (see CT-UX-006 report).

## 4. API surface

- `server.ts` registers ~111 routes/mounts directly (auth, state, vault,
  intake mounts, workforce, rooms, leakage, lookback, reconciliation,
  parties, network, providers, admin/owner, …) and mounts ~50 router modules.
- Universal middleware: security headers, same-origin POST enforcement,
  signed-session enforcement, audit-actor injection, workspace isolation,
  intelligence scope.
- Auth: bearer access + refresh tokens (`/api/v1/auth/*`), Google auth,
  second-admin approval for payment-capable roles, role matrix in
  `server/rbacMatrix.ts` enforced server-side via `can()` gates.

## 5. Evidence Vault (summary; detail in CT-UX-006 report)

Hash-chained, append-only vault (`verifyEvidenceChain` checked before every
append; tamper state fails closed). Originals retained content-addressed by
SHA-256 per organisation, 0600/0700, hash-verified on write and read.
Downloads are role-gated and audited (`EVIDENCE_ORIGINAL_READ`). Ingestion
records detected-vs-declared MIME, examination hashes, PII redaction counts.

## 6. AI / agent functionality

Deterministic rules engine first (16 qualification checks, traffic lights,
consent three-state logic: Unknown ≠ Yes/No/clean). Agent layer
(`claimsAgents*`, `agentsApi`, insurance-team rooms, hosted synthetic
executor) is approval-gated: agents propose, humans approve; approved
evidence appends are recorded as such. Model calls go through a policy layer;
the Phase-1 workbench (PR #180) is a deterministic compiler with no external
model and now runs in-process.

## 7. Testing infrastructure

- `node:test` suites across `server/`, `src/lib/engine/`, `tests/ci-gates/`
  (~3,200 tests at baseline; CI green on the #186/#180 merges).
- Delivery-contract gates (`tests/ci-gates`, 493 specs) pin manifest hashes,
  censuses (store commands/returns, public methods), locked test names.
- E2E-by-spawn pattern: several suites boot the real server on a free port
  (`uploadEvidenceE2E`, `evidenceBindingE2E`).
- Playwright suites exist for UI flows (CI-run where configured).

## 8. Deployment configuration

Single Node process (`tsx server.ts` in dev; built server in production),
Vite-served frontend; synthetic vs insurer data mode selected by env with
fail-closed insurer-mode safety checks (verified TLS DB, auth secret,
absolute data dir). No production deployment is part of this audit.

## 9. Known technical debt (observed, ranked in defect register)

1. `server.ts` composition-root size (2,079 lines; ~111 direct registrations).
2. `case_ref` is an overloaded, unenforced binding key (claim id *and* policy
   id namespaces; no FK; store-level appends trust callers).
3. Delivery manifests are hash-coupled to source text — any wording change
   requires the 3-script regeneration ritual (documented, but fragile).
4. Large production dependency surface (678 prod deps) with transitive
   advisories outstanding (`minimatch`).
5. Bundled/minified artefacts in-tree (`workforce-pdf.worker.mjs` hub noise
   in the graph) complicate static analysis.

## 10. Recommendations (ranked)

1. (P2) Namespace-aware binding assertion inside `appendEvidence` or an
   explicit synthetic-ref allowlist for the hosted executor; keep HTTP guard.
2. (P2) Resolve `minimatch` advisories by explicit upgrade; keep Dependabot.
3. (P3) Ingest mismatch check over *all* extracted refs; vault filter clarity
   for policy-bound items.
4. (P3) Incremental `server.ts` decomposition behind existing tests — only
   when touched for other reasons; no big-bang refactor.

## 11. Phase 2 update (2026-12-24)

Evidence binding is now enforced in three layers that agree: the HTTP route
guard (exact workspace/tenant claim), the store classifier
(`classifyEvidenceBinding` — claim/policy books or an explicit synthetic
declaration, `binding_kind` sealed on the record), and the ingest reference
evaluator (all extracted references judged fail-closed). Dependency tree:
one scoped `minimatch@^11` override takes the production audit to zero
vulnerabilities. The vault presents the three binding namespaces by label
without navigation or workflow changes. No schema migration was needed —
`binding_kind` rides on the record and is derived from the books for older
records; Postgres rows simply recompute it on read via the same fallback.

## 12. Phase 2.1 update (2026-12-24) — binding_kind persistence + hash v2

Supersedes the Phase 2 note that no schema migration was needed. Re-deriving
the classification from the books on read is derivation, not persistence,
and the chain hash did not cover the field; both are corrected:

- **Schema:** migration 022 adds nullable `evidence_items.binding_kind`
  (CHECK-limited to `claim|policy|synthetic`) via `CORE_STORE_MIGRATIONS` —
  additive, idempotent at startup, existing rows untouched (NULL = legacy).
  Rollback-safe both ways: older binaries omit the column on INSERT (NULL)
  and ignore it on read; new binaries migrate before first use.
- **Store:** append INSERT binds the sealed kind as parameter `$17`; the
  `SELECT *` load mapper restores only whitelisted enum values. JSON-file
  and workspace serialisation already carried the field and are unchanged;
  API snapshots were already consistent.
- **Chain:** `computeChainHash()` emits the v2 canonical form
  (`v:2` + `binding_kind`) when a kind is present, v1 otherwise.
  `verifyEvidenceChain()` accepts v2-or-v1 for kind-bearing records
  (Phase-2-window records sealed with v1 hashes keep verifying) and v1-only
  for legacy records. No rehash/repair of history is performed or required;
  repair paths that recompute hashes from record fields now naturally
  produce v2 for kind-bearing records if ever invoked.
- **Tests:** `vaultBinding.test.ts` (hash-level, incl. hand-computed v1
  known-answer) and `server/evidenceBindingPg.test.ts` (real PostgreSQL
  restart round-trip; runs in CI on PostgreSQL 16 and 17). Local proof used
  a temp-only PGlite-socket harness outside the repo — no dependency added.
