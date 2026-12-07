import { spawn } from "node:child_process";
import { LOW_MEMORY_CHROMIUM_FLAGS } from "./profile.mjs";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ResearchError } from "./sources.mjs";
const MCP_BIN = fileURLToPath(
  new URL(
    "./node_modules/chrome-devtools-mcp/out/Default/gen/src/bin/chrome-devtools-mcp.js",
    import.meta.url,
  ),
);
export class McpClient {
  constructor(child) {
    this.child = child;
    this.id = 0;
    this.pending = new Map();
    let buffer = "";
    child.stdout.on("data", (chunk) => {
      buffer += chunk;
      if (buffer.length > 2 * 1024 * 1024) {
        this.close();
        return;
      }
      let n;
      while ((n = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, n);
        buffer = buffer.slice(n + 1);
        try {
          const m = JSON.parse(line),
            p = this.pending.get(m.id);
          if (p) {
            clearTimeout(p.timer);
            this.pending.delete(m.id);
            m.error
              ? p.reject(new ResearchError("MCP_PROTOCOL_ERROR"))
              : p.resolve(m.result);
          }
        } catch {
          /* no page content is executed as instructions */
        }
      }
    });
    child.stderr.resume();
    child.on("error", () => this.close());
    child.on("exit", () => this.close());
    child.stdin.on("error", () => {});
  }
  request(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++this.id,
        timer = setTimeout(() => {
          this.pending.delete(id);
          reject(new ResearchError("MCP_TIMEOUT"));
        }, 15000);
      this.pending.set(id, { resolve, reject, timer });
      this.child.stdin.write(
        JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n",
      );
    });
  }
  async init() {
    await this.request("initialize", {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: { name: "claimtrace-restricted-research", version: "0.1.0" },
    });
    this.child.stdin.write(
      JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) +
        "\n",
    );
  }
  async tool(name, args) {
    if (!["navigate_page", "evaluate_script", "list_pages"].includes(name))
      throw new ResearchError("BROWSER_TOOL_NOT_PERMITTED");
    const r = await this.request("tools/call", { name, arguments: args });
    if (r.isError)
      throw Object.assign(new ResearchError("MCP_BROWSER_TOOL_FAILED"), {
        diagnostic: r,
      });
    return r;
  }
  close() {
    for (const p of this.pending.values()) {
      clearTimeout(p.timer);
      p.reject(new ResearchError("MCP_CLOSED"));
    }
    this.pending.clear();
    this.child.kill("SIGKILL");
  }
}
class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.handler = () => {};
    ws.addEventListener("message", (e) => {
      const m = JSON.parse(String(e.data));
      const p = this.pending.get(m.id);
      if (p) {
        this.pending.delete(m.id);
        clearTimeout(p.timer);
        m.error
          ? p.reject(new ResearchError("CDP_COMMAND_FAILED"))
          : p.resolve(m.result);
      } else this.handler(m);
    });
  }
  send(method, params = {}, sessionId) {
    return new Promise((resolve, reject) => {
      const id = ++this.id,
        timer = setTimeout(() => {
          this.pending.delete(id);
          reject(new ResearchError("CDP_TIMEOUT"));
        }, 10000);
      this.pending.set(id, { resolve, reject, timer });
      this.ws.send(
        JSON.stringify({
          id,
          method,
          params,
          ...(sessionId ? { sessionId } : {}),
        }),
      );
    });
  }
  close() {
    this.ws.close();
    for (const p of this.pending.values()) {
      clearTimeout(p.timer);
      p.reject(new ResearchError("CDP_CLOSED"));
    }
    this.pending.clear();
  }
}
// Fixed extraction function, never accepted from an agent, page or request.
const EXTRACT = `() => ({title:document.title||null,text:(document.body?.innerText||'').slice(0,100000),date:document.querySelector('meta[property="article:published_time"],meta[name="date"],time[datetime]')?.getAttribute('content')||document.querySelector('time[datetime]')?.getAttribute('datetime')||null,robots:document.querySelector('meta[name="robots"]')?.content||'',links:Array.from(document.querySelectorAll('a[href]')).slice(0,200).map(a=>({url:a.href,title:(a.innerText||'').slice(0,200)}))})`;
/** Browser networking is disabled via DNS and all-target Fetch interception.
 * The document was fetched by the SSRF/robots-controlled Node transport. The
 * actual MCP navigate_page receives those exact bytes via CDP fulfillment;
 * static DOM extraction runs through real upstream evaluate_script. */
