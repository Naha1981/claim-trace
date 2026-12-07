// Encrypted, scoped, one-at-a-time OSINT jobs. Stores only the approved
// identifier, minimal lead records and audit events; purged after 7 days.
import { createHash } from "node:crypto";
import { deskEvent } from "../server/forensicStore.ts";
import { validateJob, OsintError } from "./validate.mjs";

const sha256 = (v) => createHash("sha256").update(v).digest("hex");
const RETAIN_MS = 7 * 86400000;

export class OsintJobs {
  constructor(
    db,
    tools,
    { clock = Date.now, maxQueuedJobs = 20, jobTimeoutMs = 300000, perScopeHourly = 20 } = {},
  ) {
    Object.assign(this, { db, tools, clock, maxQueuedJobs, jobTimeoutMs, perScopeHourly });
    this.running = false;
    this.stopped = false;
    this.aborters = new Map();
  }
  index(fn) {
    return this.db.transaction("osint-index", (s) => {
      s.investigations.jobs ??= {};
      return fn(s.investigations.jobs);
    });
  }
  tx(scope, id, fn) {
    return this.db.transaction("osint:" + scope + ":" + id, (s) => fn(s));
  }
  read(scope, id) {
    if (!/^[a-f0-9-]{36}$/.test(id)) throw new OsintError("JOB_NOT_FOUND");
    const j = this.tx(scope, id, (s) => s.investigations.job || null);
    if (!j || j.scope !== scope) throw new OsintError("JOB_NOT_FOUND");
    return j;
  }
  /** Public view: never echoes the searched identifier back. */
  view(j) {
    const { input, ...rest } = j;
    return {
      ...rest,
      tool: input.tool,
      identifier_type: input.identifier_type,
      subject_role: input.subject_role,
      identifier_sha256: sha256(input.identifier_type + ":" + input.value),
    };
  }
  submit(scope, body) {
    const input = validateJob(body),
      id = input.request_id,
      digest = sha256(JSON.stringify(input));
    if (!this.tools[input.tool]) throw new OsintError("TOOL_NOT_INSTALLED_ON_WORKER");
    const old = this.tx(scope, id, (s) => s.investigations.job || null);
    if (old) {
      if (old.request_digest !== digest) throw new OsintError("IDEMPOTENCY_CONFLICT");
      return this.view(old);
    }
    const refs = this.index((jobs) => Object.values(jobs));
    const recent = refs.filter(
      (r) => r.scope === scope && this.clock() - r.created_at < 3600000,
    ).length;
    if (recent >= this.perScopeHourly) throw new OsintError("OSINT_RATE_LIMIT");
    const waiting = refs.filter((r) => ["QUEUED", "RUNNING"].includes(r.status)).length;
    if (waiting >= this.maxQueuedJobs)
      throw new OsintError("SERVICE_QUEUE_FULL_RETRY_LATER", true);
    const job = {
      id,
      scope,
      input,
      request_digest: digest,
      status: "QUEUED",
      created_at: this.clock(),
      retain_until: this.clock() + RETAIN_MS,
      result: null,
      error: null,
    };
    this.tx(scope, id, (s) => {
      s.investigations.job = job;
      deskEvent(s, scope, "osint.queued", id);
      return null;
    });
    this.index((jobs) => {
      jobs[scope + ":" + id] = { scope, id, status: "QUEUED", created_at: job.created_at };
      return null;
    });
    return this.view(job);
  }
  get(scope, id) {
    return this.view(this.read(scope, id));
  }
  setIndex(scope, id, status) {
    this.index((jobs) => {
      if (jobs[scope + ":" + id]) jobs[scope + ":" + id].status = status;
      return null;
    });
  }
  cancel(scope, id) {
    const j = this.read(scope, id);
    if (["QUEUED", "RUNNING"].includes(j.status)) {
      this.aborters.get(scope + id)?.abort();
      this.tx(scope, id, (s) => {
        s.investigations.job.status = "CANCELLED";
        deskEvent(s, scope, "osint.cancelled", id);
        return null;
      });
      this.setIndex(scope, id, "CANCELLED");
    }
    return this.get(scope, id);
  }
  purge(scope, id) {
    this.read(scope, id);
    this.aborters.get(scope + id)?.abort();
    this.tx(scope, id, (s) => {
      delete s.investigations.job;
      deskEvent(s, scope, "osint.purged", id);
      return null;
    });
    this.index((jobs) => {
      delete jobs[scope + ":" + id];
      return null;
    });
    return { purged: true };
  }
  /** Runs at most ONE job; concurrent calls return immediately. */
  async tick() {
    if (this.running || this.stopped) return;
    this.running = true;
    try {
      const now = this.clock();
      for (const ref of this.index((jobs) => Object.values(jobs)))
        if (ref.created_at + RETAIN_MS <= now) this.purge(ref.scope, ref.id);
      const ref = this.index((jobs) =>
        Object.values(jobs)
          .filter((r) => r.status === "QUEUED")
          .sort((a, b) => a.created_at - b.created_at)[0],
      );
      if (!ref) return;
      const job = this.read(ref.scope, ref.id);
      const controller = new AbortController(),
        timer = setTimeout(() => controller.abort(), this.jobTimeoutMs);
      this.aborters.set(ref.scope + ref.id, controller);
      this.tx(ref.scope, ref.id, (s) => {
        s.investigations.job.status = "RUNNING";
        s.investigations.job.started_at = this.clock();
        deskEvent(s, ref.scope, "osint.started", ref.id);
        return null;
      });
      this.setIndex(ref.scope, ref.id, "RUNNING");
      let status = "FAILED";
      try {
        const out = await this.tools[job.input.tool](job.input, controller.signal);
        controller.signal.throwIfAborted();
        status = "SUCCEEDED";
        this.tx(ref.scope, ref.id, (s) => {
          const j = s.investigations.job;
          if (!j || j.status !== "RUNNING") throw new OsintError("JOB_CANCELLED");
          j.status = "SUCCEEDED";
          j.completed_at = this.clock();
          j.result = {
            ...out,
            meaning:
              "Possible public profiles whose URL matched the username. NOT identity verification, NOT evidence of fraud.",
          };
          deskEvent(s, ref.scope, "osint.completed", ref.id);
          return null;
        });
      } catch (e) {
        status = "FAILED";
        this.tx(ref.scope, ref.id, (s) => {
          const j = s.investigations.job;
          if (j && j.status === "RUNNING") {
            j.status = "FAILED";
            j.completed_at = this.clock();
            j.error = {
              code: controller.signal.aborted
                ? "JOB_TIMEOUT_OR_CANCELLED"
                : e instanceof OsintError
                  ? e.code
                  : "OSINT_TOOL_FAILED",
              retryable: e?.retryable === true,
            };
            deskEvent(s, ref.scope, "osint.failed", ref.id);
          } else if (j?.status === "CANCELLED") status = "CANCELLED";
          return null;
        });
      } finally {
        clearTimeout(timer);
        this.aborters.delete(ref.scope + ref.id);
        const final = this.tx(ref.scope, ref.id, (s) => s.investigations.job?.status);
        if (final) this.setIndex(ref.scope, ref.id, final || status);
      }
    } finally {
      this.running = false;
    }
  }
  /** After a restart a RUNNING job is failed honestly, never resumed silently. */
  recover() {
    for (const ref of this.index((jobs) => Object.values(jobs)))
      if (ref.status === "RUNNING") {
        this.tx(ref.scope, ref.id, (s) => {
          const j = s.investigations.job;
          if (j?.status === "RUNNING") {
            j.status = "FAILED";
            j.error = { code: "WORKER_RESTARTED_DURING_JOB", retryable: true };
            deskEvent(s, ref.scope, "osint.failed", ref.id);
          }
          return null;
        });
        this.setIndex(ref.scope, ref.id, "FAILED");
      }
  }
  close() {
    this.stopped = true;
    for (const c of this.aborters.values()) c.abort();
  }
}
