import https from "node:https";
import dns from "node:dns/promises";
import net from "node:net";
import robotsParser from "robots-parser";
import { approvedUrl, ResearchError } from "./sources.mjs";
export const AGENT = "ClaimTraceResearch";
export function publicIPv4(ip) {
  if (net.isIP(ip) !== 4) return false;
  const [a, b, c] = ip.split(".").map(Number);
  return !(
    a === 0 ||
    a === 10 ||
    a === 127 ||
    a >= 224 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 &&
      (b === 168 || b === 0 || b === 2 || (b === 88 && c === 99))) ||
    (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
    (a === 203 && b === 0 && c === 113) ||
    (a === 100 && b >= 64 && b <= 127)
  );
}
const BOT_CHECK_HEADER = /^(?:challenge|managed_challenge|block)/i;
// Anti-bot / CAPTCHA interstitial markers (Cloudflare, reCAPTCHA, hCaptcha,
// Turnstile, Imperva/Incapsula, DataDome, PerimeterX, DDoS-Guard, Sucuri).
const BOT_CHECK_BODY =
  /(?:captcha|g-recaptcha|h-captcha|cf-turnstile|cf-chl-|challenge-platform|<title>\s*just a moment|attention required!\s*\|\s*cloudflare|verify you are (?:a )?human|are you a robot|unusual traffic from your|_incapsula_resource|request unsuccessful\. incapsula|pardon our interruption|captcha-delivery\.com|datadome|px-captcha|perimeterx|ddos-guard|sucuri website firewall|please enable (?:javascript and )?cookies to continue)/i;
const LOGIN_WALL_BODY =
  /(?:sign in to continue|log in to continue|subscribe to continue|subscribers only|create a free account to continue)/i;
/**
 * Classifies an anti-bot check or login/paywall. The service NEVER tries to
 * solve, evade or retry around these: the job fails with a clear code that
 * ClaimTrace shows to the investigator.
 * @returns {"BOT_CHECK_DETECTED_NO_BYPASS" | "LOGIN_OR_PAYWALL_NO_BYPASS" | null}
 */
export function detectAccessBarrier(response) {
  const headers = response?.headers || {};
  if (BOT_CHECK_HEADER.test(String(headers["cf-mitigated"] || "")))
    return "BOT_CHECK_DETECTED_NO_BYPASS";
  if (String(headers["x-datadome"] || headers["x-amzn-waf-action"] || ""))
    return "BOT_CHECK_DETECTED_NO_BYPASS";
  const type = String(headers["content-type"] || "").toLowerCase();
  if (!type.includes("html") || !response.bytes) return null;
  const head = response.bytes.subarray(0, 256 * 1024).toString("utf8");
  if (BOT_CHECK_BODY.test(head)) return "BOT_CHECK_DETECTED_NO_BYPASS";
  if (LOGIN_WALL_BODY.test(head)) return "LOGIN_OR_PAYWALL_NO_BYPASS";
  return null;
}
/** DNS resolved once, every returned A address checked, socket pinned to that
 * address with TLS hostname verification. No ambient proxy/cookies/auth. */
/**
 * @param {URL} url
 * @param {{ signal?: AbortSignal, maxBytes?: number,
 *   lookup?: (host: string, options: { all: true, family: 4 }) =>
 *     Promise<Array<{ address: string, family: number }>> }} [options]
 */
