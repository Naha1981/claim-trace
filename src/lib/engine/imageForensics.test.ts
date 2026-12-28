import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectImageContainer,
  inspectImageForensics,
  parseExifTimestamp,
} from './imageForensics';
import { createHash } from 'node:crypto';
import { processEvidencePayload } from './evidenceIngestion';

/** Builds a minimal valid JPEG containing an APP1 Exif Little-Endian IFD0 + ExifSubIFD. */
function buildSyntheticJpegWithExif(opts: {
  make?: string;
  model?: string;
  software?: string;
  dateTime?: string;
  dateTimeOriginal?: string;
  includeGps?: boolean;
}): Uint8Array {
  const enc = new TextEncoder();
  const strings: Array<{ tag: number; sub?: boolean; bytes: Uint8Array }> = [];
  const pushStr = (tag: number, val: string | undefined, sub = false) => {
    if (!val) return;
    const raw = enc.encode(`${val}\0`);
    strings.push({ tag, sub, bytes: raw });
  };
  pushStr(0x010f, opts.make);
  pushStr(0x0110, opts.model);
  pushStr(0x0131, opts.software);
  pushStr(0x0132, opts.dateTime);
  pushStr(0x9003, opts.dateTimeOriginal, true);

  const ifd0Tags = strings.filter((s) => !s.sub);
  const subTags = strings.filter((s) => s.sub);
  const hasSub = subTags.length > 0;
  const ifd0Count = ifd0Tags.length + (hasSub ? 1 : 0) + (opts.includeGps ? 1 : 0);

  const ifd0Offset = 8;
  const ifd0Size = 2 + ifd0Count * 12 + 4;
  const subIfdOffset = ifd0Offset + ifd0Size;
  const subIfdSize = hasSub ? 2 + subTags.length * 12 + 4 : 0;
  let dataCursor = subIfdOffset + subIfdSize;

  const totalTiff = dataCursor + strings.reduce((acc, s) => acc + s.bytes.length, 0) + 16;
  const tiff = new Uint8Array(totalTiff);
  const view = new DataView(tiff.buffer);
  // 'II' + 0x002A + IFD0 offset (8)
  tiff[0] = 0x49;
  tiff[1] = 0x49;
  view.setUint16(2, 0x002a, true);
  view.setUint32(4, ifd0Offset, true);

  view.setUint16(ifd0Offset, ifd0Count, true);
  let idx = 0;
  const writeEntry = (base: number, entryIdx: number, tag: number, type: number, count: number, valOrOffset: number) => {
    const pos = base + 2 + entryIdx * 12;
    view.setUint16(pos, tag, true);
    view.setUint16(pos + 2, type, true);
    view.setUint32(pos + 4, count, true);
    view.setUint32(pos + 8, valOrOffset, true);
  };

  for (const s of ifd0Tags) {
    tiff.set(s.bytes, dataCursor);
    writeEntry(ifd0Offset, idx++, s.tag, 2, s.bytes.length, dataCursor);
    dataCursor += s.bytes.length;
  }
  if (hasSub) {
    writeEntry(ifd0Offset, idx++, 0x8769, 4, 1, subIfdOffset);
  }
  if (opts.includeGps) {
    writeEntry(ifd0Offset, idx++, 0x8825, 4, 1, dataCursor);
  }

  if (hasSub) {
    view.setUint16(subIfdOffset, subTags.length, true);
    let sIdx = 0;
    for (const s of subTags) {
      tiff.set(s.bytes, dataCursor);
      writeEntry(subIfdOffset, sIdx++, s.tag, 2, s.bytes.length, dataCursor);
      dataCursor += s.bytes.length;
    }
  }

  const exifHeader = enc.encode('Exif\0\0');
  const app1PayloadLen = exifHeader.length + tiff.length;
  const segLen = app1PayloadLen + 2;
  const jpeg = new Uint8Array(2 + 2 + segLen + 2);
  jpeg[0] = 0xff;
  jpeg[1] = 0xd8;
  jpeg[2] = 0xff;
  jpeg[3] = 0xe1;
  jpeg[4] = (segLen >> 8) & 0xff;
  jpeg[5] = segLen & 0xff;
  jpeg.set(exifHeader, 6);
  jpeg.set(tiff, 6 + exifHeader.length);
  jpeg[jpeg.length - 2] = 0xff;
  jpeg[jpeg.length - 1] = 0xd9;
  return jpeg;
}

/** Builds a minimal valid PNG with a tEXt chunk. */
function buildSyntheticPngWithText(key: string, value: string): Uint8Array {
  const enc = new TextEncoder();
  const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const textPayload = enc.encode(`${key}\0${value}`);
  const chunk = new Uint8Array(8 + textPayload.length + 4);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, textPayload.length, false);
  chunk.set(enc.encode('tEXt'), 4);
  chunk.set(textPayload, 8);

  const iend = new Uint8Array([0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]);
  const out = new Uint8Array(sig.length + chunk.length + iend.length);
  out.set(sig, 0);
  out.set(chunk, sig.length);
  out.set(iend, sig.length + chunk.length);
  return out;
}

