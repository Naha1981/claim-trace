// Free/small-host profile, SAFLII-only policy and bot-check reporting.
// Synthetic bytes only; no public network access and no retrieval claim.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { ForensicStore } from "./forensicStore";
import {
  PublicRetriever,
  detectAccessBarrier,
} from "../external-research/retrieve.mjs";
import { ResearchJobs } from "../external-research/jobs.mjs";
import { researchServer } from "../external-research/http.mjs";
import { inspectHtml } from "../external-research/browser.mjs";
import {
  researchProfile,
  LOW_MEMORY_CHROMIUM_FLAGS,
} from "../external-research/profile.mjs";

const token = "synthetic-small-host-service-key-".repeat(2);
const SCOPE = "c".repeat(64);
const safliiOnly = JSON.parse(
  fs.readFileSync("external-research/source-policy.saflii-only.json", "utf8"),
);
const job = () => ({
  request_id: randomUUID(),
  source_id: "saflii",
  topic: "insurance_fraud",
  mode: "retrieve",
  url: "https://www.saflii.org/za/cases/SYNTHETIC.txt",
  purpose: "Authorised synthetic small-host test",
});
const html = (body: string) => ({
  status: 200,
  headers: { "content-type": "text/html" },
  bytes: Buffer.from(body),
});

test("small profile lowers limits but keeps one job at a time and never weakens browser isolation", () => {
  const standard = researchProfile({});
  const small = researchProfile({ RESEARCH_PROFILE: "small" });
  assert.equal(standard.name, "standard");
  assert.deepEqual(standard.chromiumExtraArgs, []);
  assert.equal(small.maxConcurrentJobs, 1);
  assert.equal(standard.maxConcurrentJobs, 1);
  assert(small.maxQueuedJobs < standard.maxQueuedJobs);
  assert(small.pdfHeapMb < standard.pdfHeapMb);
  assert(
    small.perScopeRequestConcurrency < standard.perScopeRequestConcurrency,
  );
  assert.deepEqual(small.chromiumExtraArgs, LOW_MEMORY_CHROMIUM_FLAGS);
  for (const flag of small.chromiumExtraArgs)
    assert.doesNotMatch(
      flag,
      /sandbox|proxy|remote-debugging|web-security|site-per-process|isolate-origins|certificate|zygote|allow-running-insecure/i,
      flag,
    );
  assert.throws(
    () => researchProfile({ RESEARCH_PROFILE: "tiny" }),
    /standard' or 'small/,
  );
});

test("browser refuses any unreviewed Chromium switch before launching", async () => {
  for (const flag of [
    "--no-sandbox",
    "--proxy-server=http://x",
    "--disable-web-security",
  ])
    await assert.rejects(
      inspectHtml(
        {
          final_url: "https://www.saflii.org/za/cases/X.html",
          bytes: Buffer.from("<p>x</p>"),
        },
        { executable: "/nonexistent/chromium", extraArgs: [flag] },
      ),
      /CHROMIUM_FLAG_NOT_REVIEWED/,
    );
});

test("bot checks and login walls are classified; ordinary judgments and PDFs are not", () => {
  const bot = "BOT_CHECK_DETECTED_NO_BYPASS";
  assert.equal(
    detectAccessBarrier({
      status: 403,
      headers: { "cf-mitigated": "challenge" },
      bytes: Buffer.from(""),
    }),
    bot,
  );
  for (const page of [
    "<html><head><title>Just a moment...</title></head></html>",
    '<div class="g-recaptcha" data-sitekey="x"></div>',
    '<div class="h-captcha"></div>',
    '<div class="cf-turnstile"></div>',
    "<script src=/_Incapsula_Resource></script>",
    "<script src=https://ct.captcha-delivery.com/c.js></script>",
    "Attention Required! | Cloudflare",
    "Please verify you are a human",
  ])
    assert.equal(detectAccessBarrier(html(page)), bot, page);
  assert.equal(
    detectAccessBarrier(html("Please sign in to continue reading")),
    "LOGIN_OR_PAYWALL_NO_BYPASS",
  );
  assert.equal(
    detectAccessBarrier(
      html(
        "<title>Insurer v Beneficiary (123/2020) [2021] ZASCA 1</title><p>Fraud was alleged.</p>",
      ),
    ),
    null,
  );
  assert.equal(
    detectAccessBarrier({
      status: 200,
      headers: { "content-type": "application/pdf" },
      bytes: Buffer.from("%PDF-1.7 captcha"),
    }),
    null,
  );
});

test("a bot check is reported once with no retry loop, including on robots.txt", async () => {
  let pageCalls = 0;
  const p = new PublicRetriever(
    safliiOnly,
    async (url: URL) => {
      if (url.pathname === "/robots.txt")
        return {
          status: 200,
          headers: {},
          bytes: Buffer.from("User-agent: *\nAllow: /"),
        };
      pageCalls++;
      return {
        status: 503,
        headers: { "content-type": "text/html", "cf-mitigated": "challenge" },
        bytes: Buffer.from("<title>Just a moment...</title>"),
      };
    },
    async () => {},
  );
  await assert.rejects(
    p.get(job().url, "saflii", AbortSignal.timeout(2000)),
    /BOT_CHECK_DETECTED_NO_BYPASS/,
  );
  assert.equal(pageCalls, 1, "no retries against a bot check");

  const robotsChallenge = new PublicRetriever(
    safliiOnly,
    async () => html('<div class="cf-turnstile"></div>'),
    async () => {},
  );
  await assert.rejects(
    robotsChallenge.get(job().url, "saflii", AbortSignal.timeout(2000)),
    /BOT_CHECK_DETECTED_NO_BYPASS/,
  );
});