export async function publicGet(
  url,
  {
    signal,
    maxBytes = 1024 * 1024,
    lookup = /** @type {any} */ (dns.lookup),
  } = {},
) {
  signal ??= AbortSignal.timeout(10000);
  if (url.protocol !== "https:") throw new ResearchError("HTTPS_REQUIRED");
  signal.throwIfAborted();
  let cancel;
  const aborted = new Promise((_, reject) => {
    cancel = () => reject(new ResearchError("SOURCE_TIMEOUT", true));
    signal?.addEventListener("abort", cancel, { once: true });
  });
  let addresses;
  // AbortSignal.timeout() does not keep Node running. Hold the process open while
  // the lookup is outstanding, so a resolver that never answers (one that holds no
  // handle of its own) still ends in SOURCE_TIMEOUT instead of a silent exit.
  const keepAlive = setInterval(() => {}, 60_000);
  try {
    addresses = await Promise.race([
      lookup(url.hostname, { all: true, family: 4 }),
      aborted,
    ]);
  } finally {
    clearInterval(keepAlive);
    signal?.removeEventListener("abort", cancel);
  }
  if (!addresses.length || addresses.some((a) => !publicIPv4(a.address)))
    throw new ResearchError("NONPUBLIC_DNS_DENIED");
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const req = https.get(
      url,
      {
        signal,
        family: 4,
        agent: new https.Agent({ keepAlive: false, proxyEnv: {} }),
        lookup: (_host, _options, done) => done(null, addresses[0].address, 4),
        headers: {
          "user-agent": AGENT + "/0.1 public evidence retrieval",
          accept: "text/html,application/pdf,text/plain",
          "accept-encoding": "identity",
        },
      },
      (response) => {
        const parts = [];
        let count = 0;
        response.on("data", (b) => {
          count += b.length;
          if (count > maxBytes)
            response.destroy(new ResearchError("DOCUMENT_TOO_LARGE"));
          else parts.push(b);
        });
        response.on("error", reject);
        response.on("end", () =>
          resolve({
            status: response.statusCode,
            headers: response.headers,
            bytes: Buffer.concat(parts),
          }),
        );
      },
    );
    req.setTimeout(10000, () =>
      req.destroy(new ResearchError("SOURCE_TIMEOUT", true)),
    );
    req.on("error", (e) =>
      reject(
        e instanceof ResearchError
          ? e
          : new ResearchError("SOURCE_NETWORK_OR_TLS_ERROR", true),
      ),
    );
  });
}
export class PublicRetriever {
  constructor(
    policies,
    transport = publicGet,
    sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  ) {
    this.policies = policies;
    this.transport = transport;
    this.sleep = sleep;
    this.last = new Map();
    this.delays = new Map();
  }
  policy(id) {
    const p = this.policies[id];
    if (
      !p ||
      typeof p.review_ref !== "string" ||
      p.review_ref.length < 6 ||
      !(Date.parse(p.expires_at) > Date.now()) ||
      p.public_access_authorised !== true
    )
      throw new ResearchError("SOURCE_OPERATOR_REVIEW_REQUIRED");
    return p;
  }
  async raw(url, signal, maxBytes) {
    for (let attempt = 0; attempt < 3; attempt++) {
      signal.throwIfAborted();
      let r;
      const wait =
        (this.delays.get(url.hostname) || 1000) -
        (Date.now() - (this.last.get(url.hostname) || 0));
      if (wait > 0) await this.sleep(wait);
      signal.throwIfAborted();
      this.last.set(url.hostname, Date.now());
      try {
        r = await this.transport(url, { signal, maxBytes });
      } catch (e) {
        if (!e.retryable || attempt === 2) throw e;
        await this.sleep(500 * 2 ** attempt);
        continue;
      }
      // A bot check is final: no retry loop that could look like evasion.
      if (detectAccessBarrier(r)) return r;
      if ((r.status === 429 || r.status >= 500) && attempt < 2) {
        const retry = Number(r.headers["retry-after"]);
        await this.sleep(
          Number.isFinite(retry) && retry > 0
            ? Math.min(retry, 5) * 1000
            : 500 * 2 ** attempt,
        );
        continue;
      }
      return r;
    }
  }
  async get(value, sourceId, signal) {
    const policy = this.policy(sourceId);
    let url = approvedUrl(value, sourceId);
    for (let hop = 0; hop < 4; hop++) {
      const robot = await this.raw(
        new URL("/robots.txt", url),
        signal,
        128 * 1024,
      );
      const robotBarrier = detectAccessBarrier(robot);
      if (robotBarrier) throw new ResearchError(robotBarrier);
      // Missing robots is explicit no-rules, other failures/redirects are held.
      if (![200, 404, 410].includes(robot.status))
        throw new ResearchError("ROBOTS_UNAVAILABLE_OR_RESTRICTED");
      const rules = robotsParser(
        new URL("/robots.txt", url).href,
        robot.status === 200 ? robot.bytes.toString("utf8") : "",
      );
      if (rules.isAllowed(url.href, AGENT) === false)
        throw new ResearchError("ROBOTS_DISALLOWED");
      const delay = Math.max(
        1000,
        Number(rules.getCrawlDelay(AGENT) || 0) * 1000,
      );
      if (delay > 30000)
        throw new ResearchError("SOURCE_CRAWL_DELAY_REQUIRES_SCHEDULING");
      this.delays.set(url.hostname, delay);
      const r = await this.raw(url, signal, 1024 * 1024);
      const barrier = detectAccessBarrier(r);
      if (barrier) throw new ResearchError(barrier);
      if ([301, 302, 303, 307, 308].includes(r.status)) {
        if (!r.headers.location) throw new ResearchError("INVALID_REDIRECT");
        url = approvedUrl(new URL(r.headers.location, url).href, sourceId);
        continue;
      }
      if (r.status !== 200)
        throw new ResearchError(
          r.status === 401 || r.status === 403
            ? "ACCESS_RESTRICTED_NO_BYPASS"
            : "SOURCE_HTTP_" + r.status,
          r.status === 429 || r.status >= 500,
        );
      if (
        r.headers["content-encoding"] &&
        r.headers["content-encoding"] !== "identity"
      )
        throw new ResearchError("ENCODED_RESPONSE_NOT_ACCEPTED");
      if (
        /noarchive|noindex|no-store|private/i.test(
          String(r.headers["x-robots-tag"] || "") +
            " " +
            String(r.headers["cache-control"] || ""),
        )
      )
        throw new ResearchError("SOURCE_RETENTION_RESTRICTED");
      const type = String(r.headers["content-type"] || "")
        .split(";")[0]
        .toLowerCase();
      if (
        ![
          "text/html",
          "application/pdf",
          "text/plain",
          "application/xhtml+xml",
        ].includes(type)
      )
        throw new ResearchError("DOCUMENT_TYPE_NOT_SUPPORTED");
      if (
        type.includes("html") &&
        /<meta\b[^>]*(?:name=["']?robots["']?)[^>]*content=["'][^"']*(?:noarchive|noindex)/i.test(
          r.bytes.toString("utf8"),
        )
      )
        throw new ResearchError("SOURCE_RETENTION_RESTRICTED");
      return {
        ...r,
        type,
        final_url: url.href,
        original_url: value,
        retain_original: policy.retain_original === true,
        review_ref: policy.review_ref,
      };
    }
    throw new ResearchError("REDIRECT_LIMIT");
  }
}
