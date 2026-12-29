import React, { useEffect, useMemo, useState } from 'react';
import { authHeader } from '../lib/auth/clientAuth';
import type { ClaimPreviewRecord, RoleId } from '../lib/engine/types';
import * as D from '../lib/engine/docForensics';
import {
  inspectImageForensics,
  summarizeImageForensics,
  type ImageForensicsResult,
} from '../lib/engine/imageForensics';
import {
  buildClaimDocumentHighlights,
  locatePdfDiscrepancyRegions,
  type DocumentHighlightRegion,
} from '../lib/engine/documentHighlights';
import {
  findFuzzyCrossClaimLeads,
  type ClaimEntityRecord,
  type FuzzyCrossClaimLead,
} from '../lib/engine/fuzzyEntityMatch';
import {
  findSimilarNarrativesLexical,
  NARRATIVE_SIMILARITY_NOTE,
  type ClaimNarrativeDoc,
  type SimilarNarrativeLead,
} from '../lib/engine/narrativeSimilarity';
import { DocumentHighlightViewer } from './DocumentHighlightViewer';

export interface ClaimInvestigationPanelProps {
  claimRef: string;
  activeRole: RoleId;
  documents: Array<{ doc_id: string; kind: string; title: string; discrepancy: string | null }>;
  previewClaims: ClaimPreviewRecord[];
  claimDeathDate?: string | null;
  claimSubmittedAt?: string | null;
  onNavigate: (path: string) => void;
}

interface ServerInvestigationData {
  narrative_engine: 'minilm_onnx' | 'deterministic_lexical_shingle';
  similar_narratives: SimilarNarrativeLead[];
  fuzzy_entity_leads: FuzzyCrossClaimLead[];
  document_highlights: DocumentHighlightRegion[];
  image_forensics: Array<{
    evidence_id: string;
    filename: string;
    summary: ReturnType<typeof summarizeImageForensics>;
  }>;
}

const ENTITY_KIND_LABEL: Record<FuzzyCrossClaimLead['entity_kind'], string> = {
  funeral_parlour: 'Funeral parlour near-match',
  doctor: 'Practitioner near-match',
  address: 'SA street / stand near-match',
  person_name: 'Party name spelling similarity',
};

