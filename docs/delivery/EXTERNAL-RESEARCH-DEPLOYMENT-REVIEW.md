# External Intelligence & Evidence Research — pre-deployment review

**Implementation exists; deployment is NOT authorised or performed by this document. No successful retrieval of a real South African judgment is claimed.** Local tests distinguish actual MCP/CDP execution from controlled source responses. Independent-host/public-document acceptance remains pending.

## Architecture

```text
Investigator in existing ClaimTrace dashboard
  -> same-origin /api/external-research (named account + workspace + purpose)
  -> fixed HTTPS Research API (server-only secret, opaque workspace scope)
  -> separately deployed Node24 worker: durable jobs / source policies / audit
  -> approved HTTPS source + robots checks + DNS-pinned public IPv4 transport
  -> exact original bytes + SHA-256
       HTML: private CDP fulfills bytes to actual Chrome DevTools MCP navigation;
             page scripts/cache/service workers/subresources disabled; fixed DOM extraction
       PDF: existing PDF.js utility in bounded isolated process
  -> unverified structured source record / exact passages / errors / duplicates
  -> ClaimTrace encrypted research repository / viewer / downloadable ZIP pack
  -> explicit investigator association -> reference-only existing evidence chain
  -> optional existing Forensic Desk independent exact-finding SDK review
```

The service must be hosted **outside Arena**. Neither npm installation nor MCP/CDP opens Arena's outbound network. This implementation does not relay requests through an undeclared proxy, browser extension, third-party search provider or paid AI service. The browser does not freely browse a user's URLs: Node first enforces the source/robots/access policy and the browser receives those exact bytes. This also avoids ambient browser credentials, page-script side effects and arbitrary subresource requests. Static extraction can fail on JavaScript-only sources; no bypass is attempted.

## Implemented module and interfaces

Existing product route: `/external-research`, labelled **External Intelligence & Evidence Research**, with court case intelligence, case library, regulatory/news filters, extracted-text document viewer, local purpose/history, asynchronous job status, evidence packs, monitoring and explicit claim associations. Main claims/App/auth/ledger stack is preserved.

ClaimTrace gateway: `/api/external-research/context`, `/jobs`, `/jobs/:id`, `/jobs/:id/cancel`, `/jobs/:id/original`, `/jobs/:id/pack`, `/jobs/:id/associate`, `/monitors`. No service secret or external browser/CDP URL is sent to the UI. All calls are relative same-origin browser URLs. Only fixed nonpersonal research topics leave ClaimTrace; the investigator's local purpose, claim IDs, claimant IDs/names/medical/bank information do not. Public document URLs themselves must be necessary, lawful and not carry private information; unreviewed retrieval query parameters are refused.

External REST: authenticated `/v1/health`, `/sources`, `/jobs`, `/jobs/:id`, `/jobs/:id/cancel`, `/monitors`; scoped deletion endpoints. MCP JSON-RPC over stateless HTTP at `/v1/mcp` exposes **research_submit** and **research_get** only, not raw `evaluate_script`, navigation, shell, file or arbitrary browser tools. Service clients supply a secret-manager-injected Bearer credential and opaque scope. No browser CORS access; Origin-bearing requests are refused. This is a trusted backend-to-backend interface, not public multi-user OAuth.

Worker jobs: `QUEUED`, `RUNNING`, `SUCCEEDED`, `FAILED`, `CANCELLED`; request UUID + exact input digest makes submission idempotent. ClaimTrace saves submission intent before dispatch; ambiguous submissions can be reconciled with the same request. Interrupted RUNNING work fails explicitly after restart rather than pretending completion. Existing successful locally preserved records can be viewed/exported when the external endpoint is unavailable; explicit remote revalidation is available with `?refresh=1`.

Monitoring polls explicitly approved public document/index URLs daily for seven days; per-scope limit five monitors. It detects changed/new content only on that monitored URL. This is **not** a complete arbitrary-site crawler, full news search engine or guaranteed new-judgment discovery feed. Source search is initially SAFLII's public search endpoint and fixed topics only; other sources support approved direct public URLs. Inaccessible/robots-denied search indexes fail explicitly. Modular source adapters can add reviewed public indexes/RSS feeds later without expanding arbitrary-agent access.

