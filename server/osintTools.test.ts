// OSINT worker: Social Analyzer and SpiderFoot integration. Reviewed site
// list, strict output re-validation, the shared Python process runner
// (identifier on stdin, minimal environment, timeouts), runner source
// safeguards, and opt-in tests that run the real pinned tools against local
// synthetic sites only. Synthetic data only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { buildReviewedSites, SOCIAL_ANALYZER_SITES_SHA256 } from "../osint-worker/social-analyzer-policy.mjs";
import { parseSocialAnalyzerOutput, reviewedHostSet } from "../osint-worker/socialanalyzer.mjs";
import { parseSpiderfootOutput, SPIDERFOOT_MODULES, SPIDERFOOT_VERSION } from "../osint-worker/spiderfoot.mjs";
import { runPythonJson } from "../osint-worker/pyrun.mjs";
import { normaliseToolResult } from "./claimIntelligence";

const det = [{ return: "true", string: "marker", type: "normal" }];
const site = (over: any) => ({ url: "https://ok.test/{username}", detections: det, type: "Social Networks", nsfw: "false", global_rank: 5, ...over });

test("Social Analyzer reviewed list drops adult/nsfw, sensitive and uncategorised sites, plain HTTP and flagged entries", () => {
  const { data, summary } = buildReviewedSites({
    project: "x",
    shared_detections: [],
    generic_detection: [],
    websites_entries: [
      site({}),
      site({ url: "https://adult.test/{username}", type: "Adult" }),
      site({ url: "https://nsfw.test/{username}", nsfw: "true" }),
      site({ url: "https://dating.test/{username}", type: "Community > Dating and Relationships" }),
      site({ url: "https://church.test/{username}", type: "Community > Faith and Beliefs" }),
      site({ url: "https://health.test/{username}", type: "Health > Medicine" }),
      site({ url: "https://bet.test/{username}", type: "Gambling > Casinos" }),
      site({ url: "https://coin.test/{username}", type: "Finance > Crypto" }),
      site({ url: "https://none.test/{username}", type: "" }),
      site({ url: "http://plain.test/{username}" }),
      site({ url: "https://fixed.test/profile" }),
      site({ url: "https://nodet.test/{username}", detections: [] }),
      site({ url: "https://flag.test/{username}", status: "bad" }),
    ],
  });
  assert.deepEqual(data.websites_entries.map((s: any) => s.url), ["https://ok.test/{username}"]);
  assert.equal(summary.upstream_sites, 13);
  assert.equal(summary.kept, 1);
  assert.equal(summary.excluded.excluded_category, 6);
  assert.equal(summary.excluded.nsfw, 1);
  assert.equal(summary.excluded.uncategorised, 1);
  assert.equal(summary.excluded.non_https_url, 1);
  assert.equal(summary.excluded.no_username_placeholder, 1);
  assert.match(SOCIAL_ANALYZER_SITES_SHA256, /^[a-f0-9]{64}$/);
});

test("Social Analyzer output: only https leads on reviewed hosts survive, de-duplicated, counters kept", () => {
  const hosts = reviewedHostSet({ websites_entries: [site({}), site({ url: "https://two.test/u/{username}" })] });
  const out = parseSocialAnalyzerOutput(
    {
      social_analyzer_version: "0.45",
      leads: [
        { url: "https://ok.test/syn", rate: "%100.0", type: "Social" },
        { url: "https://ok.test/syn", rate: "%100.0", type: "Social" },
        { url: "https://evil.test/syn", rate: "%100", type: "x" },
        { url: "http://two.test/u/syn", rate: "%100", type: "x" },
        { url: "https://user:pw@two.test/u/syn", rate: "%100", type: "x" },
        { url: "javascript:alert(1)" },
      ],
      bot_checks_detected: 2,
      sites_failed: 3,
    },
    hosts,
  );
  assert.deepEqual(out.leads, [{ url: "https://ok.test/syn", detection_rate_percent: 100, category: "Social" }]);
  assert.equal(out.bot_checks_detected, 2);
  assert.equal(out.sites_failed, 3);
  assert.throws(() => parseSocialAnalyzerOutput({ social_analyzer_version: "9", leads: [] }, hosts), /REPORT_INVALID/);
});

