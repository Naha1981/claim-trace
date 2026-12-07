// Runs the pinned, hash-verified SpiderFoot source tree through
// spiderfoot_runner.py with a small reviewed module allowlist (see that file).
// Output: possible account LEADS, phone carrier and disposable-mail flags.
// None of it establishes identity.
import { fileURLToPath } from "node:url";
import { runPythonJson } from "./pyrun.mjs";
import { OsintError } from "./validate.mjs";

export const SPIDERFOOT_VERSION = "4.0.0 (master 0f815a2)";
const RUNNER = fileURLToPath(new URL("./spiderfoot_runner.py", import.meta.url));
const MANIFEST = fileURLToPath(new URL("./spiderfoot-manifest.json", import.meta.url));

/** Modules ClaimTrace allows per identifier type (mirrors spiderfoot_runner.py). */
export const SPIDERFOOT_MODULES = Object.freeze({
  email: ["sfp_gravatar", "sfp_debounce"],
  phone: ["sfp_phone"],
  username: ["sfp_keybase"],
});

const KINDS = new Set(["possible_account", "phone_carrier", "disposable_email"]);

/** Strict re-validation of runner output; anything unexpected is dropped. */
export function parseSpiderfootOutput(raw, type) {
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.results))
    throw new OsintError("SPIDERFOOT_REPORT_INVALID");
  if (raw.spiderfoot_version !== SPIDERFOOT_VERSION) throw new OsintError("SPIDERFOOT_VERSION_UNEXPECTED");
  const allowed = SPIDERFOOT_MODULES[type];
  const findings = [];
  for (const r of raw.results.slice(0, 200)) {
    if (!r || !KINDS.has(r.kind) || !allowed.includes(r.module)) continue;
    if (r.kind === "possible_account") {
      let url;
      try {
        url = new URL(String(r.url));
      } catch {
        continue;
      }
      if (url.protocol !== "https:" || url.username || url.password) continue;
      findings.push({ kind: r.kind, module: r.module, url: url.href.slice(0, 500), label: String(r.label || "").slice(0, 120) });
    } else {
      findings.push({ kind: r.kind, module: r.module, value: String(r.value || "").slice(0, 80) });
    }
  }
  const n = (v) => (Number.isInteger(v) && v >= 0 ? v : 0);
  const moduleErrors = Object.values(raw.module_errors && typeof raw.module_errors === "object" ? raw.module_errors : {}).reduce(
    (a, v) => a + n(v),
    0,
  );
  return {
    scan_status: String(raw.scan_status || "UNKNOWN").slice(0, 20),
    modules: allowed,
    findings,
    // Lookups that failed (network, TLS, upstream API). A failed lookup
    // means "not checked", never "nothing exists".
    lookups_failed: n(raw.fetch_failures) + moduleErrors,
  };
}

/**
 * @param {"email"|"phone"|"username"} type
 * @param {string} value already-normalised, approved identifier
 * @param {{ python?: string, sourceDir?: string, signal?: AbortSignal, wallMs?: number, caBundle?: string }} o
 */
export async function runSpiderfoot(type, value, { python, sourceDir, signal, wallMs = 180000, caBundle }) {
  if (!SPIDERFOOT_MODULES[type]) throw new OsintError("TOOL_DOES_NOT_SUPPORT_IDENTIFIER_TYPE");
  if (!sourceDir) throw new OsintError("SPIDERFOOT_NOT_INSTALLED");
  const raw = await runPythonJson({
    python: python || "",
    args: [RUNNER, sourceDir, MANIFEST, "{work}"],
    stdin: { type, value },
    prefix: "claimtrace-spiderfoot-",
    signal,
    wallMs,
    caBundle,
    errorPrefix: "SPIDERFOOT",
  });
  const out = parseSpiderfootOutput(raw, type);
  if (out.scan_status !== "FINISHED") throw new OsintError("SPIDERFOOT_SCAN_" + (out.scan_status.replace(/[^A-Z]/g, "") || "UNKNOWN"), true);
  return out;
}