## Evidence and human review

Records include source organisation, original/final URL, nullable title/publication date, UTC retrieval timestamp, type, extracted text, exact relevant passages with text offsets, raw-original SHA-256, publisher classification, UNVERIFIED status, processing metadata and errors. Literal names/dates/case-reference/organisation extraction is labelled heuristic and incomplete, not a model-generated identity conclusion or legal finding. Missing metadata stays null. Primary means publisher provenance, not proof; secondary reporting never becomes a court finding because of a label or hash.

Original preservation requires a separate per-source operator policy; noarchive/noindex/no-store restrictions cause refusal. Originals and extracted documents are encrypted in the existing AES-GCM/SQLite adjunct technology. Deduplication is by bytes within a scope; **each retrieval occurrence preserves its own source provenance**, so identical primary/secondary bytes cannot silently inherit the first publisher's classification. Duplicate content is not independent corroboration. Source errors/challenges do not produce document records.

Association appends only an **Unknown/unverified reference** to the existing main evidence chain; original bytes remain in the encrypted research repository, not the older plaintext original store. A pending host-audit association is not marked complete until append/audit acknowledgment; retry reconciles an existing reference rather than appending it twice. Association does not change claim status, establish identity, reject/delay/repudiate/pay, or recognise money.

The existing Forensic Desk now exposes same-claim host evidence references for supporting/contradictory exact-result findings. Independent reviewer/digest/source-revision/expiry/SDK-audit checks still apply. The **separate original claim-run model-narrative hold remains**; neither an external document nor a reviewed finding is adverse-decision authority.

## Infrastructure and credentials — no paid resources created

Use an **existing approved Linux host/VM or managed workstation** outside Arena first, if available; otherwise obtain budget/hosting approval before provisioning. Initial planning envelope: two CPU cores, about4GiB RAM, persistent encrypted disk with capacity/backup headroom, Node24.13+, a reviewed FOSS Chromium binary with its Linux sandbox working, TLS ingress/reverse proxy, outbound DNS/HTTPS to approved publishers and private loopback CDP. These are planning requirements, **not measured production capacity or performance**. Actual sandbox/native PDF dependencies, package bundle rights, memory/RSS, concurrent load and target architecture must pass host acceptance. No model/GPU is required for this research pipeline.

Install the existing repository dependencies using its reviewed deployment process, then:

```sh
npm ci --prefix external-research --ignore-scripts --omit=optional
# From repository root, with the reviewed configuration below injected:
node --import tsx external-research/main.mjs
```

The independent package pins `chrome-devtools-mcp@1.14.0` and `robots-parser@3.0.1`; no upstream prepare hooks, browser download, npm `@latest`, auto-update, login profile or cloud model is used. MCP npm artifact Git HEAD is **8dd516e3de26ee159a51dae2f3ed58db92ced72a** (additional source/config inspection at c48495f8a00f66885fe4fd963a1fb533b3f38c23 is recorded separately). Apache-2.0 and MIT notices and registry integrity pin are retained. Bundled upstream transitive dependency/security review is still an operator acceptance item. Upstream officially supports Chrome/Chrome for Testing; the existing Chromium binary passed the local fixture, not every deployment/build.

Required service configuration:

| Setting | Meaning |
|---|---|
| `RESEARCH_DATA_DIR` | Protected persistent **encrypted volume**, outside public/static directories |
| `RESEARCH_TOKEN_FILE` | Private regular file injected at runtime by secret management; 32+ random characters; never source/chat/URL |
| `RESEARCH_SOURCE_POLICY_FILE` | Read-only copy of `source-policy.example.json`, initially all denied; enable a source only after actual purpose/terms/retention review, review reference and expiry |
| `RESEARCH_CHROMIUM_PATH` | Absolute reviewed FOSS Chromium executable path; deployment must retain sandbox |
| `RESEARCH_EGRESS_APPROVAL_REF` | Non-secret reference to actual host/TLS/firewall/processing review, not an approval bypass |
| `RESEARCH_PORT` | Private worker port, default3900, behind authenticated TLS ingress |

