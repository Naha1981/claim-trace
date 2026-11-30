import express from "express";
import { DatabaseSync } from "node:sqlite";
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { authUserOf } from "./auth";
import { sampleTenant } from "./apiSafety";
import {
  analyseRetrospective,
  validIsoDate,
  validateAuditPayment,
  type AuditPayment,
} from "../src/lib/engine/retrospectiveAudit";

const hash = (value: string) =>
  createHash("sha256").update(value).digest("hex");
type Job = {
  id: string;
  tenant: string;
  start: string;
  end: string;
  status: string;
  rows: number;
  chunks: number;
  result: string | null;
};
/** Isolated synthetic audit jobs. No claim, payment, recovery or savings writes. */
export function lawrenceAuditRoutes(filename: string) {
  fs.mkdirSync(path.dirname(filename), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(filename);
  fs.chmodSync(filename, 0o600);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY,tenant TEXT NOT NULL,start TEXT NOT NULL,end TEXT NOT NULL,status TEXT NOT NULL,rows INTEGER NOT NULL,chunks INTEGER NOT NULL,result TEXT);
    CREATE TABLE IF NOT EXISTS chunks(job TEXT NOT NULL,idx INTEGER NOT NULL,sha256 TEXT NOT NULL,rows INTEGER NOT NULL,PRIMARY KEY(job,idx));
    CREATE TABLE IF NOT EXISTS payments(job TEXT NOT NULL,payment_id TEXT NOT NULL,payload TEXT NOT NULL,PRIMARY KEY(job,payment_id));
    CREATE TABLE IF NOT EXISTS findings(job TEXT NOT NULL,idx INTEGER NOT NULL,payload TEXT NOT NULL,PRIMARY KEY(job,idx));
    CREATE TABLE IF NOT EXISTS audit(seq INTEGER PRIMARY KEY AUTOINCREMENT,id TEXT UNIQUE NOT NULL,tenant TEXT NOT NULL,job TEXT NOT NULL,actor TEXT NOT NULL,action TEXT NOT NULL,at TEXT NOT NULL,detail TEXT NOT NULL,prev_hash TEXT NOT NULL,hash TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS jobs_tenant ON jobs(tenant); CREATE INDEX IF NOT EXISTS audit_tenant ON audit(tenant,seq);`);
  const r = express.Router() as express.Router & { closeStore(): void };
  r.closeStore = () => db.close();
  const identity = (req: express.Request) => {
    const user = authUserOf(req)?.user;
    return user
      ? {
          tenant: `account:${user.tenant_id}`,
          actor: user.user_id,
          allowed: [
            "insurer_admin",
            "investigator",
            "senior_investigator",
            "claims_manager",
            "finance",
            "compliance",
            "head_of_recoveries",
          ].includes(user.role),
        }
      : {
          tenant: `sample:${sampleTenant(req) || ""}`,
          actor: "synthetic-visitor",
          allowed: Boolean(
            sampleTenant(req) && sampleTenant(req) !== "original",
          ),
        };
  };
  function audit(
    req: express.Request,
    job: string,
    action: string,
    detail: object = {},
  ) {
    const who = identity(req);
    const previous = db
      .prepare(
        "SELECT hash FROM audit WHERE tenant=? ORDER BY seq DESC LIMIT 1",
      )
      .get(who.tenant) as { hash: string } | undefined;
    const event = {
      id: randomUUID(),
      tenant: who.tenant,
      job,
      actor: who.actor,
      action,
      at: new Date().toISOString(),
      detail: JSON.stringify(detail),
      prev_hash: previous?.hash || "",
    };
    const digest = hash(JSON.stringify(event));
    db.prepare(
      "INSERT INTO audit(id,tenant,job,actor,action,at,detail,prev_hash,hash) VALUES(?,?,?,?,?,?,?,?,?)",
    ).run(...Object.values(event), digest);
    return { ...event, hash: digest };
  }
  r.use((req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    if (!identity(req).allowed)
      return res
        .status(403)
        .json({
          error: "Authorised role or isolated synthetic workspace required.",
        });
    // Headerless requests are allowed for non-browser API clients. Browsers with
    // a supplied Origin must match; same-site cookies add another isolation layer.
    if (
      req.method !== "GET" &&
      req.headers.origin &&
      req.headers.origin !== `${req.protocol}://${req.get("host")}`
    )
      return res.status(403).json({ error: "Same-origin required." });
    try {
      db.exec("BEGIN IMMEDIATE");
      const json = res.json.bind(res);
      res.json = ((body: unknown) => {
        db.exec(res.statusCode >= 400 ? "ROLLBACK" : "COMMIT");
        return json(body);
      }) as typeof res.json;
      next();
      if (db.isTransaction) db.exec("ROLLBACK");
    } catch {
      if (db.isTransaction) db.exec("ROLLBACK");
      res
        .status(503)
        .send({
          error: "Audit storage unavailable. No successful write is claimed.",
        });
    }
  });
  const jobOf = (req: express.Request, res: express.Response): Job | null => {
    const row = db
      .prepare("SELECT * FROM jobs WHERE id=? AND tenant=?")
      .get(String(req.params.id), identity(req).tenant) as Job | undefined;
    if (!row) {
      res.status(404).json({ error: "Audit job not found." });
      return null;
    }
    return row;
  };
  r.post("/jobs", (req, res) => {
    const { period_start: start, period_end: end } = req.body || {};
    if (
      req.body?.synthetic_only !== true ||
      !validIsoDate(start) ||
      !validIsoDate(end) ||
      start > end ||
      start.slice(8) !== "01"
    )
      return res
        .status(400)
        .json({
          error:
            "Explicit synthetic-only acknowledgement and valid six-month period required.",
        });
    const boundary = new Date(start + "T00:00:00Z");
    boundary.setUTCMonth(boundary.getUTCMonth() + 6);
    boundary.setUTCDate(boundary.getUTCDate() - 1);
    if (boundary.toISOString().slice(0, 10) !== end)
      return res
        .status(400)
        .json({ error: "Choose exactly six whole calendar months." });
    const count = db
      .prepare("SELECT count(*) AS n FROM jobs WHERE tenant=?")
      .get(identity(req).tenant) as { n: number };
    if (count.n >= 25)
      return res
        .status(429)
        .json({
          error:
            "Synthetic evaluation quota: 25 jobs per workspace. Operator retention cleanup required.",
        });
    const id = randomUUID();
    db.prepare("INSERT INTO jobs VALUES(?,?,?,?,?,?,?,?)").run(
      id,
      identity(req).tenant,
      start,
      end,
      "collecting",
      0,
      0,
      null,
    );
    const event = audit(req, id, "RETROSPECTIVE_JOB_CREATED", {
      start,
      end,
      synthetic_only: true,
    });
    res
      .status(201)
      .json({
        id,
        status: "collecting",
        chunk_size: 5000,
        max_rows: 100000,
        audit_reference: event.id,
      });
  });
  r.post("/jobs/:id/chunks", (req, res) => {
    const job = jobOf(req, res);
    if (!job) return;
    const { chunk_index: index, rows } = req.body || {};
    if (
      !Number.isSafeInteger(index) ||
      index < 0 ||
      !Array.isArray(rows) ||
      rows.length < 1 ||
      rows.length > 5000
    )
      return res
        .status(400)
        .json({ error: "Sequential chunk index and 1–5000 rows required." });
    let canonical: AuditPayment[];
    try {
      canonical = rows.map((row) =>
        validateAuditPayment(row, job.start, job.end),
      );
    } catch (error) {
      return res.status(400).json({ error: (error as Error).message });
    }
    const sha = hash(JSON.stringify(canonical));
    const prior = db
      .prepare("SELECT * FROM chunks WHERE job=? AND idx=?")
      .get(job.id, index) as { sha256: string } | undefined;
    if (prior)
      return prior.sha256 === sha
        ? res.json({
            accepted: true,
            replayed: true,
            source_sha256: sha,
            rows: job.rows,
          })
        : res
            .status(409)
            .json({ error: "Chunk index already binds different content." });
    if (
      job.status !== "collecting" ||
      index !== job.chunks ||
      job.rows + canonical.length > 100000
    )
      return res
        .status(409)
        .json({
          error: "Job is sealed, chunk is out of order, or row limit exceeded.",
        });
    const ids = new Set<string>();
    for (const row of canonical) {
      if (
        ids.has(row.payment_id) ||
        db
          .prepare("SELECT 1 FROM payments WHERE job=? AND payment_id=?")
          .get(job.id, row.payment_id)
      )
        return res
          .status(409)
          .json({
            error:
              "Repeated payment ID: import duplication is not proof of another payment.",
          });
      ids.add(row.payment_id);
    }
    const insert = db.prepare("INSERT INTO payments VALUES(?,?,?)");
    for (const row of canonical)
      insert.run(job.id, row.payment_id, JSON.stringify(row));
    db.prepare("INSERT INTO chunks VALUES(?,?,?,?)").run(
      job.id,
      index,
      sha,
      canonical.length,
    );
    db.prepare("UPDATE jobs SET rows=rows+?,chunks=chunks+1 WHERE id=?").run(
      canonical.length,
      job.id,
    );
    const event = audit(req, job.id, "RETROSPECTIVE_CHUNK_ACCEPTED", {
      index,
      rows: canonical.length,
      source_sha256: sha,
    });
    res
      .status(201)
      .json({
        accepted: true,
        replayed: false,
        source_sha256: sha,
        rows: job.rows + canonical.length,
        audit_reference: event.id,
      });
  });
  r.post("/jobs/:id/run", (req, res) => {
    const job = jobOf(req, res);
    if (!job) return;
    if (!job.rows)
      return res
        .status(409)
        .json({ error: "Load payment rows before running." });
    if (job.result)
      return res.json({
        id: job.id,
        status: "completed",
        replayed: true,
        ...JSON.parse(job.result),
      });
    const rows = db
      .prepare("SELECT payload FROM payments WHERE job=? ORDER BY rowid")
      .all(job.id)
      .map((row) => JSON.parse(String(row.payload)) as AuditPayment);
    // Verify stored rows against the accepted per-chunk seals before using them.
    // A local checksum is tamper evidence, not WORM or a trusted issuer signature.
    const chunks = db
      .prepare("SELECT rows,sha256 FROM chunks WHERE job=? ORDER BY idx")
      .all(job.id);
    let offset = 0;
    for (const chunk of chunks) {
      const count = Number(chunk.rows);
      if (
        hash(JSON.stringify(rows.slice(offset, offset + count))) !==
        chunk.sha256
      )
        return res
          .status(503)
          .json({
            error:
              "Stored source integrity check failed. No candidates or money are booked.",
          });
      offset += count;
    }
    if (offset !== rows.length || offset !== job.rows)
      return res
        .status(503)
        .json({ error: "Stored row count mismatch. No result claimed." });
    const start = performance.now();
    const output = analyseRetrospective(rows);
    const elapsed = performance.now() - start;
    const insert = db.prepare("INSERT INTO findings VALUES(?,?,?)");
    output.findings.forEach((finding, i) =>
      insert.run(job.id, i, JSON.stringify(finding)),
    );
    const event = audit(req, job.id, "RETROSPECTIVE_CANDIDATES_PREPARED", {
      rows: rows.length,
      findings: output.findings.length,
      scoring_ms: elapsed,
      money_booked_cents: 0,
      deterministic_not_ai: true,
    });
    const result = {
      summary: output.summary,
      limits: output.limits,
      findings_count: output.findings.length,
      scoring_ms: elapsed,
      audit_reference: event.id,
      agent_trace: {
        executor: "deterministic-record-comparison",
        tools: [
          "tenant-scoped SQLite payment read",
          "global claim/document/insured indexes",
        ],
        ai_model_called: false,
        decisions_made: false,
        external_messages_sent: false,
      },
    };
    db.prepare("UPDATE jobs SET status='completed',result=? WHERE id=?").run(
      JSON.stringify(result),
      job.id,
    );
    res.json({ id: job.id, status: "completed", ...result });
  });
  r.get("/jobs/:id", (req, res) => {
    const job = jobOf(req, res);
    if (!job) return;
    audit(req, job.id, "RETROSPECTIVE_JOB_VIEWED");
    const chunks = db
      .prepare("SELECT idx,sha256,rows FROM chunks WHERE job=? ORDER BY idx")
      .all(job.id);
    const events = db
      .prepare(
        "SELECT id,action,at,hash,prev_hash FROM audit WHERE tenant=? AND job=? ORDER BY seq",
      )
      .all(identity(req).tenant, job.id);
    res.json({
      id: job.id,
      status: job.status,
      period_start: job.start,
      period_end: job.end,
      rows: job.rows,
      chunks,
      ...(job.result ? JSON.parse(job.result) : {}),
      audit: events,
    });
  });
  r.get("/jobs/:id/findings", (req, res) => {
    const job = jobOf(req, res);
    if (!job) return;
    const limit = Number(req.query.limit || 50),
      offset = Number(req.query.offset || 0);
    if (
      !Number.isSafeInteger(limit) ||
      limit < 1 ||
      limit > 500 ||
      !Number.isSafeInteger(offset) ||
      offset < 0
    )
      return res
        .status(400)
        .json({
          error: "limit 1–500 and non-negative integer offset required.",
        });
    audit(req, job.id, "RETROSPECTIVE_FINDINGS_VIEWED", { limit, offset });
    const items = db
      .prepare(
        "SELECT idx,payload FROM findings WHERE job=? ORDER BY idx LIMIT ? OFFSET ?",
      )
      .all(job.id, limit, offset)
      .map((row) => ({
        evidence_id: `${job.id}:${row.idx}`,
        ...JSON.parse(String(row.payload)),
      }));
    res.json({
      items,
      limit,
      offset,
      total: job.result ? JSON.parse(job.result).findings_count : 0,
    });
  });
  return r;
}
