// Test-only helpers for the OSINT worker: a local HTTPS site with a fresh
// self-signed certificate (plus an unrelated second certificate, to prove
// that untrusted certificates are refused). Never used in production code.
import fs from "node:fs";
import path from "node:path";
import https from "node:https";
import { once } from "node:events";
import { execFileSync } from "node:child_process";

function selfSigned(dir: string, name: string, host = "127.0.0.1") {
  const san = /^[\d.]+$/.test(host) ? "IP:" + host : "DNS:" + host;
  const key = path.join(dir, name + ".key"),
    cert = path.join(dir, name + ".pem");
  execFileSync(
    "openssl",
    ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", cert, "-days", "1", "-subj", "/CN=" + host, "-addext", "subjectAltName=" + san],
    { stdio: "ignore" },
  );
  return { key, cert };
}

/** `host` must resolve to 127.0.0.1 for the client (default: the IP itself). */
export async function localHttpsSite(route: (url: string) => [number, string], host = "127.0.0.1") {
  fs.mkdirSync(".cache", { recursive: true });
  const dir = fs.mkdtempSync(path.resolve(".cache/osint-tls-"));
  const good = selfSigned(dir, "site", host),
    other = selfSigned(dir, "other", host);
  const server = https.createServer({ key: fs.readFileSync(good.key), cert: fs.readFileSync(good.cert) }, (req, res) => {
    const [status, body] = route(req.url || "/");
    res.writeHead(status, { "content-type": "text/html; charset=utf-8" }).end(body);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return {
    origin: `https://${host}:` + (server.address() as any).port,
    port: (server.address() as any).port as number,
    certFile: good.cert,
    otherCertFile: other.cert,
    close: async () => {
      server.closeAllConnections();
      server.close();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}
