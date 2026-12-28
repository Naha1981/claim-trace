// Tenant-isolated claim investigation leads:
//   1. Cross-claim narrative similarity (uses neural MiniLM in server/semanticRetrieval.ts
//      when CLAIMTRACE_RETRIEVAL_ENABLED=true on synthetic workspaces per ADR-001, with
//      deterministic IDF + shingle cosine fallback otherwise).
//   2. Fuzzy cross-claim provider, SA address, and spelling near-matches.
//   3. Visual document & image EXIF highlight regions for the open claim.
//
// Strictly read-only, strictly scoped to one workspace/tenant, and strictly
// framed as leads for human verification — never a fraud, risk or truth score.

import express from 'express';
import { createHash } from 'node:crypto';
import { rateLimit } from 'express-rate-limit';
import { authUserOf } from './auth';
import {
  accessWithExtras,
  cleanExtraRoles,
  DEMO_ROLE_MAP,
  isSpecRole,
  type SpecRole,
} from './rbacMatrix';
import { loginRequired } from './loginPolicy';
import { insurerData, syntheticData } from './dataMode';
import { personKey } from './userRateLimit';
import { semanticIndex } from './semanticRetrieval';
import { SCENARIOS } from '../src/lib/engine/routing/scenarios';
import { claimDocuments } from '../src/lib/engine/routing/claimDocuments';
import type { ClaimPreviewRecord, EvidenceItemRecord } from '../src/lib/engine/types';
import type { ImageForensicsSummary } from '../src/lib/engine/imageForensics';
import {
  findFuzzyCrossClaimLeads,
  type ClaimEntityRecord,
  type FuzzyCrossClaimLead,
} from '../src/lib/engine/fuzzyEntityMatch';
import {
  extractSharedPhrases,
  findSimilarNarrativesLexical,
  NARRATIVE_SIMILARITY_NOTE,
  type ClaimNarrativeDoc,
  type SimilarNarrativeLead,
} from '../src/lib/engine/narrativeSimilarity';
import {
  buildClaimDocumentHighlights,
  type DocumentHighlightRegion,
} from '../src/lib/engine/documentHighlights';

export interface ClaimInvestigationDeps {
  workspace: () => string;
  claims: () => ClaimPreviewRecord[];
  evidence: () => EvidenceItemRecord[];
  scenarios?: (req: express.Request) => boolean;
  env?: NodeJS.ProcessEnv;
}

export interface ClaimInvestigationResponse {
  claim_ref: string;
  workspace_scope: 'tenant_isolated';
  generated_at: string;
  similarity_note: typeof NARRATIVE_SIMILARITY_NOTE;
  narrative_engine: 'minilm_onnx' | 'deterministic_lexical_shingle';
  similar_narratives: SimilarNarrativeLead[];
  fuzzy_entity_leads: FuzzyCrossClaimLead[];
  document_highlights: DocumentHighlightRegion[];
  image_forensics: Array<{
    evidence_id: string;
    filename: string;
    summary: ImageForensicsSummary;
  }>;
}

const sha256 = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');

function buildPreviewNarrative(c: ClaimPreviewRecord): string {
  const parts: string[] = [];
  if (c.dispute_reason) parts.push(c.dispute_reason);
  if (c.parlour_name) parts.push(`Funeral parlour ${c.parlour_name}`);
  if (c.voluntary_parlour_elected) parts.push('voluntary parlour election recorded on funeral claim');
  if (c.bi1663_box24_word_of_mouth) parts.push('death notification reported by word of mouth statement');
  if (c.dha_office_outlier) parts.push('death registration office outside ordinary catchment area');
  if (c.agent_churn_flag) parts.push('intermediary policy replacement and lapse pattern flagged');
  if (c.avs_r_status === 'MISMATCH') parts.push('beneficiary bank account holder mismatch on verification');
  if (c.inception_to_death_days <= 180) parts.push('short policy duration before reported death');
  return parts.join('; ');
}

