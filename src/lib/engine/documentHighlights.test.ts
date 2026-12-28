import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  buildClaimDocumentHighlights,
  extractPdfPlacedText,
  locatePdfDiscrepancyRegions,
} from './documentHighlights';
import { scanPdfForEdits } from './docForensics';
import {
  findSimilarNarrativesLexical,
  NARRATIVE_SIMILARITY_NOTE,
} from './narrativeSimilarity';
import { DocumentHighlightViewer } from '../../components/DocumentHighlightViewer';

test('extractPdfPlacedText and locatePdfDiscrepancyRegions map PDF text stream coordinates and incremental updates', () => {
  const samplePdf = new TextEncoder().encode(
    '%PDF-1.4\n' +
      '1 0 obj<</Type /Page /MediaBox [0 0 595 842] /Contents 2 0 R>>endobj\n' +
      '2 0 obj<<>>stream\n' +
      'BT 72 680 Td (Date of death: 2026-10-02 Serial DC-77120) Tj ET\n' +
      'endstream endobj\n' +
      '3 0 obj<</Producer (Sample Editor)/CreationDate (D:20261001090000)/ModDate (D:20261020150000)>>endobj\n' +
      'trailer<<>>\n%%EOF\n' +
      '4 0 obj<</ModDate (D:20261021120000)>>endobj\n%%EOF\n',
  );

  const placed = extractPdfPlacedText(samplePdf);
  assert.equal(placed.length, 1);
  assert.equal(placed[0].page, 1);
  assert.match(placed[0].text, /DC-77120/);

  const scan = scanPdfForEdits(samplePdf);
  const regions = locatePdfDiscrepancyRegions({
    pdfBytes: samplePdf,
    documentId: 'DOC-1',
    documentTitle: 'BI-1663 Notification',
    findings: scan.findings,
    searchTerms: ['DC-77120'],
  });

  assert.ok(regions.length >= 1);
  assert.equal(regions[0].precision, 'exact_pdf_stream');
  assert.ok(regions[0].box.x > 0 && regions[0].box.x < 1);
  assert.ok(regions[0].box.y > 0 && regions[0].box.y < 1);

  const html = renderToStaticMarkup(React.createElement(DocumentHighlightViewer, { regions }));
  assert.match(html, /data-testid="doc-highlight-viewer"/);
  assert.match(html, /Region #1/);
  assert.match(html, /Retained original bytes are never modified/);
});

test('buildClaimDocumentHighlights maps document discrepancies and image EXIF editing traces', () => {
  const highlights = buildClaimDocumentHighlights({
    documents: [
      {
        doc_id: 'DOC-A',
        kind: 'tr4716',
        title: 'TR4716 Claim Form',
        discrepancy: 'Date of death on the claim form differs by one day from the death notification',
      },
      {
        doc_id: 'DOC-B',
        kind: 'death_cert',
        title: 'Death certificate',
        discrepancy: null,
      },
    ],
    imageForensics: [
      {
        evidence_id: 'EV-9',
        filename: 'invoice_scan.jpg',
        summary: {
          container: 'jpeg',
          camera_make: null,
          camera_model: null,
          software: 'Canva',
          captured_at: '2026-11-10T12:00:00',
          modified_at: null,
          has_gps: false,
          metadata_stripped: false,
          editing_software_detected: ['Canva'],
          screenshot_markers: [],
          findings_count: 1,
        },
      },
    ],
  });

  assert.equal(highlights.length, 2);
  assert.equal(highlights[0].document_id, 'DOC-A');
  assert.equal(highlights[1].document_id, 'EV-9');
  assert.match(highlights[1].why_flagged, /Canva/);
});

test('findSimilarNarrativesLexical surfaces closely worded narratives across claims with SIMILARITY_NOTE', () => {
  const docs = [
    {
      doc_id: 'n1',
      claim_ref: 'CLM-101',
      source_kind: 'claim_narrative' as const,
      title: 'Statement 101',
      text: 'Deceased collapsed suddenly after evening meal complaining of severe chest pain; transported by private vehicle to regional clinic before pronouncement.',
    },
    {
      doc_id: 'n2',
      claim_ref: 'CLM-102',
      source_kind: 'claim_narrative' as const,
      title: 'Statement 102',
      text: 'Member collapsed suddenly after evening meal complaining of chest pain and was transported by private vehicle to regional clinic prior to pronouncement.',
    },
    {
      doc_id: 'n3',
      claim_ref: 'CLM-103',
      source_kind: 'claim_narrative' as const,
      title: 'Statement 103',
      text: 'Scheduled oncology inpatient admission at academic hospital following twelve months of documented outpatient treatment.',
    },
  ];

  const leads = findSimilarNarrativesLexical(docs, { targetClaimRef: 'CLM-101' });
  assert.equal(leads.length, 1);
  assert.equal(leads[0].other_claim_ref, 'CLM-102');
  assert.equal(leads[0].note, NARRATIVE_SIMILARITY_NOTE);
  assert.ok(leads[0].shared_phrases.length >= 2);
});
