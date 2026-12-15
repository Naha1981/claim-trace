// ClaimTrace Intelligence: automated claimant/deceased investigation records.
// Owner decisions (2026-11-29): hybrid trigger (deceased record for every
// claim; claimant footprint only after a recorded referral), approved names/
// usernames/emails/phones may leave ClaimTrace for searches, NEVER ID numbers,
// bank or medical data. Tools (owner decision 2026-12-07): Maigret, Social
// Analyzer (separate AGPL process) and SpiderFoot (reviewed modules only).
// Everything produced here is a LEAD for human review.
import express from "express";
import fs from "node:fs";
import { createHash, createHmac, randomUUID } from "node:crypto";
import { lazyAdmZip } from './lazyModules';
import { authUserOf, authSecret, verifyToken } from "./auth";
import { enforceIdentitySession } from "./identity";
import { assertEvaluationRelease } from "./releasePolicy";
import { ForensicStore, deskEvent, DeskError, type DeskState } from "./forensicStore";
import type { NahaShieldStore } from "./store";
import { normaliseIdentifier, OsintError, TOOLS } from "../osint-worker/validate.mjs";

export const TOOL_DESCRIPTIONS = Object.freeze({
  maigret: "Maigret 0.6.7: username → possible public profiles (reviewed sites only)",
  social_analyzer: "Social Analyzer 0.45 (AGPL-3.0, separate process): username → possible public profiles (reviewed sites only)",
  spiderfoot:
    "SpiderFoot 4.0 (pinned, reviewed modules only): e-mail → Gravatar-linked accounts and disposable-mail check; phone → carrier (offline); username → Keybase-linked accounts",
});

const roles = new Set([
  "investigator",
  "senior_investigator",
  "claims_manager",
  "legal",
  "compliance",
  "insurer_admin",
]);
export const LAWFUL_BASES = Object.freeze({
  claim_assessment: "Assessing a claim under the insurance contract (POPIA s11(1)(b))",
  fraud_prevention: "Insurer's legitimate interest in preventing and detecting fraud (POPIA s11(1)(f))",
  legal_claim: "Establishing or defending a legal claim (POPIA s11(1)(f), s27(1)(c) where relevant)",
});
const RETAIN_MS = 90 * 86400000;
const sha256 = (v: string | Buffer) => createHash("sha256").update(v).digest("hex");
const nowIso = () => new Date().toISOString();

export interface OsintClient {
  call(path: string, method?: string, body?: unknown, scope?: string): Promise<any>;
}
/** Turns one worker result into lead records. Each tool's output is
 * re-checked here; anything unexpected is dropped. Leads are never findings. */
export function normaliseToolResult(tool: string, result: any) {
  const leads: { site: string; url: string; tags: string[]; identity_match: string; method: string }[] = [];
  const signals: { signal: string; value: string; source: string }[] = [];
  const httpsUrl = (v: unknown) => {
    try {
      const u = new URL(String(v));
      return u.protocol === "https:" && !u.username && !u.password ? u : null;
    } catch {
      return null;
    }
  };
  const count = (v: unknown) => (Number.isInteger(v) && (v as number) >= 0 ? (v as number) : null);
  if (tool === "maigret") {
    for (const l of (Array.isArray(result?.leads) ? result.leads : []).slice(0, 500)) {
      const u = httpsUrl(l?.url);
      if (u)
        leads.push({
          site: String(l.site).slice(0, 120),
          url: u.href,
          tags: Array.isArray(l.tags) ? l.tags.slice(0, 8).map(String) : [],
          identity_match: "Username string matched a profile URL on this site. This does not show the account belongs to the person.",
          method: "HTTP status check of the profile URL only (no page content kept)",
        });
    }
  } else if (tool === "social_analyzer") {
    for (const l of (Array.isArray(result?.leads) ? result.leads : []).slice(0, 500)) {
      const u = httpsUrl(l?.url);
      if (!u) continue;
      const rate = typeof l.detection_rate_percent === "number" ? Math.round(l.detection_rate_percent) : null;
      leads.push({
        site: u.hostname.slice(0, 120),
        url: u.href,
        tags: l.category ? [String(l.category).slice(0, 120)] : [],
        identity_match: `Social Analyzer found a page for this username${rate === null ? "" : ` (${rate}% of its page checks passed)`}. This does not show the account belongs to the person.`,
        method: "Page-pattern check of the profile URL only (no page text, screenshots or metadata kept)",
      });
    }
  } else if (tool === "spiderfoot") {
    for (const f of (Array.isArray(result?.findings) ? result.findings : []).slice(0, 200)) {
      const module = String(f?.module || "").slice(0, 40);
      if (f?.kind === "possible_account") {
        const u = httpsUrl(f.url);
        if (u)
          leads.push({
            site: (String(f.label || "").trim() || u.hostname).slice(0, 120),
            url: u.href,
            tags: [module],
            identity_match: `SpiderFoot (${module}) reported this account as publicly linked to the searched identifier by whoever controls that ${module === "sfp_gravatar" ? "Gravatar profile" : "Keybase account"}. Self-published links can be false; this does not show the account belongs to the person.`,
            method: `SpiderFoot ${module} lookup on the approved identifier only (no onward searches)`,
          });
      } else if (f?.kind === "phone_carrier") {
        signals.push({ signal: "phone_carrier", value: String(f.value || "").slice(0, 80), source: module });
      } else if (f?.kind === "disposable_email") {
        signals.push({ signal: "disposable_email", value: "Address uses a disposable/temporary e-mail provider", source: module });
      }
    }
  }
  return {
    leads,
    signals,
    stats: {
      sites_failed: count(result?.sites_failed) ?? count(result?.lookups_failed),
      bot_checks_detected: count(result?.bot_checks_detected),
    },
  };
}

