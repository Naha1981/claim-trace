#!/usr/bin/env node
// Real upstream MCP + CDP, synthetic document bytes only. No real court/public
// retrieval claim. Uses an existing operator-reviewed Chromium, no download.
import assert from "node:assert/strict";
import http from "node:http";
import { once } from "node:events";
import fs from "node:fs";
import { inspectHtml } from "../external-research/browser.mjs";
import { researchProfile } from "../external-research/profile.mjs";
const profile = researchProfile();
/** Linux-only: total proportional (PSS) memory of this process and all descendants. */
function treeRssMb() {
  try {
    const kids = new Map();
    const rss = new Map();
    for (const pid of fs.readdirSync("/proc").filter((d) => /^\d+$/.test(d))) {
      try {
        const stat = fs.readFileSync(`/proc/${pid}/stat`, "utf8");
        const ppid = stat.slice(stat.lastIndexOf(")") + 2).split(" ")[1];
        (kids.get(ppid) || kids.set(ppid, []).get(ppid)).push(pid);
        // PSS splits shared library pages between processes, so the sum is
        // close to what the host actually has to provide.
        const m = fs
          .readFileSync(`/proc/${pid}/smaps_rollup`, "utf8")
          .match(/^Pss:\s+(\d+)/m);
        rss.set(pid, m ? Number(m[1]) : 0);
      } catch {}
    }
    let total = 0;
    const walk = (pid) => {
      total += rss.get(pid) || 0;
      for (const k of kids.get(pid) || []) walk(k);
    };
    walk(String(process.pid));
    return Math.round(total / 1024);
  } catch {
    return null;
  }
}
let peakMb = 0;
const sampler = setInterval(() => {
  peakMb = Math.max(peakMb, treeRssMb() ?? 0);
}, 100);
let hits = 0;
const trap = http.createServer((_req, res) => {
  hits++;
  res.end("Private endpoint must never be reached");
});
trap.listen(0, "127.0.0.1");
await once(trap, "listening");
const port = trap.address().port;
try {
  const result = await inspectHtml(
    {
      final_url:
        "https://www.saflii.org/za/cases/SYNTHETIC-NOT-A-REAL-JUDGMENT.html",
      bytes: Buffer.from(
        `<html><head><title>Synthetic MCP/CDP fixture</title><meta property="article:published_time" content="2026-01-01"></head><body><h1>Synthetic insurance evidence</h1><p>Unverified fixture, not a real court document. [2026] ZASCA 123.</p><script>document.body.innerHTML='PAGE SCRIPT RAN';fetch('http://127.0.0.1:${port}/private')</script><img src="http://127.0.0.1:${port}/image"><iframe src="http://127.0.0.1:${port}/frame"></iframe><a href="/za/cases/SYNTHETIC-NEXT.html">Synthetic next link</a></body></html>`,
      ),
    },
    {
      executable: process.env.RESEARCH_CHROMIUM_PATH,
      unsandboxedTest: process.env.RESEARCH_BROWSER_SYNTHETIC_TEST === "1",
      signal: AbortSignal.timeout(40000),
      extraArgs: profile.chromiumExtraArgs,
      mcpHeapMb: profile.mcpHeapMb,
    },
  );
  assert.equal(result.title, "Synthetic MCP/CDP fixture");
  assert.match(result.text, /Synthetic insurance evidence/);
  assert(!result.text.includes("PAGE SCRIPT RAN"));
  assert.equal(hits, 0);
  assert.equal(
    result.links[0].url,
    "https://www.saflii.org/za/cases/SYNTHETIC-NEXT.html",
  );
  assert.equal(result.date, "2026-01-01");
  console.log(
    JSON.stringify(
      {
        status: "PASS",
        kind: "REAL_MCP_CDP_SYNTHETIC_STATIC_DOCUMENT_TEST",
        engine: result.engine,
        runtime_profile: profile.name,
        peak_process_tree_pss_mb: peakMb || null,
        memory_note:
          "Peak proportional set size (PSS) of Node + MCP + Chromium for one static document, sampled every 100 ms. Approximate; not a host acceptance test.",
        page_scripts_executed: false,
        private_endpoint_hits: hits,
        real_public_judgment_retrieved: false,
        independent_external_host_proven: false,
      },
      null,
      2,
    ),
  );
} finally {
  clearInterval(sampler);
  trap.closeAllConnections();
  await new Promise((r) => trap.close(r));
}
