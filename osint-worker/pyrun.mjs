// Runs one reviewed Python runner as a child process: identifier on stdin
// (never on the command line), empty HOME/cwd, minimal environment, no
// proxies, bounded output, wall-clock timeout and cancellation.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { OsintError } from "./validate.mjs";

/**
 * @param {{ python: string, args: string[], stdin: object, prefix: string, signal?: AbortSignal, wallMs: number, caBundle?: string, extraEnv?: Record<string, string>, errorPrefix: string }} o
 * @returns {Promise<any>}
 */
export function runPythonJson(o) {
  if (!o.python || !path.isAbsolute(o.python) || !fs.existsSync(o.python))
    return Promise.reject(new OsintError(o.errorPrefix + "_NOT_INSTALLED"));
  const work = fs.mkdtempSync(path.join(os.tmpdir(), o.prefix));
  return new Promise((resolve, reject) => {
    const child = spawn(o.python, ["-I", "-B", ...o.args.map((a) => a.replaceAll("{work}", work))], {
      cwd: work,
      env: {
        PATH: process.env.PATH || "/usr/bin:/bin",
        HOME: work,
        LANG: "C.UTF-8",
        PYTHONDONTWRITEBYTECODE: "1",
        ...(o.caBundle ? { REQUESTS_CA_BUNDLE: o.caBundle, SSL_CERT_FILE: o.caBundle } : {}),
        ...(o.extraEnv || {}),
      },
      stdio: ["pipe", "pipe", "ignore"],
    });
    let out = "";
    let done = false;
    const finish = (err, value) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      o.signal?.removeEventListener("abort", abort);
      child.kill("SIGKILL");
      fs.rmSync(work, { recursive: true, force: true });
      err ? reject(err) : resolve(value);
    };
    const abort = () => finish(new OsintError("JOB_CANCELLED"));
    const timer = setTimeout(() => finish(new OsintError(o.errorPrefix + "_TIMEOUT", true)), o.wallMs);
    o.signal?.addEventListener("abort", abort, { once: true });
    child.on("error", () => finish(new OsintError(o.errorPrefix + "_START_FAILED")));
    child.stdout.on("data", (b) => {
      out += b;
      if (out.length > 4 * 1024 * 1024) finish(new OsintError(o.errorPrefix + "_OUTPUT_TOO_LARGE"));
    });
    child.stdin.on("error", () => {});
    child.stdin.end(JSON.stringify(o.stdin));
    child.on("close", (code) => {
      if (done) return;
      let parsed;
      try {
        const line = out.trim().split("\n").filter(Boolean).pop() || "";
        parsed = JSON.parse(line);
      } catch {
        return finish(new OsintError(o.errorPrefix + "_FAILED_NO_REPORT", true));
      }
      if (parsed && typeof parsed.error === "string" && /^[A-Z_]{3,60}$/.test(parsed.error))
        return finish(new OsintError(parsed.error));
      if (code !== 0) return finish(new OsintError(o.errorPrefix + "_FAILED_NO_REPORT", true));
      finish(null, parsed);
    });
    if (o.signal?.aborted) abort();
  });
}
