import { recentTechnicalResearch } from './recentResearch';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { randomUUID } from 'node:crypto';
import { authUserOf, authSecret, verifyToken } from './auth';
import { enforceIdentitySession } from './identity';
import type { NahaShieldStore } from './store';
import { ForensicStore, DeskError, forensicHash as hash, deskEvent, type DeskState } from './forensicStore';
import { searchFindme } from './findmeAdapter';
import { createIntelligence } from '../vendor/nahalabs-intelligence/src/index';
import { localSdkReply } from './localIntelligence';
import { fork, type ChildProcess } from 'node:child_process';
import { scanPdfForEdits } from '../src/lib/engine/docForensics';
import { extractDocument, extractionFindings } from '../src/lib/document-intelligence/extract';
import { assertEvaluationRelease } from './releasePolicy';
import { workerHeapMb } from './memoryBudget';
import { personKey } from './userRateLimit';

const roles = new Set(['investigator', 'senior_investigator', 'claims_manager', 'legal', 'compliance', 'insurer_admin']);
const reviewers = new Set(['senior_investigator', 'claims_manager', 'legal', 'compliance', 'insurer_admin']);
const statuses = ['UNVERIFIED', 'CORROBORATED', 'CONFIRMED', 'CONTRADICTED', 'INCONCLUSIVE'];
const id = () => randomUUID();
const text = (v: unknown, max: number) => { if (typeof v !== 'string' || !v.trim() || v.length > max || /[\uD800-\uDFFF]/u.test(v)) throw new DeskError(400, 'Invalid or oversized text.'); return v.trim(); };
const exact = (body: unknown, keys: string[]) => { if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).sort().join('|') !== keys.sort().join('|')) throw new DeskError(400, 'Unexpected request fields.'); };
const noMoney = (s: string) => { if (/(?:\bZAR\s*|\bR\s*)\d|\d\s*%/i.test(s)) throw new DeskError(422, 'Model monetary output is not accepted. Use the deterministic financial ledger.'); };
export function captureDigest(binding: string, investigation_id: string, note: string) { return hash(JSON.stringify({ v: 1, binding, investigation_id, note })); }
export function forensicDeskRoutes(deps: {
  db: ForensicStore; store: NahaShieldStore; workspace: () => string;
  search?: typeof searchFindme; model?: (prompt: string) => Promise<{ text: string; model: string; provider: string }>;
  env?: NodeJS.ProcessEnv; now?: () => number;
}) {
  const router = express.Router(), env = deps.env ?? process.env, now = deps.now ?? Date.now;
  const busy = new Set<string>(); const limits = new Map<string, number[]>();
  router.use(rateLimit({ windowMs: 60_000, limit: 600, standardHeaders: 'draft-8', legacyHeaders: false, keyGenerator: personKey, message: { error: 'Too many requests. Wait a minute and try again.', code: 'RATE_LIMITED' } }));
  router.use(enforceIdentitySession(), (req, res, next) => {
    res.setHeader('Cache-Control', 'private, no-store'); res.setHeader('X-Content-Type-Options', 'nosniff');
    const signed = authUserOf(req);
    if (!signed || signed.via !== 'token') return res.status(401).json({ error: 'Sign in with your named account. Display roles cannot grant access.' });
    if (!roles.has(signed.user.role)) return res.status(403).json({ error: 'An authorised investigation role is required.' });
    if (!['GET', 'HEAD'].includes(req.method) && req.headers.origin !== `${req.protocol}://${req.get('host')}`) return res.status(403).json({ error: 'Same-origin request required.' });
    try { assertEvaluationRelease(env); deps.store.assertAvailable(); next(); } catch { res.status(503).json({ error: 'Synthetic evaluation only; workspace unavailable or live use blocked.' }); }
  });
  const handle = (run: (req: express.Request, res: express.Response, ctx: any) => unknown): express.RequestHandler => async (req, res) => {
    const signed = authUserOf(req)!.user;
    const scope = deps.workspace(), actor = signed.user_id, binding = hash(JSON.stringify([scope, actor]));
    const controller = new AbortController(); const disconnected = () => { if (!res.writableEnded) controller.abort(); };
    req.once('aborted', disconnected); res.once('close', disconnected);
    const check = () => {
      deps.store.assertAvailable(); controller.signal.throwIfAborted();
      const current = verifyToken(String(req.headers.authorization ?? '').slice(7), authSecret(env));
      if (!current || current.user_id !== actor || current.tenant_id !== signed.tenant_id || current.role !== signed.role) throw new DeskError(401, 'Session expired or changed; sign in again.');
      if (scope !== deps.workspace() || authUserOf(req)?.user.user_id !== actor) throw new DeskError(409, 'Investigation scope changed.');
      let valid = false; enforceIdentitySession()(req, { status: () => ({ json() {} }) } as any, () => { valid = true; });
      if (!valid) throw new DeskError(401, 'Session changed; sign in again.');
    };
    const tx = <T,>(action: string, object: string, fn: (s: DeskState) => T): T => { check(); return deps.db.transaction(scope, (s: DeskState) => { const out = fn(s); deskEvent(s, actor, action, object); return out; }); };
    const inv = (s: DeskState, ref: string) => { const v = Object.hasOwn(s.investigations, ref) ? s.investigations[ref] : undefined; if (!v) throw new DeskError(404, 'Investigation not found in this workspace.'); if (Date.parse(v.retain_until) <= now()) throw new DeskError(410, 'Retention expired. Compliance must purge the retained material.'); return v; };
    const claim = (ref: string) => { const c = deps.store.getSnapshot().claims_preview.find(c => c.claim_id === ref); if (!c) throw new DeskError(404, 'Claim not found in this workspace.'); return c; };
    const revision = (v: any) => hash(JSON.stringify({ claim: claim(v.claim_id), evidence: deps.store.getSnapshot().evidence_items.filter((e: any) => e.case_ref === v.claim_id).map(e => [e.evidence_id, e.chain_hash]), documents: v.documents.map((d: any) => [d.id, d.sha256]), findings: v.findings.map((f: any) => [f.id, f.digest, f.status]), notes: v.notes, searches: v.searches, research: v.research ?? [] }));
    try { await run(req, res, { scope, actor, binding, role: signed.role, check, tx, inv, claim, revision, signal: controller.signal }); }
    catch (e) { if (!res.headersSent && !controller.signal.aborted) res.status(e instanceof DeskError ? e.status : 503).json({ error: e instanceof DeskError ? e.message : 'Operation unavailable or outcome uncertain. Reconcile the recorded state before retrying.' }); }
    finally { req.off('aborted', disconnected); res.off('close', disconnected); }
  };
  const hostEvidence = (v: any) => deps.store.getSnapshot().evidence_items.filter(e => e.case_ref === v.claim_id).map(e => ({ id: e.evidence_id, title: e.title, source_adapter: e.source_adapter, evidence_tag: e.evidence_tag, chain_hash: e.chain_hash, created_at: e.created_at }));
  const summary = (v: any) => { const copy = structuredClone(v); copy.documents = copy.documents.map(({ bytes: _bytes, ...meta }: any) => meta); return copy; };
  router.get('/context', handle((_req, res, c) => res.json(c.tx('desk.opened', 'context', (s: DeskState) => ({ binding: c.binding, actor: c.actor, role: c.role, claims: deps.store.getSnapshot().claims_preview.map(v => ({ claim_id: v.claim_id, status: v.status })), investigations: Object.values(s.investigations).map((v: any) => ({ id: v.id, claim_id: v.claim_id, retain_until: v.retain_until })), capabilities: { findme: env.CLAIMTRACE_FINDME_PUBLIC_APPROVAL_REF ? 'github_only' : 'disabled_requires_operator_review', local_model: env.CLAIMTRACE_MODEL_MODE === 'local_sdk' ? 'configured_not_verified' : 'disabled', adverse_claim_actions: false } })))));
  router.post('/investigations', handle((req, res, c) => {
    exact(req.body, ['claim_id', 'purpose']); const claim_id = text(req.body.claim_id, 80), purpose = text(req.body.purpose, 500); c.claim(claim_id);
    const created = c.tx('investigation.created', claim_id, (s: DeskState) => {
      if (Object.keys(s.investigations).length >= 100) throw new DeskError(413, 'Workspace investigation capacity reached.');
      const ref = id(), v = { id: ref, claim_id, purpose, created_by: c.actor, created_at: new Date(now()).toISOString(), retain_until: new Date(now() + 30 * 86400000).toISOString(), documents: [], searches: [], findings: [], notes: [] };
      s.investigations[ref] = v; return v;
    }); res.status(201).json(summary(created));
  }));
  router.get('/investigations/:id', handle((req, res, c) => res.json(c.tx('investigation.read', req.params.id, (s: DeskState) => ({ ...summary(c.inv(s, req.params.id)), linked_host_evidence: hostEvidence(c.inv(s, req.params.id)), source_revision: c.revision(c.inv(s, req.params.id)), analysis: analyseClaim(c.claim(c.inv(s, req.params.id).claim_id), deps.store.getSnapshot().claims_preview), audit: s.events.filter((e: any) => e.object === req.params.id) })))));
  router.post('/investigations/:id/notes', handle((req, res, c) => { exact(req.body, ['note']); const note = text(req.body.note, 2000); res.status(201).json(c.tx('note.added', req.params.id, (s: DeskState) => { const v = c.inv(s, req.params.id); if (v.notes.length >= 500) throw new DeskError(413, 'Investigation note limit reached.'); const n = { id: id(), note, actor: c.actor, at: new Date(now()).toISOString(), evidence_class: 'investigator_note' }; v.notes.push(n); return n; })); }));
  router.post('/investigations/:id/search', handle(async (req, res, c) => {
    exact(req.body, ['username', 'public_source_authorised']);
    if (!env.CLAIMTRACE_FINDME_PUBLIC_APPROVAL_REF || req.body.public_source_authorised !== true) throw new DeskError(403, 'Public-source processing requires operator approval and a lawful investigation purpose.');
    const username = text(req.body.username, 39), key = c.binding;
    const times = (limits.get(key) ?? []).filter(t => now() - t < 3600000);
    if (busy.has(key) || times.length >= 10 || busy.size >= 4) throw new DeskError(429, 'Public-source search limit reached.');
    c.tx('findme.search.started', req.params.id, (s: DeskState) => { c.inv(s, req.params.id); return null; });
    if (limits.size >= 1024 && !limits.has(key)) throw new DeskError(429, 'Search capacity reached.');
    limits.set(key, [...times, now()]); busy.add(key);
    try {
      const lead = await (deps.search ?? searchFindme)(username, fetch, c.signal); c.check();
      const result = c.tx('findme.search.completed', req.params.id, (s: DeskState) => { const v = c.inv(s, req.params.id); const record = { id: id(), ...lead, query: username, collected_by: c.actor, purpose: v.purpose }; v.searches.push(record); return record; }); res.json(result);
    } finally { busy.delete(key); }
  }));
  router.post('/investigations/:id/research', handle(async (req, res, c) => {
    exact(req.body, ['repository']);
    const key = c.binding + ':research', times = (limits.get(key) ?? []).filter(t => now() - t < 3600000);
    if (busy.has(key) || times.length >= 5 || limits.size >= 1024 && !limits.has(key)) throw new DeskError(429, 'Public technical research is busy or rate-limited.');
    c.tx('research.started', req.params.id, (s: DeskState) => { c.inv(s, req.params.id); return null; });
    limits.set(key, [...times, now()]); busy.add(key);
    try { const report = await recentTechnicalResearch(req.body.repository, new Date(now()).toISOString().slice(0, 10)); c.check(); c.tx('research.completed', req.params.id, (s: DeskState) => { const v = c.inv(s, req.params.id); v.research ??= []; v.research.push(report); return null; }); res.json(report); } finally { busy.delete(key); }
  }));
  router.post('/investigations/:id/findings', handle((req, res, c) => {
    exact(req.body, ['text', 'supporting', 'contradictory']);
    const value = text(req.body.text, 4000);
    res.status(201).json(c.tx('finding.proposed', req.params.id, (s: DeskState) => {
      const v = c.inv(s, req.params.id); if (v.findings.length >= 100) throw new DeskError(413, 'Finding limit reached.');
      for (const refs of [req.body.supporting, req.body.contradictory]) if (!Array.isArray(refs) || refs.length > 20 || refs.some(r => typeof r !== 'string' || ![...v.documents, ...v.searches, ...hostEvidence(v)].some(d => d.id === r))) throw new DeskError(400, 'Evidence references must belong to this investigation.');
      const f = { id: id(), text: value, digest: hash(value), status: 'UNVERIFIED', evidence_class: 'investigator_finding', created_by: c.actor, created_at: new Date(now()).toISOString(), expires_at: now() + 15 * 60000, supporting: req.body.supporting, contradictory: req.body.contradictory, source_revision: c.revision(v) }; v.findings.push(f); return f;
    }));
  }));
  router.post('/investigations/:id/draft', handle(async (req, res, c) => {
    exact(req.body, ['question']); const question = text(req.body.question, 600);
    const context = c.tx('draft.requested', req.params.id, (s: DeskState) => { const v = c.inv(s, req.params.id); return { revision: c.revision(v), claim: c.claim(v.claim_id), documents: v.documents.map(({ bytes: _bytes, ...d }: any) => d), notes: v.notes }; });
    const reply = await (deps.model ?? localSdkReply)('Unapproved investigation narrative. Do not supply money amounts or decide claims. Supplied records only; include limitations and innocent explanations.\n' + JSON.stringify(context) + '\nQuestion: ' + question);
    c.check(); noMoney(reply.text); const value = text(reply.text, 4000);
    res.status(201).json(c.tx('draft.staged', req.params.id, (s: DeskState) => { const v = c.inv(s, req.params.id); if (v.findings.length >= 100) throw new DeskError(413, 'Finding limit reached.'); if (c.revision(v) !== context.revision) throw new DeskError(409, 'Sources changed during inference.'); const f = { id: id(), text: value, digest: hash(value), status: 'UNVERIFIED', evidence_class: 'system_generated_draft', model: reply.model, provider: reply.provider, created_by: c.actor, created_at: new Date(now()).toISOString(), expires_at: now() + 15 * 60000, supporting: [], contradictory: [], source_revision: context.revision }; v.findings.push(f); return f; }));
  }));
  router.post('/investigations/:id/findings/:finding/review', handle(async (req, res, c) => {
    exact(req.body, ['digest', 'source_revision', 'status', 'reason']);
    const reason = text(req.body.reason, 1000), target = req.body.status;
    if (!reviewers.has(c.role) || !statuses.includes(target) || target === 'UNVERIFIED') throw new DeskError(403, 'An authorised independent reviewer and explicit review status are required.');
    // Revision excludes this finding's initial insertion, but includes every
    // other current finding. Immutable exact text is never accepted from client.
    const get = (s: DeskState) => { const v = c.inv(s, req.params.id), f = v.findings.find((f: any) => f.id === req.params.finding); if (!f) throw new DeskError(404, 'Finding not found.'); const without = { ...v, findings: v.findings.filter((x: any) => x.id !== f.id) }; if (f.created_by === c.actor || f.status !== 'UNVERIFIED' || f.expires_at <= now() || f.digest !== req.body.digest || f.source_revision !== req.body.source_revision || c.revision(without) !== f.source_revision) throw new DeskError(409, 'Review is self-authored, stale, expired, changed or already recorded. Regenerate against current sources.'); return { v, f }; };
    const reviewKey = `${c.scope}:${req.params.id}:${req.params.finding}`;
    if (busy.has(reviewKey)) throw new DeskError(409, 'Review in progress.'); busy.add(reviewKey);
    try {
      c.tx('finding.review.requested', req.params.id, (s: DeskState) => { get(s); return null; });
      const principal = { product: 'claimtrace', actor: 'claim-reviewer', userRef: hash(c.actor) };
      let applied = false;
      const ai = createIntelligence({ product: 'claimtrace', providers: [], store: { async getItem() { throw Error('QUEUE_DISABLED'); }, async setItem() { throw Error('QUEUE_DISABLED'); } },
        approve: async () => { c.check(); return c.tx('finding.review.bound', req.params.id, (s: DeskState) => { get(s); return true; }); },
        auditSink: { async append(entry) { c.tx('sdk.review.audit', req.params.id, (s: DeskState) => {
          if (!applied) get(s);
          else { const v = c.inv(s, req.params.id), f = v.findings.find((x: any) => x.id === req.params.finding); if (!f || f.review?.reviewer !== c.actor || f.review?.target !== target || f.digest !== req.body.digest || f.status !== 'REVIEW_PENDING_AUDIT' || c.revision({ ...v, findings: v.findings.filter((x: any) => x.id !== f.id) }) !== f.source_revision) throw new DeskError(409, 'Review outcome requires reconciliation.'); if (entry.outcome === 'ok') { f.status = target; f.review.audit_complete = true; } }
          deskEvent(s, c.actor, 'sdk.entry', req.params.id, { entry, finding_id: req.params.finding, digest: req.body.digest, source_revision: req.body.source_revision, target, reason_digest: hash(reason) }); return null; }); } },
      });
      // Strict SDK gate is used conservatively even though this approves only
      // an investigation finding, NEVER a claim rejection/hold/payment.
      ai.registerTool({ id: 'record_claim_decision', description: 'Record independent review of this exact investigation finding, not a claim decision', dataClass: 'evidence', claimDecision: true, args: {}, async run() { c.check(); const out = c.tx('finding.review.applied', req.params.id, (s: DeskState) => { const { f } = get(s); f.status = 'REVIEW_PENDING_AUDIT'; f.review = { reviewer: c.actor, target, audit_complete: false, reason, at: new Date(now()).toISOString(), digest: f.digest, source_revision: f.source_revision }; return f; }); applied = true; return out; } });
      await ai.tools.invoke(principal, 'record_claim_decision', {}); c.check();
      const result = c.tx('finding.review.receipt', req.params.id, (s: DeskState) => c.inv(s, req.params.id).findings.find((f: any) => f.id === req.params.finding));
      res.json({ finding: result, claim_decision: false, financial_effect: false });
    } finally { busy.delete(reviewKey); }
  }));
  router.post('/investigations/:id/documents', handle(async (req, res, c) => {
    exact(req.body, ['filename', 'base64', 'expected_sha256']); const filename = text(req.body.filename, 120).replace(/[^A-Za-z0-9._-]/g, '_');
    if (typeof req.body.base64 !== 'string' || req.body.base64.length > 1400000 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(req.body.base64)) throw new DeskError(400, 'Invalid document encoding or size.');
    const bytes = Buffer.from(req.body.base64, 'base64'); if (!bytes.length || bytes.length > 1024 * 1024 || hash(bytes) !== req.body.expected_sha256) throw new DeskError(400, 'Document integrity/size mismatch.');
    c.tx('document.processing.started', req.params.id, (s: DeskState) => { if (c.inv(s, req.params.id).documents.length >= 8) throw new DeskError(413, 'Document limit reached.'); return null; });
    let extracted: string, processing: unknown;
    // Record what the document IS and what it says, next to the edit scan:
    // type + extracted fields + within-document findings (ID checksum/birth
    // date, printed-vs-encoded birth date, invoice line maths).
    const extractionOf = (text: string) => { const doc = extractDocument(text); return { type: doc.type, fields: doc.values, findings: extractionFindings(doc, filename) }; };
    if (bytes.subarray(0, 5).toString() === '%PDF-') { extracted = await extractDeskPdf(bytes, c.signal); processing = { ...scanPdfForEdits(bytes), extraction: extractionOf(extracted) }; }
    else if (/\.txt$/i.test(filename)) { extracted = new TextDecoder('utf-8', { fatal: true }).decode(bytes); processing = { engine: 'UTF-8 text decoder', observations: [], extraction: extractionOf(extracted) }; }
    else throw new DeskError(415, 'This desk currently accepts text-layer PDF and UTF-8 .txt originals. Use the existing Document Intelligence module for reviewed OCR; no fake OCR result is supplied.');
    c.check(); if (extracted.length > 64000) throw new DeskError(413, 'Extracted document exceeds review limit.');
    const record = c.tx('document.preserved', req.params.id, (s: DeskState) => { const v = c.inv(s, req.params.id); if (v.documents.length >= 8) throw new DeskError(413, 'Document limit reached.'); const d = { id: id(), filename, sha256: hash(bytes), bytes: bytes.toString('base64'), ingested_at: new Date(now()).toISOString(), collected_by: c.actor, source: 'authorised investigator upload', evidence_class: 'original_evidence', extracted_information: extracted, processing_history: [{ at: new Date(now()).toISOString(), engine: 'existing PDF.js / document-forensics rules or UTF-8', result: processing }], verification: 'UNVERIFIED' }; v.documents.push(d); return d; }); const { bytes: _bytes, ...metadata } = record; res.status(201).json(metadata);
  }));
  router.get('/investigations/:id/documents/:document/original', handle((req, res, c) => {
    const d = c.tx('document.original.read', req.params.id, (s: DeskState) => { const d = c.inv(s, req.params.id).documents.find((d: any) => d.id === req.params.document); if (!d || hash(Buffer.from(d.bytes, 'base64')) !== d.sha256) throw new DeskError(404, 'Original unavailable or integrity failed.'); return d; });
    res.setHeader('Content-Type', 'application/octet-stream'); res.setHeader('Content-Disposition', `attachment; filename="${d.filename}"`); res.send(Buffer.from(d.bytes, 'base64'));
  }));
  router.post('/captures', handle((req, res, c) => {
    exact(req.body, ['capture_id', 'binding', 'investigation_id', 'note', 'digest']);
    if (!/^[a-f0-9-]{36}$/.test(req.body.capture_id) || req.body.binding !== c.binding) throw new DeskError(409, 'Capture belongs to a different signed-in scope.');
    const note = text(req.body.note, 2000), digest = captureDigest(c.binding, req.body.investigation_id, note);
    if (digest !== req.body.digest) throw new DeskError(400, 'Capture digest mismatch.');
    res.json(c.tx('capture.received', req.body.investigation_id, (s: DeskState) => {
      const key = c.actor + ':' + req.body.capture_id, old = s.captures[key];
      if (old) { if (old.digest !== digest) throw new DeskError(409, 'Capture id reused with different content.'); return old; }
      if (Object.keys(s.captures).length >= 2000) throw new DeskError(413, 'Capture receipt capacity reached.');
      const v = c.inv(s, req.body.investigation_id); if (v.notes.length >= 500) throw new DeskError(413, 'Investigation note limit reached.'); const receipt = { capture_id: req.body.capture_id, binding: c.binding, digest, received_at: new Date(now()).toISOString() };
      v.notes.push({ id: req.body.capture_id, note, actor: c.actor, at: receipt.received_at, evidence_class: 'field_capture_unverified' }); s.captures[key] = receipt; return receipt;
    }));
  }));
  router.get('/captures/:capture', handle((req, res, c) => res.json(c.tx('capture.reconciled', req.params.capture, (s: DeskState) => { const receipt = s.captures[c.actor + ':' + req.params.capture]; if (!receipt) throw new DeskError(404, 'No receipt recorded for this capture.'); return receipt; }))));
  router.get('/investigations/:id/report', handle((req, res, c) => res.json(c.tx('report.exported', req.params.id, (s: DeskState) => { const v = c.inv(s, req.params.id); return { title: 'ClaimTrace evidence-led investigation report', generated_at: new Date(now()).toISOString(), ...summary(v), linked_host_evidence: hostEvidence(v), analysis: analyseClaim(c.claim(v.claim_id), deps.store.getSnapshot().claims_preview), audit: s.events.filter((e: any) => e.object === v.id), limitations: ['Hash proves integrity since preservation, not authenticity or truth.', 'A username match is a lead, not identity verification.', 'Risk indicators are not findings of fraud. No automatic claim rejection, delay or repudiation.', 'No prevention, recovered cash or verified savings recorded by this desk. Use the existing independently approved financial ledger.'] }; }))));
  router.delete('/investigations/:id', handle((req, res, c) => { if (c.role !== 'compliance' && c.role !== 'insurer_admin') throw new DeskError(403, 'Compliance retention authority required.'); res.json(c.tx('investigation.purged', req.params.id, (s: DeskState) => { const v = Object.hasOwn(s.investigations, req.params.id) ? s.investigations[req.params.id] : undefined; if (!v) throw new DeskError(404, 'Investigation not found.'); delete s.investigations[req.params.id]; return { purged: true, retained: 'Minimal audit/anti-replay receipts only; backup retention is a separate operator responsibility.' }; })); }));
  return router;
}
export function analyseClaim(claim: any, claims: any[]) {
  const timeline = [['Policy inception', claim.policy_inception_date], ['Insured event', claim.date_of_death], ['Claim submitted', claim.submitted_at]].map(([label, at]) => ({ label, at: typeof at === 'string' ? at : null, evidence_class: 'extracted_information', limitation: 'Missing source dates are unknown, never reconstructed from claim submission.' }));
  const fields = ['policy_ref', 'certifier_cluster_id', 'parlour_name'];
  const links = claims.filter(c => c.claim_id !== claim.claim_id).flatMap(c => fields.filter(f => claim[f] && c[f] === claim[f]).map(field => ({ from: claim.claim_id, to: c.claim_id, field, evidence_class: 'possible_relationship', innocent_explanation: 'Shared providers and household policies can be legitimate. Verify original records.' })));
  return { timeline, links: links.slice(0, 100), indicators: [...(claim.inception_to_death_days >= 0 && claim.inception_to_death_days < 30 ? [{ reason: 'Short recorded inception-to-event interval', source: 'claim.inception_to_death_days', innocent_explanation: 'A short interval can be legitimate; verify dates and cover terms.' }] : []), ...(claim.living_person_signal ? [{ reason: 'Recorded living-person signal requires corroboration', source: 'claim.living_person_signal', innocent_explanation: 'Source records may be mistaken, stale or relate to another person.' }] : [])], financial: { suspected_exposure_zar: claim.claim_amount, held_pending_review_zar: null, fraud_established_zar: null, cash_recovered_zar: null, verified_saved_zar: null, authority: 'Existing host claim amount only; unknown outcomes are null, never inferred savings.' }, automatic_adverse_action: false, protected_attributes_used: false };
}

