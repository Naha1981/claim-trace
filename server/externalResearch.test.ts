import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import express from "express";
import AdmZip from "adm-zip";
import { ForensicStore } from "./forensicStore";
import { NahaShieldStore } from "./store";
import { attachSignedInScope, signToken, type AuthUser } from "./auth";
import {
  externalResearchRoutes,
  ExternalResearchClient,
} from "./externalResearch";
import { PublicRetriever, publicIPv4 } from "../external-research/retrieve.mjs";
import { ResearchJobs } from "../external-research/jobs.mjs";
import { researchServer } from "../external-research/http.mjs";
import { approvedUrl, validateJob } from "../external-research/sources.mjs";
import { sha256, annotations } from "../external-research/extract.mjs";
const A = "a".repeat(64),
  B = "b".repeat(64),
  token = "synthetic-local-service-key-".repeat(2);
const policy = {
  saflii: {
    review_ref: "SYNTHETIC-SOURCE-REVIEW",
    public_access_authorised: true,
    retain_original: true,
    expires_at: "2099-01-01",
  },
  groundup: {
    review_ref: "SYNTHETIC-SOURCE-REVIEW",
    public_access_authorised: true,
    retain_original: true,
    expires_at: "2099-01-01",
  },
};
const bytes = Buffer.from(
  "SYNTHETIC public document. [2026] ZASCA 123. Insurance records require corroboration.",
);
const input = (extra: any = {}) => ({
  request_id: randomUUID(),
  source_id: "saflii",
  topic: "insurance_fraud",
  mode: "retrieve",
  url: "https://www.saflii.org/za/cases/SYNTHETIC.txt",
  purpose: "Authorised synthetic public-source test",
  ...extra,
});
async function fixture(run: (f: any) => Promise<void>) {
  fs.mkdirSync(".cache", { recursive: true });
  const dir = fs.mkdtempSync(path.resolve(".cache/external-research-test-")),
    workerDb = new ForensicStore(path.join(dir, "worker.sqlite")),
    appDb = new ForensicStore(path.join(dir, "app.sqlite"));
  let calls = 0;
  const retriever = new PublicRetriever(
    policy,
    async (url: URL) => {
      calls++;
      return {
        status: 200,
        headers: { "content-type": "text/plain" },
        bytes:
          url.pathname === "/robots.txt"
            ? Buffer.from("User-agent: *\nAllow: /")
            : bytes,
      };
    },
    async () => {},
  );
  const jobs = new ResearchJobs(workerDb, retriever, async () => {
    throw Error("HTML fixture not configured");
  });
  const service = researchServer(jobs, token);
  service.listen(0, "127.0.0.1");
  await once(service, "listening");
  const serviceBase = "http://127.0.0.1:" + (service.address() as any).port;
  const remote = async (
    p: string,
    method = "GET",
    body?: unknown,
    scope = A,
  ) => {
    const r = await fetch(serviceBase + p, {
      method,
      headers: {
        authorization: "Bearer " + token,
        "x-research-scope": scope,
        "content-type": "application/json",
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return { status: r.status, body: await r.json() };
  };
  const store = new NahaShieldStore("ws_" + "b3".repeat(16));
  (store as any).stateFile = path.join(dir, "core.json");
  await store.init();
  let workspace = "SYN-RESEARCH-A";
  const env = {
    NAHASHIELD_AUTH_SECRET: "synthetic-auth-secret",
    CLAIMTRACE_DATA_MODE: "synthetic",
  };
  const sent: any[] = [];
  const client = {
    async call(p: string, m = "GET", body?: unknown, scope?: string) {
      sent.push({ path: p, body, scope });
      const out = await remote(p, m, body, scope);
      if (out.status >= 400) throw Error(out.body.error);
      return out.body;
    },
  };
  const app = express();
  app.use(express.json());
  app.use(attachSignedInScope(env));
  app.use(
    "/research",
    externalResearchRoutes({
      db: appDb,
      store,
      workspace: () => workspace,
      env,
      client,
    }),
  );
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = "http://127.0.0.1:" + (server.address() as any).port;
  const user = (role = "investigator") =>
    ({
      user_id: "SYN-USER",
      tenant_id: "SYN-TENANT",
      email: "synthetic@fixture.invalid",
      role,
    }) as AuthUser;
  const call = async (
    p: string,
    method = "GET",
    body?: unknown,
    person: AuthUser | null = user(),
    origin = base,
  ) => {
    const r = await fetch(base + "/research" + p, {
      method,
      headers: {
        origin,
        "content-type": "application/json",
        ...(person
          ? {
              authorization:
                "Bearer " + signToken(person, env.NAHASHIELD_AUTH_SECRET, 60),
            }
          : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return {
      status: r.status,
      body: r.headers.get("content-type")?.includes("json")
        ? await r.json()
        : Buffer.from(await r.arrayBuffer()),
    };
  };
  try {
    await run({
      dir,
      jobs,
      remote,
      call,
      store,
      sent,
      user,
      bytes,
      calls: () => calls,
      scope: (v: string) => (workspace = v),
      workerDb,
      appDb,
    });
  } finally {
    jobs.close();
    server.closeAllConnections();
    service.closeAllConnections();
    await Promise.all([
      new Promise<void>((r) => server.close(() => r())),
      new Promise<void>((r) => service.close(() => r())),
    ]);
    workerDb.close();
    appDb.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
test("research source policy denies arbitrary hosts, credentials, redirects-to-private and personal query shapes", () => {
  for (const u of [
    "http://www.saflii.org/a",
    "https://www.saflii.org.evil.invalid/a",
    "https://user:pass@www.saflii.org/a",
    "https://127.0.0.1/a",
    "https://www.saflii.org:444/a",
    "https://www.saflii.org/login",
  ])
    assert.throws(() => approvedUrl(u, "saflii"));
  assert.throws(() => validateJob(input({ topic: "private claimant name" })));
  assert.throws(() => validateJob(input({ extra: "x" })));
  assert.throws(() => new PublicRetriever({}).policy("saflii"));
  for (const ip of [
    "127.0.0.1",
    "10.1.2.3",
    "169.254.169.254",
    "192.168.1.1",
    "172.31.2.1",
    "100.64.1.1",
    "0.0.0.0",
    "::1",
    "::ffff:127.0.0.1",
    "198.18.1.1",
    "203.0.113.1",
  ])
    assert.equal(publicIPv4(ip), false, ip);
  assert.equal(publicIPv4("8.8.8.8"), true);
});
test("robots disallow/unavailable, challenge, errors and retention restrictions fail without invented records", async () => {
  for (const variant of [
    "robots",
    "robots-unavailable",
    "challenge",
    "retention",
    "redirect",
    "huge",
  ]) {
    const p = new PublicRetriever(
      policy,
      async (url: URL) =>
        url.pathname === "/robots.txt"
          ? {
              status: variant === "robots-unavailable" ? 503 : 200,
              headers: {},
              bytes: Buffer.from(
                variant === "robots"
                  ? "User-agent: *\nDisallow: /"
                  : "User-agent: *\nAllow: /",
              ),
            }
          : {
              status:
                variant === "redirect" ? 302 : variant === "huge" ? 500 : 200,
              headers:
                variant === "redirect"
                  ? { location: "https://127.0.0.1/admin" }
                  : {
                      "content-type": "text/html",
                      ...(variant === "retention"
                        ? { "x-robots-tag": "noarchive" }
                        : {}),
                    },
              bytes: Buffer.from(
                variant === "challenge"
                  ? "Verify you are human"
                  : "Synthetic document",
              ),
            },
      async () => {},
    );
    await assert.rejects(
      p.get(input().url, "saflii", AbortSignal.timeout(1000)),
    );
  }
});
test("bounded retry succeeds on transient public source error and preserves original/final URL", async () => {
  let n = 0;
  const p = new PublicRetriever(
    policy,
    async (url: URL) => {
      if (url.pathname === "/robots.txt")
        return {
          status: 200,
          headers: {},
          bytes: Buffer.from("User-agent: *\nAllow: /"),
        };
      return {
        status: ++n < 3 ? 503 : 200,
        headers: { "content-type": "text/plain" },
        bytes,
      };
    },
    async () => {},
  );
  const out = await p.get(input().url, "saflii", AbortSignal.timeout(1000));
  assert.equal(n, 3);
  assert.equal(out.bytes.compare(bytes), 0);
  assert.equal(out.original_url, out.final_url);
});
test("durable async REST jobs retain hashes, exact source passages, encrypted bytes and scoped duplicates", () =>
  fixture(async (f) => {
    const q = input(),
      submitted = await f.remote("/v1/jobs", "POST", q);
    assert.equal(submitted.status, 202);
    assert.equal(submitted.body.status, "QUEUED");
    assert.equal(
      (await f.remote("/v1/jobs/" + q.request_id, "GET", undefined, B)).status,
      404,
    );
    await f.jobs.tick();
    const done = (await f.remote("/v1/jobs/" + q.request_id)).body;
    assert.equal(done.status, "SUCCEEDED");
    assert.equal(done.record.sha256, sha256(bytes));
    assert.equal(done.record.original_url, q.url);
    assert.equal(done.record.source_classification, "Primary");
    assert.equal(done.record.verification_status, "UNVERIFIED");
    assert(
      done.record.relevant_passages.every(
        (p: any) => done.record.extracted_text.slice(p.start, p.end) === p.text,
      ),
    );
    assert.equal(
      Buffer.from(done.record.original_base64, "base64").compare(bytes),
      0,
    );
    const duplicate = input();
    await f.remote("/v1/jobs", "POST", duplicate);
    await f.jobs.tick();
    assert.equal(
      (await f.remote("/v1/jobs/" + duplicate.request_id)).body.duplicate_of,
      q.request_id,
    );
    assert.equal((await f.remote("/v1/jobs", "POST", q)).body.id, q.request_id);
    assert.equal(
      (await f.remote("/v1/jobs", "POST", { ...q, topic: "funeral_claims" }))
        .status,
      409,
    );
    assert(!fs.readFileSync(path.join(f.dir, "worker.sqlite")).includes(bytes));
  }));
test("worker cancellation, restart interruption and extraction failure are durable failures, never evidence", () =>
  fixture(async (f) => {
    const q = input();
    f.jobs.submit(A, q);
    f.jobs.cancel(A, q.request_id);
    await f.jobs.tick();
    assert.equal(f.jobs.get(A, q.request_id).status, "CANCELLED");
    const next = input();
    f.jobs.submit(A, next);
    f.jobs.tx(A, next.request_id, (s: any) => {
      s.investigations.job.status = "RUNNING";
      return null;
    });
    await f.jobs.recover();
    assert.equal(
      f.jobs.get(A, next.request_id).error.code,
      "WORKER_RESTART_INTERRUPTED",
    );
    const failed = input({
      source_id: "groundup",
      url: "https://www.groundup.org.za/SYNTHETIC.html",
    });
    f.jobs.submit(A, failed);
    f.jobs.retriever.get = async () => ({
      type: "text/html",
      bytes,
      original_url: failed.url,
      final_url: failed.url,
    });
    await f.jobs.tick();
    const out = f.jobs.get(A, failed.request_id);
    assert.equal(out.status, "FAILED");
    assert.equal(out.record, null);
  }));
test("research MCP lists only safe research tools and cannot proxy arbitrary browser/evaluate calls", () =>
  fixture(async (f) => {
    const init = await f.remote("/v1/mcp", "POST", {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {},
    });
    assert.equal(init.status, 200);
    const list = await f.remote("/v1/mcp", "POST", {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/list",
    });
    assert.deepEqual(
      list.body.result.tools.map((t: any) => t.name),
      ["research_submit", "research_get"],
    );
    const forbidden = await f.remote("/v1/mcp", "POST", {
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: {
        name: "evaluate_script",
        arguments: { function: 'fetch("http://127.0.0.1")' },
      },
    });
    assert.equal(forbidden.body.error.code, -32601);
    const submit = await f.remote("/v1/mcp", "POST", {
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: { name: "research_submit", arguments: input() },
    });
    assert.equal(submit.body.result.content[0].type, "text");
  }));
test("ClaimTrace requests remote job, validates original, detects duplicate and links unverified evidence without claimant egress", () =>
  fixture(async (f) => {
    assert.equal(
      (await f.call("/context", "GET", undefined, null)).status,
      401,
    );
    assert.equal(
      (await f.call("/context", "GET", undefined, f.user("finance"))).status,
      403,
    );
    assert.equal(
      (await f.call("/jobs", "POST", {}, f.user(), "https://other.invalid"))
        .status,
      403,
    );
    const q = {
      ...input(),
      purpose: "SYN-PRIVATE-LOCAL-PURPOSE-ONLY",
      authorised: true,
    };
    assert.equal((await f.call("/jobs", "POST", q)).status, 202);
    await f.jobs.tick();
    let out = await f.call("/jobs/" + q.request_id);
    assert.equal(out.status, 200);
    assert.equal(out.body.record.integrity_status, "ORIGINAL_HASH_CHECKED");
    assert(!JSON.stringify(f.sent).includes(q.purpose));
    assert(
      !JSON.stringify(f.sent).includes(
        f.store.getSnapshot().claims_preview[0].claim_id,
      ),
    );
    const another = { ...q, request_id: randomUUID() };
    await f.call("/jobs", "POST", another);
    await f.jobs.tick();
    out = await f.call("/jobs/" + another.request_id);
    assert.equal(out.body.duplicate_of, q.request_id);
    assert.equal(
      (await f.call("/jobs/" + q.request_id + "/original")).body.compare(bytes),
      0,
    );
    const pack = await f.call("/jobs/" + q.request_id + "/pack");
    assert.equal(pack.status, 200);
    assert(new AdmZip(pack.body).getEntry("manifest.json"));
    const claim = f.store.getSnapshot().claims_preview[0].claim_id,
      before = f.store.getSnapshot().evidence_items.length;
    const linked = await f.call(
      "/jobs/" + q.request_id + "/associate",
      "POST",
      {
        claim_id: claim,
        reason: "Synthetic relevance association, no identity assertion.",
      },
    );
    assert.equal(linked.body.status, "ASSOCIATED_UNVERIFIED");
    assert.equal(linked.body.adverse_authority, false);
    await f.call("/jobs/" + q.request_id + "/associate", "POST", {
      claim_id: claim,
      reason: "Synthetic relevance association, no identity assertion.",
    });
    assert.equal(f.store.getSnapshot().evidence_items.length, before + 1);
    assert.equal(
      f.store.getSnapshot().evidence_items.at(-1).evidence_tag,
      "Unknown",
    );
    assert.equal(
      (
        await f.call("/jobs/" + q.request_id + "/associate", "POST", {
          claim_id: "OTHER-WORKSPACE",
          reason: "Synthetic irrelevant claim denied",
        })
      ).status,
      404,
    );
    f.scope("OTHER");
    assert.equal((await f.call("/jobs/" + q.request_id)).status, 404);
  }));
test("secondary records cannot be relabelled verified by remote payload and corrupt originals are refused", () =>
  fixture(async (f) => {
    const q = {
      ...input({
        source_id: "groundup",
        url: "https://www.groundup.org.za/SYNTHETIC.txt",
      }),
      authorised: true,
    };
    await f.call("/jobs", "POST", q);
    await f.jobs.tick();
    const ref = f.jobs.index((i: any) => Object.values(i.jobs)[0]) as any;
    f.jobs.tx(ref.scope, q.request_id, (s: any) => {
      s.investigations.job.record.source_classification = "Primary";
      s.investigations.job.record.verification_status = "CONFIRMED";
      return null;
    });
    let out = await f.call("/jobs/" + q.request_id);
    assert.equal(out.body.record.source_classification, "Secondary");
    assert.equal(out.body.record.verification_status, "UNVERIFIED");
    f.jobs.tx(ref.scope, q.request_id, (s: any) => {
      s.investigations.job.record.original_base64 =
        Buffer.from("tampered").toString("base64");
      return null;
    });
    out = await f.call("/jobs/" + q.request_id + "?refresh=1");
    assert.equal(out.status, 502);
  }));
test("monitoring is daily/expiring, exposes failures and can be stopped; purge requires compliance", () =>
  fixture(async (f) => {
    const m = f.jobs.monitor(A, {
      source_id: "saflii",
      topic: "insurance_fraud",
      url: input().url,
      purpose: "Authorised synthetic monitoring",
    });
    await f.jobs.monitorTick();
    assert(f.jobs.monitors(A)[0].next_at > Date.now());
    assert(f.jobs.monitors(A)[0].last_job_id);
    assert.equal(f.jobs.stopMonitor(A, m.id).stopped, true);
    const q = { ...input(), authorised: true };
    await f.call("/jobs", "POST", q);
    await f.jobs.tick();
    await f.call("/jobs/" + q.request_id);
    assert.equal((await f.call("/jobs/" + q.request_id, "DELETE")).status, 403);
    assert.equal(
      (
        await f.call(
          "/jobs/" + q.request_id,
          "DELETE",
          undefined,
          f.user("compliance"),
        )
      ).status,
      200,
    );
    assert.equal((await f.call("/context")).body.library.length, 0);
  }));
test("external gateway refuses missing config and HTTP endpoints rather than making browser localhost calls", async () => {
  await assert.rejects(
    new ExternalResearchClient({}).call("/v1/health"),
    /not connected/,
  );
  await assert.rejects(
    new ExternalResearchClient({
      CLAIMTRACE_RESEARCH_URL: "http://127.0.0.1:3900",
      CLAIMTRACE_RESEARCH_TOKEN_FILE: "unused",
    }).call("/v1/health"),
    /HTTPS/,
  );
  const a = annotations(
    "Insurance judgment [2026] ZASCA 123 at 2026-01-01",
    "insurance_fraud",
  );
  assert.equal(a.extracted_information.status, "UNVERIFIED_RULE_EXTRACTION");
  assert.equal(a.extracted_information.case_references[0], "[2026] ZASCA 123");
});
test("actual isolated PDF.js extracts a synthetic PDF and retains exact bytes without claiming public retrieval", () =>
  fixture(async (f) => {
    const { jsPDF } = await import("jspdf");
    const pdf = new jsPDF();
    pdf.text("SYNTHETIC JUDGMENT FIXTURE - NOT A REAL COURT RECORD", 10, 10);
    const original = Buffer.from(pdf.output("arraybuffer"));
    f.jobs.retriever.transport = async (url: URL) =>
      url.pathname === "/robots.txt"
        ? {
            status: 200,
            headers: {},
            bytes: Buffer.from("User-agent: *\nAllow: /"),
          }
        : {
            status: 200,
            headers: { "content-type": "application/pdf" },
            bytes: original,
          };
    const q = input({ url: "https://www.saflii.org/za/cases/SYNTHETIC.pdf" });
    f.jobs.submit(A, q);
    await f.jobs.tick();
    const out = f.jobs.get(A, q.request_id);
    assert.equal(out.status, "SUCCEEDED");
    assert.match(out.record.extracted_text, /SYNTHETIC JUDGMENT FIXTURE/);
    assert.equal(out.record.sha256, sha256(original));
    assert.equal(
      Buffer.from(out.record.original_base64, "base64").compare(original),
      0,
    );
    assert.equal(out.record.title, null);
    assert.equal(out.record.publication_date, null);
  }));
test("DNS/private-address transport gate rejects rebinding answers before any HTTPS socket is opened", async () => {
  const { publicGet } = await import("../external-research/retrieve.mjs");
  for (const addresses of [
    [{ address: "127.0.0.1", family: 4 }],
    [
      { address: "8.8.8.8", family: 4 },
      { address: "10.0.0.1", family: 4 },
    ],
  ])
    await assert.rejects(
      publicGet(new URL("https://www.saflii.org/"), {
        signal: AbortSignal.timeout(500),
        lookup: async () => addresses,
      }),
      /NONPUBLIC/,
    );
  await assert.rejects(
    publicGet(new URL("https://www.saflii.org/"), {
      signal: AbortSignal.timeout(50),
      lookup: async () => new Promise(() => {}),
    }),
    /TIMEOUT/,
  );
});