function buildLocalNarrative(c: ClaimPreviewRecord): string {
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

export const ClaimInvestigationPanel: React.FC<ClaimInvestigationPanelProps> = ({
  claimRef,
  activeRole,
  documents,
  previewClaims,
  claimDeathDate,
  claimSubmittedAt,
  onNavigate,
}) => {
  const [serverData, setServerData] = useState<ServerInvestigationData | null>(null);
  const [quickUpload, setQuickUpload] = useState<{
    filename: string;
    previewUrl: string | null;
    exif: ImageForensicsResult | null;
    highlights: DocumentHighlightRegion[];
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    setServerData(null);
    setQuickUpload((prev) => {
      if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
      return null;
    });

    const headers = authHeader();
    if (Object.keys(headers).length === 0) return () => { cancelled = true; };

    void fetch(`/api/v1/claim-investigation/${encodeURIComponent(claimRef)}`, {
      cache: 'no-store',
      headers: {
        ...headers,
        'x-nahashield-role': activeRole,
      },
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((json: ServerInvestigationData | null) => {
        if (!cancelled && json && Array.isArray(json.similar_narratives)) {
          setServerData(json);
        }
      })
      .catch(() => {
        /* Fallback to local tenant-scoped workspace computation below */
      });

    return () => {
      cancelled = true;
    };
  }, [claimRef, activeRole]);

  const localFallback = useMemo(() => {
    const entities: ClaimEntityRecord[] = previewClaims.map((c) => ({
      claim_ref: c.claim_id,
      funeral_parlour: c.parlour_name || null,
      doctor: c.certifier_cluster_id || null,
      addresses: [],
      person_names: c.deceased_alias ? [{ role: 'deceased', name: c.deceased_alias }] : [],
    }));
    const fuzzy = findFuzzyCrossClaimLeads(entities, { targetClaimRef: claimRef });

    const docs: ClaimNarrativeDoc[] = previewClaims
      .map((c) => ({
        doc_id: `clm:${c.claim_id}`,
        claim_ref: c.claim_id,
        source_kind: 'claim_narrative' as const,
        title: `Claim intake summary (${c.claim_id})`,
        text: buildLocalNarrative(c),
      }))
      .filter((d) => d.text.length >= 16);

    const narratives = findSimilarNarrativesLexical(docs, { targetClaimRef: claimRef });
    const highlights = buildClaimDocumentHighlights({ documents });
    return { fuzzy, narratives, highlights };
  }, [claimRef, previewClaims, documents]);

  const fuzzyLeads = serverData ? serverData.fuzzy_entity_leads : localFallback.fuzzy;
  const similarNarratives = serverData ? serverData.similar_narratives : localFallback.narratives;
  const engineLabel =
    serverData?.narrative_engine === 'minilm_onnx'
      ? 'Local ONNX MiniLM-L6-v2 (tenant-isolated)'
      : 'Deterministic lexical-shingle cosine (tenant-isolated)';

  const combinedHighlights = useMemo(() => {
    const base = serverData ? serverData.document_highlights : localFallback.highlights;
    if (!quickUpload) return base;
    return [...quickUpload.highlights, ...base];
  }, [serverData, localFallback.highlights, quickUpload]);

  async function onQuickInspectFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const buf = await file.arrayBuffer();
    const bytes = new Uint8Array(buf);
    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');

    if (isPdf) {
      const scan = D.scanPdfForEdits(bytes);
      const regions = locatePdfDiscrepancyRegions({
        pdfBytes: bytes,
        documentId: file.name,
        documentTitle: file.name,
        findings: scan.findings,
      });
      setQuickUpload((prev) => {
        if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
        return { filename: file.name, previewUrl: null, exif: null, highlights: regions };
      });
    } else {
      const exif = inspectImageForensics(bytes, {
        filename: file.name,
        claim_date_of_death: claimDeathDate ?? undefined,
        claim_submitted_at: claimSubmittedAt ?? undefined,
      });
      const summary = summarizeImageForensics(exif);
      const regions = buildClaimDocumentHighlights({
        documents: [],
        imageForensics: [{ evidence_id: 'local-upload', filename: file.name, summary }],
      });
      const previewUrl = URL.createObjectURL(file);
      setQuickUpload((prev) => {
        if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
        return { filename: file.name, previewUrl, exif, highlights: regions };
      });
    }
  }

  return (
    <section
      className="space-y-4"
      data-testid="claim-investigation-panel"
      aria-label="Investigative forensics and cross-claim leads"
    >
      {/* 1. Visual highlight regions + EXIF & editing-trace inspector */}
      <div className="v2-card v2-pad" data-testid="claim-doc-highlights">
        <h2>Visual document &amp; photo forensics</h2>
        <p className="v2-muted">
          Highlights show where a recorded discrepancy or file-header trace sits without altering the original file. Every lead requires human source confirmation.
        </p>

        <div style={{ margin: '10px 0 14px' }}>
          <label className="v2-btn v2-btn-sm" style={{ cursor: 'pointer', display: 'inline-block' }}>
            Inspect a PDF or photo on this claim (read-only)
            <input
              type="file"
              accept="application/pdf,image/jpeg,image/png,image/webp"
              data-testid="claim-quick-forensics-input"
              onChange={(ev) => void onQuickInspectFile(ev)}
              style={{ display: 'none' }}
            />
          </label>
          {quickUpload && (
            <span className="v2-muted" style={{ marginLeft: '10px', fontSize: '12px' }}>
              Inspecting <strong>{quickUpload.filename}</strong>
            </span>
          )}
        </div>

        {quickUpload?.exif && (
          <div
            className="v2-note"
            data-testid="claim-quick-exif-summary"
            style={{ marginBottom: '12px' }}
          >
            <strong>EXIF &amp; container check ({quickUpload.exif.container.toUpperCase()}):</strong>{' '}
            Camera:{' '}
            {[quickUpload.exif.camera_make, quickUpload.exif.camera_model]
              .filter(Boolean)
              .join(' ') || 'none recorded'}{' '}
            · Software: {quickUpload.exif.software || 'none recorded'} · Captured:{' '}
            {quickUpload.exif.captured_at || 'not recorded'} · Modified:{' '}
            {quickUpload.exif.modified_at || 'not recorded'}
            {quickUpload.exif.editing_software_detected.length > 0
              ? ` · Editing software trace: ${quickUpload.exif.editing_software_detected.join(', ')}`
              : ''}
            {quickUpload.exif.screenshot_markers.length > 0
              ? ` · Screen-capture marker: ${quickUpload.exif.screenshot_markers.join(', ')}`
              : ''}
            {quickUpload.exif.metadata_stripped
              ? ' · EXIF stripped (common after messaging-app re-compression)'
              : ''}
            {quickUpload.exif.findings.map((f) => (
              <div key={f.finding_id} style={{ marginTop: '6px' }}>
                • {f.summary} <em>Innocent cause to check:</em> {f.innocent_explanations[0]}
              </div>
            ))}
          </div>
        )}

        <DocumentHighlightViewer
          regions={combinedHighlights}
          previewImageUrl={quickUpload?.previewUrl ?? null}
          emptyMessage="No flagged document regions on this claim pack yet. Use the button above to inspect any PDF or photo for page discrepancies and EXIF traces."
        />
      </div>

      {/* 2. Fuzzy cross-claim entity & SA address near-matches */}
      <div className="v2-card v2-pad" data-testid="claim-fuzzy-leads">
        <h2>Cross-claim fuzzy entity &amp; address near-matches</h2>
        <p className="v2-muted">
          Catches spelling variants, transposed characters and SA street/stand abbreviations across this insurer&apos;s claims that exact matching skips. Name similarity alone never merges two people.
        </p>
        {fuzzyLeads.length === 0 ? (
          <p className="v2-muted" style={{ marginTop: '8px' }}>
            No fuzzy provider, address or spelling near-matches found for {claimRef} in this workspace.
          </p>
        ) : (
          <div className="v2-checks" style={{ marginTop: '10px' }}>
            {fuzzyLeads.map((lead) => {
              const otherRef = lead.claim_refs.find((r) => r !== claimRef) ?? lead.claim_refs[0];
              return (
                <div key={lead.lead_id} className="v2-check" data-testid={`fuzzy-lead-${lead.lead_id}`}>
                  <div>
                    <div className="v2-check-head">
                      <strong>{ENTITY_KIND_LABEL[lead.entity_kind]}</strong>
                      <span className="v2-mono">
                        {Math.round(lead.similarity * 100)}% similarity · {lead.edit_distance} edit
                        {lead.edit_distance === 1 ? '' : 's'}
                      </span>
                    </div>
                    <p>{lead.why_flagged}</p>
                    <p className="v2-muted">
                      <strong>Innocent explanation:</strong> {lead.innocent_explanation}
                    </p>
                    <p className="v2-check-verify">
                      <strong>Next human check:</strong> {lead.next_human_step}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="v2-btn v2-btn-sm"
                    onClick={() => onNavigate(`/case-workspace?claim=${encodeURIComponent(otherRef)}`)}
                  >
                    Open {otherRef}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 3. Tenant-isolated cross-claim narrative similarity */}
      <div className="v2-card v2-pad" data-testid="claim-similar-narratives">
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
          <h2 style={{ margin: 0 }}>Similar narratives in this insurer&apos;s claims</h2>
          <span className="v2-mono" style={{ fontSize: '12px' }}>
            {engineLabel}
          </span>
        </div>
        <p className="v2-note" style={{ marginTop: '8px' }}>
          {NARRATIVE_SIMILARITY_NOTE}
        </p>
        {similarNarratives.length === 0 ? (
          <p className="v2-muted" style={{ marginTop: '8px' }}>
            No closely worded claim or evidence narratives above threshold for {claimRef} in this workspace.
          </p>
        ) : (
          <div className="v2-checks" style={{ marginTop: '10px' }}>
            {similarNarratives.map((item) => (
              <div
                key={item.lead_id}
                className="v2-check"
                data-testid={`similar-narrative-${item.other_claim_ref}`}
              >
                <div>
                  <div className="v2-check-head">
                    <strong>
                      {item.other_claim_ref} · {item.other_source_title}
                    </strong>
                    <span className="v2-mono">
                      Cosine {item.similarity.toFixed(2)}
                    </span>
                  </div>
                  <p style={{ margin: '4px 0' }}>{item.other_excerpt}</p>
                  {item.shared_phrases.length > 0 && (
                    <p className="v2-muted" style={{ fontSize: '12px' }}>
                      <strong>Shared phrasing:</strong> {item.shared_phrases.join(' · ')}
                      {item.other_content_sha256
                        ? ` · Source SHA-256 ${item.other_content_sha256.slice(0, 12)}…`
                        : ''}
                    </p>
                  )}
                  <p className="v2-muted">
                    <strong>Innocent explanation:</strong> {item.innocent_explanation}
                  </p>
                  <p className="v2-check-verify">
                    <strong>Next human check:</strong> {item.next_human_step}
                  </p>
                </div>
                <button
                  type="button"
                  className="v2-btn v2-btn-sm"
                  onClick={() =>
                    onNavigate(`/case-workspace?claim=${encodeURIComponent(item.other_claim_ref)}`)
                  }
                >
                  Open {item.other_claim_ref}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
};