test("SpiderFoot output: module allowlist per identifier type, https accounts only, version pinned", () => {
  const raw = {
    spiderfoot_version: SPIDERFOOT_VERSION,
    scan_status: "FINISHED",
    fetch_failures: 1,
    module_errors: { sfp_gravatar: 1 },
    results: [
      { kind: "possible_account", module: "sfp_gravatar", url: "https://linked.test/syn", label: "Gravatar: linked" },
      { kind: "possible_account", module: "sfp_github", url: "https://github.com/syn" },
      { kind: "possible_account", module: "sfp_gravatar", url: "http://plain.test/syn" },
      { kind: "human_name", module: "sfp_gravatar", value: "Syn Person" },
      { kind: "disposable_email", module: "sfp_debounce", value: "disposable e-mail provider" },
      { kind: "phone_carrier", module: "sfp_phone", value: "SynTel" },
    ],
  };
  const out = parseSpiderfootOutput(raw, "email");
  assert.deepEqual(out.findings.map((f: any) => f.kind), ["possible_account", "disposable_email"]);
  assert.equal(out.lookups_failed, 2);
  assert.deepEqual(out.modules, SPIDERFOOT_MODULES.email);
  assert.deepEqual(parseSpiderfootOutput(raw, "phone").findings, [{ kind: "phone_carrier", module: "sfp_phone", value: "SynTel" }]);
  assert.throws(() => parseSpiderfootOutput({ ...raw, spiderfoot_version: "4.0.0" }, "email"), /VERSION_UNEXPECTED/);
  assert(!Object.values(SPIDERFOOT_MODULES).flat().includes("sfp_github"), "sfp_github searches unrelated accounts");
});

test("gateway normaliser: each tool's output becomes UNVERIFIED-style lead text that never claims identity", () => {
  const sa = normaliseToolResult("social_analyzer", { leads: [{ url: "https://ok.test/syn", detection_rate_percent: 66.7, category: "Social" }], sites_failed: 4, bot_checks_detected: 1 });
  assert.equal(sa.leads[0].site, "ok.test");
  assert.match(sa.leads[0].identity_match, /67% of its page checks passed.*does not show the account belongs/);
  assert.deepEqual(sa.stats, { sites_failed: 4, bot_checks_detected: 1 });
  const sf = normaliseToolResult("spiderfoot", {
    findings: [
      { kind: "possible_account", module: "sfp_keybase", url: "https://social.test/syn", label: "twitter" },
      { kind: "phone_carrier", module: "sfp_phone", value: "SynTel" },
      { kind: "possible_account", module: "sfp_keybase", url: "ftp://x.test/" },
    ],
    lookups_failed: 0,
  });
  assert.equal(sf.leads.length, 1);
  assert.match(sf.leads[0].identity_match, /Keybase account.*Self-published links can be false/);
  assert.deepEqual(sf.signals, [{ signal: "phone_carrier", value: "SynTel", source: "sfp_phone" }]);
  assert.deepEqual(normaliseToolResult("unknown_tool", { leads: [{ url: "https://x.test" }] }).leads, []);
});

