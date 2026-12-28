import React, { useState } from 'react';
import type { DocumentHighlightRegion } from '../lib/engine/documentHighlights';

export interface DocumentHighlightViewerProps {
  regions: DocumentHighlightRegion[];
  previewImageUrl?: string | null;
  emptyMessage?: string;
}

const PRECISION_LABEL: Record<DocumentHighlightRegion['precision'], string> = {
  exact_pdf_stream: 'Exact PDF text stream position',
  section_band: 'Document section band',
  metadata_header: 'File header / trailer metadata',
};

const SEVERITY_LABEL: Record<DocumentHighlightRegion['severity'], string> = {
  priority_review: 'Priority human review',
  review: 'Human review lead',
  info: 'Context note',
};

export const DocumentHighlightViewer: React.FC<DocumentHighlightViewerProps> = ({
  regions,
  previewImageUrl,
  emptyMessage = 'No highlighted document regions on this selection.',
}) => {
  const [selectedId, setSelectedId] = useState<string | null>(regions[0]?.region_id ?? null);

  if (regions.length === 0) {
    return (
      <p className="v2-muted" data-testid="doc-highlight-empty">
        {emptyMessage}
      </p>
    );
  }

  const active =
    regions.find((r) => r.region_id === selectedId) ?? regions[0];
  const docRegions = regions.filter(
    (r) => r.document_id === active.document_id && r.page === active.page,
  );

  const distinctDocs = Array.from(
    new Map(regions.map((r) => [r.document_id, r])).values(),
  );

  return (
    <div
      className="space-y-3"
      data-testid="doc-highlight-viewer"
      aria-label="Flagged document highlight regions"
    >
      {distinctDocs.length > 1 && (
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Documents with highlighted regions">
          {distinctDocs.map((d) => {
            const count = regions.filter((r) => r.document_id === d.document_id).length;
            const isCurrent = d.document_id === active.document_id;
            return (
              <button
                key={d.document_id}
                type="button"
                role="tab"
                aria-selected={isCurrent}
                onClick={() => setSelectedId(d.region_id)}
                className="v2-btn v2-btn-sm"
                style={
                  isCurrent
                    ? { fontWeight: 700, borderColor: '#b45309' }
                    : undefined
                }
              >
                {d.document_title} ({count})
              </button>
            );
          })}
        </div>
      )}

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(240px, 320px) minmax(0, 1fr)',
          gap: '1rem',
          alignItems: 'start',
        }}
      >
        {/* Left: visual page / image sheet with interactive highlight boxes (original file untouched) */}
        <div
          data-testid="doc-highlight-page"
          style={{
            position: 'relative',
            width: '100%',
            aspectRatio: '210 / 297',
            borderRadius: '8px',
            border: '1px solid rgba(148, 163, 184, 0.45)',
            background: '#f8fafc',
            color: '#0f172a',
            overflow: 'hidden',
            boxShadow: 'inset 0 0 0 1px rgba(15, 23, 42, 0.05)',
          }}
        >
          {previewImageUrl ? (
            <img
              src={previewImageUrl}
              alt={`Preview of ${active.document_title}`}
              style={{ width: '100%', height: '100%', objectFit: 'contain' }}
            />
          ) : (
            <div style={{ padding: '12px 14px', fontSize: '11px', userSelect: 'none' }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  borderBottom: '1px solid #cbd5e1',
                  paddingBottom: '6px',
                  marginBottom: '10px',
                  fontWeight: 600,
                }}
              >
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {active.document_title}
                </span>
                <span style={{ fontFamily: 'monospace', color: '#475569' }}>
                  p.{active.page}
                </span>
              </div>
              {/* Schematic document structure guides */}
              <div style={{ display: 'grid', gap: '10px', opacity: 0.38 }}>
                <div style={{ height: '10px', width: '58%', background: '#94a3b8', borderRadius: '3px' }} />
                <div style={{ height: '8px', width: '85%', background: '#cbd5e1', borderRadius: '3px' }} />
                <div style={{ height: '8px', width: '74%', background: '#cbd5e1', borderRadius: '3px' }} />
                <div style={{ height: '28px', width: '92%', border: '1px dashed #94a3b8', borderRadius: '4px', marginTop: '8px' }} />
                <div style={{ height: '8px', width: '88%', background: '#cbd5e1', borderRadius: '3px', marginTop: '8px' }} />
                <div style={{ height: '8px', width: '66%', background: '#cbd5e1', borderRadius: '3px' }} />
                <div style={{ height: '32px', width: '92%', border: '1px dashed #94a3b8', borderRadius: '4px', marginTop: '8px' }} />
                <div style={{ height: '8px', width: '52%', background: '#cbd5e1', borderRadius: '3px', marginTop: '14px' }} />
              </div>
              <div
                style={{
                  position: 'absolute',
                  bottom: '6px',
                  left: '10px',
                  right: '10px',
                  fontSize: '10px',
                  color: '#475569',
                }}
              >
                Read-only overlay · Retained original bytes are never modified
              </div>
            </div>
          )}

          {docRegions.map((reg) => {
            const isSelected = reg.region_id === active.region_id;
            const borderCol =
              reg.severity === 'priority_review'
                ? '#b91c1c'
                : reg.severity === 'review'
                  ? '#b45309'
                  : '#1d4ed8';
            const fillCol =
              reg.severity === 'priority_review'
                ? 'rgba(185, 28, 28, 0.16)'
                : reg.severity === 'review'
                  ? 'rgba(180, 83, 9, 0.16)'
                  : 'rgba(29, 78, 216, 0.12)';
            return (
              <button
                key={reg.region_id}
                type="button"
                data-testid={`doc-highlight-box-${reg.badge_number}`}
                aria-label={`Region ${reg.badge_number}: ${reg.label} (${SEVERITY_LABEL[reg.severity]})`}
                aria-pressed={isSelected}
                onClick={() => setSelectedId(reg.region_id)}
                style={{
                  position: 'absolute',
                  left: `${(reg.box.x * 100).toFixed(1)}%`,
                  top: `${(reg.box.y * 100).toFixed(1)}%`,
                  width: `${(reg.box.width * 100).toFixed(1)}%`,
                  height: `${(reg.box.height * 100).toFixed(1)}%`,
                  border: `${isSelected ? 2.5 : 1.5}px ${reg.precision === 'exact_pdf_stream' ? 'solid' : 'dashed'} ${borderCol}`,
                  background: fillCol,
                  borderRadius: '4px',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'flex-start',
                  justifyContent: 'flex-start',
                  padding: '2px',
                  boxShadow: isSelected ? `0 0 0 2px rgba(15, 23, 42, 0.25)` : 'none',
                }}
              >
                <span
                  style={{
                    background: borderCol,
                    color: '#ffffff',
                    fontSize: '10px',
                    fontWeight: 700,
                    lineHeight: 1.2,
                    padding: '1px 5px',
                    borderRadius: '3px',
                  }}
                >
                  #{reg.badge_number}
                </span>
              </button>
            );
          })}
        </div>

        {/* Right: structured region details & selector */}
        <div className="space-y-2">
          <div className="flex flex-wrap gap-1.5">
            {regions.map((r) => {
              const isSelected = r.region_id === active.region_id;
              return (
                <button
                  key={r.region_id}
                  type="button"
                  data-testid={`doc-highlight-pill-${r.badge_number}`}
                  onClick={() => setSelectedId(r.region_id)}
                  className="v2-btn v2-btn-sm"
                  style={isSelected ? { fontWeight: 700 } : undefined}
                >
                  #{r.badge_number} · {r.label}
                </button>
              );
            })}
          </div>

          <div
            className="v2-card v2-pad"
            data-testid="doc-highlight-detail"
            style={{ margin: 0 }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
              <strong>
                Region #{active.badge_number}: {active.label}
              </strong>
              <span className="v2-mono" style={{ fontSize: '12px' }}>
                {SEVERITY_LABEL[active.severity]} · {PRECISION_LABEL[active.precision]}
              </span>
            </div>
            <p style={{ margin: '8px 0 6px' }}>{active.why_flagged}</p>
            <dl style={{ display: 'grid', gap: '6px', fontSize: '12.5px', margin: 0 }}>
              <div>
                <dt style={{ fontWeight: 600 }}>Document &amp; page</dt>
                <dd style={{ margin: 0 }}>
                  {active.document_title} ({active.document_id}) · Page {active.page}
                </dd>
              </div>
              <div>
                <dt style={{ fontWeight: 600 }}>What was compared</dt>
                <dd style={{ margin: 0 }}>{active.what_was_compared}</dd>
              </div>
              <div>
                <dt style={{ fontWeight: 600 }}>Detection method</dt>
                <dd style={{ margin: 0 }}>{active.model_or_rule}</dd>
              </div>
              <div>
                <dt style={{ fontWeight: 600 }}>Innocent explanation to check first</dt>
                <dd style={{ margin: 0 }}>{active.innocent_explanation}</dd>
              </div>
              <div>
                <dt style={{ fontWeight: 600 }}>Next human step</dt>
                <dd style={{ margin: 0 }}>{active.next_human_step}</dd>
              </div>
            </dl>
          </div>
        </div>
      </div>
    </div>
  );
};
