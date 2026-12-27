// Decision repro harness (Fault 4 diagnostic — owner step 3).
// Scripts the three diagnostic paths so that when the ABC session's four facts arrive
// (signed-in role, claim reference, button state, message shown) the fault is pinned by
// running this, not by exploratory clicking. Synthetic disposable workspace only.
//
//   Path A — ROLE MATRIX: fresh sign-in as every rig role, then the claim-routing
//            overview: which roles hold red_clear / red_act / amber_act. If the decide
//            button did not render for the ABC tester, this table says which role they
//            were and what their role may do.
//   Path B — READINESS FACTS: the API-side mirror of the decide button's gates for one
//            open red review: permissions, the claim's detail (checks), and the
//            evidence-citation requirement the server enforces on any clearing action
//            (a clearing POST with no evidence is attempted and must be refused 400
//            EVIDENCE_REQUIRED — that refusal, not a silent button, is what the screen
//            must explain).
//   Path C — FORCED REFUSALS (legibility evidence):
//            C1 double-disposition: a final action, then a second POST on the same
//               review -> 409 REVIEW_ALREADY_CLOSED.
//            C2 ordinary decision while a review is open: POST /claims/:id/decision
//               -> 409 ACTIVE_REVIEW_TRANSITION_REQUIRED.
//            Both bodies are recorded verbatim: they are exactly the strings the screen
//            surfaces (friendlyMessage passes the server's human text through on 409).
//
// Usage: node scripts/decision-repro.mjs [--out <path>]
// The app must be up on 127.0.0.1:3320 (restart: /tmp/ct-perf/restart-app.sh; Postgres:
// /tmp/ct-security-pg/package/native/bin/pg_ctl -D /tmp/ct-security-rig/pgdata start).
//
// WEDGE ROOT CAUSE (27 Dec, instrumented session — owner ruling 2):
//   Signature: /api/health answers 200; any AUTHENTICATED claim-routing request hangs;
//   then the whole app stops answering everything (health included) for minutes.
//   Reproduction: restart the app fresh, sign in, GET /api/v1/claim-routing/overview
//   with the bearer token. Observed during the hang: RSS 145MB -> 1.15GB, ~50% CPU
//   (one core saturated), Postgres pool IDLE (2 conns, no active query), zero
//   blocked-egress activity. Health keeps answering only until the heap pressure
//   reaches GC pauses, then it too hangs.
//   Mechanism: the first authenticated overview runs ensureAssessed()
//   (server/claimRouting.ts:518) synchronously before responding. On the rig workspace
//   (10k-claim perf uploads) the CT-PERF-01 watermark skip (assess_watermark.stamp
//   check, :521) does not match, so ONE full pass runs: scenario-universe expansion,
//   assessClaim + inputs_sha256 per claim, audit pushes, ~1GB of allocations —
//   saturating the event loop until it finishes. Overnight wedges match this class.
//   RULED OUT: pool exhaustion/leak (flat at 2-5 idle through 8 timed requests),
//   Postgres-side waits (no active query during the hang), egress/DNS (blocked-egress
//   log last entry 25 Dec), synchronous spin at idle (CPU decays to ~7% when no
//   routing request has fired).
//   FINAL PROBE (same session, fresh boot): the first authenticated overview did NOT
//   complete within 300 seconds (RSS 146MB -> 1115MB, CPU 113%); a second overview also
//   hung behind it. So one pass is minutes of near-full-core work with a ~1GB heap, and
//   the app is dead to EVERYONE (health included) until it drains. Whether the stamp
//   diverges per boot or the pass re-runs per request, the pilot-blocking fact stands:
//   a busy assessor's first authenticated click after a restart must never cost minutes
//   of a frozen app. FIX (own PR, with regression tests): bound the first pass
//   (incremental chunks that yield to the event loop, or lazy per-claim assessment on
//   open), pin why the CT-PERF-01 watermark skip misses on this workspace (stamp
//   volatility vs hydrate() restore), and re-check SCENARIOS expansion over a 10k book.
//   This harness is unblocked when the first authenticated overview answers in <5s.
// The rig state (users per role) and passwords come from /tmp/ct-security-rig.
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';

const BASE = 'http://127.0.0.1:3320';
const RIG = '/tmp/ct-security-rig/';
const outArg = process.argv.indexOf('--out');
const OUT = outArg > -1 ? process.argv[outArg + 1] : '.held/decision-repro/evidence.json';

const state = JSON.parse(fs.readFileSync(RIG + 'state.json', 'utf8'));
const sec = JSON.parse(fs.readFileSync(RIG + 'secrets.json', 'utf8'));