Required ClaimTrace configuration: `CLAIMTRACE_RESEARCH_URL` is one fixed reviewed **HTTPS origin**; `CLAIMTRACE_RESEARCH_TOKEN_FILE` is the corresponding secret-manager-injected file. Unset means honestly disconnected, not mock success. Rotate credentials and test rollback. The opaque scope uses the existing authentication secret; rotating that key changes remote scope bindings, so plan migration/reconciliation rather than blindly rotate and lose access.

For encrypted-at-rest credentials, use the host's supported encrypted credential facility/secret manager, such as systemd `LoadCredentialEncrypted`, exposing only a protected runtime file. Do not store plaintext credentials in Git, copied `.env` files, shell history, browser storage or database payloads. The example service unit is a **review template**, not an installed/tested deployment. Protect the separate SQLite encryption sidecar key and backups; sidecar0600 is not KMS or protection against full host compromise. Managed disk encryption, consistent SQLite/WAL/key backup and restoration tests remain required.

## Security controls and remaining operational review

- Authenticated named roles, workspace scoping, session/expiry revalidation after awaits, same-origin mutations, synthetic-only ClaimTrace release policy. Service credentials stay backend-only; redirects never receive them.
- Fixed publisher hosts; HTTPS only; no userinfo/ports/private addresses; all A answers checked and socket DNS-pinned with ordinary TLS hostname verification, no ambient proxy or certificate bypass. IPv6-only sources are currently unsupported rather than incompletely filtered. Redirects are bounded and revalidated; cross-source/private redirects denied.
- robots fetched before retrieval; errors/restrictions fail closed. Actual MIT robots parser, minimum per-host delay and declared crawl delay. Per-source terms/processing/preservation review with expiry; CAPTCHA/paywall/login challenges are reported, never bypassed. Challenge detection is conservative and may false-positive.
- At most three safe GET attempts, bounded backoff/Retry-After, 10-second socket timeout, overall60-second job budget, 1MiB document /128KiB robots limits; compressed/unreviewed types refused. One browser/PDF job at a time. PDF process384MiB V8 heap,20seconds,30pages/64k characters; image scans are not OCR-complete. These are application limits, not OS RSS/security isolation.
- Browser starts with fresh private profile and minimal environment, background network/updates/sync disabled, DNS resolution denied, page scripts/service workers/cache disabled, CSP denies active content/subresources, downloads denied, all browser requests intercepted. MCP usage telemetry, CrUX and update checks explicitly disabled. Caller cannot submit script, file or CDP commands. Private loopback CDP is never exposed by REST.
- **OS egress/sandbox controls must still be tested on the external host.** A browser test with one private endpoint is not a complete firewall/telemetry proof. Run unprivileged, enforce resource/process limits, encrypted private temporary storage/runtime directory and source/service-only egress; do not use `--no-sandbox` in deployment. Service rejects the synthetic unsandboxed-test setting.
- Service120 requests/minute,10 jobs/scope/hour,200 active history refs/deployment,5 monitors/scope,7-day job access expiry; ClaimTrace50 history jobs/8 retained retrieval occurrences per workspace, existing12MiB encrypted scope/10,000 audit-event bound. Capacity failures are explicit; reviewed archival/retention operations and sizing are required before larger use. Purging is explicit, not a scheduler. Backups, legal hold and device/export copies require separate policy. The adjunct is not an externally anchored immutable audit journal, production canonical PostgreSQL or a distributed multi-replica queue.

## Before any deployment

