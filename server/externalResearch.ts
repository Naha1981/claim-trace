import express from "express";
import fs from "node:fs";
import { createHmac } from "node:crypto";
import { lazyAdmZip } from './lazyModules';
import { SOURCES, TOPICS, approvedUrl } from "../external-research/sources.mjs";
import { authUserOf, authSecret, verifyToken } from "./auth";
import { enforceIdentitySession } from "./identity";
import { assertEvaluationRelease } from "./releasePolicy";
import {
  ForensicStore,
  forensicHash,
  deskEvent,
  DeskError,
  type DeskState,
} from "./forensicStore";
import type { NahaShieldStore } from "./store";
const roles = new Set([
  "investigator",
  "senior_investigator",
  "claims_manager",
  "legal",
  "compliance",
  "insurer_admin",
]);
export interface ResearchClient {
  call(
    path: string,
    method?: string,
    body?: unknown,
    scope?: string,
  ): Promise<any>;
}
export class ExternalResearchClient implements ResearchClient {
  constructor(
    private env: NodeJS.ProcessEnv = process.env,
    private fetcher: typeof fetch = fetch,
  ) {}
  async call(path: string, method = "GET", body?: unknown, scope?: string) {
    const base = this.env.CLAIMTRACE_RESEARCH_URL,
      tokenFile = this.env.CLAIMTRACE_RESEARCH_TOKEN_FILE;
    if (!base || !tokenFile)
      throw new DeskError(
        503,
        "External research is not connected. Deploy and verify the independent service first.",
      );
    const u = new URL(base);
    if (
      u.protocol !== "https:" ||
      u.username ||
      u.password ||
      u.search ||
      u.hash ||
      u.pathname !== "/" ||
      !/^\/v1\/(?:jobs(?:\/[a-f0-9-]{36}(?:\/cancel)?)?|monitors(?:\/[a-f0-9-]{36})?|sources|health)$/.test(
        path,
      )
    )
      throw new DeskError(
        503,
        "Invalid reviewed research endpoint. HTTPS and a fixed service origin are required.",
      );
    if (
      !fs.lstatSync(tokenFile).isFile() ||
      fs.statSync(tokenFile).mode & 0o077
    )
      throw new DeskError(
        503,
        "Research credential file is unavailable or not private.",
      );
    const token = fs.readFileSync(tokenFile, "utf8").trim();
    if (token.length < 32)
      throw new DeskError(503, "Research service credential is invalid.");
    const signal = AbortSignal.timeout(15000),
      response = await this.fetcher(new URL(path, u), {
        method,
        redirect: "error",
        cache: "no-store",
        credentials: "omit",
        signal,
        headers: {
          authorization: "Bearer " + token,
          "x-research-scope": scope!,
          "content-type": "application/json",
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
    if (!response.body)
      throw new DeskError(503, "Research service returned no response.");
    const reader = response.body.getReader(),
      parts: Uint8Array[] = [];
    let count = 0;
    const cancel = () => {
      void reader.cancel().catch(() => {});
    };
    signal.addEventListener("abort", cancel, { once: true });
    try {
      for (;;) {
        signal.throwIfAborted();
        const p = await reader.read();
        if (p.done) break;
        count += p.value.length;
        if (count > 3 * 1024 * 1024)
          throw new DeskError(503, "Research response exceeds limit.");
        parts.push(p.value);
      }
    } finally {
      signal.removeEventListener("abort", cancel);
      await reader.cancel().catch(() => {});
    }
    signal.throwIfAborted();
    const result = JSON.parse(Buffer.concat(parts).toString("utf8"));
    if (!response.ok)
      throw new DeskError(
        response.status === 404 ? 404 : 503,
        typeof result.error === "string" &&
        /^[A-Z0-9_]{1,100}$/.test(result.error)
          ? result.error
          : "External source/service unavailable. No evidence invented.",
      );
    return result;
  }
}
function recordChecked(record: any, sourceId: string) {
  const source = SOURCES.find((s) => s.id === sourceId);
  if (!record || !source)
    throw new DeskError(502, "Invalid research provenance.");
  try {
    approvedUrl(record.original_url, sourceId);
    approvedUrl(record.final_url, sourceId);
  } catch {
    throw new DeskError(
      502,
      "Research source URL differs from approved source.",
    );
  }
  if (
    !(
      record.title === null ||
      (typeof record.title === "string" && record.title.length <= 500)
    ) ||
    !(
      record.publication_date === null ||
      (typeof record.publication_date === "string" &&
        record.publication_date.length < 80)
    ) ||
    !/^[a-f0-9]{64}$/.test(record.sha256) ||
    typeof record.extracted_text !== "string" ||
    !record.extracted_text.trim() ||
    record.extracted_text.length > 100000 ||
    !["HTML", "PDF", "Text", "Search results"].includes(record.document_type) ||
    typeof record.retrieved_at !== "string" ||
    !Number.isFinite(Date.parse(record.retrieved_at)) ||
    !Array.isArray(record.relevant_passages) ||
    record.relevant_passages.length > 6 ||
    record.relevant_passages.some(
      (p: any) =>
        !Number.isInteger(p.start) ||
        !Number.isInteger(p.end) ||
        p.start < 0 ||
        p.end > record.extracted_text.length ||
        p.end <= p.start ||
        record.extracted_text.slice(p.start, p.end) !== p.text,
    )
  )
    throw new DeskError(
      502,
      "Research record failed content/provenance validation.",
    );
  let original: string | null = null;
  if (record.original_base64 !== null) {
    if (
      typeof record.original_base64 !== "string" ||
      record.original_base64.length > 1400000 ||
      !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(
        record.original_base64,
      )
    )
      throw new DeskError(502, "Invalid original encoding.");
    const bytes = Buffer.from(record.original_base64, "base64");
    if (
      !bytes.length ||
      bytes.length > 1024 * 1024 ||
      forensicHash(bytes) !== record.sha256
    )
      throw new DeskError(502, "External original hash mismatch.");
    original = record.original_base64;
  }
  const candidates = Array.isArray(record.candidates)
    ? record.candidates.slice(0, 20).flatMap((item: any) => {
        try {
          return [
            {
              url: approvedUrl(item.url, sourceId).href,
              title:
                typeof item.title === "string"
                  ? item.title.slice(0, 200)
                  : null,
              status: "UNVERIFIED_CANDIDATE",
            },
          ];
        } catch {
          return [];
        }
      })
    : [];
  return {
    ...record,
    candidates,
    source_id: source.id,
    source_organisation: source.organisation,
    source_classification: source.classification,
    verification_status: "UNVERIFIED",
    original_base64: original,
    integrity_status: original
      ? "ORIGINAL_HASH_CHECKED"
      : "REMOTE_HASH_ONLY_ORIGINAL_NOT_RETAINED",
    extracted_information: {
      ...record.extracted_information,
      status: "UNVERIFIED_RULE_EXTRACTION",
    },
  };
}
const publicRecord = (r: any) => {
  if (!r) return null;
  const { original_base64: _original, ...rest } = r;
  return rest;
};
export function externalResearchRoutes(deps: {
  db: ForensicStore;
  store: NahaShieldStore;
  workspace: () => string;
  client?: ResearchClient;
  env?: NodeJS.ProcessEnv;
}) {
  const r = express.Router(),
    env = deps.env ?? process.env,
    client = deps.client ?? new ExternalResearchClient(env);
  r.use(enforceIdentitySession(), (req, res, next) => {
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    const a = authUserOf(req);
    if (a?.via !== "token")
      return res.status(401).json({ error: "Named sign-in required." });
    if (!roles.has(a.user.role))
      return res.status(403).json({ error: "Investigation role required." });
    if (
      !["GET", "HEAD"].includes(req.method) &&
      req.headers.origin !== `${req.protocol}://${req.get("host")}`
    )
      return res.status(403).json({ error: "Same-origin request required." });
    try {
      assertEvaluationRelease(env);
      deps.store.assertAvailable();
      next();
    } catch {
      res
        .status(503)
        .json({ error: "Synthetic evaluation only; workspace unavailable." });
    }
  });
  const handle =
    (
      fn: (req: express.Request, res: express.Response, c: any) => unknown,
    ): express.RequestHandler =>
    async (req, res) => {
      const signed = authUserOf(req)!.user,
        scope = deps.workspace(),
        actor = signed.user_id;
      const check = () => {
        deps.store.assertAvailable();
        const current = verifyToken(
          String(req.headers.authorization).slice(7),
          authSecret(env),
        );
        if (
          !current ||
          current.user_id !== actor ||
          current.tenant_id !== signed.tenant_id ||
          current.role !== signed.role ||
          scope !== deps.workspace() ||
          (req.destroyed && !req.complete)
        )
          throw new DeskError(401, "Scope/session changed.");
        let ok = false;
        enforceIdentitySession()(
          req,
          { status: () => ({ json() {} }) } as any,
          () => {
            ok = true;
          },
        );
        if (!ok) throw new DeskError(401, "Session revoked.");
      };
      const tx = (action: string, fn: (state: any, s: DeskState) => any) => {
        check();
        return deps.db.transaction(scope, (s) => {
          s.investigations.research ??= { jobs: {}, records: {}, links: {} };
          const out = fn(s.investigations.research, s);
          deskEvent(
            s,
            actor,
            action,
            typeof req.params.id === "string"
              ? req.params.id
              : typeof req.body?.request_id === "string"
                ? req.body.request_id
                : "external-research",
          );
          return out;
        });
      };
      const binding = createHmac("sha256", authSecret(env))
        .update("external-research:" + scope)
        .digest("hex");
      const get = (id: string, allowExpired = false) =>
        tx("research.read", (v: any) => {
          const j = Object.hasOwn(v.jobs, id) ? v.jobs[id] : undefined;
          if (!j)
            throw new DeskError(404, "Research job not found in workspace.");
          if (!allowExpired && j.retain_until <= Date.now())
            throw new DeskError(
              410,
              "Research retention expired; compliance purge required.",
            );
          return j;
        });
      try {
        await fn(req, res, {
          actor,
          scope,
          binding,
          role: signed.role,
          check,
          tx,
          get,
          remote: async (path: string, method = "GET", body?: unknown) => {
            check();
            const out = await client.call(path, method, body, binding);
            check();
            return out;
          },
        });
      } catch (e) {
        if (!res.headersSent)
          res
            .status(e instanceof DeskError ? e.status : 503)
            .json({
              error:
                e instanceof DeskError
                  ? e.message
                  : "Research unavailable or outcome uncertain. Refresh history before retrying; no result invented.",
            });
      }
    };
  r.get(
    "/context",
    handle((_req, res, c) =>
      res.json(
        c.tx("research.context", (v: any) => ({
          sources: SOURCES,
          topics: TOPICS,
          connected:
            !!deps.client ||
            !!(
              env.CLAIMTRACE_RESEARCH_URL && env.CLAIMTRACE_RESEARCH_TOKEN_FILE
            ),
          independent_retrieval_proven: false,
          claims: deps.store
            .getSnapshot()
            .claims_preview.map((x) => ({ claim_id: x.claim_id })),
          jobs: Object.values(v.jobs),
          library: Object.values(v.records).map(publicRecord),
          links: v.links,
          limits:
            "Synthetic evaluation; public nonpersonal topics; source/operator approval required. No automatic identity/adverse/financial actions.",
        })),
      ),
    ),
  );
  r.post(
    "/jobs",
    handle(async (req, res, c) => {
      const b = req.body;
      if (
        !b ||
        Object.keys(b).sort().join(",") !==
          "authorised,mode,purpose,request_id,source_id,topic,url" ||
        b.authorised !== true ||
        typeof b.purpose !== "string" ||
        b.purpose.trim().length < 12 ||
        b.purpose.length > 500 ||
        !/^[a-f0-9-]{36}$/.test(b.request_id) ||
        !Object.hasOwn(TOPICS, b.topic) ||
        !SOURCES.some((s) => s.id === b.source_id) ||
        !["search", "retrieve"].includes(b.mode)
      )
        throw new DeskError(
          400,
          "Explicit lawful purpose, public-source authorisation and valid request required.",
        );
      if (b.mode === "retrieve") {
        try {
          if (approvedUrl(b.url, b.source_id).search)
            throw Error("URL query not reviewed");
        } catch {
          throw new DeskError(
            400,
            "Choose a public URL on the selected approved source.",
          );
        }
      } else if (b.source_id !== "saflii" || b.url !== null)
        throw new DeskError(
          400,
          "Search is initially configured for SAFLII only; other sources use approved public URLs.",
        );
      const digest = forensicHash(JSON.stringify(b));
      c.tx("research.submission.intent", (v: any) => {
        const old = v.jobs[b.request_id];
        if (old && old.digest !== digest)
          throw new DeskError(
            409,
            "Request id already bound to different inputs.",
          );
        if (!old && Object.keys(v.jobs).length >= 50)
          throw new DeskError(413, "Research history capacity reached.");
        v.jobs[b.request_id] ??= {
          id: b.request_id,
          digest,
          source_id: b.source_id,
          topic: b.topic,
          purpose: b.purpose,
          status: "SUBMISSION_UNCERTAIN",
          actor: c.actor,
          created_at: new Date().toISOString(),
          retain_until: Date.now() + 7 * 86400000,
        };
        return null;
      });
      const out = await c.remote("/v1/jobs", "POST", {
        request_id: b.request_id,
        mode: b.mode,
        source_id: b.source_id,
        topic: b.topic,
        url: b.url,
        purpose:
          "Authorised public-interest technical research; claimant details remain in ClaimTrace.",
      });
      if (
        out.id !== b.request_id ||
        !["QUEUED", "RUNNING", "SUCCEEDED", "FAILED", "CANCELLED"].includes(
          out.status,
        )
      )
        throw new DeskError(502, "Unexpected external job receipt.");
      res.status(202).json(
        c.tx("research.submission.acknowledged", (v: any) => {
          v.jobs[b.request_id].status = out.status;
          return v.jobs[b.request_id];
        }),
      );
    }),
  );
  r.get(
    "/jobs/:id",
    handle(async (req, res, c) => {
      const j = c.get(req.params.id);
      if (
        req.query.refresh !== "1" &&
        (["FAILED", "CANCELLED"].includes(j.status) ||
          (j.status === "SUCCEEDED" && j.sha256))
      )
        return res.json(
          c.tx("research.cached.read", (v: any) => ({
            ...j,
            record: publicRecord(v.records[j.id]),
          })),
        );
      const out = await c.remote("/v1/jobs/" + j.id);
      if (
        out.id !== j.id ||
        !["QUEUED", "RUNNING", "SUCCEEDED", "FAILED", "CANCELLED"].includes(
          out.status,
        )
      )
        throw new DeskError(502, "Invalid scoped research result.");
      const record =
        out.status === "SUCCEEDED"
          ? recordChecked(out.record, j.source_id)
          : null;
      res.json(
        c.tx("research.result.received", (v: any) => {
          const local = v.jobs[j.id];
          local.status = out.status;
          local.error =
            out.error && typeof out.error.code === "string"
              ? { code: out.error.code.slice(0, 100) }
              : null;
          if (record) {
            const existing = v.records[j.id],
              old = Object.values(v.records).find(
                (x: any) => x.sha256 === record.sha256 && x.job_id !== j.id,
              ) as any;
            if (!existing && Object.keys(v.records).length >= 8)
              throw new DeskError(
                413,
                "Encrypted research library capacity reached; reviewed archival required.",
              );
            local.duplicate_of = old?.job_id ?? out.duplicate_of ?? null;
            local.sha256 = record.sha256;
            v.records[j.id] ??= { ...record, job_id: j.id };
          }
          return {
            ...local,
            record: record ? publicRecord(v.records[j.id]) : null,
          };
        }),
      );
    }),
  );
  r.post(
    "/jobs/:id/cancel",
    handle(async (req, res, c) => {
      const j = c.get(req.params.id);
      const outcome = await c.remote(
        "/v1/jobs/" + j.id + "/cancel",
        "POST",
        {},
      );
      if (!["CANCELLED", "SUCCEEDED", "FAILED"].includes(outcome.status))
        throw new DeskError(502, "Invalid cancellation receipt.");
      res.json(
        c.tx("research.cancelled", (v: any) => {
          v.jobs[j.id].status = outcome.status;
          return {
            status: outcome.status,
            cancelled: outcome.status === "CANCELLED",
          };
        }),
      );
    }),
  );
  r.get(
    "/jobs/:id/original",
    handle((req, res, c) => {
      const j = c.get(req.params.id),
        record = c.tx("research.original.read", (v: any) => v.records[j.id]);
      if (!record?.original_base64)
        throw new DeskError(404, "Original not retained or unavailable.");
      const bytes = Buffer.from(record.original_base64, "base64");
      if (forensicHash(bytes) !== j.sha256)
        throw new DeskError(409, "Original integrity failed.");
      res
        .type("application/octet-stream")
        .attachment(
          "research-" +
            j.sha256 +
            (record.document_type === "PDF" ? ".pdf" : ".bin"),
        )
        .send(bytes);
    }),
  );
  r.get(
    "/jobs/:id/pack",
    handle((req, res, c) => {
      const j = c.get(req.params.id),
        record = c.tx("research.pack.exported", (v: any) => v.records[j.id]);
      if (!record) throw new DeskError(404, "No retrieved document available.");
      const zip = new (lazyAdmZip())();
      zip.addFile(
        "manifest.json",
        Buffer.from(
          JSON.stringify(
            {
              job: j,
              record: publicRecord(record),
              limitations: [
                "UNVERIFIED public source; publisher classification is not truth verification.",
                "Hash is integrity only. News allegations are not court findings.",
                "Claim links are investigator associations, not identity matches or adverse decisions.",
              ],
            },
            null,
            2,
          ),
        ),
      );
      zip.addFile("extracted-text.txt", Buffer.from(record.extracted_text));
      if (record.original_base64) {
        const bytes = Buffer.from(record.original_base64, "base64");
        if (forensicHash(bytes) !== record.sha256)
          throw new DeskError(409, "Original integrity failed.");
        zip.addFile(
          "original-" +
            record.sha256 +
            (record.document_type === "PDF" ? ".pdf" : ".bin"),
          bytes,
        );
      }
      res
        .type("application/zip")
        .attachment("claimtrace-research-" + j.id + ".zip")
        .send(zip.toBuffer());
    }),
  );
  r.post(
    "/jobs/:id/associate",
    handle(async (req, res, c) => {
      const j = c.get(req.params.id);
      if (
        !req.body ||
        Object.keys(req.body).sort().join(",") !== "claim_id,reason" ||
        typeof req.body.reason !== "string" ||
        req.body.reason.trim().length < 12 ||
        req.body.reason.length > 1000
      )
        throw new DeskError(400, "Explicit association reason required.");
      const claim = deps.store
        .getSnapshot()
        .claims_preview.find((x) => x.claim_id === req.body.claim_id);
      if (!claim) throw new DeskError(404, "Claim not in workspace.");
      if (!j.sha256)
        throw new DeskError(409, "No retrieved evidence available.");
      const key = claim.claim_id + ":" + j.source_id + ":" + j.sha256,
        adapter = "external-research:" + j.source_id + ":" + j.sha256;
      c.tx("research.association.intent", (v: any) => {
        v.links[key] ??= {
          claim_id: claim.claim_id,
          source_id: j.source_id,
          job_id: j.id,
          sha256: j.sha256,
          reason: req.body.reason,
          actor: c.actor,
          status: "PENDING_HOST_AUDIT",
          adverse_authority: false,
        };
        return null;
      });
      let item = deps.store
        .getSnapshot()
        .evidence_items.find(
          (x) => x.case_ref === claim.claim_id && x.source_adapter === adapter,
        );
      if (!item)
        item = await deps.store.appendEvidence({
          case_ref: claim.claim_id,
          evidence_binding: { kind: 'claim' },
          title: "External public-source record — unverified",
          content_summary:
            "Investigator-associated public document. SHA-256 " +
            j.sha256 +
            ". Encrypted original/extraction held in External Intelligence & Evidence Research. Association is not identity verification, established fraud, adverse-action approval or financial recognition.",
          evidence_tag: "Unknown",
          source_adapter: adapter,
          uploader_id: c.actor,
          actor_role: "head_of_forensics",
          access_authority:
            "Named investigator public-source association; separate independent adverse-action review required.",
        });
      c.check();
      res.json(
        c.tx("research.association.recorded", (v: any) => {
          v.links[key].status = "ASSOCIATED_UNVERIFIED";
          v.links[key].evidence_id = item!.evidence_id;
          return v.links[key];
        }),
      );
    }),
  );
  r.get(
    "/monitors",
    handle(async (_req, res, c) => res.json(await c.remote("/v1/monitors"))),
  );
  r.post(
    "/monitors",
    handle(async (req, res, c) => {
      const j = c.get(req.body?.job_id);
      if (req.body?.authorised !== true)
        throw new DeskError(400, "Monitoring authorisation required.");
      const out = await c.remote("/v1/jobs/" + j.id);
      res
        .status(201)
        .json(
          await c.remote("/v1/monitors", "POST", {
            source_id: j.source_id,
            topic: j.topic,
            url: out.input.url,
            purpose:
              "Approved daily public document monitoring, expires after seven days.",
          }),
        );
    }),
  );
  r.delete(
    "/monitors/:id",
    handle(async (req, res, c) => {
      if (!/^[a-f0-9-]{36}$/.test(req.params.id))
        throw new DeskError(400, "Invalid monitor.");
      res.json(await c.remote("/v1/monitors/" + req.params.id, "DELETE"));
    }),
  );
  r.delete(
    "/jobs/:id",
    handle(async (req, res, c) => {
      if (!["compliance", "insurer_admin"].includes(c.role))
        throw new DeskError(403, "Compliance retention role required.");
      const j = c.get(req.params.id, true);
      await c.remote("/v1/jobs/" + j.id, "DELETE");
      res.json(
        c.tx("research.purged", (v: any) => {
          delete v.jobs[j.id];
          delete v.records[j.id];
          for (const key of Object.keys(v.links))
            if (v.links[key].job_id === j.id) delete v.links[key];
          return {
            purged: true,
            limitation:
              "Host evidence-chain metadata and minimal audit remain; backups require separate retention handling.",
          };
        }),
      );
    }),
  );
  return r;
}
