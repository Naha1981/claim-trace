#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { baselineEnvironment } from "./run-test-baseline.mjs";
if (
  Number(process.versions.node.split(".")[0]) !== 24 ||
  !fs.existsSync("dist/index.html")
)
  throw Error("Build with project Node24 first");
const env = baselineEnvironment(
  fs.mkdtempSync(path.resolve(".cache/intel-ui-")),
);
env.PATH = path.dirname(process.execPath) + path.delimiter + env.PATH;
Object.assign(env, {
  CT_INTEL_FIXTURE: "local-synthetic-only",
  NAHASHIELD_AUTH_SECRET: randomBytes(32).toString("hex"),
  NAHASHIELD_USERS_JSON: JSON.stringify([
    {
      user_id: "SYN-INTEL-MAKER",
      email: "maker@synthetic.invalid",
      password: "local-intel-fixture-only",
      tenant_id: "SYN-INTEL",
      role: "investigator",
    },
    {
      user_id: "SYN-INTEL-CHECKER",
      email: "checker@synthetic.invalid",
      password: "local-intel-fixture-only",
      tenant_id: "SYN-INTEL",
      role: "senior_investigator",
    },
  ]),
});
const child = spawn(
  process.execPath,
  ["--import", "tsx", "scripts/fixtures/claim-intelligence-ui.mjs"],
  { env, stdio: ["ignore", "pipe", "pipe"] },
);
child.stderr.pipe(process.stderr);
let browser;
const stop = () => {
  browser?.kill("SIGTERM");
  child.kill("SIGTERM");
};
process.once("SIGTERM", stop);
process.once("SIGINT", stop);
try {
  await new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(Error("Fixture startup timeout")),
      20000,
    );
    child.once("error", reject);
    child.once("exit", () => {
      clearTimeout(timer);
      reject(Error("Fixture exited; port3793 must be free."));
    });
    child.stdout.on("data", (chunk) => {
      process.stdout.write(chunk);
      if (String(chunk).includes("READY 3793")) {
        clearTimeout(timer);
        resolve();
      }
    });
  });
  const browserEnv = { ...env, CT_URL: "http://127.0.0.1:3793" };
  for (const key of ["CT_CHROME", "LD_LIBRARY_PATH"])
    if (process.env[key]) browserEnv[key] = process.env[key];
  browser = spawn(
    process.execPath,
    [
      "node_modules/@playwright/test/cli.js",
      "test",
      "tests/e2e/claim-intelligence.spec.ts",
      "--workers=1",
      "--reporter=list",
    ],
    { env: browserEnv, stdio: "inherit" },
  );
  process.exitCode = await new Promise((resolve, reject) => {
    browser.once("error", reject);
    browser.once("exit", (c) => resolve(c ?? 1));
  });
} finally {
  stop();
}