export function claimInvestigationRoutes(deps: ClaimInvestigationDeps): express.Router {
  const r = express.Router();
  const env = deps.env ?? process.env;

  r.use(
    rateLimit({
      windowMs: 60_000,
      limit: 90,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      keyGenerator: personKey,
      message: {
        error: {
          code: 'RATE_LIMITED',
          message: 'Too many investigation queries. Wait a minute and try again.',
        },
      },
    }),
  );

  r.use((_req, res, next) => {
    if (!syntheticData(env) && !insurerData(env)) {
      return res.status(503).json({
        error: {
          code: 'DATA_MODE_INVALID',
          message: 'Unknown data mode.',
        },
      });
    }
    res.setHeader('Cache-Control', 'private, no-store');
    next();
  });

  function authorizeRead(req: express.Request, res: express.Response): boolean {
    const auth = authUserOf(req);
    if (auth && auth.via === 'token') {
      if (!isSpecRole(auth.user.role)) {
        res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Your role cannot access claim investigation leads.' } });
        return false;
      }
      const extras = cleanExtraRoles(auth.user.extra_roles);
      if (accessWithExtras(auth.user.role, extras, 'view_claim_indicators') === 'no') {
        res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Your role does not include claim book indicator access.' } });
        return false;
      }
      return true;
    }
    if (!loginRequired(env) && (env.CLAIMTRACE_DATA_MODE || 'synthetic') === 'synthetic') {
      const rawRole = String(req.header('x-nahashield-role') || 'head_of_forensics');
      const mapped = (DEMO_ROLE_MAP[rawRole] ?? (isSpecRole(rawRole) ? rawRole : 'investigator')) as SpecRole;
      if (accessWithExtras(mapped, [], 'view_claim_indicators') === 'no') {
        res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Selected role does not include claim book indicator access.' } });
        return false;
      }
      return true;
    }
    res.status(401).json({ error: { code: 'SIGN_IN_REQUIRED', message: 'Sign in to inspect cross-claim investigation leads.' } });
    return false;
  }

  r.get('/:claimRef', async (req, res) => {
    if (!authorizeRead(req, res)) return;

    const claimRef = String(req.params.claimRef ?? '').trim();
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(claimRef)) {
      return res.status(400).json({ error: { code: 'INVALID_CLAIM_REF', message: 'Invalid claim reference.' } });
    }

    const ws = deps.workspace();
    const previewClaims = deps.claims();
    const evidenceItems = deps.evidence();
    const includeScenarios = syntheticData(env) && (deps.scenarios ? deps.scenarios(req) : true);

    const foundPreview = previewClaims.find((c) => c.claim_id === claimRef);
    const foundScenario = includeScenarios
      ? SCENARIOS.find((s) => s.facts.claim_ref === claimRef)
      : undefined;

    if (!foundPreview && !foundScenario) {
      return res.status(404).json({
        error: {
          code: 'CLAIM_NOT_IN_WORKSPACE',
          message: 'That claim reference is not in this organisation workspace.',
        },
      });
    }

    // 1. Collect tenant-scoped entity records for fuzzy cross-claim matching
    const entityByClaim = new Map<string, ClaimEntityRecord>();
    for (const c of previewClaims) {
      entityByClaim.set(c.claim_id, {
        claim_ref: c.claim_id,
        funeral_parlour: c.parlour_name || null,
        doctor: c.certifier_cluster_id || null,
        addresses: [],
        person_names: c.deceased_alias
          ? [{ role: 'deceased', name: c.deceased_alias }]
          : [],
      });
    }
    if (includeScenarios) {
      for (const s of SCENARIOS) {
        if (!entityByClaim.has(s.facts.claim_ref)) {
          entityByClaim.set(s.facts.claim_ref, {
            claim_ref: s.facts.claim_ref,
            funeral_parlour: null,
            doctor: s.facts.certifier_cluster?.value ?? null,
            addresses: [],
            person_names: s.insured ? [{ role: 'insured', name: s.insured }] : [],
          });
        }
      }
    }

    const fuzzyLeads = findFuzzyCrossClaimLeads([...entityByClaim.values()], {
      targetClaimRef: claimRef,
    });

    // 2. Collect tenant-scoped narrative documents
    const narrativeDocs: ClaimNarrativeDoc[] = [];
    for (const c of previewClaims) {
      const text = buildPreviewNarrative(c);
      if (text.length >= 16) {
        narrativeDocs.push({
          doc_id: `clm:${c.claim_id}`,
          claim_ref: c.claim_id,
          source_kind: 'claim_narrative',
          title: `Claim intake summary (${c.claim_id})`,
          text,
          content_sha256: sha256(text),
        });
      }
    }
    if (includeScenarios) {
      for (const s of SCENARIOS) {
        const text = `${s.title}. ${s.note}`;
        narrativeDocs.push({
          doc_id: `scn:${s.facts.claim_ref}`,
          claim_ref: s.facts.claim_ref,
          source_kind: 'claim_narrative',
          title: `Claim routing summary (${s.facts.claim_ref})`,
          text,
          content_sha256: sha256(text),
        });
      }
    }
    for (const ev of evidenceItems) {
      if (!ev.case_ref || !entityByClaim.has(ev.case_ref)) continue;
      narrativeDocs.push({
        doc_id: `ev:${ev.evidence_id}`,
        claim_ref: ev.case_ref,
        source_kind: 'evidence_summary',
        title: ev.title,
        text: ev.content_summary,
        content_sha256: ev.sha256_content,
      });
    }

    // 3. Run MiniLM neural retrieval when enabled on synthetic workspaces (ADR-001),
    //    otherwise run deterministic IDF + shingle cosine comparator.
    let narrativeEngine: 'minilm_onnx' | 'deterministic_lexical_shingle' =
      'deterministic_lexical_shingle';
    let similarNarratives: SimilarNarrativeLead[] = [];

    const idx = syntheticData(env) ? semanticIndex(env) : null;
    const targetNarrativeDocs = narrativeDocs.filter((d) => d.claim_ref === claimRef);

    if (idx && targetNarrativeDocs.length > 0) {
      try {
        const safeTenantKey = ws.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 64) || 'default';
        await idx.index(
          safeTenantKey,
          narrativeDocs.map((doc) => ({
            source_type: 'synthetic' as const,
            source_id: doc.claim_ref,
            chunk_id: doc.doc_id,
            text: doc.text,
            provenance: {
              label: doc.title,
              evidence_sha256: doc.content_sha256,
            },
          })),
        );
        const queryText = targetNarrativeDocs.map((d) => d.text).join(' ').slice(0, 1500);
        const searchRes = await idx.search(safeTenantKey, queryText, { k: 8, minSimilarity: 0.42 });
        narrativeEngine = 'minilm_onnx';
        const docMap = new Map(narrativeDocs.map((d) => [d.doc_id, d]));
        const byOtherClaim = new Map<string, SimilarNarrativeLead>();
        let seq = 0;
        for (const hit of searchRes.hits) {
          if (!hit.source_id || hit.source_id === claimRef) continue;
          const matchedDoc = docMap.get(hit.chunk_id);
          if (!matchedDoc) continue;
          const prev = byOtherClaim.get(hit.source_id);
          if (prev && prev.similarity >= hit.similarity) continue;
          byOtherClaim.set(hit.source_id, {
            lead_id: `sim_nn_${(++seq).toString(36).padStart(3, '0')}`,
            claim_ref: claimRef,
            other_claim_ref: hit.source_id,
            source_title: targetNarrativeDocs[0].title,
            other_source_title: matchedDoc.title,
            excerpt: targetNarrativeDocs[0].text.slice(0, 220),
            other_excerpt: matchedDoc.text.slice(0, 220),
            similarity: hit.similarity,
            shared_phrases: extractSharedPhrases(queryText, matchedDoc.text),
            engine_mode: 'minilm_onnx',
            other_content_sha256: hit.provenance.content_sha256,
            note: NARRATIVE_SIMILARITY_NOTE,
            innocent_explanation:
              'Standard funeral-parlour, broker or hospital intake templates often produce closely worded descriptions across unrelated legitimate claims.',
            next_human_step:
              'Open both claim files and compare primary source documents, dates and attending practitioners rather than relying on narrative wording alone.',
          });
        }
        similarNarratives = [...byOtherClaim.values()]
          .sort((a, b) => b.similarity - a.similarity)
          .slice(0, 6);
      } catch {
        similarNarratives = findSimilarNarrativesLexical(narrativeDocs, {
          targetClaimRef: claimRef,
        });
      }
    } else {
      similarNarratives = findSimilarNarrativesLexical(narrativeDocs, {
        targetClaimRef: claimRef,
      });
    }

    // 4. Image EXIF forensics & visual document highlight regions for this claim
    const claimImageForensics = evidenceItems
      .filter((ev) => ev.case_ref === claimRef && ev.attachment_meta?.image_forensics)
      .map((ev) => ({
        evidence_id: ev.evidence_id,
        filename: ev.attachment_meta!.filename,
        summary: ev.attachment_meta!.image_forensics!,
      }));

    const attachedDocs = includeScenarios ? claimDocuments(claimRef) : [];
    const documentHighlights = buildClaimDocumentHighlights({
      documents: attachedDocs,
      imageForensics: claimImageForensics,
    });

    const payload: ClaimInvestigationResponse = {
      claim_ref: claimRef,
      workspace_scope: 'tenant_isolated',
      generated_at: new Date().toISOString(),
      similarity_note: NARRATIVE_SIMILARITY_NOTE,
      narrative_engine: narrativeEngine,
      similar_narratives: similarNarratives,
      fuzzy_entity_leads: fuzzyLeads,
      document_highlights: documentHighlights,
      image_forensics: claimImageForensics,
    };

    return res.json(payload);
  });

  return r;
}
