// Secured REST for the OSINT worker. Bearer token + opaque per-workspace scope.
// No browser tools, arbitrary URLs, free-text queries or CORS.
import http from "node:http";
import { timingSafeEqual } from "node:crypto";
import { OsintError } from "./validate.mjs";

/**
 * @param {any} jobs
 * @param {string} token
 * @param {{ deploymentRef?: string | null, info?: Record<string, unknown> }} [options]
 */
export function osintServer(jobs, token, { deploymentRef = null, info = {} } = {}) {
  if (typeof token !== "string" || token.length < 32)
    throw Error("Strong service credential required");
  const expected = Buffer.from("Bearer " + token);
  let times = [];
  return http.createServer(async (req, res) => {
    res.setHeader("cache-control", "private, no-store");
    res.setHeader("x-content-type-options", "nosniff");
    res.setHeader("content-type", "application/json");
    const send = (status, value) => {
      res.writeHead(status);
      res.end(JSON.stringify(value));
    };
    const supplied = Buffer.from(String(req.headers.authorization || "")),
      scope = String(req.headers["x-osint-scope"] || "");
    if (
      req.headers.origin ||
      supplied.length !== expected.length ||
      !timingSafeEqual(supplied, expected) ||
      !/^[a-f0-9]{64}$/.test(scope)
    )
      return send(401, { error: "SERVICE_AUTH_REQUIRED" });
    times = times.filter((t) => Date.now() - t < 60000);
    if (times.length >= 120) return send(429, { error: "SERVICE_RATE_LIMIT" });
    times.push(Date.now());
    const url = new URL(req.url, "http://service.invalid");
    try {
      let body;
      if (req.method === "POST") {
        if (!String(req.headers["content-type"] || "").startsWith("application/json"))
          throw new OsintError("JSON_REQUIRED");
        const chunks = [];
        let size = 0;
        for await (const c of req) {
          size += c.length;
          if (size > 16 * 1024) throw new OsintError("REQUEST_TOO_LARGE");
          chunks.push(c);
        }
        body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      }
      if (req.method === "GET" && url.pathname === "/v1/health")
        return send(200, {
          service: "ClaimTrace OSINT worker",
          deployment_ref: deploymentRef,
          tools: Object.keys(jobs.tools),
          jobs_run_one_at_a_time: true,
          bot_protection_bypass: false,
          live_people_search_proven: false,
          ...info,
        });
      if (req.method === "POST" && url.pathname === "/v1/jobs")
        return send(202, jobs.submit(scope, body));
      const m = url.pathname.match(/^\/v1\/jobs\/([a-f0-9-]{36})(\/cancel)?$/);
      if (m && req.method === "GET" && !m[2]) return send(200, jobs.get(scope, m[1]));
      if (m && req.method === "POST" && m[2]) return send(200, jobs.cancel(scope, m[1]));
      if (m && req.method === "DELETE" && !m[2]) return send(200, jobs.purge(scope, m[1]));
      send(404, { error: "NOT_FOUND" });
    } catch (e) {
      const code = e instanceof OsintError ? e.code : "INVALID_OR_UNAVAILABLE_REQUEST";
      send(
        /NOT_FOUND/.test(code)
          ? 404
          : /RATE_LIMIT|QUEUE_FULL/.test(code)
            ? 429
            : /CONFLICT/.test(code)
              ? 409
              : 400,
        { error: code },
      );
    }
  });
}