async function call(method, path, { token, body } = {}) {
  const r = await fetch(BASE + path, {
    method,
    headers: {
      origin: BASE,
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      'idempotency-key': randomUUID(),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(90000),
  });
  const text = await r.text();
  let json;
  try { json = JSON.parse(text); } catch { /* non-JSON */ }
  return { status: r.status, json, text: text.slice(0, 400) };
}

const diag = { started_at: new Date().toISOString(), base: BASE, paths: {} };
const t = state.tenants.alpha;
const SEED_ROLE = { tenant_admin: 'tenant_admin', claims_manager: 'claims_handler', investigator: 'investigator', finance: 'finance_auditor', read_only: 'read_only' };

// Fresh sign-in per rig role (sessions in state.json go stale across app restarts).
const sessions = {};
for (const [role, seed] of Object.entries(SEED_ROLE)) {
  const u = t.users[seed];
  if (!u) { diag.paths.role_matrix ??= { errors: [] }; diag.paths.role_matrix.errors.push(`rig user missing: ${seed}`); continue; }
  const pw = sec.passwords[`alpha:${seed}`];
  const r = await call('POST', '/api/v1/auth/login', { body: { email: u.email, password: pw } });
  if (r.status === 200 && r.json?.access_token) sessions[role] = { token: r.json.access_token, user_id: r.json.user?.user_id ?? u.user_id, role: u.role };
  else sessions[role] = { login_status: r.status, error: r.json?.error?.message ?? r.text };
}

// Path A — role matrix over the claim-routing overview.
const overviewByRole = {};
diag.paths.role_matrix = {};
for (const [role, s] of Object.entries(sessions)) {
  if (!s.token) { diag.paths.role_matrix[role] = { login_failed: s.login_status, error: s.error }; continue; }
  const r = await call('GET', '/api/v1/claim-routing/overview', { token: s.token });
  const j = r.json ?? {};
  overviewByRole[role] = j;
  diag.paths.role_matrix[role] = {
    overview_status: r.status,
    server_permissions: j.permissions ?? null,
    open_reviews: (j.reviews ?? []).filter?.((x) => x.status !== 'disposed' && x.status !== 'closed').length ?? j.open_reviews ?? null,
    note: r.status !== 200 ? (r.json?.error?.message ?? r.text) : undefined,
  };
}

// Pick one open red review from the claims manager's view for paths B and C.
const mgr = sessions.claims_manager;
const reviews = (overviewByRole.claims_manager?.reviews ?? []).filter((x) => x.status !== 'disposed' && x.status !== 'closed');
const red = reviews.find((x) => x.kind === 'red_pre_payout');

// Path B — readiness facts for that review (detail + citation enforcement).
if (red && mgr?.token) {
  const detail = await call('GET', `/api/v1/claim-routing/claims/${encodeURIComponent(red.claim_ref)}`, { token: mgr.token });
  const j = detail.json ?? {};
  const checks = j.assessment?.checks ?? [];
  diag.paths.readiness = {
    review_id: red.review_id,
    claim_ref: red.claim_ref,
    detail_status: detail.status,
    light: j.claim?.light,
    check_count: Array.isArray(checks) ? checks.length : null,
    checks_fired: Array.isArray(checks) ? checks.filter((c) => c.state === 'flag' || c.state === 'red').map((c) => c.rule_id) : null,
    permissions: j.permissions ?? null,
    citation_gate: null,
  };
  // The server-side mirror of the readiness gate: a clearing action without cited evidence.
  const noEv = await call('POST', `/api/v1/claim-routing/reviews/${encodeURIComponent(red.review_id)}/disposition`, {
    token: mgr.token,
    body: { action: 'clear_for_normal_processing', reason: 'Diagnostic: clearing without citing evidence must be refused.' },
  });
  diag.paths.readiness.citation_gate = {
    status: noEv.status,
    code: noEv.json?.error?.code,
    message: noEv.json?.error?.message,
    expected: noEv.status === 400 && noEv.json?.error?.code === 'EVIDENCE_REQUIRED',
  };
  // C1 — double disposition: a final, non-clearing action (refer_for_investigation), then again.
  const first = await call('POST', `/api/v1/claim-routing/reviews/${encodeURIComponent(red.review_id)}/disposition`, {
    token: mgr.token,
    body: { action: 'refer_for_investigation', reason: 'Diagnostic: first final disposition (double-post test).' },
  });
  const second = await call('POST', `/api/v1/claim-routing/reviews/${encodeURIComponent(red.review_id)}/disposition`, {
    token: mgr.token,
    body: { action: 'refer_for_investigation', reason: 'Diagnostic: second POST on the same review must be refused.' },
  });
  diag.paths.refusal_closed_review = {
    first_status: first.status,
    second_status: second.status,
    second_code: second.json?.error?.code,
    second_message: second.json?.error?.message,
    expected_legible: second.status === 409 && Boolean(second.json?.error?.message),
  };
  // C2 — ordinary decision while a review is open on that claim.
  const dec = await call('POST', `/api/v1/claims/${encodeURIComponent(red.claim_ref)}/decision`, {
    token: mgr.token,
    body: { decision: 'approve', reason_code: 'DIAGNOSTIC', reason: 'Diagnostic: ordinary decision while a review is open must be refused with the transition process named.' },
  });
  diag.paths.refusal_open_review_transition = {
    status: dec.status,
    code: dec.json?.error?.code,
    message: dec.json?.error?.message,
    expected_legible: dec.status === 409 && Boolean(dec.json?.error?.message),
  };
} else {
  diag.paths.readiness = { skipped: 'no open red review visible to the claims manager (record role_matrix instead)' };
}

fs.mkdirSync(OUT.split('/').slice(0, -1).join('/'), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(diag, null, 2));
console.log('evidence written:', OUT);
console.log(JSON.stringify({
  role_matrix: Object.fromEntries(Object.entries(diag.paths.role_matrix ?? {}).map(([k, v]) => [k, { login: v.login_failed ? 'FAILED' : 'ok', red_clear: v.server_permissions?.red_clear, red_act: v.server_permissions?.red_act, amber_act: v.server_permissions?.amber_act, open: v.open_reviews }])),
  citation_gate: diag.paths.readiness?.citation_gate,
  refusal_closed: diag.paths.refusal_closed_review,
  refusal_open: diag.paths.refusal_open_review_transition,
}, null, 2));
