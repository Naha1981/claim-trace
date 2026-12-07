// Runs the ACTUAL upstream Maigret CLI (pinned 0.6.7) in a throwaway working
// directory against the reviewed database only. Results are possible public
// profile LEADS: a username match never establishes identity.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { OsintError } from "./validate.mjs";

/** Fixed, reviewed arguments. Deliberately absent: --cloudflare-bypass,
 * --cookies-jar-file, --proxy/--tor-proxy/--i2p-proxy, --enrich, --permute,
 * --with-domains, --use-disabled-sites, --ai, --parse, --submit, recursion
 * and page extraction (data minimisation). */
const RUNNER = fileURLToPath(new URL("./maigret_runner.py", import.meta.url));

export function maigretArgs(
  username,
  { dbFile, outDir, topSites = 300, connections = 10, timeoutSec = 10 },
) {
  return [
    username,
    "--db",
    dbFile,
    "--no-autoupdate",
    "--no-recursion",
    "--no-extracting",
    "--no-progressbar",
    "--no-color",
    "--retries",
    "0",
    "--timeout",
    String(timeoutSec),
    "-n",
    String(connections),
    "--top-sites",
    String(topSites),
    "-J",
    "simple",
    "-fo",
    outDir,
  ];
}

/** Keeps only the minimum: site, profile URL, category tags, HTTP status.
 * Profile URLs must belong to the reviewed site's own host. */
export function parseMaigretReport(report, reviewedSites) {
  const leads = [];
  for (const [site, r] of Object.entries(report || {})) {
    if (!Object.hasOwn(reviewedSites, site)) continue;
    if (r?.status?.status !== "Claimed") continue;
    let url;
    try {
      url = new URL(String(r.url_user));
    } catch {
      continue;
    }
    const main = new URL(String(reviewedSites[site].urlMain));
    const sameHost =
      url.hostname === main.hostname ||
      url.hostname.endsWith("." + main.hostname) ||
      main.hostname.endsWith("." + url.hostname);
    if (!["https:", "http:"].includes(url.protocol) || !sameHost) continue;
    leads.push({
      site: site.slice(0, 120),
      url: url.href.slice(0, 500),
      tags: (Array.isArray(r.status.tags) ? r.status.tags : [])
        .filter((t) => typeof t === "string")
        .slice(0, 8),
      http_status: Number.isInteger(r.http_status) ? r.http_status : null,
    });
  }
  return leads.sort((a, b) => a.site.localeCompare(b.site)).slice(0, 500);
}

/** Error statistics written by maigret_runner.py; absent on old runners. */
export function readStats(file) {
  try {
    const raw = JSON.parse(fs.readFileSync(file, "utf8"));
    const n = (v) => (Number.isInteger(v) && v >= 0 ? v : null);
    return { sites_checked: n(raw.sites_checked), sites_failed: n(raw.sites_failed) };
  } catch {
    return { sites_checked: null, sites_failed: null };
  }
}

/**
 * @param {string} username
 * @param {{ bin?: string, dbFile: string, reviewedSites: Record<string, any>, signal?: AbortSignal, topSites?: number, connections?: number, timeoutSec?: number, wallMs?: number, caBundle?: string }} options
 * @returns {Promise<{ leads: Array<{ site: string, url: string, tags: string[], http_status: number | null }>, sites_checked: number | null, sites_failed: number | null }>}
 */
export function runMaigret(
  username,
  { bin, dbFile, reviewedSites, signal, topSites, connections, timeoutSec, wallMs = 240000, caBundle },
) {
  if (!bin || !path.isAbsolute(bin))
    throw new OsintError("MAIGRET_NOT_INSTALLED");
  // Maigret is started through maigret_runner.py, which locks HTTPS
  // certificate verification on (upstream sets CERT_NONE). The venv python
  // next to the maigret binary is used.
  const python = path.join(path.dirname(bin), "python");
  if (!fs.existsSync(python)) throw new OsintError("MAIGRET_NOT_INSTALLED");
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "claimtrace-maigret-"));
  const outDir = path.join(work, "out");
  return new Promise((resolve, reject) => {
    // Empty HOME/cwd: no ~/.maigret or ./settings.json overrides; no proxies.
    const child = spawn(
      python,
      [RUNNER, ...maigretArgs(username, { dbFile, outDir, topSites, connections, timeoutSec })],
      {
        cwd: work,
        env: {
          PATH: process.env.PATH || "/usr/bin:/bin",
          HOME: work,
          LANG: "C.UTF-8",
          CLAIMTRACE_MAIGRET_STATS: path.join(work, "stats.json"),
          ...(caBundle ? { SSL_CERT_FILE: caBundle } : {}),
        },
        stdio: ["ignore", "ignore", "ignore"],
      },
    );
    let done = false;
    const finish = (err, value) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      child.kill("SIGKILL");
      fs.rmSync(work, { recursive: true, force: true });
      err ? reject(err) : resolve(value);
    };
    const abort = () => finish(new OsintError("JOB_CANCELLED"));
    const timer = setTimeout(() => finish(new OsintError("MAIGRET_TIMEOUT", true)), wallMs);
    signal?.addEventListener("abort", abort, { once: true });
    child.on("error", () => finish(new OsintError("MAIGRET_START_FAILED")));
    child.on("exit", (code) => {
      if (done) return;
      try {
        const file = path.join(outDir, `report_${username}_simple.json`);
        if (code !== 0 || !fs.existsSync(file))
          throw new OsintError("MAIGRET_FAILED_NO_REPORT", true);
        if (fs.statSync(file).size > 16 * 1024 * 1024)
          throw new OsintError("MAIGRET_REPORT_TOO_LARGE");
        const report = JSON.parse(fs.readFileSync(file, "utf8"));
        finish(null, { leads: parseMaigretReport(report, reviewedSites), ...readStats(path.join(work, "stats.json")) });
      } catch (e) {
        finish(e instanceof OsintError ? e : new OsintError("MAIGRET_REPORT_INVALID"));
      }
    });
    if (signal?.aborted) abort();
  });
}