export class OsintWorkerClient implements OsintClient {
  constructor(
    private env: NodeJS.ProcessEnv = process.env,
    private fetcher: typeof fetch = fetch,
  ) {}
  async call(path: string, method = "GET", body?: unknown, scope?: string) {
    const base = this.env.CLAIMTRACE_OSINT_URL,
      tokenFile = this.env.CLAIMTRACE_OSINT_TOKEN_FILE;
    if (!base || !tokenFile)
      throw new DeskError(503, "OSINT worker is not connected. Deploy it on an approved host outside Arena first.");
    const u = new URL(base);
    if (
      u.protocol !== "https:" ||
      u.username ||
      u.password ||
      u.search ||
      u.pathname !== "/" ||
      !/^\/v1\/(?:jobs(?:\/[a-f0-9-]{36}(?:\/cancel)?)?|health)$/.test(path)
    )
      throw new DeskError(503, "Invalid OSINT worker endpoint. HTTPS and a fixed origin are required.");
    if (!fs.lstatSync(tokenFile).isFile() || fs.statSync(tokenFile).mode & 0o077)
      throw new DeskError(503, "OSINT credential file is unavailable or not private.");
    const token = fs.readFileSync(tokenFile, "utf8").trim();
    const response = await this.fetcher(new URL(path, u), {
      method,
      redirect: "error",
      cache: "no-store",
      credentials: "omit",
      signal: AbortSignal.timeout(15000),
      headers: {
        authorization: "Bearer " + token,
        "x-osint-scope": scope!,
        "content-type": "application/json",
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const text = await response.text();
    if (text.length > 2 * 1024 * 1024) throw new DeskError(503, "OSINT response exceeds limit.");
    const result = JSON.parse(text);
    if (!response.ok)
      throw new DeskError(
        response.status === 404 ? 404 : response.status === 429 ? 429 : 503,
        typeof result.error === "string" && /^[A-Z0-9_]{1,100}$/.test(result.error)
          ? result.error
          : "OSINT worker unavailable. No result invented.",
      );
    return result;
  }
}

/** Deterministic correlation. Every statement cites the items it rests on. */
export function assessCase(c: any, claim: any) {
  const corroborations: any[] = [],
    conflicts: any[] = [],
    questions: any[] = [],
    requests: string[] = [];
  const notices = c.items.filter((i: any) => i.kind === "death_notice" && i.assessment !== "rejected");
  const claimed = c.subjects.deceased.facts.claimed_death_date;
  if (!claimed) questions.push({ text: "Record the date of death stated on the submitted death certificate so public notices can be compared.", cites: [] });
  if (!notices.length)
    questions.push({ text: "No public death notice or obituary has been captured yet. Absence of a notice is not evidence of anything.", cites: [] });
  for (const n of notices) {
    if (claimed && n.stated_death_date) {
      if (n.stated_death_date === claimed)
        corroborations.push({ text: `Death notice from ${n.publisher} states the same date of death as the claim (${claimed}).`, cites: [n.id] });
      else
        conflicts.push({ text: `Death notice from ${n.publisher} states ${n.stated_death_date}; the claim states ${claimed}.`, cites: [n.id] });
    }
    if (n.name_matches === "no")
      conflicts.push({ text: `Name in the ${n.publisher} notice does not match the deceased named in the claim.`, cites: [n.id] });
    if (n.name_matches === "unclear")
      questions.push({ text: `Confirm whether the ${n.publisher} notice refers to the same person (name match unclear).`, cites: [n.id] });
    if (!n.capture_sha256)
      questions.push({ text: `Capture a copy of the ${n.publisher} notice; without it the item cannot be hash-preserved.`, cites: [n.id] });
  }
  const dates = [...new Set(notices.map((n: any) => n.stated_death_date).filter(Boolean))];
  if (dates.length > 1)
    conflicts.push({ text: `Public notices give ${dates.length} different dates of death (${dates.join(", ")}).`, cites: notices.map((n: any) => n.id) });
  const leads = c.items.filter((i: any) => i.kind === "profile_lead" && i.assessment !== "rejected");
  for (const l of leads.filter((l: any) => l.subject === "deceased"))
    questions.push({
      text: `Possible profile of the deceased on ${l.site}. Review for public activity dated after the claimed date of death (living-person check). A username match is not identity.`,
      cites: [l.id],
    });
  for (const l of leads.filter((l: any) => l.subject === "claimant" && l.assessment !== "confirmed"))
    questions.push({ text: `Confirm whether the ${l.site} profile belongs to the claimant or to someone else with the same username.`, cites: [l.id] });
  const byUrl = new Map<string, any[]>();
  for (const l of leads) byUrl.set(l.url, [...(byUrl.get(l.url) || []), l]);
  for (const [url, group] of byUrl)
    if (new Set(group.map((g: any) => g.subject)).size > 1)
      questions.push({
        text: `The same public profile (${url}) was found from both the claimant's and the deceased's identifiers. Possible digital connection; verify before relying on it.`,
        cites: group.map((g: any) => g.id),
      });
  if (claim?.living_person_signal)
    questions.push({ text: "The claim already carries a living-person signal. Prioritise independent death verification (DHA/medical certifier).", cites: [] });
  if (conflicts.length) requests.push("Request independent verification of the death registration with the Department of Home Affairs.");
  if (!notices.length) requests.push("Ask the funeral parlour for the burial order and funeral programme.");
  if (leads.some((l: any) => l.subject === "claimant")) requests.push("Ask the claimant to confirm which online accounts are theirs (voluntary).");
  const disposable = c.items.filter((i: any) => i.kind === "identifier_signal" && i.signal === "disposable_email" && i.assessment !== "rejected");
  if (disposable.length)
    questions.push({
      text: "An approved e-mail address uses a disposable/temporary provider. Ask for a lasting contact address; on its own this is not evidence of wrongdoing.",
      cites: disposable.map((i: any) => i.id),
    });
  return {
    corroborations,
    conflicts,
    open_questions: questions,
    suggested_requests: requests,
    limitation:
      "Automated comparison of recorded facts only. Leads are not findings, and nothing here can reject, delay or repudiate a claim. Adverse use needs human approval through the Forensic Desk review.",
  };
}

const checklist = () => [
  { id: "death_notice_search", text: "Search public death notices and obituaries for the deceased", done: false },
  { id: "funeral_announcement", text: "Check funeral announcements (parlour, church, community pages) where public", done: false },
  { id: "dha_verification", text: "Independent Home Affairs death verification", done: false },
  { id: "living_person_check", text: "Review possible profiles of the deceased for activity after the claimed date of death", done: false },
];

function newCase(claim_id: string, actor: string) {
  return {
    id: randomUUID(),
    claim_id,
    created_at: nowIso(),
    created_by: actor,
    trigger: "automatic_on_claim_registration",
    retain_until: Date.now() + RETAIN_MS,
    basis: null as null | { purpose: string; lawful_basis: string; recorded_by: string; recorded_at: string },
    claimant_scope: null as null | { reason: string; opened_by: string; opened_at: string },
    subjects: {
      claimant: { facts: { claimed_name: null } },
      deceased: { facts: { claimed_name: null, claimed_death_date: null } },
    },
    checklist: checklist(),
    identifiers: [] as any[],
    searches: [] as any[],
    items: [] as any[],
    notes: [] as any[],
  };
}

export function claimIntelligenceRoutes(deps: {
  db: ForensicStore;
  store: NahaShieldStore;
  workspace: () => string;
  client?: OsintClient;
  env?: NodeJS.ProcessEnv;
}) {
  const r = express.Router(),
    env = deps.env ?? process.env,
    client = deps.client ?? new OsintWorkerClient(env);
  r.use(express.json({ limit: "8mb" }));
  r.use(enforceIdentitySession(), (req, res, next) => {
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    const a = authUserOf(req);
    if (a?.via !== "token") return res.status(401).json({ error: "Named sign-in required." });
    if (!roles.has(a.user.role)) return res.status(403).json({ error: "Investigation role required." });
    if (!["GET", "HEAD"].includes(req.method) && req.headers.origin !== `${req.protocol}://${req.get("host")}`)
      return res.status(403).json({ error: "Same-origin request required." });
    try {
      assertEvaluationRelease(env);
      deps.store.assertAvailable();
      next();
    } catch {
      res.status(503).json({ error: "Synthetic evaluation only; workspace unavailable." });
    }
  });
  const handle =
    (fn: (req: express.Request, res: express.Response, c: any) => unknown): express.RequestHandler =>
    async (req, res) => {
      const signed = authUserOf(req)!.user,
        scope = deps.workspace(),
        actor = signed.user_id;
      const check = () => {
        deps.store.assertAvailable();
        const current = verifyToken(String(req.headers.authorization).slice(7), authSecret(env));
        if (!current || current.user_id !== actor || current.role !== signed.role || scope !== deps.workspace())
          throw new DeskError(401, "Scope/session changed.");
      };
      const claims = () => deps.store.getSnapshot().claims_preview;
      const claim = (id: string) => {
        const c = claims().find((x) => x.claim_id === id);
        if (!c) throw new DeskError(404, "Claim not found in this workspace.");
        return c;
      };
      const tx = (action: string, object: string, fn: (cases: Record<string, any>, s: DeskState) => any) => {
        check();
        return deps.db.transaction(scope, (s) => {
          s.investigations.intel ??= { cases: {} };
          const out = fn(s.investigations.intel.cases, s);
          deskEvent(s, actor, action, object);
          return out;
        });
      };
      const kase = (cases: Record<string, any>, claim_id: string) => {
        const c = Object.hasOwn(cases, claim_id) ? cases[claim_id] : undefined;
        if (!c) throw new DeskError(404, "No intelligence record for this claim yet. Open the context to create it.");
        if (c.retain_until <= Date.now()) throw new DeskError(410, "Retention expired; compliance purge required.");
        return c;
      };
      const binding = createHmac("sha256", authSecret(env)).update("osint:" + scope).digest("hex");
      try {
        await fn(req, res, {
          actor,
          role: signed.role,
          scope,
          claims,
          claim,
          tx,
          kase,
          remote: async (path: string, method = "GET", body?: unknown) => {
            check();
            const out = await client.call(path, method, body, binding);
            check();
            return out;
          },
        });
      } catch (e) {
        if (!res.headersSent)
          res.status(e instanceof DeskError ? e.status : e instanceof OsintError ? 400 : 503).json({
            error:
              e instanceof DeskError || e instanceof OsintError
                ? (e as Error).message
                : "Operation unavailable or outcome uncertain. Refresh before retrying; no result invented.",
          });
      }
    };
  const exact = (body: any, keys: string[]) => {
    if (!body || typeof body !== "object" || Object.keys(body).sort().join(",") !== [...keys].sort().join(","))
      throw new DeskError(400, "Unexpected or missing fields: " + keys.join(", "));
  };
  const text = (v: unknown, min: number, max: number, what: string) => {
    if (typeof v !== "string" || v.trim().length < min || v.length > max)
      throw new DeskError(400, `${what} must be ${min}-${max} characters.`);
    return v.trim();
  };
  const dateOrNull = (v: unknown) => {
    if (v === null) return null;
    if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v + "T00:00:00Z")))
      throw new DeskError(400, "Dates must be YYYY-MM-DD or null (unknown). Never guess a date.");
    return v;
  };
  const view = (c: any, claimRec: any) => ({
    ...c,
    identifiers: c.identifiers.map((i: any) => ({ ...i })),
    items: c.items.map(({ capture_base64: _b, ...rest }: any) => rest),
    assessment: assessCase(c, claimRec),
    worker_connected: !!deps.client || !!(env.CLAIMTRACE_OSINT_URL && env.CLAIMTRACE_OSINT_TOKEN_FILE),
  });

