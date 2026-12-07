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
import { runSpiderfoot, SPIDERFOOT_VERSION } from "./spiderfoot.mjs";
import { runSocialAnalyzer, reviewedHostSet } from "./socialanalyzer.mjs";
import {
  buildReviewedSites,
  SOCIAL_ANALYZER_SITES_SHA256,
  SOCIAL_ANALYZER_VERSION,
} from "./social-analyzer-policy.mjs";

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
// Optional CA bundle for Python HTTPS verification (verification is never off).
const caBundle = process.env.OSINT_CA_BUNDLE || undefined;
if (caBundle && !path.isAbsolute(caBundle)) throw Error("OSINT_CA_BUNDLE must be an absolute path");

// Pinned upstream database: refuse anything that is not the reviewed version.
const upstreamBytes = fs.readFileSync(process.env.OSINT_MAIGRET_DATA_JSON);
if (createHash("sha256").update(upstreamBytes).digest("hex") !== MAIGRET_UPSTREAM_DATA_SHA256)
  throw Error(`Maigret database is not the reviewed ${MAIGRET_VERSION} database`);
const { db: reviewed, summary } = buildReviewedDatabase(JSON.parse(upstreamBytes.toString("utf8")));
const dbFile = path.join(process.env.OSINT_DATA_DIR, "maigret-reviewed-sites.json");
fs.writeFileSync(dbFile, JSON.stringify(reviewed), { mode: 0o600 });

// Optional tools: each is switched on only when all of its settings exist.
/** @type {Record<string, (input: any, signal: AbortSignal) => Promise<any>>} */
const optional = {};
const versions = {};
if (process.env.OSINT_SPIDERFOOT_DIR || process.env.OSINT_SPIDERFOOT_PYTHON) {
  for (const key of ["OSINT_SPIDERFOOT_DIR", "OSINT_SPIDERFOOT_PYTHON"])
    if (!process.env[key] || !path.isAbsolute(process.env[key])) throw Error(key + " must be an absolute path");
  optional.spiderfoot = (input, signal) =>
    runSpiderfoot(input.identifier_type, input.value, {
      python: process.env.OSINT_SPIDERFOOT_PYTHON,
      sourceDir: process.env.OSINT_SPIDERFOOT_DIR,
      signal,
      caBundle,
      wallMs: small ? 150000 : 240000,
    }).then((r) => ({ ...r, tool_version: "spiderfoot " + SPIDERFOOT_VERSION }));
  versions.spiderfoot = SPIDERFOOT_VERSION;
}
if (process.env.OSINT_SA_PYTHON || process.env.OSINT_SA_SITES_JSON) {
  for (const key of ["OSINT_SA_PYTHON", "OSINT_SA_SITES_JSON"])
    if (!process.env[key] || !path.isAbsolute(process.env[key])) throw Error(key + " must be an absolute path");
  const saBytes = fs.readFileSync(process.env.OSINT_SA_SITES_JSON);
  if (createHash("sha256").update(saBytes).digest("hex") !== SOCIAL_ANALYZER_SITES_SHA256)
    throw Error(`Social Analyzer sites.json is not the reviewed ${SOCIAL_ANALYZER_VERSION} list`);
  const { data: saReviewed, summary: saSummary } = buildReviewedSites(JSON.parse(saBytes.toString("utf8")));
  const saFile = path.join(process.env.OSINT_DATA_DIR, "social-analyzer-reviewed-sites.json");
  fs.writeFileSync(saFile, JSON.stringify(saReviewed), { mode: 0o600 });
  const reviewedHosts = reviewedHostSet(saReviewed);
  const top = small ? 150 : 300;
  optional.social_analyzer = (input, signal) =>
    runSocialAnalyzer(input.value, {
      python: process.env.OSINT_SA_PYTHON,
      sitesFile: saFile,
      reviewedHosts,
      signal,
      top,
      workers: small ? 4 : 8,
      caBundle,
      wallMs: small ? 240000 : 280000,
    }).then((r) => ({
      ...r,
      tool_version: "social-analyzer " + SOCIAL_ANALYZER_VERSION,
      sites_in_scope: Math.min(top, saSummary.kept),
      reviewed_database: saSummary,
    }));
  versions.social_analyzer = SOCIAL_ANALYZER_VERSION;
}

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
        caBundle,
      }).then((r) => ({
        ...r,
        tool_version: "maigret " + MAIGRET_VERSION,
        sites_in_scope: Math.min(small ? 150 : 300, summary.kept),
        reviewed_database: summary,
      })),
    ...optional,
  },
  { maxQueuedJobs: small ? 10 : 20 },
);
jobs.recover();
const token = fs.readFileSync(tokenFile, "utf8").trim();
const server = osintServer(jobs, token, {
  deploymentRef: process.env.OSINT_EGRESS_APPROVAL_REF,
  info: { profile: small ? "small" : "standard", maigret: MAIGRET_VERSION, reviewed_sites: summary.kept, ...versions },
});
server.requestTimeout = 15000;
server.headersTimeout = 10000;
const timer = setInterval(() => {
  jobs.tick().catch(() => console.error("OSINT worker storage/operation unavailable; no result inferred."));
}, 1000);
server.listen(Number(process.env.OSINT_PORT || 3910), "0.0.0.0", () =>
  console.log(
    `ClaimTrace OSINT worker listening (Maigret ${MAIGRET_VERSION}, ${summary.kept} reviewed sites; ` +
      `optional tools: ${Object.keys(optional).join(", ") || "none"}; one job at a time).`,
  ),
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
