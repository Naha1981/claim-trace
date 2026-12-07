// Run from repository root: node --import tsx external-research/main.mjs
// Separate deployment process. Does not launch/modify ClaimTrace or bypass its
// synthetic release policy. No network expansion is possible inside Arena.
import fs from "node:fs";
import path from "node:path";
import { ForensicStore } from "../server/forensicStore.ts";
import { PublicRetriever } from "./retrieve.mjs";
import { ResearchJobs } from "./jobs.mjs";
import { inspectHtml } from "./browser.mjs";
import { researchServer } from "./http.mjs";
import { researchProfile } from "./profile.mjs";
if (Number(process.versions.node.split(".")[0]) !== 24)
  throw Error("Project Node24 required");
for (const key of [
  "RESEARCH_DATA_DIR",
  "RESEARCH_TOKEN_FILE",
  "RESEARCH_SOURCE_POLICY_FILE",
  "RESEARCH_CHROMIUM_PATH",
  "RESEARCH_EGRESS_APPROVAL_REF",
])
  if (!process.env[key])
    throw Error(key + " required; deployment not approved by source code");
if (process.env.RESEARCH_UNSANDBOXED_TEST)
  throw Error("Unsandboxed browser is forbidden in service deployment");
const tokenFile = process.env.RESEARCH_TOKEN_FILE;
if (!fs.lstatSync(tokenFile).isFile() || fs.statSync(tokenFile).mode & 0o077)
  throw Error(
    "Credential must be a private regular secret-manager-injected file",
  );
const token = fs.readFileSync(tokenFile, "utf8").trim(),
  policies = JSON.parse(
    fs.readFileSync(process.env.RESEARCH_SOURCE_POLICY_FILE, "utf8"),
  );
const profile = researchProfile();
const db = new ForensicStore(
  path.join(process.env.RESEARCH_DATA_DIR, "research.sqlite"),
);
const retriever = new PublicRetriever(policies);
const jobs = new ResearchJobs(
  db,
  retriever,
  (document, signal) =>
    inspectHtml(document, {
      signal,
      executable: process.env.RESEARCH_CHROMIUM_PATH,
      extraArgs: profile.chromiumExtraArgs,
      mcpHeapMb: profile.mcpHeapMb,
    }),
  {
    maxQueuedJobs: profile.maxQueuedJobs,
    jobTimeoutMs: profile.jobTimeoutMs,
    pdfHeapMb: profile.pdfHeapMb,
  },
);
await jobs.recover();
const server = researchServer(jobs, token, {
  deploymentRef: process.env.RESEARCH_EGRESS_APPROVAL_REF,
  perScopeRequestConcurrency: profile.perScopeRequestConcurrency,
  profile: profile.name,
});
server.requestTimeout = 15000;
server.headersTimeout = 10000;
const timer = setInterval(() => {
  void (async () => {
    await jobs.monitorTick();
    await jobs.tick();
  })().catch(() => {
    console.error(
      "Research worker storage/operation unavailable; no successful result inferred.",
    );
  });
}, 1000);
server.listen(Number(process.env.RESEARCH_PORT || 3900), "0.0.0.0", () =>
  console.log(
    "ClaimTrace research service listening (profile " +
      profile.name +
      ", one job at a time); external retrieval NOT yet proven.",
  ),
);
const stop = () => {
  clearInterval(timer);
  jobs.close();
  server.close();
  setTimeout(() => {
    db.close();
    process.exit(0);
  }, 2000).unref();
};
process.once("SIGTERM", stop);
process.once("SIGINT", stop);