const PY = ["/usr/bin/python3", "/usr/local/bin/python3"].find((p) => fs.existsSync(p));
test("Python runner: identifier only on stdin, minimal environment, error codes, timeout and cancel", { skip: !PY }, async () => {
  fs.mkdirSync(".cache", { recursive: true });
  const dir = fs.mkdtempSync(path.resolve(".cache/pyrun-test-"));
  const script = path.join(dir, "fake.py");
  fs.writeFileSync(
    script,
    [
      "import json, os, sys, time",
      "req = json.loads(sys.stdin.read())",
      "mode = req['mode']",
      "if mode == 'error': print(json.dumps({'error': 'SYNTHETIC_FAILURE'})); sys.exit(2)",
      "if mode == 'sleep': time.sleep(30)",
      "if mode == 'garbage': print('not json'); sys.exit(0)",
      "print('noise line')",
      "print(json.dumps({'argv': sys.argv[1:], 'env': sorted(os.environ), 'cwd_empty': os.listdir('.') == [], 'value': req['value']}))",
    ].join("\n"),
  );
  process.env.CLAIMTRACE_SECRET_SHOULD_NOT_LEAK = "1";
  const run = (mode: string, extra: any = {}) =>
    runPythonJson({ python: PY!, args: [script, "{work}"], stdin: { mode, value: "syn_secret_user" }, prefix: "ct-pyrun-", wallMs: 5000, errorPrefix: "FAKE", ...extra });
  try {
    const ok = await run("ok", { caBundle: "/synthetic/ca.pem" });
    assert.equal(ok.value, "syn_secret_user");
    assert(!ok.argv.join(" ").includes("syn_secret_user"), "identifier never on the command line");
    assert.match(ok.argv[0], /ct-pyrun-/);
    assert(!ok.env.includes("CLAIMTRACE_SECRET_SHOULD_NOT_LEAK"), "parent environment is not inherited");
    assert(ok.env.includes("REQUESTS_CA_BUNDLE") && !ok.env.some((k: string) => /proxy/i.test(k)));
    assert.equal(ok.cwd_empty, true);
    await assert.rejects(run("error"), /SYNTHETIC_FAILURE/);
    await assert.rejects(run("garbage"), /FAKE_FAILED_NO_REPORT/);
    await assert.rejects(run("sleep", { wallMs: 300 }), /FAKE_TIMEOUT/);
    const ac = new AbortController();
    const p = run("sleep", { signal: ac.signal });
    setTimeout(() => ac.abort(), 100);
    await assert.rejects(p, /JOB_CANCELLED/);
    await assert.rejects(run("ok", { python: "relative/python" }), /FAKE_NOT_INSTALLED/);
    assert.deepEqual(fs.readdirSync(os.tmpdir()).filter((n: string) => n.startsWith("ct-pyrun-")), [], "temp dirs removed");
  } finally {
    delete process.env.CLAIMTRACE_SECRET_SHOULD_NOT_LEAK;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("runner sources keep the reviewed safeguards", () => {
  const sa = fs.readFileSync("osint-worker/social-analyzer/run.py", "utf8");
  assert.match(sa, /SPDX-License-Identifier: AGPL-3\.0-only/);
  assert.match(sa, /kwargs\["verify"\] = bundle/);
  assert.match(sa, /https only/);
  assert.match(sa, /screenshots=False/);
  assert.match(sa, /metadata=False, extract=False/);
  assert.match(sa, /logs=False/);
  assert.match(sa, /UPSTREAM_MAIN_SHA256 = "[a-f0-9]{64}"/);
  const code = sa.split("\n").filter((l) => !l.trim().startsWith("#")).join("\n");
  assert.doesNotMatch(code, /verify=False|screenshots=True/);
  const sf = fs.readFileSync("osint-worker/spiderfoot_runner.py", "utf8");
  for (const [type, mods] of Object.entries(SPIDERFOOT_MODULES)) for (const m of mods) assert(sf.includes(`"${m}"`), `${type}: ${m}`);
  assert.doesNotMatch(sf, /"sfp_github"\s*[,\]]/);
  assert.match(sf, /first_hop_only/);
  assert.match(sf, /SPIDERFOOT_SOURCE_HASH_MISMATCH/);
  assert.match(sf, /sys\.stdin\.read/);
  const manifest = JSON.parse(fs.readFileSync("osint-worker/spiderfoot-manifest.json", "utf8"));
  assert.equal(manifest.version, SPIDERFOOT_VERSION);
  const files = Object.keys(manifest.files);
  assert(files.every((f) => !f.includes("sfp_") || ["sfp__stor_db", ...Object.values(SPIDERFOOT_MODULES).flat()].some((m) => f.endsWith(m + ".py"))));
  const mg = fs.readFileSync("osint-worker/maigret_runner.py", "utf8");
  assert.match(mg, /CERT_REQUIRED/);
  assert.match(fs.readFileSync("osint-worker/maigret.mjs", "utf8"), /RUNNER/);
  const main = fs.readFileSync("osint-worker/main.mjs", "utf8");
  assert.match(main, /SOCIAL_ANALYZER_SITES_SHA256/);
  assert.match(main, /OSINT_SPIDERFOOT_DIR/);
});

// Opt-in: the real pinned SpiderFoot tree with its reviewed modules.
// OSINT_SPIDERFOOT_TEST_DIR=/abs/spiderfoot-0f815a2… OSINT_SPIDERFOOT_TEST_PYTHON=/abs/venv/bin/python
// The phone check is offline (libphonenumber); the tamper check needs no network.
test("real SpiderFoot: offline phone carrier lookup and refusal of a modified source tree (opt-in)", { skip: !(process.env.OSINT_SPIDERFOOT_TEST_DIR && process.env.OSINT_SPIDERFOOT_TEST_PYTHON) }, async () => {
  const { runSpiderfoot } = await import("../osint-worker/spiderfoot.mjs");
  const opts = { python: process.env.OSINT_SPIDERFOOT_TEST_PYTHON, sourceDir: process.env.OSINT_SPIDERFOOT_TEST_DIR, wallMs: 120000 };
  const out = await runSpiderfoot("phone", "+27825550100", opts);
  assert.equal(out.scan_status, "FINISHED");
  assert.deepEqual(out.findings, [{ kind: "phone_carrier", module: "sfp_phone", value: "Vodacom" }]);
  const copy = fs.mkdtempSync(path.resolve(".cache/sf-tamper-"));
  try {
    fs.cpSync(process.env.OSINT_SPIDERFOOT_TEST_DIR!, copy, { recursive: true });
    fs.appendFileSync(path.join(copy, "modules", "sfp_phone.py"), "\n# modified\n");
    await assert.rejects(runSpiderfoot("phone", "+27825550100", { ...opts, sourceDir: copy }), /SPIDERFOOT_SOURCE_HASH_MISMATCH/);
  } finally {
    fs.rmSync(copy, { recursive: true, force: true });
  }
});

// Opt-in: unmodified Social Analyzer 0.45 and the real run.py against a local
// synthetic HTTPS site. Social Analyzer needs a registrable domain name (it
// calls tld.get_fld on every site URL), so a test-only wrapper maps one
// synthetic .co.za name to 127.0.0.1 and then runs run.py unchanged.
// OSINT_SA_TEST_PYTHON=/abs/sa-venv/bin/python
test("real Social Analyzer against a local synthetic HTTPS site; untrusted certificates refused (opt-in)", { skip: !process.env.OSINT_SA_TEST_PYTHON }, async () => {
  const { parseSocialAnalyzerOutput } = await import("../osint-worker/socialanalyzer.mjs");
  const { localHttpsSite } = await import("./osintTestSupport");
  const host = "synthetic-claimtrace-test.co.za";
  const fake = await localHttpsSite(
    (url) =>
      url === "/u/syn_alpha"
        ? [200, "<html><title>syn_alpha profile</title><body>synthetic-profile-marker syn_alpha</body></html>"]
        : [404, "<html><title>Missing</title><body>No such user</body></html>"],
    host,
  );
  const dir = fs.mkdtempSync(path.resolve(".cache/sa-live-"));
  const sitesFile = path.join(dir, "sites.json");
  const wrapper = path.join(dir, "loopback_wrapper.py");
  fs.writeFileSync(
    wrapper,
    [
      "import runpy, socket, sys",
      "_real = socket.getaddrinfo",
      `def _gai(h, *a, **k): return _real("127.0.0.1" if h == ${JSON.stringify(host)} else h, *a, **k)`,
      "socket.getaddrinfo = _gai",
      `sys.argv = [${JSON.stringify(path.resolve("osint-worker/social-analyzer/run.py"))}] + sys.argv[1:]`,
      "runpy.run_path(sys.argv[0], run_name='__main__')",
    ].join("\n"),
  );
  const data = {
    project: "synthetic",
    shared_detections: [],
    generic_detection: [],
    websites_entries: [
      {
        url: `${fake.origin}/u/{username}`,
        detections: [
          { return: "true", string: "synthetic-profile-marker", type: "normal" },
          { return: "false", string: "No such user", type: "normal" },
        ],
        selected: "false",
        timeout: 0,
        implicit: 0,
        extract: [],
        type: "Social Networks",
        global_rank: 1,
        country: "",
        country_code: 0,
        nsfw: "false",
      },
    ],
  };
  fs.writeFileSync(sitesFile, JSON.stringify(data));
  const hosts = reviewedHostSet(data);
  const run = async (username: string, caBundle: string) =>
    parseSocialAnalyzerOutput(
      await runPythonJson({
        python: process.env.OSINT_SA_TEST_PYTHON!,
        args: [wrapper, sitesFile, "5", "2"],
        stdin: { username },
        prefix: "ct-sa-test-",
        wallMs: 120000,
        caBundle,
        errorPrefix: "SOCIAL_ANALYZER",
      }),
      hosts,
    );
  try {
    const hit = await run("syn_alpha", fake.certFile);
    assert.deepEqual(hit.leads.map((l: any) => l.url), [`${fake.origin}/u/syn_alpha`]);
    assert.equal(hit.leads[0].detection_rate_percent, 100);
    assert.deepEqual((await run("syn_nobody", fake.certFile)).leads, []);
    // upstream sends verify=False; the ClaimTrace runner forces verification
    const untrusted = await run("syn_alpha", fake.otherCertFile);
    assert.deepEqual(untrusted.leads, []);
    assert.equal(untrusted.sites_failed, 1);
  } finally {
    await fake.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
