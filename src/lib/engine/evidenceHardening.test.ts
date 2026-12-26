// Prompt 1 NEW-02/NEW-03 hardening at the evidence-ingestion boundary:
// (a) double-extension filenames are normalised to stem + verified extension;
// (b) PDFs carrying active JavaScript (/JavaScript or /JS dictionaries) are refused.
import test from 'node:test';
import assert from 'node:assert/strict';
import { processEvidencePayload } from './evidenceIngestion';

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
