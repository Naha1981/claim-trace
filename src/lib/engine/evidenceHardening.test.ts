// Prompt 1 NEW-02/NEW-03 hardening at the evidence-ingestion boundary:
// (a) double-extension filenames are normalised to stem + verified extension;
// (b) PDFs carrying active JavaScript (/JavaScript or /JS dictionaries) are refused.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeExaminationOutputHash,
  finalizeEvidenceExamination,
  processEvidencePayload,
} from './evidenceIngestion';

const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
const pdf = (extra: string) => new TextEncoder().encode(`%PDF-1.7\n${extra}\n1 0 obj /Type /Page endobj\n`);
const sha = 'c'.repeat(64);

test('double extension is normalised to the verified type extension', () => {
  const r = processEvidencePayload({ bytes: png, filename: 'evil.png.exe', mimeType: 'image/png', binarySha256: sha, captureMode: 'drag_drop' });
  assert.equal(r.meta.filename, 'evil.png');
  assert.equal(r.meta.mime_type, 'image/png');
});

test('ordinary names keep their stem and gain the verified lowercase extension', () => {
  const r = processEvidencePayload({ bytes: png, filename: 'Death Notice.PNG', mimeType: 'image/png', binarySha256: sha, captureMode: 'drag_drop' });
  assert.equal(r.meta.filename, 'Death_Notice.png');
  const p = processEvidencePayload({ bytes: pdf(''), filename: 'death-cert.pdf', mimeType: 'application/pdf', binarySha256: sha, captureMode: 'drag_drop' });
  assert.equal(p.meta.filename, 'death-cert.pdf');
});

test('PDF with /JavaScript action dictionary is rejected', () => {
  assert.throws(
    () => processEvidencePayload({ bytes: pdf('<< /JavaScript << /S /JavaScript /JS (app.alert()) >> >>'), filename: 'claim.pdf', mimeType: 'application/pdf', binarySha256: sha, captureMode: 'drag_drop' }),
    /JavaScript.*not accepted|embedded JavaScript/,
  );
});

test('PDF with a bare /JS action is rejected, but lookalike names (/JSON) are not', () => {
  assert.throws(
    () => processEvidencePayload({ bytes: pdf('<< /OpenAction << /S /JavaScript /JS 5 0 R >> >>'), filename: 'claim.pdf', mimeType: 'application/pdf', binarySha256: sha, captureMode: 'drag_drop' }),
    /embedded JavaScript/,
  );
  const ok = processEvidencePayload({ bytes: pdf('/JSON metadata block'), filename: 'claim.pdf', mimeType: 'application/pdf', binarySha256: sha, captureMode: 'drag_drop' });
  assert.equal(ok.meta.mime_type, 'application/pdf');
});

test('custody & examination fields: declared vs detected MIME, timestamps, software/version, status, and examination SHA-256', () => {
  const r = processEvidencePayload({
    bytes: pdf('CLM-SYN-0099'),
    filename: 'bi1663-death-notice.pdf',
    mimeType: 'application/octet-stream',
    binarySha256: sha,
    captureMode: 'drag_drop',
    ingestedAt: '2026-11-29T08:00:00.000Z',
    processedAt: '2026-11-29T08:00:01.250Z',
    processorSoftware: 'ClaimTrace Evidence Ingestion Engine',
    processorVersion: 'nahashield@1.0.0 · pdfjs-dist@6.5.438',
  });
  assert.equal(r.meta.declared_mime_type, 'application/octet-stream');
  assert.equal(r.meta.detected_mime_type, 'application/pdf');
  assert.equal(r.meta.ingested_at, '2026-11-29T08:00:00.000Z');
  assert.equal(r.meta.processed_at, '2026-11-29T08:00:01.250Z');
  assert.equal(r.meta.processor_software, 'ClaimTrace Evidence Ingestion Engine');
  assert.equal(r.meta.processor_version, 'nahashield@1.0.0 · pdfjs-dist@6.5.438');
  assert.equal(r.meta.examination_status, 'completed');
  assert.match(r.meta.examination_summary ?? '', /Magic-byte header matched application\/pdf/);
  assert.match(r.meta.examination_output_sha256 ?? '', /^[a-f0-9]{64}$/);
  assert.equal(r.meta.examination_output_sha256, computeExaminationOutputHash(r.meta));

  // Media check unavailable marks examination_status 'partial' and updates examination_output_sha256.
  const img = processEvidencePayload({
    bytes: png,
    filename: 'scene-photo.png',
    mimeType: 'image/png',
    binarySha256: sha,
    captureMode: 'camera',
  });
  const partial = finalizeEvidenceExamination(
    {
      ...img.meta,
      media_check: {
        status: 'unavailable',
        kind: 'image',
        score: null,
        threshold: 0.5,
        verdict_lead: null,
        model: 'CommunityForensics-DeepfakeDet-ViT (MIT licence)',
        note: 'Model weights not installed',
        reason: 'not_installed',
      },
    },
    { processedAt: '2026-11-29T08:00:02.000Z' },
  );
  assert.equal(partial.examination_status, 'partial');
  assert.match(partial.examination_summary ?? '', /synthetic-media model check unavailable \(not_installed\)/);
  assert.notEqual(partial.examination_output_sha256, img.meta.examination_output_sha256);
  assert.equal(partial.examination_output_sha256, computeExaminationOutputHash(partial));
});
