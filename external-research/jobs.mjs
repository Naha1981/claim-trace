import { randomUUID } from "node:crypto";
import { validateJob, ResearchError } from "./sources.mjs";
import { extractRecord, sha256 } from "./extract.mjs";
import { deskEvent } from "../server/forensicStore.ts";
export class ResearchJobs {
  constructor(
    db,
    retriever,
    inspect,
    {
      clock = Date.now,
      maxQueuedJobs = 200,
      jobTimeoutMs = 60000,
      pdfHeapMb = 384,
    } = {},
  ) {
    this.maxQueuedJobs = maxQueuedJobs;
    this.jobTimeoutMs = jobTimeoutMs;
    this.pdfHeapMb = pdfHeapMb;
    this.db = db;
    this.retriever = retriever;
    this.inspect = inspect;
    this.clock = clock;
    this.running = false;
    this.aborters = new Map();
    this.stopped = false;
  }
  index(fn) {
    return this.db.transaction("external-research-index", (s) => {
      s.investigations.jobs ??= {};
      s.investigations.monitors ??= {};
      s.investigations.hashes ??= {};
      return fn(s.investigations);
    });
  }
  tx(scope, id, fn) {
    return this.db.transaction("research:" + scope + ":" + id, (s) => fn(s));
  }
  audit(s, actor, action, id) {
    deskEvent(s, actor, action, id);
  }
  get(scope, id) {
    if (!/^[a-f0-9-]{36}$/.test(id)) throw new ResearchError("JOB_NOT_FOUND");
    return this.tx(scope, id, (s) => {
      const j = s.investigations.job;
      if (!j) throw new ResearchError("JOB_NOT_FOUND");
      if (j.retain_until <= this.clock())
        throw new ResearchError("JOB_RETENTION_EXPIRED");
      return { ...j, audit: s.events };
    });
  }
  list(scope) {
    const refs = this.index((i) =>
      Object.values(i.jobs).filter((j) => j.scope === scope),
    );
    return refs.flatMap((r) => {
      try {
        const j = this.get(scope, r.id);
        return [
          {
            id: j.id,
            status: j.status,
            source_id: j.input.source_id,
            topic: j.input.topic,
            created_at: j.created_at,
            error: j.error,
            duplicate_of: j.duplicate_of || null,
          },
        ];
      } catch {
        return [];
      }
    });
  }
  submit(scope, body) {
    const input = validateJob(body),
      id = input.request_id,
      digest = sha256(JSON.stringify(input));
    this.retriever.policy(input.source_id);
    const old = this.tx(scope, id, (s) => s.investigations.job || null);
    if (old) {
      if (old.request_digest !== digest)
        throw new ResearchError("IDEMPOTENCY_CONFLICT");
      this.register(scope, id);
      return this.get(scope, id);
    }
    const count = this.index(
      (i) =>
        Object.values(i.jobs).filter(
          (j) => j.scope === scope && this.clock() - j.created_at < 3600000,
        ).length,
    );
    if (count >= 10) throw new ResearchError("RESEARCH_RATE_LIMIT");
    // Jobs always run one at a time; the waiting line is capped so a small
    // host cannot be overloaded. Callers get a clear retry-later error.
    const refs = this.index((i) => Object.values(i.jobs));
    let waiting = 0;
    for (const ref of refs) {
      try {
        const j = this.tx(ref.scope, ref.id, (s) => s.investigations.job);
        if (j && ["QUEUED", "RUNNING"].includes(j.status)) waiting++;
      } catch {
        // unreadable record: counted by recovery, not as free capacity
        waiting++;
      }
    }
    if (waiting >= this.maxQueuedJobs)
      throw new ResearchError("SERVICE_QUEUE_FULL_RETRY_LATER", true);
    if (this.index((i) => Object.keys(i.jobs).length) >= 200)
      throw new ResearchError("SERVICE_CAPACITY_REQUIRES_ARCHIVAL");
    this.tx(scope, id, (s) => {
      const j = {
        id,
        scope,
        input,
        request_digest: digest,
        status: "QUEUED",
        created_at: this.clock(),
        retain_until: this.clock() + 7 * 86400000,
        error: null,
        record: null,
      };
      s.investigations.job = j;
      this.audit(s, scope, "research.queued", id);
      return j;
    });
    this.register(scope, id);
    return this.get(scope, id);
  }
  register(scope, id) {
    this.index((i) => {
      const key = sha256(scope + ":" + id);
      i.jobs[key] ??= { scope, id, created_at: this.clock() };
      return null;
    });
  }
  cancel(scope, id) {
    this.get(scope, id);
    this.tx(scope, id, (s) => {
      const j = s.investigations.job;
      if (["QUEUED", "RUNNING"].includes(j.status)) {
        j.status = "CANCELLED";
        this.audit(s, scope, "research.cancelled", id);
      }
      return null;
    });
    this.aborters.get(scope + id)?.abort();
    return this.get(scope, id);
  }
  purge(scope, id) {
    this.aborters.get(scope + id)?.abort();
    this.tx(scope, id, (s) => {
      s.investigations = {
        job: {
          id,
          status: "PURGED",
          retain_until: this.clock() + 365 * 86400000,
        },
      };
      this.audit(s, scope, "research.purged", id);
      return null;
    });
    this.index((i) => {
      delete i.jobs[sha256(scope + ":" + id)];
      for (const key of Object.keys(i.hashes))
        if (i.hashes[key] === id) delete i.hashes[key];
      return null;
    });
  }
  async recover() {
    for (const r of this.index((i) => Object.values(i.jobs))) {
      try {
        const preserved = this.tx(r.scope, r.id, (s) => {
          const j = s.investigations.job;
          if (j?.status === "RUNNING") {
            j.status = "FAILED";
            j.error = { code: "WORKER_RESTART_INTERRUPTED", retryable: false };
            this.audit(s, r.scope, "research.interrupted", r.id);
          }
          return j?.status === "SUCCEEDED" ? j.record?.sha256 : null;
        });
        if (preserved)
          this.index((i) => {
            i.hashes[sha256(r.scope + ":" + preserved)] ??= r.id;
            return null;
          });
      } catch {
        /* capacity/corruption is not converted to successful research */
      }
    }
  }
  async tick() {
    if (this.running || this.stopped) return;
    this.running = true;
    try {
      for (const ref of this.index((i) => Object.values(i.jobs))) {
        let job;
        try {
          job = this.get(ref.scope, ref.id);
        } catch {
          continue;
        }
        if (job.status !== "QUEUED") continue;
        const controller = new AbortController(),
          timer = setTimeout(() => controller.abort(), this.jobTimeoutMs);
        this.aborters.set(ref.scope + ref.id, controller);
        this.tx(ref.scope, ref.id, (s) => {
          s.investigations.job.status = "RUNNING";
          this.audit(s, ref.scope, "research.started", ref.id);
          return null;
        });
        try {
          const document = await this.retriever.get(
            job.input.url,
            job.input.source_id,
            controller.signal,
          );
          const record = await extractRecord(
            document,
            job.input,
            this.inspect,
            controller.signal,
            { pdfHeapMb: this.pdfHeapMb },
          );
          controller.signal.throwIfAborted();
          const key = sha256(ref.scope + ":" + record.sha256),
            duplicate = this.index((i) => {
              return i.hashes[key] || null;
            });
          this.tx(ref.scope, ref.id, (s) => {
            const j = s.investigations.job;
            if (j.status !== "RUNNING")
              throw new ResearchError("JOB_CANCELLED");
            j.record = record;
            j.duplicate_of = duplicate;
            j.status = "SUCCEEDED";
            j.completed_at = this.clock();
            this.audit(s, ref.scope, "research.completed", ref.id);
            return null;
          });
          this.index((i) => {
            i.hashes[key] ??= ref.id;
            return null;
          });
        } catch (e) {
          this.tx(ref.scope, ref.id, (s) => {
            const j = s.investigations.job;
            if (j.status === "RUNNING") {
              j.status = "FAILED";
              j.error = {
                code: controller.signal.aborted
                  ? "JOB_TIMEOUT_OR_CANCELLED"
                  : e instanceof ResearchError
                    ? e.code
                    : "RETRIEVAL_OR_EXTRACTION_FAILED",
                retryable: e.retryable === true,
              };
              this.audit(s, ref.scope, "research.failed", ref.id);
            }
            return null;
          });
        } finally {
          clearTimeout(timer);
          this.aborters.delete(ref.scope + ref.id);
        }
        break;
      }
    } finally {
      this.running = false;
    }
  }
  monitor(scope, body) {
    if (
      !body ||
      Object.keys(body).sort().join(",") !== "purpose,source_id,topic,url"
    )
      throw new ResearchError("INVALID_MONITOR");
    const { source_id, topic, url, purpose } = body;
    validateJob({
      source_id,
      topic,
      url,
      purpose,
      mode: "retrieve",
      request_id: randomUUID(),
    });
    this.retriever.policy(source_id);
    return this.index((i) => {
      if (
        Object.values(i.monitors).filter((m) => m.scope === scope).length >= 5
      )
        throw new ResearchError("MONITOR_CAPACITY");
      const id = randomUUID();
      i.monitors[id] = {
        id,
        scope,
        source_id,
        topic,
        url,
        purpose,
        next_at: this.clock(),
        expires_at: this.clock() + 7 * 86400000,
      };
      return i.monitors[id];
    });
  }
  monitors(scope) {
    return this.index((i) =>
      Object.values(i.monitors).filter((m) => m.scope === scope),
    );
  }
  stopMonitor(scope, id) {
    return this.index((i) => {
      if (i.monitors[id]?.scope !== scope)
        throw new ResearchError("MONITOR_NOT_FOUND");
      delete i.monitors[id];
      return { stopped: true };
    });
  }
  async monitorTick() {
    for (const m of this.index((i) => Object.values(i.monitors))) {
      if (m.expires_at <= this.clock()) {
        this.stopMonitor(m.scope, m.id);
        continue;
      }
      if (m.next_at > this.clock()) continue;
      try {
        const submitted = this.submit(m.scope, {
          mode: "retrieve",
          source_id: m.source_id,
          topic: m.topic,
          url: m.url,
          purpose: m.purpose,
          request_id: randomUUID(),
        });
        this.index((i) => {
          if (i.monitors[m.id]) {
            i.monitors[m.id].last_job_id = submitted.id;
            i.monitors[m.id].last_error = null;
          }
          return null;
        });
      } catch (e) {
        this.index((i) => {
          if (i.monitors[m.id])
            i.monitors[m.id].last_error =
              e instanceof ResearchError ? e.code : "MONITOR_UNAVAILABLE";
          return null;
        });
      }
      this.index((i) => {
        if (i.monitors[m.id])
          i.monitors[m.id].next_at = this.clock() + 86400000;
        return null;
      });
    }
  }
  close() {
    this.stopped = true;
    for (const a of this.aborters.values()) a.abort();
  }
}