test("SAFLII is the only source switched on in the free-host policy; the shipped example stays default-deny", () => {
  const r = new PublicRetriever(
    safliiOnly,
    async () => html(""),
    async () => {},
  );
  assert.equal(r.policy("saflii").retain_original, true);
  assert(Date.parse(safliiOnly.saflii.expires_at) > Date.now());
  for (const id of Object.keys(safliiOnly).filter((k) => k !== "saflii")) {
    assert.equal(safliiOnly[id].public_access_authorised, false, id);
    assert.throws(() => r.policy(id), /SOURCE_OPERATOR_REVIEW_REQUIRED/, id);
  }
  const example = JSON.parse(
    fs.readFileSync("external-research/source-policy.example.json", "utf8"),
  );
  assert(
    Object.values(example).every(
      (p: any) => p.public_access_authorised === false,
    ),
  );
});

async function worker(
  run: (w: {
    jobs: any;
    remote: any;
    active: () => number;
    peak: () => number;
    release: () => void;
  }) => Promise<void>,
  options: any,
) {
  fs.mkdirSync(".cache", { recursive: true });
  const dir = fs.mkdtempSync(path.resolve(".cache/research-small-host-"));
  const db = new ForensicStore(path.join(dir, "worker.sqlite"));
  let active = 0,
    peak = 0,
    release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const retriever = new PublicRetriever(
    safliiOnly,
    async (url: URL) => {
      if (url.pathname === "/robots.txt")
        return {
          status: 200,
          headers: {},
          bytes: Buffer.from("User-agent: *\nAllow: /"),
        };
      active++;
      peak = Math.max(peak, active);
      await gate;
      active--;
      return {
        status: 200,
        headers: { "content-type": "text/plain" },
        bytes: Buffer.from("SYNTHETIC [2026] ZASCA 9 text " + randomUUID()),
      };
    },
    async () => {},
  );
  const jobs = new ResearchJobs(
    db,
    retriever,
    async () => {
      throw Error("not used");
    },
    options,
  );
  const service = researchServer(jobs, token, {
    perScopeRequestConcurrency: 2,
    profile: "small",
  });
  service.listen(0, "127.0.0.1");
  await once(service, "listening");
  const base = "http://127.0.0.1:" + (service.address() as any).port;
  const remote = async (p: string, method = "GET", body?: unknown) => {
    const res = await fetch(base + p, {
      method,
      headers: {
        authorization: "Bearer " + token,
        "x-research-scope": SCOPE,
        "content-type": "application/json",
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return { status: res.status, body: await res.json() };
  };
  try {
    await run({
      jobs,
      remote,
      active: () => active,
      peak: () => peak,
      release,
    });
  } finally {
    release();
    jobs.close();
    service.closeAllConnections();
    await new Promise<void>((r) => service.close(() => r()));
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test("jobs run strictly one at a time and the waiting line is capped with a clear retry-later error", () =>
  worker(
    async (w) => {
      for (let i = 0; i < 2; i++)
        assert.equal((await w.remote("/v1/jobs", "POST", job())).status, 202);
      const full = await w.remote("/v1/jobs", "POST", job());
      assert.equal(full.status, 429);
      assert.equal(full.body.error, "SERVICE_QUEUE_FULL_RETRY_LATER");
      const first = w.jobs.tick(),
        second = w.jobs.tick();
      await new Promise((r) => setTimeout(r, 50));
      assert.equal(w.active(), 1);
      w.release();
      await Promise.all([first, second]);
      await w.jobs.tick();
      assert.equal(w.peak(), 1, "never more than one retrieval in flight");
      const health = await w.remote("/v1/health");
      assert.equal(health.body.runtime_profile, "small");
      assert.equal(health.body.jobs_run_one_at_a_time, true);
      assert.equal(health.body.independent_retrieval_proven, false);
      const sources = (await w.remote("/v1/sources")).body.sources;
      assert.deepEqual(
        sources.filter((s: any) => s.enabled).map((s: any) => s.id),
        ["saflii"],
        "status must reflect the real policy check, not mere presence",
      );
    },
    { maxQueuedJobs: 2, jobTimeoutMs: 5000, pdfHeapMb: 128 },
  ));

test("free GitHub-runner workflow is manual-only, read-only, SAFLII-only and passes inputs through env (no script injection)", () => {
  const wf = fs.readFileSync(
    ".github/workflows/external-research-verify.yml",
    "utf8",
  );
  assert.match(wf, /^on:\n  workflow_dispatch:/m);
  assert.doesNotMatch(wf, /^\s+(push|pull_request|schedule):/m);
  assert.match(wf, /permissions:\n  contents: read/);
  assert.match(
    wf,
    /RESEARCH_SOURCE_POLICY_FILE: external-research\/source-policy\.saflii-only\.json/,
  );
  assert.match(wf, /RESEARCH_PROFILE: small/);
  assert.match(wf, /MemoryMax=512M/);
  // user inputs only ever appear as env values, never inside a run: script
  for (const line of wf.split("\n").filter((l) => l.includes("inputs.")))
    assert.match(
      line,
      /^\s+RESEARCH_VERIFY_[A-Z_]+: \$\{\{ inputs\.[a-z_]+ \}\}$/,
      line,
    );
  assert.doesNotMatch(
    wf,
    /--no-sandbox|RESEARCH_UNSANDBOXED_TEST|claimant_id|id_number/i,
  );
});
