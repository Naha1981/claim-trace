// OSINT worker: identifier rules, reviewed Maigret database, runner arguments,
// result parsing and the encrypted one-at-a-time job service. Synthetic only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { ForensicStore } from "./forensicStore";
import {
  looksLikeSaIdNumber,
  forbiddenIdentifier,
  normaliseIdentifier,
  validateJob,
} from "../osint-worker/validate.mjs";
import { buildReviewedDatabase, EXCLUDED_TAGS } from "../osint-worker/maigret-policy.mjs";
import { maigretArgs, parseMaigretReport } from "../osint-worker/maigret.mjs";
import { OsintJobs } from "../osint-worker/jobs.mjs";
import { osintServer } from "../osint-worker/http.mjs";

/** Builds a checksum-valid synthetic SA ID number (fictional person). */
function syntheticSaId(prefix = "800101500908") {
  for (let d = 0; d <= 9; d++) if (looksLikeSaIdNumber(prefix + d)) return prefix + d;
  throw Error("no check digit");
}

test("identifier rules: SA ID, bank/card and medical details are never searchable", () => {
  const id = syntheticSaId();
  assert.equal(looksLikeSaIdNumber(id), true);
  assert.equal(forbiddenIdentifier(id), "SA_ID_NUMBER_NEVER_SEARCHED");
  assert.equal(forbiddenIdentifier("4111 1111 1111 1111"), "BANK_OR_CARD_NUMBER_NEVER_SEARCHED");
  assert.equal(forbiddenIdentifier("cause of death TB"), "MEDICAL_INFORMATION_NEVER_SEARCHED");
  for (const [type, value] of [
    ["username", id],
    ["full_name", "Thabo HIV"],
    ["phone", id],
    ["id_number", "x"],
  ])
    assert.throws(() => normaliseIdentifier(type, value));
  assert.equal(normaliseIdentifier("phone", "082 555 0100"), "+27825550100");
  assert.equal(normaliseIdentifier("email", "Syn.Person@Example.INVALID".replace(".INVALID", ".test")), "syn.person@example.test");
  assert.equal(normaliseIdentifier("full_name", "Nomsa van der Merwe"), "Nomsa van der Merwe");
  assert.throws(() => normaliseIdentifier("username", "bad user/../x"));
});

test("job validation: exact fields, approval reference, and Maigret accepts usernames only", () => {
  const base = {
    request_id: randomUUID(),
    tool: "maigret",
    identifier_type: "username",
    value: "syn_alpha",
    subject_role: "deceased",
    purpose: "Synthetic death verification purpose",
    approval_ref: "ct-approval-1",
  };
  assert.equal(validateJob(base).value, "syn_alpha");
  assert.throws(() => validateJob({ ...base, identifier_type: "email", value: "a@b.test" }), /TOOL_DOES_NOT_SUPPORT/);
  assert.throws(() => validateJob({ ...base, extra: 1 }), /INVALID_OSINT_REQUEST/);
  assert.throws(() => validateJob({ ...base, tool: "sherlock" }), /INVALID_OSINT_REQUEST/);
  assert.equal(validateJob({ ...base, tool: "social_analyzer" }).tool, "social_analyzer");
  assert.throws(() => validateJob({ ...base, tool: "social_analyzer", identifier_type: "phone", value: "0825550100" }), /TOOL_DOES_NOT_SUPPORT/);
  assert.equal(validateJob({ ...base, tool: "spiderfoot", identifier_type: "phone", value: "082 555 0100" }).value, "+27825550100");
  assert.throws(() => validateJob({ ...base, tool: "spiderfoot", identifier_type: "full_name", value: "Syn Person" }), /TOOL_DOES_NOT_SUPPORT/);
  assert.throws(() => validateJob({ ...base, subject_role: "neighbour" }), /INVALID_OSINT_REQUEST/);
  assert.throws(() => validateJob({ ...base, approval_ref: "x" }), /INVALID_OSINT_REQUEST/);
});

test("reviewed Maigret database removes bot-protection bypass, auth, sensitive categories and plain HTTP", () => {
  const ok = { url: "https://ok.test/u/{username}", urlMain: "https://ok.test/", checkType: "status_code", usernameClaimed: "a", usernameUnclaimed: "b", tags: ["social"] };
  const upstream = {
    sites: {
      Clean: ok,
      Fingerprint: { ...ok, protection: ["tls_fingerprint"] },
      Cloudflare: { ...ok, protection: ["cf_js_challenge"] },
      Headers: { ...ok, headers: { authorization: "x" } },
      Activation: { ...ok, activation: { url: "https://x" } },
      Dating: { ...ok, tags: ["dating"] },
      Religion: { ...ok, tags: ["religion"] },
      Medicine: { ...ok, tags: ["medicine"] },
      Http: { ...ok, urlMain: "http://plain.test/" },
      Disabled: { ...ok, disabled: true },
      Post: { ...ok, requestPayload: { q: "{username}" } },
      Tor: { ...ok, protocol: "tor" },
      EngineBad: { ...ok, engine: "Weird" },
      EngineOk: { urlMain: "https://forum.test/", engine: "XenForo", usernameClaimed: "a", usernameUnclaimed: "b", tags: ["forum"] },
    },
    engines: { XenForo: { site: { checkType: "message", absenceStrs: ["x"], url: "{urlMain}/members/?username={username}" } }, Weird: { site: { headers: { cookie: "x" } } } },
    tags: [],
  };
  const { db, summary } = buildReviewedDatabase(upstream);
  assert.deepEqual(Object.keys(db.sites).sort(), ["Clean", "EngineOk"]);
  assert.deepEqual(Object.keys(db.engines), ["XenForo"]);
  assert.equal(summary.kept, 2);
  assert.equal(summary.upstream_sites, 14);
  for (const t of ["porn", "dating", "religion", "medicine", "gambling", "cybercriminal"]) assert(EXCLUDED_TAGS.includes(t));
});

