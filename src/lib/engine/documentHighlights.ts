// Visual highlight regions for flagged document and image discrepancies.
// Maps PDF text-positioning streams, incremental-update blocks, image header
// traces and claim-document discrepancies onto normalized page coordinates
// (0..1) so investigators can see WHERE an inconsistency sits, alongside what
// was compared, innocent explanations and the next human verification step.

import type { DocumentFinding } from './docForensics';
import type { ImageForensicsSummary } from './imageForensics';

export type HighlightPrecision =
  | 'exact_pdf_stream'
  | 'section_band'
  | 'metadata_header';

export interface DocumentHighlightRegion {
  region_id: string;
  document_id: string;
  document_title: string;
  page: number;
  /** Normalized 0..1 coordinates from top-left of the page or image. */
  box: { x: number; y: number; width: number; height: number };
  precision: HighlightPrecision;
  severity: 'info' | 'review' | 'priority_review';
  badge_number: number;
  label: string;
  what_was_compared: string;
  why_flagged: string;
  model_or_rule: string;
  innocent_explanation: string;
  next_human_step: string;
}

const clamp01 = (n: number) => Math.max(0.02, Math.min(0.96, n));

interface PdfPlacedText {
  page: number;
  text: string;
  xNorm: number;
  yNormTop: number;
  wNorm: number;
  hNorm: number;
}

/**
 * Parses uncompressed PDF content streams (`BT ... Td/Tm ... Tj/TJ ... ET`) and
 * `/MediaBox` dimensions to locate text strings on a page without external binaries.
 */
