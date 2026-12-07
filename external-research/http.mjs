import http from "node:http";
import { timingSafeEqual } from "node:crypto";
import { SOURCES, TOPICS, ResearchError } from "./sources.mjs";
const TOOLS = [
  {
    name: "research_submit",
    description:
      "Queue approved public-source research. No personal claimant queries or browser commands.",
    inputSchema: {
      type: "object",
      properties: {
        request_id: { type: "string" },
        mode: { enum: ["search", "retrieve"] },
        source_id: { type: "string" },
        topic: { enum: Object.keys(TOPICS) },
        url: { type: ["string", "null"] },
        purpose: { type: "string" },
      },
      required: ["request_id", "mode", "source_id", "topic", "url", "purpose"],
      additionalProperties: false,
    },
  },
  {
    name: "research_get",
    description: "Read a scoped research job, not a verified finding.",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string" } },
      required: ["id"],
      additionalProperties: false,
    },
  },
];
export function researchServer(
  jobs,
  token,
  {
    deploymentRef = null,
    perScopeRequestConcurrency = 4,
    profile = "standard",
  } = {},
) {
  if (typeof token !== "string" || token.length < 32)
    throw Error("Strong service credential required");
  const expected = Buffer.from("Bearer " + token);
  const active = new Map();
  let requestTimes = [];
  return http.createServer(async (req, res) => {
    res.setHeader("cache-control", "private, no-store");
    res.setHeader("x-content-type-options", "nosniff");
    res.setHeader("content-type", "application/json");
    const send = (status, value) => {
      res.writeHead(status);
      res.end(JSON.stringify(value));
    };
    const supplied = Buffer.from(String(req.headers.authorization || "")),
      scope = String(req.headers["x-research-scope"] || "");
    if (
      req.headers.origin ||
      supplied.length !== expected.length ||
      !timingSafeEqual(supplied, expected) ||
      !/^[a-f0-9]{64}$/.test(scope)
    )
      return send(401, { error: "SERVICE_AUTH_REQUIRED" });
    requestTimes = requestTimes.filter((t) => Date.now() - t < 60000);
    if (requestTimes.length >= 120)
      return send(429, { error: "SERVICE_RATE_LIMIT" });
    requestTimes.push(Date.now());
    const count = active.get(scope) || 0;
    if (count >= perScopeRequestConcurrency)
      return send(429, { error: "SERVICE_CONCURRENCY_LIMIT" });
    active.set(scope, count + 1);
    const url = new URL(req.url, "http://service.invalid");
    try {
      let body;
      if (req.method === "POST") {
        if (
          !String(req.headers["content-type"] || "").startsWith(
            "application/json",
          )
        )
          return send(415, { error: "JSON_REQUIRED" });
        const chunks = [];
        let length = 0;
        for await (const chunk of req) {
          length += chunk.length;
          if (length > 8192) throw new ResearchError("REQUEST_TOO_LARGE");
          chunks.push(chunk);
        }
        body = JSON.parse(Buffer.concat(chunks).toString());
      }
      if (req.method === "GET" && url.pathname === "/v1/health")
        return send(200, {
          service: "ClaimTrace external research",
          deployment_ref: deploymentRef,
          independent_retrieval_proven: false,
          source_policy_required: true,
          raw_browser_tools_exposed: false,
          runtime_profile: profile,
          jobs_run_one_at_a_time: true,
        });
      if (req.method === "GET" && url.pathname === "/v1/sources")
        return send(200, {
          sources: SOURCES.map((s) => ({
            ...s,
            // Same check the retriever enforces before every request.
            enabled: (() => {
              try {
                jobs.retriever.policy(s.id);
                return true;
              } catch {
                return false;
              }
            })(),
          })),
          topics: TOPICS,
        });
      if (req.method === "GET" && url.pathname === "/v1/jobs")
        return send(200, { jobs: jobs.list(scope) });
      if (req.method === "POST" && url.pathname === "/v1/jobs")
        return send(202, jobs.submit(scope, body));
      const match = url.pathname.match(
        /^\/v1\/jobs\/([a-f0-9-]{36})(\/cancel)?$/,
      );
      if (match && req.method === "GET" && !match[2])
        return send(200, jobs.get(scope, match[1]));
      if (match && req.method === "POST" && match[2])
        return send(200, jobs.cancel(scope, match[1]));
      if (match && req.method === "DELETE" && !match[2]) {
        jobs.purge(scope, match[1]);
        return send(200, { purged: true });
      }
      if (url.pathname === "/v1/monitors" && req.method === "GET")
        return send(200, { monitors: jobs.monitors(scope) });
      if (url.pathname === "/v1/monitors" && req.method === "POST")
        return send(201, jobs.monitor(scope, body));
      const monitor = url.pathname.match(/^\/v1\/monitors\/([a-f0-9-]{36})$/);
      if (monitor && req.method === "DELETE")
        return send(200, jobs.stopMonitor(scope, monitor[1]));
      // MCP JSON-RPC HTTP transport: only research tools; never proxy raw MCP.
      if (url.pathname === "/v1/mcp" && req.method === "POST") {
        if (
          body?.jsonrpc === "2.0" &&
          body.method === "notifications/initialized" &&
          body.id === undefined
        ) {
          res.writeHead(202);
          res.end();
          return;
        }
        if (
          body?.jsonrpc !== "2.0" ||
          !["string", "number"].includes(typeof body.id)
        )
          throw new ResearchError("INVALID_MCP_REQUEST");
        let result;
        if (body.method === "initialize")
          result = {
            protocolVersion: "2025-03-26",
            capabilities: { tools: {} },
            serverInfo: {
              name: "claimtrace-restricted-research",
              version: "0.1.0",
            },
          };
        else if (body.method === "tools/list") result = { tools: TOOLS };
        else if (body.method === "tools/call") {
          try {
            const args = body.params?.arguments;
            if (body.params?.name === "research_submit")
              result = {
                content: [
                  {
                    type: "text",
                    text: JSON.stringify(jobs.submit(scope, args)),
                  },
                ],
              };
            else if (body.params?.name === "research_get")
              result = {
                content: [
                  {
                    type: "text",
                    text: JSON.stringify(jobs.get(scope, args?.id)),
                  },
                ],
              };
            else
              return send(200, {
                jsonrpc: "2.0",
                id: body.id,
                error: { code: -32601, message: "Research tool not permitted" },
              });
          } catch (e) {
            result = {
              isError: true,
              content: [
                {
                  type: "text",
                  text:
                    e instanceof ResearchError
                      ? e.code
                      : "RESEARCH_UNAVAILABLE",
                },
              ],
            };
          }
        } else
          return send(200, {
            jsonrpc: "2.0",
            id: body.id,
            error: { code: -32601, message: "Method not supported" },
          });
        return send(200, { jsonrpc: "2.0", id: body.id, result });
      }
      send(404, { error: "NOT_FOUND" });
    } catch (e) {
      const code =
        e instanceof ResearchError ? e.code : "INVALID_OR_UNAVAILABLE_REQUEST";
      const status = /NOT_FOUND/.test(code)
        ? 404
        : /RATE_LIMIT|CAPACITY|QUEUE_FULL/.test(code)
          ? 429
          : /CONFLICT/.test(code)
            ? 409
            : 400;
      send(status, { error: code });
    } finally {
      active.set(scope, Math.max(0, (active.get(scope) || 1) - 1));
      if (active.get(scope) === 0) active.delete(scope);
    }
  });
}
