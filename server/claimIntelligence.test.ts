// ClaimTrace Intelligence gateway: hybrid trigger, four-eyes approval,
// claimant-scope rule, worker hand-off, evidence items, review, dossier and
// purge. The OSINT worker is the real job service with fake Maigret, Social
// Analyzer and SpiderFoot tools; nothing leaves the machine. Synthetic data only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { once } from "node:events";
import { createHash } from "node:crypto";
import express from "express";
import AdmZip from "adm-zip";
import { ForensicStore } from "./forensicStore";
import { NahaShieldStore } from "./store";
import { attachSignedInScope, signToken, type AuthUser } from "./auth";
import { claimIntelligenceRoutes, assessCase, OsintWorkerClient, normaliseToolResult } from "./claimIntelligence";
import { OsintJobs } from "../osint-worker/jobs.mjs";
import { osintServer } from "../osint-worker/http.mjs";

const token = "synthetic-osint-gateway-key-".repeat(3);
async function fixture(run: (f: any) => Promise<void>, opts: { offline?: boolean } = {}) {
  fs.mkdirSync(".cache", { recursive: true });
  const dir = fs.mkdtempSync(path.resolve(".cache/claim-intel-test-"));
  const workerDb = new ForensicStore(path.join(dir, "worker.sqlite")),
    appDb = new ForensicStore(path.join(dir, "app.sqlite"));
  const searched: string[] = [];
  const toolRuns: string[] = [];
  const jobs = new OsintJobs(workerDb, {
    social_analyzer: async (input: any) => {
      toolRuns.push("social_analyzer:" + input.value);
      return {
        leads: [
          { url: `https://a.test/u/${input.value}`, detection_rate_percent: 100, category: "Social" },
          { url: `https://sa-only.test/${input.value}`, detection_rate_percent: 50, category: "Forums" },
          { url: "http://plain.test/x", detection_rate_percent: 100, category: "x" },
        ],
        bot_checks_detected: 1,
        sites_failed: 2,
        tool_version: "social-analyzer 0.45",
        sites_in_scope: 150,
      };
    },
    spiderfoot: async (input: any) => {
      toolRuns.push("spiderfoot:" + input.identifier_type + ":" + input.value);
      const findings =
        input.identifier_type === "email"
          ? [
              { kind: "disposable_email", module: "sfp_debounce", value: "disposable e-mail provider" },
              { kind: "possible_account", module: "sfp_gravatar", url: "https://linked.test/syn", label: "Gravatar-linked" },
            ]
          : input.identifier_type === "phone"
            ? [{ kind: "phone_carrier", module: "sfp_phone", value: "Synthetic Telco" }]
            : [];
      return { scan_status: "FINISHED", modules: [], findings, lookups_failed: input.identifier_type === "username" ? 1 : 0, tool_version: "spiderfoot 4.0.0 (master 0f815a2)" };
    },
    maigret: async (input: any) => {
      toolRuns.push("maigret:" + input.value);
      searched.push(input.value);
      return {
        leads: [
          { site: "SynthSiteA", url: `https://a.test/u/${input.value}`, tags: ["social"], http_status: 200 },
          { site: "SynthShared", url: "https://shared.test/u/common", tags: [], http_status: 200 },
        ],
        tool_version: "maigret 0.6.7",
        sites_in_scope: 150,
      };
    },
  });
  const worker = osintServer(jobs, token, { deploymentRef: "synthetic" });
  worker.listen(0, "127.0.0.1");
  await once(worker, "listening");
  const wbase = "http://127.0.0.1:" + (worker.address() as any).port;
  const sent: any[] = [];
  let offline = !!opts.offline;
  const client = {
    async call(p: string, method = "GET", body?: unknown, scope?: string) {
      sent.push({ p, method, body, scope });
      if (offline) throw Object.assign(new Error("offline"), {});
      const r = await fetch(wbase + p, {
        method,
        headers: { authorization: "Bearer " + token, "x-osint-scope": String(scope), "content-type": "application/json" },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      const out = await r.json();
      if (r.status >= 400) throw Error(out.error);
      return out;
    },
  };
  const store = new NahaShieldStore("ws_" + "c4".repeat(16));
  (store as any).stateFile = path.join(dir, "core.json");
  await store.init();
  let workspace = "SYN-INTEL-A";
  const env = { NAHASHIELD_AUTH_SECRET: "synthetic-auth-secret", CLAIMTRACE_DATA_MODE: "synthetic" };
  const app = express();
  app.use(express.json());
  app.use(attachSignedInScope(env));
  app.use("/intel", claimIntelligenceRoutes({ db: appDb, store, workspace: () => workspace, env, client }));
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = "http://127.0.0.1:" + (server.address() as any).port;
  const user = (id = "SYN-INV-1", role = "investigator") =>
    ({ user_id: id, tenant_id: "SYN-TENANT", email: `${id.toLowerCase()}@fixture.invalid`, role }) as AuthUser;
  const call = async (p: string, method = "GET", body?: unknown, person: AuthUser | null = user(), origin = base) => {
    const r = await fetch(base + "/intel" + p, {
      method,
      headers: {
        origin,
        "content-type": "application/json",
        ...(person ? { authorization: "Bearer " + signToken(person, env.NAHASHIELD_AUTH_SECRET, 60) } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return {
      status: r.status,
      cache: r.headers.get("cache-control"),
      body: r.headers.get("content-type")?.includes("json") ? await r.json() : Buffer.from(await r.arrayBuffer()),
    };
  };
  const claimId = store.getSnapshot().claims_preview[0].claim_id;
  try {
    await run({
      call,
      user,
      claimId,
      sent,
      searched,
      toolRuns,
      jobs,
      appDb,
      dir,
      setOffline: (v: boolean) => (offline = v),
      scope: (v: string) => (workspace = v),
    });
  } finally {
    jobs.close();
    for (const s of [server, worker]) {
      s.closeAllConnections();
      await new Promise<void>((r) => s.close(() => r()));
    }
    workerDb.close();
    appDb.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
const basis = { purpose: "SYNTHETIC verification of a registered funeral claim", lawful_basis: "claim_assessment" };

test("access: named investigation role, same-origin writes, no-store, synthetic release only", () =>
  fixture(async (f) => {
    assert.equal((await f.call("/context", "GET", undefined, null)).status, 401);
    assert.equal((await f.call("/context", "GET", undefined, f.user("SYN-FIN", "finance"))).status, 403);
    const ctx = await f.call("/context");
    assert.equal(ctx.status, 200);
    assert.match(ctx.cache, /no-store/);
    assert.equal((await f.call(`/cases/${f.claimId}/notes`, "POST", { note: "hello" }, f.user(), "https://other.invalid")).status, 403);
  }));

test("hybrid trigger part 1: every claim gets an automatic deceased-verification record, no external call", () =>
  fixture(async (f) => {
    const ctx = await f.call("/context");
    assert(ctx.body.cases.length >= 1);
    assert(ctx.body.cases.every((c: any) => c.claimant_scope_open === false && c.basis_recorded === false));
    assert.deepEqual(Object.keys(ctx.body.tools).sort(), ["maigret", "social_analyzer", "spiderfoot"]);
    assert.match(ctx.body.tools.social_analyzer, /AGPL/);
    assert.match(ctx.body.tools.spiderfoot, /reviewed modules only/);
    assert.equal(ctx.body.held_tools, undefined);
    assert.equal(f.sent.length, 0, "no worker call on registration");
    const k = await f.call(`/cases/${f.claimId}`);
    assert.equal(k.body.trigger, "automatic_on_claim_registration");
    assert.equal(k.body.created_by, "system:auto-trigger");
    assert(k.body.checklist.some((c: any) => c.id === "death_notice_search"));
    assert.equal((await f.call("/cases/NOT-A-CLAIM")).status, 404);
  }));

test("identifier rules: SA ID, card and medical details refused; no unknown fields", () =>
  fixture(async (f) => {
    await f.call("/context");
    const add = (value: string, type = "username") =>
      f.call(`/cases/${f.claimId}/identifiers`, "POST", { subject: "deceased", type, value, source_document: "Synthetic claim form" });
    assert.match((await add("8001015009088")).body.error, /SA_ID|NEVER/);
    assert.match((await add("4111 1111 1111 1111", "phone")).body.error, /NEVER|INVALID/);
    assert.match((await add("Died of TB", "full_name")).body.error, /MEDICAL/);
    assert.equal((await add("x", "id_number")).status, 400);
    assert.equal((await f.call(`/cases/${f.claimId}/identifiers`, "POST", { subject: "deceased", type: "username", value: "syn_a", source_document: "Form", extra: 1 })).status, 400);
    assert.equal((await f.call(`/cases/${f.claimId}/identifiers`, "POST", { subject: "neighbour", type: "username", value: "syn_a", source_document: "Form" })).status, 400);
    assert.equal(f.sent.length, 0);
  }));

test("four-eyes approval, lawful basis first, claimant search needs a referral reason", () =>
  fixture(async (f) => {
    await f.call("/context");
    const p = `/cases/${f.claimId}`;
    const added = await f.call(p + "/identifiers", "POST", { subject: "claimant", type: "username", value: "syn_claimant", source_document: "Synthetic claim form" });
    assert.equal(added.status, 201);
    const id = added.body.identifiers[0].id;
    const approve = (u = f.user("SYN-INV-2", "senior_investigator")) => f.call(`${p}/identifiers/${id}/approve`, "POST", { confirm_purpose: true }, u);
    assert.match((await approve()).body.error, /lawful basis/);
    assert.equal((await f.call(p + "/basis", "POST", { ...basis, lawful_basis: "curiosity" })).status, 400);
    assert.equal((await f.call(p + "/basis", "POST", basis)).status, 200);
    assert.match((await approve()).body.error, /referral reason/);
    assert.equal((await f.call(p + "/claimant-scope", "POST", { reason: "short" })).status, 400);
    assert.equal((await f.call(p + "/claimant-scope", "POST", { reason: "SYNTHETIC referral: policy taken out 3 months before death" })).status, 200);
    assert.match((await approve(f.user())).body.error, /four-eyes/);
    assert.equal((await f.call(`${p}/identifiers/${id}/approve`, "POST", { confirm_purpose: false }, f.user("SYN-INV-2"))).status, 400);
    assert.equal(f.sent.length, 0, "nothing sent before approval");
    const ok = await approve();
    assert.equal(ok.status, 200);
    assert.equal(ok.body.last_search.status, "QUEUED");
    // a username goes to every tool that supports usernames, one job each
    assert.deepEqual(ok.body.last_searches.map((s: any) => s.tool).sort(), ["maigret", "social_analyzer", "spiderfoot"]);
    assert(ok.body.last_searches.every((s: any) => s.status === "QUEUED"));
    assert.equal(f.sent.length, 3);
    for (const sent of f.sent) {
      assert.equal(sent.body.value, "syn_claimant");
      assert.deepEqual(Object.keys(sent.body).sort(), ["approval_ref", "identifier_type", "purpose", "request_id", "subject_role", "tool", "value"]);
      assert.match(sent.scope, /^[a-f0-9]{64}$/);
      assert(!JSON.stringify(sent).includes(f.claimId), "claim number is not sent to the worker");
    }
    // repeat approval does not submit second searches
    await approve();
    assert.equal(f.sent.length, 3);
  }));

test("e-mails and phones go to SpiderFoot only; names are recorded but never searched automatically", () =>
  fixture(async (f) => {
    await f.call("/context");
    const p = `/cases/${f.claimId}`;
    await f.call(p + "/basis", "POST", basis);
    const add = (type: string, value: string) =>
      f.call(p + "/identifiers", "POST", { subject: "deceased", type, value, source_document: "Synthetic claim form" });
    const email = await add("email", "Syn.Person@Example.test");
    assert.equal(email.body.identifiers[0].value, "syn.person@example.test");
    const ok = await f.call(`${p}/identifiers/${email.body.identifiers[0].id}/approve`, "POST", { confirm_purpose: true }, f.user("SYN-INV-2"));
    assert.deepEqual(ok.body.last_searches.map((s: any) => s.tool), ["spiderfoot"]);
    assert.equal(f.sent.length, 1);
    assert.equal(f.sent[0].body.identifier_type, "email");
    const name = await add("full_name", "Syn Person");
    const n = await f.call(`${p}/identifiers/${name.body.identifiers.at(-1).id}/approve`, "POST", { confirm_purpose: true }, f.user("SYN-INV-2"));
    assert.equal(n.body.last_search, null);
    assert.deepEqual(n.body.last_searches, []);
    const phone = await add("phone", "082 555 0100");
    assert.equal(phone.body.identifiers.at(-1).value, "+27825550100");
    await f.call(`${p}/identifiers/${phone.body.identifiers.at(-1).id}/approve`, "POST", { confirm_purpose: true }, f.user("SYN-INV-2"));
    assert.equal(f.sent.length, 2, "names are never sent");
    await f.jobs.tick();
    await f.jobs.tick();
    assert.deepEqual(f.toolRuns.sort(), ["spiderfoot:email:syn.person@example.test", "spiderfoot:phone:+27825550100"]);
    let k = (await f.call(p)).body;
    for (const s of k.searches) assert.equal((await f.call(`${p}/searches/${s.id}/refresh`, "POST", {})).body.status, "SUCCEEDED");
    k = (await f.call(p)).body;
    const signals = k.items.filter((i: any) => i.kind === "identifier_signal");
    assert.deepEqual(signals.map((i: any) => i.signal).sort(), ["disposable_email", "phone_carrier"]);
    assert(signals.every((i: any) => i.verification === "UNVERIFIED" && /not the person/.test(i.identity_match)));
    assert.equal(signals.find((i: any) => i.signal === "phone_carrier").value, "Synthetic Telco");
    const linked = k.items.find((i: any) => i.kind === "profile_lead");
    assert.equal(linked.url, "https://linked.test/syn");
    assert.match(linked.identity_match, /Gravatar profile/);
    assert.match(linked.retrieval_method, /no onward searches/);
    // disposable mail is a question to ask, never a conflict or a finding
    assert(k.assessment.open_questions.some((q: any) => /disposable/.test(q.text) && /not evidence of wrongdoing/.test(q.text)));
    assert.equal(k.assessment.conflicts.length, 0);
    const zip = new AdmZip((await f.call(p + "/dossier")).body);
    const d = JSON.parse(zip.readAsText("dossier.json"));
    assert.equal(d.sections.identifier_signals.length, 2);
  }));

test("worker offline: search recorded as NOT_SUBMITTED, then retried; results become UNVERIFIED leads", () =>
  fixture(
    async (f) => {
      await f.call("/context");
      const p = `/cases/${f.claimId}`;
      await f.call(p + "/basis", "POST", basis);
      await f.call(p + "/claimant-scope", "POST", { reason: "SYNTHETIC referral: claimant also nominee on two other policies" });
      const ids: string[] = [];
      for (const [subject, value] of [["deceased", "syn_deceased"], ["claimant", "syn_claimant"]]) {
        const r = await f.call(p + "/identifiers", "POST", { subject, type: "username", value, source_document: "Synthetic claim form" });
        ids.push(r.body.identifiers.at(-1).id);
      }
      const searches: string[] = [];
      for (const id of ids) {
        const r = await f.call(`${p}/identifiers/${id}/approve`, "POST", { confirm_purpose: true }, f.user("SYN-INV-2"));
        assert.equal(r.status, 200);
        assert.equal(r.body.last_searches.length, 3);
        for (const s of r.body.last_searches) {
          assert.equal(s.status, "NOT_SUBMITTED");
          assert.match(s.error, /unavailable/);
          searches.push(s.id);
        }
      }
      assert.equal((await f.call(`${p}/searches/${searches[0]}/refresh`, "POST", {})).body.status, "NOT_SUBMITTED");
      f.setOffline(false);
      for (const s of searches) assert.equal((await f.call(`${p}/searches/${s}/retry`, "POST", {})).body.status, "QUEUED");
      assert.equal((await f.call(`${p}/searches/${searches[0]}/retry`, "POST", {})).status, 409);
      for (let n = 0; n < searches.length; n++) await f.jobs.tick();
      assert.deepEqual(f.searched.sort(), ["syn_claimant", "syn_deceased"]);
      assert.equal(f.toolRuns.length, 6);
      const byTool: Record<string, any> = {};
      for (const s of searches) {
        const r = await f.call(`${p}/searches/${s}/refresh`, "POST", {});
        assert.equal(r.body.status, "SUCCEEDED");
        byTool[r.body.tool] = r.body;
      }
      assert.equal(byTool.maigret.leads_found, 2);
      assert.equal(byTool.social_analyzer.leads_found, 2, "non-https lead dropped");
      assert.equal(byTool.social_analyzer.bot_checks_detected, 1);
      assert.equal(byTool.social_analyzer.sites_failed, 2);
      assert.equal(byTool.spiderfoot.leads_found, 0);
      assert.equal(byTool.spiderfoot.sites_failed, 1, "failed lookups are recorded, not read as 'nothing found'");
      // worker copy deleted after ingestion (data minimisation)
      const del = f.sent.filter((x: any) => x.method === "DELETE");
      assert.equal(del.length, 6);
      const k = (await f.call(p)).body;
      const leads = k.items.filter((i: any) => i.kind === "profile_lead");
      // per subject: a.test (Maigret + Social Analyzer, recorded once), shared.test, sa-only.test
      assert.equal(leads.length, 6);
      const corroborated = leads.filter((l: any) => l.url.startsWith("https://a.test/"));
      assert.equal(corroborated.length, 2);
      assert(corroborated.every((l: any) => l.also_found_by.length === 1 && /social-analyzer/.test(l.also_found_by[0]) && l.confidence === "possible"));
      assert(leads.every((l: any) => l.verification === "UNVERIFIED" && l.confidence === "possible" && l.published_at === null));
      assert(leads.every((l: any) => /does not show the account belongs/.test(l.identity_match)));
      assert(leads.every((l: any) => /^[a-f0-9]{64}$/.test(l.record_sha256)));
      // the same profile from both subjects is a question, never a finding
      assert(k.assessment.open_questions.some((q: any) => /Possible digital connection/.test(q.text) && q.cites.length === 2));
      assert.equal(k.assessment.conflicts.length, 0);
      assert.match(k.assessment.limitation, /nothing here can reject, delay or repudiate/);
    },
    { offline: true },
  ));

test("death notices: capture hash, date conflict and agreement are cited; review keeps human authority", () =>
  fixture(async (f) => {
    await f.call("/context");
    const p = `/cases/${f.claimId}`;
    assert.equal((await f.call(p + "/facts", "PUT", { subject: "claimant", claimed_name: "Syn Claimant", claimed_death_date: "2026-01-01" })).status, 400);
    assert.equal((await f.call(p + "/facts", "PUT", { subject: "deceased", claimed_name: "Syn Deceased", claimed_death_date: "2026-03-14" })).status, 200);
    const capture = Buffer.from("SYNTHETIC death notice: Syn Deceased passed away 2026-03-12.");
    const notice = (extra: any) =>
      f.call(p + "/death-notices", "POST", {
        url: "https://notices.example.test/syn-1",
        publisher: "Synthetic Gazette",
        published_at: null,
        stated_death_date: "2026-03-12",
        name_matches: "yes",
        capture_base64: null,
        capture_type: null,
        ...extra,
      });
    assert.equal((await notice({ url: "http://notices.example.test/x" })).status, 400);
    assert.equal((await notice({ capture_base64: capture.toString("base64"), capture_type: "application/x-msdownload" })).status, 400);
    assert.equal((await notice({ stated_death_date: "12 March" })).status, 400);
    const one = await notice({ capture_base64: capture.toString("base64"), capture_type: "text/plain" });
    assert.equal(one.status, 201);
    const item = one.body.items[0];
    assert.equal(item.capture_sha256, createHash("sha256").update(capture).digest("hex"));
    assert.equal(item.capture_base64, undefined, "captures are not echoed in the case view");
    assert.equal(item.published_at, null);
    assert.equal(item.verification, "UNVERIFIED");
    assert(one.body.checklist.find((c: any) => c.id === "death_notice_search").done);
    assert(one.body.assessment.conflicts.some((c: any) => c.text.includes("2026-03-12") && c.cites[0] === item.id));
    const two = await notice({ url: "https://notices.example.test/syn-2", publisher: "Synthetic Parlour", stated_death_date: "2026-03-14", name_matches: "unclear" });
    const a = two.body.assessment;
    assert(a.corroborations.some((c: any) => c.text.includes("Synthetic Parlour")));
    assert(a.conflicts.some((c: any) => /2 different dates/.test(c.text)));
    assert(a.open_questions.some((q: any) => /name match unclear/.test(q.text)));
    assert(a.suggested_requests.some((s: string) => /Home Affairs/.test(s)));
    // review: confirmation needs a substantive comment and is never adverse approval
    assert.equal((await f.call(`${p}/items/${item.id}/review`, "POST", { assessment: "fraud", comment: "x".repeat(40) })).status, 400);
    assert.equal((await f.call(`${p}/items/${item.id}/review`, "POST", { assessment: "confirmed", comment: "too short" })).status, 400);
    const rev = await f.call(`${p}/items/${item.id}/review`, "POST", { assessment: "rejected", comment: "Different person; notice refers to a namesake." });
    const reviewed = rev.body.items.find((i: any) => i.id === item.id);
    assert.equal(reviewed.reviews[0].by, "SYN-INV-1");
    assert.equal(reviewed.verification, "UNVERIFIED");
    // rejected items no longer drive conflicts
    assert(!rev.body.assessment.conflicts.some((c: any) => c.cites.includes(item.id)));
    const conf = await f.call(`${p}/items/${two.body.items[1].id}/review`, "POST", { assessment: "confirmed", comment: "Parlour confirmed by phone; burial order reference recorded on file." });
    assert.equal(conf.body.items[1].verification, "HUMAN_CONFIRMED_NOT_ADVERSE_APPROVAL");
  }));

test("dossier ZIP: sections, source register, captures, audit and limitations", () =>
  fixture(async (f) => {
    await f.call("/context");
    const p = `/cases/${f.claimId}`;
    await f.call(p + "/basis", "POST", basis);
    const capture = Buffer.from("%PDF-1.4 synthetic");
    await f.call(p + "/death-notices", "POST", {
      url: "https://notices.example.test/syn-1",
      publisher: "Synthetic Gazette",
      published_at: "2026-03-15",
      stated_death_date: null,
      name_matches: "yes",
      capture_base64: capture.toString("base64"),
      capture_type: "application/pdf",
    });
    await f.call(p + "/notes", "POST", { note: "Called the parlour; awaiting burial order." });
    const r = await f.call(p + "/dossier");
    assert.equal(r.status, 200);
    const zip = new AdmZip(r.body);
    const names = zip.getEntries().map((e: any) => e.entryName).sort();
    assert(names.includes("dossier.json") && names.includes("README.txt"));
    const pdf = names.find((n: string) => n.startsWith("captures/") && n.endsWith(".pdf"));
    assert(pdf);
    assert.deepEqual(zip.readFile(pdf!), capture);
    const d = JSON.parse(zip.readAsText("dossier.json"));
    for (const s of ["identity_footprint", "death_verification", "inconsistencies", "corroborations", "open_questions", "source_register", "investigator_notes"]) assert(s in d.sections, s);
    assert.equal(d.sections.source_register[0].published_at, "2026-03-15");
    assert(d.audit.some((e: any) => e.action === "intel.death_notice_captured"));
    assert(d.limitations.some((l: string) => /No claim may be rejected/.test(l)));
    assert(!zip.readAsText("dossier.json").includes("capture_base64"));
  }));

test("purge is compliance-only; workspace scope is isolated", () =>
  fixture(async (f) => {
    await f.call("/context");
    const p = `/cases/${f.claimId}`;
    await f.call(p + "/notes", "POST", { note: "Synthetic note" });
    f.scope("SYN-INTEL-B");
    assert.equal((await f.call(p)).status, 404, "other workspace cannot see the record");
    f.scope("SYN-INTEL-A");
    assert.equal((await f.call(p, "DELETE")).status, 403);
    assert.equal((await f.call(p, "DELETE", undefined, f.user("SYN-COMP", "compliance"))).status, 200);
    assert.equal((await f.call(p)).status, 404);
  }));

test("assessCase is deterministic and never states fraud", () => {
  const k = { items: [], subjects: { deceased: { facts: { claimed_death_date: null } } } };
  const a = assessCase(k, { living_person_signal: true });
  assert.deepEqual(a, assessCase(k, { living_person_signal: true }));
  assert(!/fraud/i.test(JSON.stringify(a)));
  assert(a.open_questions.some((q: any) => /living-person signal/.test(q.text)));
});

test("worker client refuses plain HTTP endpoints and missing credentials", async () => {
  await assert.rejects(new OsintWorkerClient({}).call("/v1/health"), /not connected/);
  await assert.rejects(
    new OsintWorkerClient({ CLAIMTRACE_OSINT_URL: "http://osint.example.test", CLAIMTRACE_OSINT_TOKEN_FILE: "/nonexistent" }).call("/v1/health"),
    /HTTPS|endpoint/,
  );
});