test("Maigret arguments disable updates, recursion, page extraction and every bypass/proxy feature", () => {
  const args = maigretArgs("syn_alpha", { dbFile: "/tmp/db.json", outDir: "/tmp/out" });
  for (const flag of ["--no-autoupdate", "--no-recursion", "--no-extracting", "--db"]) assert(args.includes(flag), flag);
  for (const flag of ["--cloudflare-bypass", "--cookies-jar-file", "--proxy", "--tor-proxy", "--i2p-proxy", "--enrich", "--permute", "--with-domains", "--use-disabled-sites", "--ai", "-a", "--all-sites"])
    assert(!args.includes(flag), flag);
  assert.equal(args[0], "syn_alpha");
});

test("Maigret report parsing keeps claimed, same-host, reviewed-site results only", () => {
  const sites = { A: { urlMain: "https://a.test/" }, B: { urlMain: "https://b.test/" } };
  const leads = parseMaigretReport(
    {
      A: { url_user: "https://a.test/u/syn", status: { status: "Claimed", tags: ["social"] }, http_status: 200 },
      B: { url_user: "https://evil.test/u/syn", status: { status: "Claimed" } },
      C: { url_user: "https://c.test/u/syn", status: { status: "Claimed" } },
      D: { url_user: "https://a.test/u/x", status: { status: "Available" } },
    },
    sites,
  );
  assert.deepEqual(leads, [{ site: "A", url: "https://a.test/u/syn", tags: ["social"], http_status: 200 }]);
});

