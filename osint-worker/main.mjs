// Run from repository root: node --import tsx osint-worker/main.mjs
// Separate deployment outside Arena. Handles personal identifiers, so it must
// NEVER run on a public CI runner. Requires reviewed host egress controls.
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { ForensicStore } from "../server/forensicStore.ts";
import { OsintJobs } from "./jobs.mjs";
import { osintServer } from "./http.mjs";
import { runMaigret } from "./maigret.mjs";
import {
  buildReviewedDatabase,
  MAIGRET_UPSTREAM_DATA_SHA256,
  MAIGRET_VERSION,
} from "./maigret-policy.mjs";

if (Number(process.versions.node.split(".")[0]) !== 24) throw Error("Node 24 required");
for (const key of [
  "OSINT_DATA_DIR",
  "OSINT_TOKEN_FILE",
  "OSINT_MAIGRET_BIN",
  "OSINT_MAIGRET_DATA_JSON",
  "OSINT_EGRESS_APPROVAL_REF",
])
  if (!process.env[key]) throw Error(key + " required; deployment not approved by source code");
if (process.env.GITHUB_ACTIONS === "true" || process.env.CI)
  throw Error("The OSINT worker handles personal identifiers and must not run on CI runners");
const tokenFile = process.env.OSINT_TOKEN_FILE;
if (!fs.lstatSync(tokenFile).isFile() || fs.statSync(tokenFile).mode & 0o077)
  throw Error("Credential must be a private regular file");
const small = process.env.OSINT_PROFILE === "small";

// Pinned upstream database: refuse anything that is not the reviewed version.
const upstreamBytes = fs.readFileSync(process.env.OSINT_MAIGRET_DATA_JSON);
if (createHash("sha256").update(upstreamBytes).digest("hex") !== MAIGRET_UPSTREAM_DATA_SHA256)
  throw Error(`Maigret database is not the reviewed ${MAIGRET_VERSION} database`);
const { db: reviewed, summary } = buildReviewedDatabase(JSON.parse(upstreamBytes.toString("utf8")));
const dbFile = path.join(process.env.OSINT_DATA_DIR, "maigret-reviewed-sites.json");
fs.writeFileSync(dbFile, JSON.stringify(reviewed), { mode: 0o600 });

const store = new ForensicStore(path.join(process.env.OSINT_DATA_DIR, "osint.sqlite"));
const jobs = new OsintJobs(
  store,
  {
    maigret: (input, signal) =>
      runMaigret(input.value, {
        bin: process.env.OSINT_MAIGRET_BIN,
        dbFile,
        reviewedSites: reviewed.sites,
        signal,
        topSites: small ? 150 : 300,
        connections: small ? 6 : 12,
        timeoutSec: 10,
      }).then((r) => ({
        ...r,
        tool_version: "maigret " + MAIGRET_VERSION,
        sites_in_scope: Math.min(small ? 150 : 300, summary.kept),
        reviewed_database: summary,
      })),
  },
  { maxQueuedJobs: small ? 10 : 20 },
);
jobs.recover();
const token = fs.readFileSync(tokenFile, "utf8").trim();
const server = osintServer(jobs, token, {
  deploymentRef: process.env.OSINT_EGRESS_APPROVAL_REF,
  info: { profile: small ? "small" : "standard", maigret: MAIGRET_VERSION, reviewed_sites: summary.kept },
});
server.requestTimeout = 15000;
server.headersTimeout = 10000;
const timer = setInterval(() => {
  jobs.tick().catch(() => console.error("OSINT worker storage/operation unavailable; no result inferred."));
}, 1000);
server.listen(Number(process.env.OSINT_PORT || 3910), "0.0.0.0", () =>
  console.log(`ClaimTrace OSINT worker listening (Maigret ${MAIGRET_VERSION}, ${summary.kept} reviewed sites, one job at a time).`),
);
const stop = () => {
  clearInterval(timer);
  jobs.close();
  server.close();
  setTimeout(() => {
    store.close();
    process.exit(0);
  }, 2000).unref();
};
process.once("SIGTERM", stop);
process.once("SIGINT", stop);
