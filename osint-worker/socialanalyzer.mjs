// Runs unmodified Social Analyzer 0.45 (AGPL-3.0) as a separate process via
// social-analyzer/run.py (AGPL-3.0 itself), with TLS verification forced on,
// screenshots and language detection disabled, and the reviewed site list.
// ClaimTrace only exchanges JSON with it. Results are possible profile LEADS.
import { fileURLToPath } from "node:url";
import { runPythonJson } from "./pyrun.mjs";
import { OsintError } from "./validate.mjs";

export { SOCIAL_ANALYZER_VERSION } from "./social-analyzer-policy.mjs";
const RUNNER = fileURLToPath(new URL("./social-analyzer/run.py", import.meta.url));

/** Strict re-validation of runner output; only reviewed https hosts survive.
 * @param {any} raw @param {Set<string>} reviewedHosts */
export function parseSocialAnalyzerOutput(raw, reviewedHosts) {
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.leads) || raw.social_analyzer_version !== "0.45")
    throw new OsintError("SOCIAL_ANALYZER_REPORT_INVALID");
  const leads = [];
  const seen = new Set();
  for (const l of raw.leads.slice(0, 500)) {
    let url;
    try {
      url = new URL(String(l?.url));
    } catch {
      continue;
    }
    if (url.protocol !== "https:" || url.username || url.password) continue;
    if (!reviewedHosts.has(url.hostname.toLowerCase())) continue;
    if (seen.has(url.href)) continue;
    seen.add(url.href);
    const rate = Number(String(l.rate || "").replace(/[^0-9.]/g, ""));
    leads.push({
      url: url.href.slice(0, 500),
      detection_rate_percent: Number.isFinite(rate) ? Math.min(100, rate) : null,
      category: String(l.type || "").slice(0, 120),
    });
  }
  const n = (v) => (Number.isInteger(v) && v >= 0 ? v : 0);
  return { leads, bot_checks_detected: n(raw.bot_checks_detected), sites_failed: n(raw.sites_failed) };
}

/** Hostnames of the reviewed sites, for re-checking returned URLs. */
export function reviewedHostSet(sitesData) {
  const hosts = new Set();
  for (const s of sitesData.websites_entries || []) {
    try {
      hosts.add(new URL(String(s.url).replace("{username}", "x")).hostname.toLowerCase());
    } catch {
      /* skipped */
    }
  }
  return hosts;
}

/**
 * @param {string} username approved, normalised username
 * @param {{ python?: string, sitesFile: string, reviewedHosts: Set<string>, signal?: AbortSignal, top?: number, workers?: number, wallMs?: number, caBundle?: string }} o
 */
export async function runSocialAnalyzer(username, { python, sitesFile, reviewedHosts, signal, top = 150, workers = 6, wallMs = 240000, caBundle }) {
  const raw = await runPythonJson({
    python: python || "",
    args: [RUNNER, sitesFile, String(top), String(workers)],
    stdin: { username },
    prefix: "claimtrace-sa-",
    signal,
    wallMs,
    caBundle,
    errorPrefix: "SOCIAL_ANALYZER",
  });
  return parseSocialAnalyzerOutput(raw, reviewedHosts);
}
