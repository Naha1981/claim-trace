// Isolated UI-test fixture, never imported by product server or deployment.
// Real ClaimTrace Intelligence routes + real OSINT job service; Maigret,
// Social Analyzer and SpiderFoot are replaced by synthetic stubs so nothing
// leaves the machine.
import express from "express";
import fs from "node:fs";
import path from "node:path";
import { once } from "node:events";
import { ForensicStore } from "../../server/forensicStore.ts";
import { NahaShieldStore } from "../../server/store.ts";
import { attachSignedInScope, authRoutes } from "../../server/auth.ts";
import { claimIntelligenceRoutes } from "../../server/claimIntelligence.ts";
import { OsintJobs } from "../../osint-worker/jobs.mjs";
import { osintServer } from "../../osint-worker/http.mjs";
if (process.env.CLAIMTRACE_DATA_MODE !== "synthetic" || process.env.CT_INTEL_FIXTURE !== "local-synthetic-only")
  throw Error("Explicit isolated synthetic fixture required");
const root = process.env.NAHASHIELD_DATA_DIR;
fs.mkdirSync(root, { recursive: true });
const workerDb = new ForensicStore(path.join(root, "osint.sqlite")),
  appDb = new ForensicStore(path.join(root, "app.sqlite"));
const jobs = new OsintJobs(workerDb, {
  maigret: async (input) => ({
    leads: [{ site: "SynthSiteA", url: `https://synthetic-site.example.test/u/${input.value}`, tags: ["social"], http_status: 200 }],
    tool_version: "maigret 0.6.7 (synthetic stub, not a live search)",
    sites_in_scope: 150,
  }),
  social_analyzer: async (input) => ({
    leads: [{ url: `https://synthetic-site.example.test/u/${input.value}`, detection_rate_percent: 100, category: "Social Networks" }],
    bot_checks_detected: 1,
    sites_failed: 0,
    tool_version: "social-analyzer 0.45 (synthetic stub, not a live search)",
    sites_in_scope: 150,
  }),
  spiderfoot: async () => ({
    scan_status: "FINISHED",
    modules: ["sfp_keybase"],
    findings: [],
    lookups_failed: 1,
    tool_version: "spiderfoot 4.0.0 (synthetic stub, not a live search)",
  }),
});
const token = "synthetic-only-osint-fixture-token-000000";
const service = osintServer(jobs, token, { deploymentRef: "SYNTHETIC-UI" });
service.listen(0, "127.0.0.1");
await once(service, "listening");
const store = new NahaShieldStore("ws_" + "c8".repeat(16));
store.stateFile = path.join(root, "core.json");
await store.init();
const client = {
  async call(p, method = "GET", body, scope) {
    const r = await fetch("http://127.0.0.1:" + service.address().port + p, {
      method,
      headers: { authorization: "Bearer " + token, "x-osint-scope": scope, "content-type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const v = await r.json();
    if (!r.ok) throw Error(v.error);
    return v;
  },
};
const app = express();
app.use(express.json());
app.use("/api/auth", authRoutes());
app.use("/api", attachSignedInScope());
app.get("/api/workspace", (_q, r) => r.json({ synthetic: true }));
app.get("/api/state", (_q, r) => r.json(store.getSnapshot()));
app.use("/api/claim-intelligence", claimIntelligenceRoutes({ db: appDb, store, workspace: () => "SYNTHETIC-UI-WORKSPACE", client }));
app.use(express.static("dist"));
app.get("*", (_q, r) => r.sendFile(path.resolve("dist/index.html")));
const server = app.listen(3793, "127.0.0.1", () => console.log("Synthetic claim intelligence UI fixture READY 3793"));
const timer = setInterval(() => void jobs.tick().catch(() => {}), 50);
const stop = () => {
  clearInterval(timer);
  jobs.close();
  server.close();
  service.close();
  setTimeout(() => process.exit(0), 300).unref();
};
process.once("SIGTERM", stop);
process.once("SIGINT", stop);
