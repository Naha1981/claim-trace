// Isolated UI-test fixture, never imported by product server or deployment.
import express from "express";
import fs from "node:fs";
import path from "node:path";
import { once } from "node:events";
import { ForensicStore } from "../../server/forensicStore.ts";
import { NahaShieldStore } from "../../server/store.ts";
import { attachSignedInScope, authRoutes } from "../../server/auth.ts";
import { externalResearchRoutes } from "../../server/externalResearch.ts";
import { PublicRetriever } from "../../external-research/retrieve.mjs";
import { ResearchJobs } from "../../external-research/jobs.mjs";
import { researchServer } from "../../external-research/http.mjs";
if (
  process.env.CLAIMTRACE_DATA_MODE !== "synthetic" ||
  process.env.CT_RESEARCH_FIXTURE !== "local-synthetic-only"
)
  throw Error("Explicit isolated synthetic fixture required");
const root = process.env.NAHASHIELD_DATA_DIR;
fs.mkdirSync(root, { recursive: true });
const workerDb = new ForensicStore(path.join(root, "worker.sqlite")),
  appDb = new ForensicStore(path.join(root, "app.sqlite"));
const policies = Object.fromEntries(
  ["saflii", "groundup"].map((id) => [
    id,
    {
      review_ref: "SYNTHETIC-TEST-ONLY",
      expires_at: "2099-01-01",
      public_access_authorised: true,
      retain_original: true,
    },
  ]),
);
const retriever = new PublicRetriever(
  policies,
  async (url) => ({
    status: 200,
    headers: { "content-type": "text/plain" },
    bytes: Buffer.from(
      url.pathname === "/robots.txt"
        ? "User-agent: *\nAllow: /"
        : "SYNTHETIC RESEARCH DOCUMENT - NOT A REAL COURT RECORD. Insurance evidence needs independent corroboration. [2026] ZASCA 123.",
    ),
  }),
  async () => {},
);
const jobs = new ResearchJobs(workerDb, retriever, async () => {
  throw Error("No browser mock presented as real MCP");
});
const token = "synthetic-only-service-fixture-token";
const service = researchServer(jobs, token);
service.listen(0, "127.0.0.1");
await once(service, "listening");
const store = new NahaShieldStore("ws_" + "c7".repeat(16));
store.stateFile = path.join(root, "core.json");
await store.init();
const client = {
  async call(p, method = "GET", body, scope) {
    const r = await fetch("http://127.0.0.1:" + service.address().port + p, {
      method,
      headers: {
        authorization: "Bearer " + token,
        "x-research-scope": scope,
        "content-type": "application/json",
      },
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
app.use(
  "/api/external-research",
  externalResearchRoutes({
    db: appDb,
    store,
    workspace: () => "SYNTHETIC-UI-WORKSPACE",
    client,
  }),
);
app.use(express.static("dist"));
app.get("*", (_q, r) => r.sendFile(path.resolve("dist/index.html")));
const server = app.listen(3792, "0.0.0.0", () =>
  console.log("Synthetic external research UI fixture READY 3792"),
);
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