let documentsRunning = 0;
async function extractDeskPdf(bytes: Buffer, signal: AbortSignal): Promise<string> {
  if (documentsRunning >= 1) throw new DeskError(429, 'A document is already processing.');
  documentsRunning++;
  let child: ChildProcess | undefined, timer: ReturnType<typeof setTimeout> | undefined, stop: (() => void) | undefined;
  try {
    // Separate process: a parser heap/native crash cannot terminate Express.
    child = fork(new URL('./forensicDocumentWorker.mjs', import.meta.url), [], { execArgv: [`--max-old-space-size=${Math.min(384, workerHeapMb())}`], serialization: 'advanced', stdio: ['ignore', 'ignore', 'ignore', 'ipc'], env: { PATH: process.env.PATH ?? '/usr/bin:/bin' } });
    return await new Promise<string>((resolve, reject) => {
      stop = () => { reject(new DeskError(503, 'Document processing cancelled or timed out. No extraction claimed.')); child?.kill('SIGKILL'); };
      signal.addEventListener('abort', stop, { once: true }); timer = setTimeout(stop, 15000);
      child!.once('message', (result: any) => result.ok && typeof result.text === 'string' ? resolve(result.text) : reject(new DeskError(422, 'PDF extraction unavailable; scanned files need reviewed OCR.')));
      child!.once('error', () => reject(new DeskError(422, 'PDF processing failed.')));
      child!.once('exit', () => reject(new DeskError(422, 'PDF parser stopped.')));
      child!.send({ bytes }); if (signal.aborted) stop();
    });
  } finally { clearTimeout(timer); if (stop) signal.removeEventListener('abort', stop); child?.kill('SIGKILL'); documentsRunning--; }
}
