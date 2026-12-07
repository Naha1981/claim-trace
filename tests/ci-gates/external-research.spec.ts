import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
test("external research pins actual upstream npm artifact and notices without hook/browser downloads", () => {
  const pkg = JSON.parse(
      fs.readFileSync("external-research/package.json", "utf8"),
    ),
    lock = JSON.parse(
      fs.readFileSync("external-research/package-lock.json", "utf8"),
    ),
    pin = JSON.parse(
      fs.readFileSync("external-research/UPSTREAM.json", "utf8"),
    );
  assert.equal(pkg.dependencies["chrome-devtools-mcp"], "1.14.0");
  assert.equal(pkg.dependencies["robots-parser"], "3.0.1");
  assert.equal(
    lock.packages["node_modules/chrome-devtools-mcp"].integrity,
    pin.integrity,
  );
  assert.equal(pin.npm_git_head, "8dd516e3de26ee159a51dae2f3ed58db92ced72a");
  assert.deepEqual(Object.keys(lock.packages).sort(), [
    "",
    "node_modules/chrome-devtools-mcp",
    "node_modules/robots-parser",
  ]);
  for (const [file, hash] of Object.entries(pin.notices))
    assert.equal(
      createHash("sha256").update(fs.readFileSync(file)).digest("hex"),
      hash,
    );
  assert.match(
    fs.readFileSync(".github/workflows/ci.yml", "utf8"),
    /npm ci --prefix external-research --ignore-scripts --omit=optional/,
  );
});
test("source policy is default-deny and deployment requires separate credentials, sandbox and review", () => {
  const policy = JSON.parse(
    fs.readFileSync("external-research/source-policy.example.json", "utf8"),
  );
  assert.equal(Object.keys(policy).length, 13);
  for (const p of Object.values(policy) as any[]) {
    assert.equal(p.public_access_authorised, false);
    assert.equal(p.retain_original, false);
    assert.equal(p.review_ref, null);
  }
  const main = fs.readFileSync("external-research/main.mjs", "utf8");
  assert.match(main, /RESEARCH_EGRESS_APPROVAL_REF/);
  assert.match(main, /Unsandboxed browser is forbidden/);
  assert.match(main, /RESEARCH_TOKEN_FILE/);
});
test("browser controller disables telemetry, update checks, page scripts and all ambient network resolution", () => {
  const source = fs.readFileSync("external-research/browser.mjs", "utf8");
  for (const term of [
    "--no-usage-statistics",
    "--no-performance-crux",
    "CHROME_DEVTOOLS_MCP_NO_UPDATE_CHECKS",
    "--host-resolver-rules=MAP * ~NOTFOUND",
    "Emulation.setScriptExecutionDisabled",
    "Fetch.failRequest",
    "Fetch.fulfillRequest",
    "Browser.setDownloadBehavior",
  ])
    assert(source.includes(term), term);
  assert(!source.includes("ignore-certificate-errors"));
  assert(!source.includes("rejectUnauthorized: false"));
});
test("external retrieval is not inferred from a configured URL, local fixtures or a doctor report", () => {
  const http = fs.readFileSync("external-research/http.mjs", "utf8");
  assert.match(http, /independent_retrieval_proven:\s*false/);
  const verify = fs.readFileSync(
    "external-research/verify-deployment.mjs",
    "utf8",
  );
  for (const term of [
    "https:",
    "SAFLII judgment",
    "original_base64",
    "sha256",
    "duplicate",
    "not_legal_truth_or_release_approval",
  ])
    assert(verify.includes(term), term);
  const routes = fs.readFileSync("server.ts", "utf8");
  assert(
    routes.indexOf("app.use('/api/external-research'") >
      routes.indexOf("app.use('/api',isolation.middleware)"),
  );
});