1. Owner approves host/location, operational ownership and zero/new budget boundary. No host or paid service has been created here.
2. Operator reviews TLS/private ingress, disk/runtime-secret encryption, sandbox, OS egress, package/browser/native licences and source-specific permissions/terms/robots. Leave unreviewed sources denied.
3. Run local/API/security/MCP/CDP/UI tests on the host and keep exact versions/log hashes; test timeouts, restart, cancel, corruption, quota, backup/restore and source denial. Verify secrets/claimant data never appear in source requests or logs.
4. Run a **real public judgment** through `external-research/verify-deployment.mjs` from the approved environment. Inject service URL, secret file, actual public judgment URL, source ID (`saflii`, `judiciary` or `government`) and an operator-reviewed public case reference using `RESEARCH_VERIFY_*` variables. The script checks original hash, nonempty extraction, exact case-reference presence and duplicate detection and writes a private `external-research-verification.json`. It refuses localhost/HTTP, requires actual returned original bytes and never marks legal truth/release approval. Retain source permission, deployment/network/TLS logs and original custody evidence. If robots/terms block the document, choose another lawful public source or manual authorised upload—never bypass it.
5. Connect the ClaimTrace gateway, repeat request → record → source passage → viewer → duplicate → claim association → independent finding review → downloadable pack, and record independent acceptance. Do not enable private real claims by changing an approval-reference string.

## Acceptance status

| Requested test | Current evidence |
|---|---|
| 1. ClaimTrace requests external research through API | PASS locally, real gateway/REST/job worker with controlled public-response fixture; external HTTPS deployment pending |
| 2. Service accesses permitted websites independently of Arena | **NOT DEMONSTRATED — approved external host not provided/deployed** |
| 3. Real SA court judgment retrieved | **NOT DEMONSTRATED — no real public judgment retrieval claimed** |
| 4. Original URL and SHA-256 recorded | PASS for controlled bytes and real generated PDF extraction; real-public-document counterpart pending |
| 5. Extraction/passages linked to source | PASS locally, exact offsets/provenance; actual MCP/CDP static synthetic document passed |
| 6. Duplicates detected | PASS locally, scope-bound hashes; separate source occurrences retain classification |
| 7. Results appear inside ClaimTrace | PASS real production frontend/browser + REST fixture, document viewer/pack/claim link |
| 8. Primary vs secondary clearly distinguished | PASS local API/browser, remote status/classification cannot promote to confirmed |
| 9. Failures reported without invented evidence | PASS local robots/TLS/network/access/retention/extraction/restart/cancel/security tests |

These are scoped engineering results, not nine accepted live tests. Full regression results and source hashes: `docs/delivery/EXTERNAL-RESEARCH-VALIDATION.md`.

## How the previous three blockers will be closed

**Real local model:** keep research deterministic and usable without a model. Separately provision reviewed **FOSS runtime and permissively licensed weights** on the intended host; record exact licences/hashes, CPU/RAM/cgroup/storage, enforce denied external inference/telemetry egress, and benchmark actual cold/warm completion, tokens/second, cancellation, failure and concurrent resource budgets through ClaimTrace's real local SDK/audit path. A literal-loopback URL or runtime doctor is not proof. Do not choose a proprietary free tier or install large weights blindly. The doctor remains blocked until actual inference evidence exists.

**Five historical allegations:** create one dossier per allegation after external verification works. Retain public news as Secondary/UNVERIFIED; obtain the actual issuer/court/regulator document where it exists; preserve originals, exact passages, case references, dates, procedural posture, contrary evidence, source permission and human review. If a primary source cannot be found, retain that limitation rather than inventing a court finding. The fictional exercises are not automatically rewritten as history. This service supplies retrieval/custody, not historical truth certification.

**Production insurer/security/legal acceptance:** engineering can close measurable controls and assemble evidence, but cannot grant another organisation's authority. Use independent per-insurer architecture/data design, least privilege/RLS, POPIA purpose/minimisation/retention/cross-border review, security testing, key custody/audit, backup/restore/disaster recovery, Finance and legal sign-off. Keep decisions/money distinct from research. The original claim-run narrative stays held until its own exact-output/source/expiry/independent-review/audit path is implemented and proven; the separate finding review is not a substitute. No production/live-data approval is claimed.

## Main changed files

`external-research/{sources,retrieve,browser,extract,pdf-worker,jobs,http,main}.mjs`, independent package/lock/notices/source-policy/deployment verifier; `server/externalResearch.ts`; existing server/App/routes/layout wiring; `src/components/ExternalResearchView.tsx`; same-claim host-reference addition in existing Desk; API/security/vendor/browser test runners and fixtures; CI's explicit no-hook nested-package install; updated provenance/inventory/persistence/readiness manifests. Exact final paths/results appear in the validation report.