  // Hybrid trigger, part 1: every claim gets a deceased-verification record
  // automatically. No personal data and no external call happen here.
  r.get(
    "/context",
    handle((_req, res, c) => {
      const list = c.claims();
      const out = c.tx("intel.context", "claim-intelligence", (cases: any) => {
        for (const cl of list) if (!Object.hasOwn(cases, cl.claim_id)) cases[cl.claim_id] = newCase(cl.claim_id, "system:auto-trigger");
        return list.map((cl: any) => {
          const k = cases[cl.claim_id];
          const a = assessCase(k, cl);
          return {
            claim_id: cl.claim_id,
            deceased_alias: cl.deceased_alias,
            status: cl.status,
            claimant_scope_open: !!k.claimant_scope,
            basis_recorded: !!k.basis,
            items: k.items.length,
            conflicts: a.conflicts.length,
            open_questions: a.open_questions.length,
          };
        });
      });
      res.json({
        cases: out,
        lawful_bases: LAWFUL_BASES,
        tools: TOOL_DESCRIPTIONS,
        worker_connected: !!deps.client || !!(env.CLAIMTRACE_OSINT_URL && env.CLAIMTRACE_OSINT_TOKEN_FILE),
      });
    }),
  );
  r.get(
    "/cases/:claim",
    handle((req, res, c) => {
      const cl = c.claim(req.params.claim);
      res.json(c.tx("intel.read", req.params.claim, (cases: any) => view(c.kase(cases, cl.claim_id), cl)));
    }),
  );
  r.post(
    "/cases/:claim/basis",
    handle((req, res, c) => {
      exact(req.body, ["purpose", "lawful_basis"]);
      const purpose = text(req.body.purpose, 20, 500, "Purpose");
      if (!Object.hasOwn(LAWFUL_BASES, req.body.lawful_basis)) throw new DeskError(400, "Choose a listed lawful basis.");
      const cl = c.claim(req.params.claim);
      res.json(
        c.tx("intel.basis_recorded", cl.claim_id, (cases: any) => {
          const k = c.kase(cases, cl.claim_id);
          k.basis = { purpose, lawful_basis: req.body.lawful_basis, recorded_by: c.actor, recorded_at: nowIso() };
          return view(k, cl);
        }),
      );
    }),
  );
  // Hybrid trigger, part 2: claimant footprint only after a recorded referral.
  r.post(
    "/cases/:claim/claimant-scope",
    handle((req, res, c) => {
      exact(req.body, ["reason"]);
      const reason = text(req.body.reason, 20, 1000, "Referral reason");
      const cl = c.claim(req.params.claim);
      res.json(
        c.tx("intel.claimant_scope_opened", cl.claim_id, (cases: any) => {
          const k = c.kase(cases, cl.claim_id);
          k.claimant_scope = { reason, opened_by: c.actor, opened_at: nowIso() };
          return view(k, cl);
        }),
      );
    }),
  );
  r.put(
    "/cases/:claim/facts",
    handle((req, res, c) => {
      exact(req.body, ["subject", "claimed_name", "claimed_death_date"]);
      const subject = req.body.subject;
      if (!["claimant", "deceased"].includes(subject)) throw new DeskError(400, "Subject must be claimant or deceased.");
      const name = req.body.claimed_name === null ? null : text(req.body.claimed_name, 2, 120, "Name");
      if (name) normaliseIdentifier("full_name", name);
      const death = dateOrNull(req.body.claimed_death_date);
      if (subject === "claimant" && death) throw new DeskError(400, "A date of death applies to the deceased only.");
      const cl = c.claim(req.params.claim);
      res.json(
        c.tx("intel.facts_recorded", cl.claim_id, (cases: any) => {
          const k = c.kase(cases, cl.claim_id);
          k.subjects[subject].facts = subject === "deceased" ? { claimed_name: name, claimed_death_date: death } : { claimed_name: name };
          return view(k, cl);
        }),
      );
    }),
  );
  r.post(
    "/cases/:claim/identifiers",
    handle((req, res, c) => {
      exact(req.body, ["subject", "type", "value", "source_document"]);
      if (!["claimant", "deceased"].includes(req.body.subject)) throw new DeskError(400, "Subject must be claimant or deceased.");
      const value = normaliseIdentifier(req.body.type, req.body.value);
      const source_document = text(req.body.source_document, 3, 200, "Source document");
      const cl = c.claim(req.params.claim);
      res.status(201).json(
        c.tx("intel.identifier_added", cl.claim_id, (cases: any) => {
          const k = c.kase(cases, cl.claim_id);
          if (k.identifiers.length >= 40) throw new DeskError(413, "Identifier limit reached (data minimisation).");
          if (k.identifiers.some((i: any) => i.subject === req.body.subject && i.type === req.body.type && i.value === value))
            throw new DeskError(409, "Identifier already recorded.");
          k.identifiers.push({
            id: randomUUID(),
            subject: req.body.subject,
            type: req.body.type,
            value,
            source_document,
            added_by: c.actor,
            added_at: nowIso(),
            approved_by: null,
            approved_at: null,
          });
          return view(k, cl);
        }),
      );
    }),
  );
  // Four-eyes approval: a second named person approves outside searching.
  // Approval of a searchable identifier queues the search automatically.
  r.post(
    "/cases/:claim/identifiers/:id/approve",
    handle(async (req, res, c) => {
      exact(req.body, ["confirm_purpose"]);
      if (req.body.confirm_purpose !== true) throw new DeskError(400, "Confirm the recorded purpose applies.");
      const cl = c.claim(req.params.claim);
      const approved = c.tx("intel.identifier_approved", cl.claim_id, (cases: any) => {
        const k = c.kase(cases, cl.claim_id);
        const i = k.identifiers.find((x: any) => x.id === req.params.id);
        if (!i) throw new DeskError(404, "Identifier not found.");
        if (!k.basis) throw new DeskError(409, "Record the purpose and lawful basis first.");
        if (i.subject === "claimant" && !k.claimant_scope)
          throw new DeskError(409, "Claimant searches need a recorded referral reason (hybrid rule).");
        if (i.added_by === c.actor) throw new DeskError(403, "A different person must approve (four-eyes).");
        if (!i.approved_by) {
          i.approved_by = c.actor;
          i.approved_at = nowIso();
        }
        // One search per tool that supports this identifier type.
        const created = Object.entries(TOOLS)
          .filter(([, types]) => (types as string[]).includes(i.type))
          .map(([tool]) => tool)
          .filter((tool) => !k.searches.some((s: any) => s.identifier_id === i.id && s.tool === tool))
          .map((tool) => ({ id: randomUUID(), identifier_id: i.id, subject: i.subject, tool, status: "PENDING_SUBMIT", submitted_at: null, completed_at: null, error: null }));
        k.searches.push(...created);
        return { k, created, i };
      });
      const submitted: any[] = [];
      for (const search of approved.created) {
        let outcome: any;
        try {
          const job = await c.remote("/v1/jobs", "POST", {
            request_id: search.id,
            tool: search.tool,
            identifier_type: approved.i.type,
            value: approved.i.value,
            subject_role: approved.i.subject,
            purpose: approved.k.basis.purpose.slice(0, 500),
            approval_ref: "ct-" + approved.i.id.slice(0, 30),
          });
          outcome = { status: job.status, error: null };
        } catch (e) {
          outcome = { status: "NOT_SUBMITTED", error: e instanceof DeskError ? e.message : "OSINT worker unavailable" };
        }
        submitted.push(
          c.tx("intel.search_submitted", cl.claim_id, (cases: any) => {
            const s = c.kase(cases, cl.claim_id).searches.find((x: any) => x.id === search.id);
            s.status = outcome.status;
            s.error = outcome.error;
            s.submitted_at = outcome.error ? null : nowIso();
            return s;
          }),
        );
      }
      res.json(
        c.tx("intel.read", cl.claim_id, (cases: any) => ({
          ...view(c.kase(cases, cl.claim_id), cl),
          last_search: submitted[0] ?? null,
          last_searches: submitted,
        })),
      );
    }),
  );
  // Re-queue a search that could not be submitted (worker offline etc.).
  r.post(
    "/cases/:claim/searches/:id/retry",
    handle(async (req, res, c) => {
      const cl = c.claim(req.params.claim);
      const { s, i, k } = c.tx("intel.search_retry", cl.claim_id, (cases: any) => {
        const k = c.kase(cases, cl.claim_id);
        const s = k.searches.find((x: any) => x.id === req.params.id);
        if (!s) throw new DeskError(404, "Search not found.");
        if (s.status !== "NOT_SUBMITTED") throw new DeskError(409, "Only unsubmitted searches can be retried.");
        return { s, k, i: k.identifiers.find((x: any) => x.id === s.identifier_id) };
      });
      const job = await c.remote("/v1/jobs", "POST", {
        request_id: s.id,
        tool: s.tool,
        identifier_type: i.type,
        value: i.value,
        subject_role: i.subject,
        purpose: k.basis.purpose.slice(0, 500),
        approval_ref: "ct-" + i.id.slice(0, 30),
      });
      res.json(
        c.tx("intel.search_submitted", cl.claim_id, (cases: any) => {
          const x = c.kase(cases, cl.claim_id).searches.find((y: any) => y.id === s.id);
          Object.assign(x, { status: job.status, error: null, submitted_at: nowIso() });
          return x;
        }),
      );
    }),
  );
  // Pull results, normalise into evidence items, then purge the worker copy.
  r.post(
    "/cases/:claim/searches/:id/refresh",
    handle(async (req, res, c) => {
      const cl = c.claim(req.params.claim);
      const s0 = c.tx("intel.search_read", cl.claim_id, (cases: any) => {
        const s = c.kase(cases, cl.claim_id).searches.find((x: any) => x.id === req.params.id);
        if (!s) throw new DeskError(404, "Search not found.");
        return s;
      });
      if (["SUCCEEDED", "FAILED", "CANCELLED", "NOT_SUBMITTED"].includes(s0.status)) return res.json(s0);
      const job = await c.remote("/v1/jobs/" + s0.id);
      const out = c.tx("intel.search_refreshed", cl.claim_id, (cases: any) => {
        const k = c.kase(cases, cl.claim_id);
        const s = k.searches.find((x: any) => x.id === s0.id);
        s.status = job.status;
        if (job.status === "FAILED") s.error = job.error?.code ?? "FAILED";
        if (job.status === "SUCCEEDED" && !s.completed_at) {
          s.completed_at = nowIso();
          s.tool_version = String(job.result?.tool_version ?? "").slice(0, 60);
          s.sites_in_scope = Number.isInteger(job.result?.sites_in_scope) ? job.result.sites_in_scope : null;
          const norm = normaliseToolResult(s.tool, job.result);
          s.leads_found = norm.leads.length;
          s.signals_found = norm.signals.length;
          // "Could not check" is recorded so absence is never read as "nothing exists".
          s.sites_failed = norm.stats.sites_failed;
          s.bot_checks_detected = norm.stats.bot_checks_detected;
          for (const l of norm.leads) {
            const existing = k.items.find((it: any) => it.kind === "profile_lead" && it.url === l.url && it.subject === s.subject);
            if (existing) {
              // Same profile from another tool: note it, never upgrade confidence automatically.
              existing.also_found_by = [...new Set([...(existing.also_found_by || []), s.tool_version || s.tool])].slice(0, 6);
              continue;
            }
            const record = {
              kind: "profile_lead",
              subject: s.subject,
              site: l.site,
              url: l.url,
              tags: l.tags,
              discovered_at: s.completed_at,
              published_at: null,
              retrieval_method: `${s.tool_version || s.tool} on OSINT worker; ${l.method}`,
              search_id: s.id,
            };
            k.items.push({
              id: randomUUID(),
              ...record,
              record_sha256: sha256(JSON.stringify(record)),
              capture_sha256: null,
              identity_match: l.identity_match,
              confidence: "possible",
              verification: "UNVERIFIED",
              assessment: null,
              also_found_by: [],
              reviews: [],
            });
          }
          for (const g of norm.signals) {
            if (k.items.some((it: any) => it.kind === "identifier_signal" && it.signal === g.signal && it.identifier_id === s.identifier_id)) continue;
            const record = {
              kind: "identifier_signal",
              subject: s.subject,
              identifier_id: s.identifier_id,
              signal: g.signal,
              value: g.value,
              discovered_at: s.completed_at,
              published_at: null,
              retrieval_method: `${s.tool_version || s.tool} (${g.source}) on OSINT worker`,
              search_id: s.id,
            };
            k.items.push({
              id: randomUUID(),
              ...record,
              record_sha256: sha256(JSON.stringify(record)),
              capture_sha256: null,
              identity_match: "Describes the identifier itself, not the person. Not evidence of wrongdoing.",
              confidence: "possible",
              verification: "UNVERIFIED",
              assessment: null,
              reviews: [],
            });
          }
        }
        return s;
      });
      if (["SUCCEEDED", "FAILED", "CANCELLED"].includes(job.status)) {
        // Data minimisation: the worker copy is deleted once ClaimTrace has it.
        await client.call("/v1/jobs/" + s0.id, "DELETE", undefined, createHmac("sha256", authSecret(env)).update("osint:" + c.scope).digest("hex")).catch(() => {});
      }
      res.json(out);
    }),
  );
  r.post(
    "/cases/:claim/death-notices",
    handle((req, res, c) => {
      exact(req.body, ["url", "publisher", "published_at", "stated_death_date", "name_matches", "capture_base64", "capture_type"]);
      let url: URL;
      try {
        url = new URL(String(req.body.url));
      } catch {
        throw new DeskError(400, "A valid public URL is required.");
      }
      if (url.protocol !== "https:" || url.username || url.password) throw new DeskError(400, "Use the public https URL of the notice.");
      const publisher = text(req.body.publisher, 2, 120, "Publisher");
      if (!["yes", "no", "unclear"].includes(req.body.name_matches)) throw new DeskError(400, "Name match must be yes, no or unclear.");
      let capture: Buffer | null = null;
      if (req.body.capture_base64 !== null) {
        if (!["application/pdf", "image/png", "image/jpeg", "text/html", "text/plain"].includes(req.body.capture_type))
          throw new DeskError(400, "Capture must be PDF, PNG, JPEG, HTML or text.");
        capture = Buffer.from(String(req.body.capture_base64), "base64");
        if (!capture.length || capture.length > 5 * 1024 * 1024) throw new DeskError(413, "Capture must be 1 byte to 5 MB.");
      } else if (req.body.capture_type !== null) throw new DeskError(400, "capture_type must be null without a capture.");
      const cl = c.claim(req.params.claim);
      res.status(201).json(
        c.tx("intel.death_notice_captured", cl.claim_id, (cases: any) => {
          const k = c.kase(cases, cl.claim_id);
          if (k.items.length >= 1000) throw new DeskError(413, "Item limit reached.");
          k.items.push({
            id: randomUUID(),
            kind: "death_notice",
            subject: "deceased",
            url: url.href,
            publisher,
            published_at: dateOrNull(req.body.published_at),
            stated_death_date: dateOrNull(req.body.stated_death_date),
            name_matches: req.body.name_matches,
            discovered_at: nowIso(),
            retrieval_method: capture ? "Investigator capture uploaded to ClaimTrace" : "Investigator-recorded URL; no copy captured",
            source_classification: "Secondary",
            capture_sha256: capture ? sha256(capture) : null,
            capture_type: capture ? req.body.capture_type : null,
            capture_base64: capture ? capture.toString("base64") : null,
            identity_match: req.body.name_matches === "yes" ? "Investigator judged the notice names the deceased; not independently verified." : "Identity of the person in the notice not established.",
            confidence: "unverified",
            verification: "UNVERIFIED",
            assessment: null,
            reviews: [],
            captured_by: c.actor,
          });
          const tick = k.checklist.find((x: any) => x.id === "death_notice_search");
          if (tick) tick.done = true;
          return view(k, cl);
        }),
      );
    }),
  );
  r.post(
    "/cases/:claim/items/:id/review",
    handle((req, res, c) => {
      exact(req.body, ["assessment", "comment"]);
      if (!["confirmed", "probable", "possible", "rejected"].includes(req.body.assessment))
        throw new DeskError(400, "Assessment must be confirmed, probable, possible or rejected.");
      const comment = text(req.body.comment, req.body.assessment === "confirmed" ? 30 : 10, 2000, "Comment");
      const cl = c.claim(req.params.claim);
      res.json(
        c.tx("intel.item_reviewed", cl.claim_id, (cases: any) => {
          const k = c.kase(cases, cl.claim_id);
          const it = k.items.find((x: any) => x.id === req.params.id);
          if (!it) throw new DeskError(404, "Item not found.");
          it.reviews.push({ by: c.actor, role: c.role, at: nowIso(), assessment: req.body.assessment, comment });
          it.assessment = req.body.assessment;
          it.confidence = req.body.assessment === "rejected" ? "rejected" : req.body.assessment;
          it.verification = req.body.assessment === "confirmed" ? "HUMAN_CONFIRMED_NOT_ADVERSE_APPROVAL" : "UNVERIFIED";
          return view(k, cl);
        }),
      );
    }),
  );
  r.post(
    "/cases/:claim/checklist/:id",
    handle((req, res, c) => {
      exact(req.body, ["done"]);
      const cl = c.claim(req.params.claim);
      res.json(
        c.tx("intel.checklist_updated", cl.claim_id, (cases: any) => {
          const k = c.kase(cases, cl.claim_id);
          const t = k.checklist.find((x: any) => x.id === req.params.id);
          if (!t) throw new DeskError(404, "Checklist item not found.");
          t.done = req.body.done === true;
          t.updated_by = c.actor;
          return view(k, cl);
        }),
      );
    }),
  );
  r.post(
    "/cases/:claim/notes",
    handle((req, res, c) => {
      exact(req.body, ["note"]);
      const note = text(req.body.note, 2, 2000, "Note");
      const cl = c.claim(req.params.claim);
      res.status(201).json(
        c.tx("intel.note_added", cl.claim_id, (cases: any) => {
          const k = c.kase(cases, cl.claim_id);
          if (k.notes.length >= 500) throw new DeskError(413, "Note limit reached.");
          k.notes.push({ id: randomUUID(), note, by: c.actor, at: nowIso() });
          return view(k, cl);
        }),
      );
    }),
  );
  r.get(
    "/cases/:claim/dossier",
    handle((req, res, c) => {
      const cl = c.claim(req.params.claim);
      const { k, audit } = c.tx("intel.dossier_exported", cl.claim_id, (cases: any, s: DeskState) => ({
        k: structuredClone(c.kase(cases, cl.claim_id)),
        audit: s.events.filter((e: any) => e.object === cl.claim_id),
      }));
      const a = assessCase(k, cl);
      const strip = ({ capture_base64: _b, ...rest }: any) => rest;
      const leads = k.items.filter((i: any) => i.kind === "profile_lead").map(strip);
      const dossier = {
        title: "ClaimTrace Intelligence investigation dossier",
        claim_id: cl.claim_id,
        generated_at: nowIso(),
        basis: k.basis,
        claimant_scope: k.claimant_scope,
        subjects: k.subjects,
        identifiers_searched: k.identifiers.filter((i: any) => i.approved_by),
        sections: {
          identity_footprint: { claimant: leads.filter((l: any) => l.subject === "claimant"), deceased: leads.filter((l: any) => l.subject === "deceased") },
          identifier_signals: k.items.filter((i: any) => i.kind === "identifier_signal").map(strip),
          death_verification: k.items.filter((i: any) => i.kind === "death_notice").map(strip),
          digital_connections: a.open_questions.filter((q: any) => q.text.includes("digital connection")),
          inconsistencies: a.conflicts,
          corroborations: a.corroborations,
          open_questions: a.open_questions,
          suggested_requests: a.suggested_requests,
          source_register: k.items.map((i: any) => ({ id: i.id, url: i.url, discovered_at: i.discovered_at, published_at: i.published_at ?? null, retrieval_method: i.retrieval_method, record_sha256: i.record_sha256 ?? null, capture_sha256: i.capture_sha256 ?? null, confidence: i.confidence, verification: i.verification })),
          searches: k.searches,
          checklist: k.checklist,
          investigator_notes: k.notes,
        },
        audit,
        limitations: [
          "Leads, not findings. A username or name match does not show two accounts or records belong to the same person.",
          "Coverage is partial: only reviewed public sites without bot protection are searched; absence of a result means nothing.",
          "Hashes show a capture has not changed since it was taken, not that its content is true.",
          "No claim may be rejected, delayed or repudiated on OSINT alone. Adverse use requires human approval through the Forensic Desk.",
          a.limitation,
        ],
      };
      const zip = new (lazyAdmZip())();
      zip.addFile("dossier.json", Buffer.from(JSON.stringify(dossier, null, 2)));
      for (const it of k.items.filter((i: any) => i.capture_base64))
        zip.addFile(`captures/${it.id}.${{ "application/pdf": "pdf", "image/png": "png", "image/jpeg": "jpg", "text/html": "html", "text/plain": "txt" }[it.capture_type as string]}`, Buffer.from(it.capture_base64, "base64"));
      zip.addFile(
        "README.txt",
        Buffer.from(
          [
            `ClaimTrace Intelligence dossier for claim ${cl.claim_id}`,
            `Generated ${dossier.generated_at}. Purpose: ${k.basis?.purpose ?? "NOT RECORDED"}`,
            `Profile leads: ${leads.length}. Death notices: ${dossier.sections.death_verification.length}.`,
            `Conflicts: ${a.conflicts.length}. Corroborations: ${a.corroborations.length}. Open questions: ${a.open_questions.length}.`,
            "",
            ...dossier.limitations,
          ].join("\n"),
        ),
      );
      res.setHeader("content-type", "application/zip");
      res.setHeader("content-disposition", `attachment; filename="claimtrace-intelligence-${cl.claim_id.replace(/[^A-Za-z0-9_-]/g, "")}.zip"`);
      res.end(zip.toBuffer());
    }),
  );
  r.delete(
    "/cases/:claim",
    handle((req, res, c) => {
      if (c.role !== "compliance" && c.role !== "insurer_admin") throw new DeskError(403, "Compliance retention authority required.");
      res.json(
        c.tx("intel.purged", req.params.claim, (cases: any) => {
          if (!Object.hasOwn(cases, req.params.claim)) throw new DeskError(404, "Record not found.");
          delete cases[req.params.claim];
          return { purged: true, note: "A fresh empty record is created automatically if the claim is still active." };
        }),
      );
    }),
  );
  return r;
}