export function extractPdfPlacedText(pdfBytes: Uint8Array): PdfPlacedText[] {
  const raw = new TextDecoder('latin1').decode(pdfBytes);
  const mediaMatch = raw.match(/\/MediaBox\s*\[\s*(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)\s*\]/);
  const pageW = mediaMatch ? Math.max(100, Number(mediaMatch[3]) - Number(mediaMatch[1])) : 595;
  const pageH = mediaMatch ? Math.max(100, Number(mediaMatch[4]) - Number(mediaMatch[2])) : 842;

  const placed: PdfPlacedText[] = [];
  const pageBlocks = raw.split(/\/Type\s*\/Page\b/);
  const chunks = pageBlocks.length > 1 ? pageBlocks.slice(1) : [raw];

  chunks.forEach((chunk, idx) => {
    const page = idx + 1;
    const btMatches = chunk.matchAll(/BT([\s\S]{1,8000}?)ET/g);
    for (const m of btMatches) {
      const block = m[1];
      let x = 72;
      let y = pageH - 120;
      const tm = block.match(/(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+Tm/);
      if (tm) {
        x = Number(tm[5]);
        y = Number(tm[6]);
      } else {
        const td = block.match(/(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+T[dD]/);
        if (td) {
          x = Number(td[1]);
          y = Number(td[2]);
        }
      }
      const literals = [...block.matchAll(/\(([^()]{1,200})\)/g)].map((lit) => lit[1]);
      const joined = literals.join(' ').trim();
      if (!joined) continue;

      const xNorm = clamp01(x / pageW);
      const yNormTop = clamp01(1 - y / pageH - 0.035);
      const wNorm = Math.min(1 - xNorm - 0.02, Math.max(0.18, Math.min(0.76, joined.length * 0.011)));
      placed.push({
        page,
        text: joined,
        xNorm,
        yNormTop,
        wNorm,
        hNorm: 0.055,
      });
    }
  });

  return placed;
}

/**
 * Maps PDF edit findings and optional target strings (mismatched dates, serials,
 * added fonts) onto visual highlight regions.
 */
export function locatePdfDiscrepancyRegions(params: {
  pdfBytes: Uint8Array;
  documentId: string;
  documentTitle: string;
  findings: DocumentFinding[];
  searchTerms?: string[];
}): DocumentHighlightRegion[] {
  const placed = extractPdfPlacedText(params.pdfBytes);
  const regions: DocumentHighlightRegion[] = [];
  let badge = 1;

  for (const f of params.findings) {
    const needles = [
      ...(params.searchTerms ?? []),
      typeof f.details?.document_date === 'string' ? f.details.document_date : '',
      typeof f.details?.serial_number === 'string' ? f.details.serial_number : '',
      typeof f.details?.creation_date === 'string' ? f.details.creation_date : '',
    ].filter((s) => s.length >= 3);

    const hit = placed.find((p) =>
      needles.some((n) => p.text.toLowerCase().includes(n.toLowerCase())),
    );

    if (hit) {
      regions.push({
        region_id: `${params.documentId}-r${badge}`,
        document_id: params.documentId,
        document_title: params.documentTitle,
        page: hit.page,
        box: { x: hit.xNorm, y: hit.yNormTop, width: hit.wNorm, height: hit.hNorm },
        precision: 'exact_pdf_stream',
        severity: f.severity,
        badge_number: badge,
        label: f.kind.replace(/_/g, ' '),
        what_was_compared: `Matched text "${hit.text.slice(0, 60)}" on page ${hit.page} against claim record`,
        why_flagged: f.summary,
        model_or_rule: `Deterministic PDF stream locator (${f.kind})`,
        innocent_explanation: f.innocent_explanations[0] ?? 'Clerical or scanning variation; confirm against the issuing record.',
        next_human_step: f.next_human_step,
      });
    } else {
      const isHeaderKind = f.kind === 'pdf_incremental_updates' || f.kind === 'pdf_date_mismatch';
      const bandIndex = (badge - 1) % 4;
      regions.push({
        region_id: `${params.documentId}-r${badge}`,
        document_id: params.documentId,
        document_title: params.documentTitle,
        page: 1,
        box: isHeaderKind
          ? { x: 0.06, y: 0.05 + bandIndex * 0.08, width: 0.88, height: 0.07 }
          : { x: 0.08, y: 0.24 + bandIndex * 0.14, width: 0.84, height: 0.1 },
        precision: isHeaderKind ? 'metadata_header' : 'section_band',
        severity: f.severity,
        badge_number: badge,
        label: f.kind.replace(/_/g, ' '),
        what_was_compared: isHeaderKind
          ? 'PDF file trailer (%%EOF layers) and Info dictionary dates'
          : 'Document field value vs. structured claim record',
        why_flagged: f.summary,
        model_or_rule: `Deterministic document check (${f.kind})`,
        innocent_explanation: f.innocent_explanations[0] ?? 'Scanning, form-filling or e-signature tools can produce this pattern.',
        next_human_step: f.next_human_step,
      });
    }
    badge += 1;
  }

  return regions;
}

/**
 * Builds visual highlight regions for a claim's attached documents and image
 * forensics leads so investigators can inspect where each discrepancy sits.
 */
export function buildClaimDocumentHighlights(params: {
  documents: Array<{
    doc_id: string;
    kind: string;
    title: string;
    discrepancy?: string | null;
  }>;
  imageForensics?: Array<{
    evidence_id: string;
    filename: string;
    summary: ImageForensicsSummary;
  }>;
}): DocumentHighlightRegion[] {
  const out: DocumentHighlightRegion[] = [];
  let badge = 1;

  for (const doc of params.documents) {
    if (!doc.discrepancy) continue;
    const lower = `${doc.kind} ${doc.discrepancy}`.toLowerCase();
    const box =
      /date|waiting|before|after|1663|cert/i.test(lower)
        ? { x: 0.08, y: 0.28, width: 0.84, height: 0.12 }
        : /bank|account|balance|amount|statement/i.test(lower)
          ? { x: 0.08, y: 0.48, width: 0.84, height: 0.14 }
          : /sign|stamp|doctor|parlour/i.test(lower)
            ? { x: 0.42, y: 0.68, width: 0.48, height: 0.14 }
            : { x: 0.08, y: 0.34, width: 0.84, height: 0.12 };

    out.push({
      region_id: `${doc.doc_id}-hl-${badge}`,
      document_id: doc.doc_id,
      document_title: doc.title,
      page: 1,
      box,
      precision: 'section_band',
      severity: 'review',
      badge_number: badge,
      label: `${doc.kind.replace(/_/g, ' ')} discrepancy`,
      what_was_compared: `${doc.title} (${doc.doc_id}) compared with structured claim facts`,
      why_flagged: doc.discrepancy,
      model_or_rule: 'Claim document cross-check rule',
      innocent_explanation:
        'Handwritten capture mistakes, amended certificates, or scanning artefacts can cause a field difference without wrongdoing.',
      next_human_step:
        'Open the retained original in the Evidence Vault and verify the highlighted section directly with the issuing source.',
    });
    badge += 1;
  }

  for (const img of params.imageForensics ?? []) {
    const s = img.summary;
    if (s.editing_software_detected.length > 0 || s.screenshot_markers.length > 0) {
      const tools = [...s.editing_software_detected, ...s.screenshot_markers].join(', ');
      out.push({
        region_id: `${img.evidence_id}-hl-${badge}`,
        document_id: img.evidence_id,
        document_title: img.filename,
        page: 1,
        box: { x: 0.05, y: 0.05, width: 0.9, height: 0.11 },
        precision: 'metadata_header',
        severity: s.editing_software_detected.length > 0 ? 'review' : 'info',
        badge_number: badge,
        label: s.editing_software_detected.length > 0 ? 'Editing software trace' : 'Screen-capture header',
        what_was_compared: `Binary EXIF / container header of ${img.filename}`,
        why_flagged: `Container metadata lists ${tools}${s.captured_at ? ` (captured ${s.captured_at})` : ''}.`,
        model_or_rule: 'Binary EXIF / PNG / WebP header inspector',
        innocent_explanation:
          'Phone gallery crops, scanner utilities and PDF/image exporters often write software headers onto genuine documents.',
        next_human_step:
          'Inspect the original image closely and ask for the unedited source document if text alignment or resolution looks inconsistent.',
      });
      badge += 1;
    }
  }

  return out;
}