test('parseExifTimestamp parses EXIF colon timestamps and rejects invalid dates', () => {
  assert.equal(parseExifTimestamp('2026:11:14 09:32:10'), '2026-11-14T09:32:10');
  assert.equal(parseExifTimestamp('2026-10-05T14:00:00Z'), '2026-10-05T14:00:00');
  assert.equal(parseExifTimestamp('0000:00:00 00:00:00'), null);
  assert.equal(parseExifTimestamp('not-a-date'), null);
});

test('inspectImageForensics extracts JPEG EXIF camera, editing software, GPS flag and timestamp leads', () => {
  const jpeg = buildSyntheticJpegWithExif({
    make: 'Samsung',
    model: 'SM-A546E',
    software: 'Adobe Photoshop 25.2 (Windows)',
    dateTimeOriginal: '2026:11:25 14:20:00',
    dateTime: '2026:11:24 08:00:00',
    includeGps: true,
  });

  assert.equal(detectImageContainer(jpeg), 'jpeg');
  const res = inspectImageForensics(jpeg, {
    filename: 'bi1663-scan.jpg',
    claim_date_of_death: '2026-11-10',
    claim_submitted_at: '2026-11-20',
  });

  assert.equal(res.camera_make, 'Samsung');
  assert.equal(res.camera_model, 'SM-A546E');
  assert.equal(res.has_gps, true);
  assert.equal(res.metadata_stripped, false);
  assert.deepEqual(res.editing_software_detected, ['Adobe Photoshop']);
  assert.equal(res.captured_at, '2026-11-25T14:20:00');
  assert.equal(res.modified_at, '2026-11-24T08:00:00');

  const signals = res.findings.map((f) => f.details?.forensic_signal);
  assert.ok(signals.includes('image_editing_software'));
  assert.ok(signals.includes('image_modify_before_capture'));
  assert.ok(signals.includes('image_captured_after_submission'));
  for (const f of res.findings) {
    assert.ok(f.innocent_explanations.length >= 1);
    assert.ok(f.next_human_step.length > 10);
  }
});

test('inspectImageForensics detects stripped JPEG EXIF and PNG screenshot / Canva traces safely', () => {
  const strippedJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xdb, 0x00, 0x04, 0x00, 0x00, 0xff, 0xd9]);
  const strippedRes = inspectImageForensics(strippedJpeg, { filename: 'whatsapp-image.jpg' });
  assert.equal(strippedRes.container, 'jpeg');
  assert.equal(strippedRes.metadata_stripped, true);
  assert.equal(strippedRes.findings.length, 0, 'stripped EXIF alone is noted as context, not a discrepancy finding');

  const png = buildSyntheticPngWithText('Software', 'Canva Android Screenshot');
  const pngRes = inspectImageForensics(png, { filename: 'bank-confirmation.png' });
  assert.equal(pngRes.container, 'png');
  assert.deepEqual(pngRes.editing_software_detected, ['Canva']);
  assert.ok(pngRes.screenshot_markers.length >= 1);
  assert.equal(pngRes.findings.length, 2);

  // Truncated / malformed binary input never throws
  const corrupt = new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff, 0x45, 0x78]);
  assert.doesNotThrow(() => inspectImageForensics(corrupt));
});

test('processEvidencePayload records image_forensics and folds it into examination_output_sha256', () => {
  const jpeg = buildSyntheticJpegWithExif({
    make: 'Canon',
    model: ' CanoScan LiDE 400',
    software: 'GIMP 2.10.36',
    dateTimeOriginal: '2026:10:12 11:15:00',
  });
  const doc = processEvidencePayload({
    bytes: jpeg,
    filename: 'mortuary_invoice.jpg',
    mimeType: 'image/jpeg',
    binarySha256: createHash('sha256').update(jpeg).digest('hex'),
    captureMode: 'drag_drop',
    ingestedAt: '2026-11-29T10:00:00.000Z',
    processedAt: '2026-11-29T10:00:01.000Z',
  });

  assert.ok(doc.meta.image_forensics);
  assert.equal(doc.meta.image_forensics.camera_make, 'Canon');
  assert.deepEqual(doc.meta.image_forensics.editing_software_detected, ['GIMP Image Editor']);
  assert.match(doc.meta.examination_summary ?? '', /editing software trace \(GIMP Image Editor\)/);
  assert.match(doc.meta.examination_output_sha256 ?? '', /^[0-9a-f]{64}$/);
});