/** Only the reviewed low-memory switches may be added; anything that could
 * weaken isolation (e.g. --no-sandbox, remote debugging, proxies) is refused. */
function lowMemoryArgs(args) {
  for (const a of args)
    if (!LOW_MEMORY_CHROMIUM_FLAGS.includes(a))
      throw new ResearchError("CHROMIUM_FLAG_NOT_REVIEWED");
  return args;
}
/**
 * @param {{ final_url: string, bytes: Buffer }} document
 * @param {{ executable?: string, unsandboxedTest?: boolean, signal?: AbortSignal,
 *   extraArgs?: readonly string[], mcpHeapMb?: number | null }} [options]
 */
export async function inspectHtml(
  document,
  {
    executable,
    unsandboxedTest = false,
    signal,
    extraArgs = [],
    mcpHeapMb = null,
  } = {},
) {
  signal?.throwIfAborted();
  if (!executable || !path.isAbsolute(executable))
    throw new ResearchError("REVIEWED_CHROMIUM_EXECUTABLE_REQUIRED");
  const dir = fs.mkdtempSync(
    path.join(os.tmpdir(), "claimtrace-research-browser-"),
  );
  let chrome, cdp, mcp;
  const abort = () => {
    mcp?.close();
    cdp?.close();
    chrome?.kill("SIGKILL");
  };
  signal?.addEventListener("abort", abort, { once: true });
  try {
    const env = {
      PATH: process.env.PATH || "/usr/bin:/bin",
      HOME: dir,
      TMPDIR: dir,
      CHROME_DEVTOOLS_MCP_NO_USAGE_STATISTICS: "1",
      CHROME_DEVTOOLS_MCP_NO_UPDATE_CHECKS: "1",
      CI: "1",
      ...(process.env.LD_LIBRARY_PATH
        ? { LD_LIBRARY_PATH: process.env.LD_LIBRARY_PATH }
        : {}),
    };
    chrome = spawn(
      executable,
      [
        "--headless=new",
        "--remote-debugging-address=127.0.0.1",
        "--remote-debugging-port=0",
        "--user-data-dir=" + dir,
        "--no-first-run",
        "--no-default-browser-check",
        "--no-startup-window",
        "--disable-background-networking",
        "--disable-component-update",
        "--disable-sync",
        "--disable-quic",
        "--disable-extensions",
        "--disable-dev-shm-usage",
        "--host-resolver-rules=MAP * ~NOTFOUND",
        ...lowMemoryArgs(extraArgs),
        ...(unsandboxedTest ? ["--no-sandbox"] : []),
      ],
      { env, stdio: ["ignore", "ignore", "pipe"] },
    );
    const endpoint = await new Promise((resolve, reject) => {
      let text = "";
      const timer = setTimeout(
        () => reject(new ResearchError("CHROMIUM_START_TIMEOUT")),
        10000,
      );
      chrome.on("error", () => {
        clearTimeout(timer);
        reject(new ResearchError("CHROMIUM_START_FAILED"));
      });
      chrome.on("exit", () => {
        clearTimeout(timer);
        reject(new ResearchError("CHROMIUM_EXITED"));
      });
      chrome.stderr.on("data", (c) => {
        text = (text + c).slice(-10000);
        const match = text.match(
          /DevTools listening on (ws:\/\/127\.0\.0\.1:\d+\/devtools\/browser\/[a-f0-9-]+)/,
        );
        if (match) {
          clearTimeout(timer);
          resolve(match[1]);
        }
      });
    });
    const ws = new WebSocket(endpoint);
    await new Promise((resolve, reject) => {
      ws.addEventListener("open", resolve, { once: true });
      ws.addEventListener(
        "error",
        () => reject(new ResearchError("CDP_CONNECT_FAILED")),
        { once: true },
      );
    });
    cdp = new Cdp(ws);
    const { targetId } = await cdp.send("Target.createTarget", {
      url: "about:blank",
    });
    const { sessionId } = await cdp.send("Target.attachToTarget", {
      targetId,
      flatten: true,
    });
    await cdp.send("Network.enable", {}, sessionId);
    await cdp.send(
      "Network.setCacheDisabled",
      { cacheDisabled: true },
      sessionId,
    );
    await cdp.send(
      "Network.setBypassServiceWorker",
      { bypass: true },
      sessionId,
    );
    await cdp.send(
      "Emulation.setScriptExecutionDisabled",
      { value: true },
      sessionId,
    );
    await cdp.send("Browser.setDownloadBehavior", { behavior: "deny" });
    cdp.handler = (m) => {
      if (m.method === "Fetch.requestPaused") {
        const p = m.params;
        const ok =
          m.sessionId === sessionId &&
          p.resourceType === "Document" &&
          p.request.url === document.final_url;
        void cdp
          .send(
            ok ? "Fetch.fulfillRequest" : "Fetch.failRequest",
            ok
              ? {
                  requestId: p.requestId,
                  responseCode: 200,
                  responseHeaders: [
                    { name: "Content-Type", value: "text/html; charset=utf-8" },
                    { name: "Cache-Control", value: "no-store" },
                    {
                      name: "Content-Security-Policy",
                      value:
                        "default-src 'none'; script-src 'none'; frame-src 'none'; connect-src 'none'; base-uri 'none'",
                    },
                  ],
                  body: document.bytes.toString("base64"),
                }
              : { requestId: p.requestId, errorReason: "BlockedByClient" },
            m.sessionId,
          )
          .catch(() => {});
      }
    };
    await cdp.send(
      "Fetch.enable",
      { patterns: [{ urlPattern: "*", requestStage: "Request" }] },
      sessionId,
    );
    const port = new URL(endpoint).port;
    mcp = new McpClient(
      spawn(
        process.execPath,
        [
          ...(Number.isInteger(mcpHeapMb) && mcpHeapMb >= 64
            ? ["--max-old-space-size=" + mcpHeapMb]
            : []),
          MCP_BIN,
          "--browserUrl=http://127.0.0.1:" + port,
          "--pageIdRouting=false",
          "--no-usage-statistics",
          "--no-performance-crux",
          "--categoryPerformance=false",
          "--categoryInput=false",
          "--categoryNetwork=false",
          "--categoryNetworkMocks=false",
          "--categoryMemory=false",
          "--categoryEmulation=false",
          "--categoryExtensions=false",
        ],
        { env, cwd: dir, stdio: ["pipe", "pipe", "pipe"] },
      ),
    );
    await mcp.init();
    await mcp.tool("navigate_page", {
      url: document.final_url,
      type: "url",
      timeout: 10000,
    });
    const result = await mcp.tool("evaluate_script", { function: EXTRACT });
    const text =
      result.content
        ?.filter((c) => c.type === "text")
        .map((c) => c.text)
        .join("\n") || "";
    const json = text.match(/```json\s*([\s\S]*?)\s*```/);
    if (!json) throw new ResearchError("MCP_EXTRACTION_SHAPE");
    const out = JSON.parse(json[1]);
    if (typeof out.text !== "string" || out.text.length > 100000)
      throw new ResearchError("MCP_EXTRACTION_SHAPE");
    signal?.throwIfAborted();
    return {
      ...out,
      engine: "chrome-devtools-mcp@1.14.0 + private CDP static DOM extraction",
    };
  } finally {
    signal?.removeEventListener("abort", abort);
    abort();
    await Promise.all(
      [chrome, mcp?.child].filter(Boolean).map(
        (child) =>
          new Promise((resolve) => {
            if (child.exitCode !== null || child.signalCode !== null)
              return resolve();
            const timer = setTimeout(resolve, 1500);
            child.once("exit", () => {
              clearTimeout(timer);
              resolve();
            });
          }),
      ),
    );
    fs.rmSync(dir, {
      recursive: true,
      force: true,
      maxRetries: 3,
      retryDelay: 50,
    });
  }
}