const token = "synthetic-osint-worker-service-key-".repeat(2);
const SCOPE = "d".repeat(64);
async function worker(run: (w: any) => Promise<void>, opts: any = {}) {
  fs.mkdirSync(".cache", { recursive: true });
  const dir = fs.mkdtempSync(path.resolve(".cache/osint-worker-test-"));
  const db = new ForensicStore(path.join(dir, "osint.sqlite"));
  let active = 0,
    peak = 0,
    release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const calls: string[] = [];
  const jobs = new OsintJobs(
    db,
    {
      maigret: async (input: any) => {
        calls.push(input.value);
        active++;
        peak = Math.max(peak, active);
        await gate;
        active--;
        if (input.value === "syn_fail") throw Object.assign(new Error("x"), { code: "MAIGRET_FAILED_NO_REPORT" });
        return { leads: [{ site: "A", url: "https://a.test/u/" + input.value, tags: [], http_status: 200 }], tool_version: "maigret 0.6.7", sites_in_scope: 150 };
      },
    },
    { maxQueuedJobs: 3, ...opts },
  );
  const server = osintServer(jobs, token, { deploymentRef: "synthetic-test" });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = "http://127.0.0.1:" + (server.address() as any).port;
  const remote = async (p: string, method = "GET", body?: unknown, auth = token, extra: Record<string, string> = {}) => {
    const r = await fetch(base + p, {
      method,
      headers: { authorization: "Bearer " + auth, "x-osint-scope": SCOPE, "content-type": "application/json", ...extra },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return { status: r.status, text: await r.text() };
  };
  const job = (value = "syn_alpha") => ({
    request_id: randomUUID(),
    tool: "maigret",
    identifier_type: "username",
    value,
    subject_role: "claimant",
    purpose: "Synthetic referred claim check",
    approval_ref: "ct-approval-1",
  });
  try {
    await run({ jobs, remote, job, release, active: () => active, peak: () => peak, calls, db });
  } finally {
    release();
    jobs.close();
    server.closeAllConnections();
    await new Promise<void>((r) => server.close(() => r()));
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test("OSINT worker REST: auth, one job at a time, queue cap, results never echo the identifier, purge", () =>
  worker(async (w) => {
    assert.equal((await w.remote("/v1/health", "GET", undefined, "wrong".repeat(20))).status, 401);
    // browsers can never call the worker directly, even with the right key
    assert.equal((await w.remote("/v1/health", "GET", undefined, token, { origin: "https://claimtrace.example.test" })).status, 401);
    assert.equal((await w.remote("/v1/health", "GET", undefined, token, { "x-osint-scope": "not-a-scope" })).status, 401);
    const health = JSON.parse((await w.remote("/v1/health")).text);
    assert.equal(health.bot_protection_bypass, false);
    assert.equal(health.live_people_search_proven, false);
    const a = w.job("syn_alpha"),
      b = w.job("syn_fail");
    assert.equal((await w.remote("/v1/jobs", "POST", a)).status, 202);
    assert.equal((await w.remote("/v1/jobs", "POST", b)).status, 202);
    assert.equal((await w.remote("/v1/jobs", "POST", w.job("syn_c"))).status, 202);
    const full = await w.remote("/v1/jobs", "POST", w.job("syn_d"));
    assert.equal(full.status, 429);
    assert.match(full.text, /SERVICE_QUEUE_FULL_RETRY_LATER/);
    const t1 = w.jobs.tick(),
      t2 = w.jobs.tick();
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(w.active(), 1);
    w.release();
    await Promise.all([t1, t2]);
    await w.jobs.tick();
    assert.equal(w.peak(), 1);
    const done = await w.remote("/v1/jobs/" + a.request_id);
    assert.equal(done.status, 200);
    const parsed = JSON.parse(done.text);
    assert.equal(parsed.status, "SUCCEEDED");
    assert.match(parsed.result.meaning, /NOT identity verification/);
    assert(!done.text.includes('"value"'), "identifier value is never returned");
    assert.match(parsed.identifier_sha256, /^[a-f0-9]{64}$/);
    const failed = JSON.parse((await w.remote("/v1/jobs/" + b.request_id)).text);
    assert.equal(failed.status, "FAILED");
    assert.equal(failed.result, null);
    assert.equal((await w.remote("/v1/jobs/" + a.request_id, "DELETE")).status, 200);
    assert.equal((await w.remote("/v1/jobs/" + a.request_id)).status, 404);
  }));

test("idempotent resubmission, conflicting replay refused, restart fails running jobs honestly", () =>
  worker(async (w) => {
    const a = w.job();
    assert.equal((await w.remote("/v1/jobs", "POST", a)).status, 202);
    assert.equal((await w.remote("/v1/jobs", "POST", a)).status, 202);
    assert.equal((await w.remote("/v1/jobs", "POST", { ...a, value: "syn_other" })).status, 409);
    const run = w.jobs.tick();
    await new Promise((r) => setTimeout(r, 20));
    w.jobs.recover();
    w.release();
    await run;
    const j = JSON.parse((await w.remote("/v1/jobs/" + a.request_id)).text);
    assert.equal(j.status, "FAILED");
    assert.equal(j.error.code, "WORKER_RESTARTED_DURING_JOB");
  }));

test("worker refuses to start on CI runners because it handles personal identifiers", () => {
  const src = fs.readFileSync("osint-worker/main.mjs", "utf8");
  assert.match(src, /GITHUB_ACTIONS === "true" \|\| process\.env\.CI/);
  assert.match(src, /MAIGRET_UPSTREAM_DATA_SHA256/);
  assert.doesNotMatch(src, /cloudflare-bypass|--proxy/);
});

// Opt-in: runs the real Maigret binary (through maigret_runner.py) against a
// local HTTPS fake site only (no internet). Proves certificate verification
// stays ON: the site is found only when its certificate is trusted.
// Set OSINT_MAIGRET_TEST_BIN=/abs/path/to/venv/bin/maigret to enable.
test("real Maigret binary against a local synthetic HTTPS site; TLS verification locked on (opt-in)", { skip: !process.env.OSINT_MAIGRET_TEST_BIN }, async () => {
  const { runMaigret } = await import("../osint-worker/maigret.mjs");
  const { localHttpsSite } = await import("./osintTestSupport");
  const site = await localHttpsSite((url) => /^\/users\/(syn_alpha|known)$/.test(url) ? [200, "profile"] : [404, "not found"]);
  const dir = fs.mkdtempSync(path.resolve(".cache/maigret-live-"));
  const sites = {
    SynthSiteA: { url: `${site.origin}/users/{username}`, urlMain: `${site.origin}/`, checkType: "status_code", usernameClaimed: "known", usernameUnclaimed: "noonehere", tags: ["social"], alexaRank: 1 },
  };
  const dbFile = path.join(dir, "db.json");
  fs.writeFileSync(dbFile, JSON.stringify({ sites, engines: {}, tags: ["social"] }));
  const opts = { bin: process.env.OSINT_MAIGRET_TEST_BIN, dbFile, reviewedSites: sites, topSites: 5, connections: 2, timeoutSec: 5, wallMs: 60000, caBundle: site.certFile };
  try {
    const found = await runMaigret("syn_alpha", opts);
    assert.deepEqual(found.leads.map((l: any) => l.site), ["SynthSiteA"]);
    assert.equal(found.sites_failed, 0);
    assert.deepEqual((await runMaigret("syn_nobody", opts)).leads, []);
    // Untrusted certificate: upstream Maigret would accept it (CERT_NONE);
    // ClaimTrace's runner refuses and reports the site as not checked.
    const untrusted = await runMaigret("syn_alpha", { ...opts, caBundle: site.otherCertFile });
    assert.deepEqual(untrusted.leads, []);
    assert.equal(untrusted.sites_failed, 1);
  } finally {
    await site.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
