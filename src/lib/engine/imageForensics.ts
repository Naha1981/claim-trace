// Pure-TypeScript binary metadata & editing-trace forensics for JPEG, PNG and WebP.
// Replaces external Perl/C++ tools (ExifTool / OpenCV) with bounded, memory-safe
// header inspection (< 1 ms, zero child processes, zero external dependencies).
//
// Every output is an inconsistency or trace lead for human review — never a
// verdict, and never accusatory wording.

import type { DocumentFinding } from './docForensics';

export type ImageContainerKind = 'jpeg' | 'png' | 'webp' | 'other';

export interface ImageForensicsSummary {
  container: ImageContainerKind;
  camera_make: string | null;
  camera_model: string | null;
  software: string | null;
  captured_at: string | null;
  modified_at: string | null;
  has_gps: boolean;
  metadata_stripped: boolean;
  editing_software_detected: string[];
  screenshot_markers: string[];
  findings_count: number;
}

export interface ImageForensicsResult extends ImageForensicsSummary {
  text_chunks: Array<{ key: string; value: string }>;
  findings: DocumentFinding[];
}

const EDITING_TOOLS: Array<[RegExp, string]> = [
  [/adobe\s+photoshop/i, 'Adobe Photoshop'],
  [/adobe\s+lightroom/i, 'Adobe Lightroom'],
  [/adobe\s+illustrator/i, 'Adobe Illustrator'],
  [/adobe\s+firefly|generative\s+fill/i, 'Adobe Generative Fill / Firefly'],
  [/\bgimp\b/i, 'GIMP Image Editor'],
  [/\bcanva\b/i, 'Canva'],
  [/\bpicsart\b/i, 'PicsArt'],
  [/\bsnapseed\b/i, 'Snapseed'],
  [/\bcoreldraw\b/i, 'CorelDRAW'],
  [/paint\.net/i, 'Paint.NET'],
  [/affinity\s+photo/i, 'Affinity Photo'],
  [/\bcapcut\b/i, 'CapCut'],
  [/\bsejda\b|\bilovepdf\b|\bsmallpdf\b/i, 'Online PDF/Image Editor'],
  [/\bfoxit\b|\bpdfelement\b|\bnitro\s*pdf\b/i, 'PDF Editing Suite'],
];

const SCREENSHOT_PATTERNS: Array<[RegExp, string]> = [
  [/\bscreenshot\b/i, 'Screenshot tag in metadata'],
  [/screencapture|snipping\s*tool|greenshot|lightshot/i, 'Screen-capture utility tag'],
  [/uikit|android\s+screenshot/i, 'Mobile OS screen-capture marker'],
];

let imgFindingSeq = 0;
const nextId = () => `if_${(++imgFindingSeq).toString(36).padStart(4, '0')}`;

const cleanAscii = (bytes: Uint8Array, start: number, len: number): string => {
  const end = Math.min(bytes.length, start + Math.max(0, len));
  let out = '';
  for (let i = start; i < end; i++) {
    const b = bytes[i];
    if (b === 0) break;
    if (b >= 32 && b <= 126) out += String.fromCharCode(b);
  }
  return out.trim();
};

/** Converts EXIF "YYYY:MM:DD HH:MM:SS" or ISO strings to "YYYY-MM-DDTHH:MM:SS" when valid. */
export function parseExifTimestamp(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const s = raw.trim();
  const m = s.match(/^(\d{4})[:-](\d{2})[:-](\d{2})(?:[ T](\d{2}):(\d{2}):(\d{2}))?/);
  if (!m) return null;
  const [, yr, mo, da, hh = '00', mm = '00', ss = '00'] = m;
  const yNum = Number(yr), mNum = Number(mo), dNum = Number(da);
  if (yNum < 1970 || yNum > 2100 || mNum < 1 || mNum > 12 || dNum < 1 || dNum > 31) return null;
  const iso = `${yr}-${mo}-${da}T${hh}:${mm}:${ss}`;
  return Number.isNaN(Date.parse(iso + 'Z')) ? null : iso;
}

interface TiffExtracted {
  make: string | null;
  model: string | null;
  software: string | null;
  dateTime: string | null;
  dateTimeOriginal: string | null;
  dateTimeDigitized: string | null;
  hasGps: boolean;
  tagCount: number;
}

function parseTiffExif(tiff: Uint8Array): TiffExtracted {
  const empty: TiffExtracted = {
    make: null,
    model: null,
    software: null,
    dateTime: null,
    dateTimeOriginal: null,
    dateTimeDigitized: null,
    hasGps: false,
    tagCount: 0,
  };
  if (tiff.byteLength < 8) return empty;
  const littleEndian = tiff[0] === 0x49 && tiff[1] === 0x49;
  const bigEndian = tiff[0] === 0x4d && tiff[1] === 0x4d;
  if (!littleEndian && !bigEndian) return empty;

  const view = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength);
  const u16 = (off: number) => (off + 2 <= tiff.byteLength ? view.getUint16(off, littleEndian) : 0);
  const u32 = (off: number) => (off + 4 <= tiff.byteLength ? view.getUint32(off, littleEndian) : 0);

  if (u16(2) !== 0x002a) return empty;
  const ifd0Offset = u32(4);
  if (ifd0Offset < 8 || ifd0Offset + 2 > tiff.byteLength) return empty;

  const out: TiffExtracted = { ...empty };
  const visited = new Set<number>();

  const readAsciiEntry = (type: number, count: number, valueOffsetPos: number): string | null => {
    if (type !== 2 || count <= 0 || count > 512) return null;
    const strOffset = count <= 4 ? valueOffsetPos : u32(valueOffsetPos);
    if (strOffset < 0 || strOffset >= tiff.byteLength) return null;
    return cleanAscii(tiff, strOffset, Math.min(count, 240)) || null;
  };

  const readIfd = (ifdOffset: number) => {
    if (visited.has(ifdOffset) || ifdOffset < 8 || ifdOffset + 2 > tiff.byteLength) return;
    visited.add(ifdOffset);
    const entries = Math.min(u16(ifdOffset), 128);
    out.tagCount += entries;
    let exifSubIfd = 0;

    for (let i = 0; i < entries; i++) {
      const entryOff = ifdOffset + 2 + i * 12;
      if (entryOff + 12 > tiff.byteLength) break;
      const tag = u16(entryOff);
      const type = u16(entryOff + 2);
      const count = u32(entryOff + 4);
      const valPos = entryOff + 8;

      if (tag === 0x010f) out.make = out.make ?? readAsciiEntry(type, count, valPos);
      else if (tag === 0x0110) out.model = out.model ?? readAsciiEntry(type, count, valPos);
      else if (tag === 0x0131) out.software = out.software ?? readAsciiEntry(type, count, valPos);
      else if (tag === 0x0132) out.dateTime = out.dateTime ?? readAsciiEntry(type, count, valPos);
      else if (tag === 0x9003) out.dateTimeOriginal = out.dateTimeOriginal ?? readAsciiEntry(type, count, valPos);
      else if (tag === 0x9004) out.dateTimeDigitized = out.dateTimeDigitized ?? readAsciiEntry(type, count, valPos);
      else if (tag === 0x8769 && (type === 4 || type === 3)) exifSubIfd = u32(valPos);
      else if (tag === 0x8825) out.hasGps = true;
    }

    if (exifSubIfd >= 8 && exifSubIfd < tiff.byteLength) {
      readIfd(exifSubIfd);
    }
  };

  readIfd(ifd0Offset);
  return out;
}

function extractXmpFields(xmpText: string): { creatorTool: string | null; createDate: string | null; modifyDate: string | null } {
  const tagVal = (name: string): string | null => {
    const elem = xmpText.match(new RegExp(`<[^:>]*:${name}>([^<]{1,160})<`, 'i'));
    if (elem?.[1]) return elem[1].trim();
    const attr = xmpText.match(new RegExp(`${name}="([^"]{1,160})"`, 'i'));
    return attr?.[1]?.trim() ?? null;
  };
  return {
    creatorTool: tagVal('CreatorTool'),
    createDate: tagVal('CreateDate'),
    modifyDate: tagVal('ModifyDate'),
  };
}

export function detectImageContainer(bytes: Uint8Array): ImageContainerKind {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return 'png';
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'webp';
  }
  return 'other';
}

export function inspectImageForensics(
  bytes: Uint8Array,
  opts?: {
    document_label?: string;
    claim_date_of_death?: string;
    claim_submitted_at?: string;
    filename?: string;
  },
): ImageForensicsResult {
  const container = detectImageContainer(bytes);
  const label = opts?.document_label || opts?.filename || 'Uploaded image';
  let make: string | null = null;
  let model: string | null = null;
  let software: string | null = null;
  let capturedRaw: string | null = null;
  let modifiedRaw: string | null = null;
  let hasGps = false;
  let sawExifSegment = false;
  const textChunks: Array<{ key: string; value: string }> = [];

  if (container === 'jpeg') {
    let offset = 2;
    let segments = 0;
    while (offset + 4 <= bytes.length && segments < 256) {
      segments += 1;
      if (bytes[offset] !== 0xff) break;
      while (offset < bytes.length && bytes[offset] === 0xff) offset += 1;
      if (offset >= bytes.length) break;
      const marker = bytes[offset];
      offset += 1;
      if (marker === 0xd9 || marker === 0xda) break; // EOI or SOS (image scan stream starts)
      if (offset + 2 > bytes.length) break;
      const segLen = (bytes[offset] << 8) | bytes[offset + 1];
      if (segLen < 2 || offset + segLen > bytes.length) break;
      const payloadStart = offset + 2;
      const payloadLen = segLen - 2;

      if (marker === 0xe1 && payloadLen >= 6) {
        const header = cleanAscii(bytes, payloadStart, Math.min(32, payloadLen));
        if (header.startsWith('Exif') && bytes[payloadStart + 4] === 0 && bytes[payloadStart + 5] === 0) {
          sawExifSegment = true;
          const tiff = bytes.subarray(payloadStart + 6, payloadStart + payloadLen);
          const parsed = parseTiffExif(tiff);
          make = make ?? parsed.make;
          model = model ?? parsed.model;
          software = software ?? parsed.software;
          capturedRaw = capturedRaw ?? parsed.dateTimeOriginal ?? parsed.dateTimeDigitized;
          modifiedRaw = modifiedRaw ?? parsed.dateTime;
          hasGps = hasGps || parsed.hasGps;
        } else if (header.startsWith('http://ns.adobe.com/xap/1.0/')) {
          const xmp = new TextDecoder('utf-8', { fatal: false }).decode(
            bytes.subarray(payloadStart, payloadStart + Math.min(payloadLen, 65536)),
          );
          const xf = extractXmpFields(xmp);
          software = software ?? xf.creatorTool;
          capturedRaw = capturedRaw ?? xf.createDate;
          modifiedRaw = modifiedRaw ?? xf.modifyDate;
          if (xf.creatorTool) textChunks.push({ key: 'XMP CreatorTool', value: xf.creatorTool });
        }
      } else if (marker === 0xfe && payloadLen > 0) {
        const comment = cleanAscii(bytes, payloadStart, Math.min(payloadLen, 200));
        if (comment) textChunks.push({ key: 'JPEG Comment', value: comment });
      }
      offset += segLen;
    }
  } else if (container === 'png') {
    let offset = 8;
    let chunks = 0;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    while (offset + 12 <= bytes.length && chunks < 256) {
      chunks += 1;
      const len = view.getUint32(offset, false);
      const type = cleanAscii(bytes, offset + 4, 4);
      const dataStart = offset + 8;
      if (len > bytes.length || dataStart + len + 4 > bytes.length) break;

      if (type === 'tEXt' || type === 'iTXt') {
        const raw = new TextDecoder('utf-8', { fatal: false }).decode(
          bytes.subarray(dataStart, dataStart + Math.min(len, 16384)),
        );
        const nul = raw.indexOf('\0');
        if (nul > 0) {
          const key = raw.slice(0, nul).trim().slice(0, 64);
          const val = raw.slice(nul + 1).replace(/\0+/g, ' ').trim().slice(0, 240);
          if (key && val) {
            textChunks.push({ key, value: val });
            if (/^(software|creator|comment)$/i.test(key) && !software) software = val;
            if (/creation\s*time|date:create/i.test(key) && !capturedRaw) capturedRaw = val;
            if (/date:modify/i.test(key) && !modifiedRaw) modifiedRaw = val;
          }
          if (/xmp/i.test(key)) {
            const xf = extractXmpFields(raw);
            software = software ?? xf.creatorTool;
            capturedRaw = capturedRaw ?? xf.createDate;
            modifiedRaw = modifiedRaw ?? xf.modifyDate;
          }
        }
      } else if (type === 'eXIf' && len >= 8) {
        sawExifSegment = true;
        const parsed = parseTiffExif(bytes.subarray(dataStart, dataStart + len));
        make = make ?? parsed.make;
        model = model ?? parsed.model;
        software = software ?? parsed.software;
        capturedRaw = capturedRaw ?? parsed.dateTimeOriginal ?? parsed.dateTimeDigitized;
        modifiedRaw = modifiedRaw ?? parsed.dateTime;
        hasGps = hasGps || parsed.hasGps;
      } else if (type === 'IEND') {
        break;
      }
      offset = dataStart + len + 4;
    }
  } else if (container === 'webp') {
    let offset = 12;
    let chunks = 0;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    while (offset + 8 <= bytes.length && chunks < 128) {
      chunks += 1;
      const fourCc = cleanAscii(bytes, offset, 4);
      const size = view.getUint32(offset + 4, true);
      const dataStart = offset + 8;
      if (size > bytes.length || dataStart + size > bytes.length) break;
      if (fourCc === 'EXIF' && size >= 8) {
        sawExifSegment = true;
        const sub = bytes.subarray(dataStart, dataStart + size);
        const tiffStart = cleanAscii(sub, 0, 4) === 'Exif' && sub.length > 6 ? 6 : 0;
        const parsed = parseTiffExif(sub.subarray(tiffStart));
        make = make ?? parsed.make;
        model = model ?? parsed.model;
        software = software ?? parsed.software;
        capturedRaw = capturedRaw ?? parsed.dateTimeOriginal ?? parsed.dateTimeDigitized;
        modifiedRaw = modifiedRaw ?? parsed.dateTime;
        hasGps = hasGps || parsed.hasGps;
      } else if (fourCc === 'XMP') {
        const xmp = new TextDecoder('utf-8', { fatal: false }).decode(
          bytes.subarray(dataStart, dataStart + Math.min(size, 65536)),
        );
        const xf = extractXmpFields(xmp);
        software = software ?? xf.creatorTool;
        capturedRaw = capturedRaw ?? xf.createDate;
        modifiedRaw = modifiedRaw ?? xf.modifyDate;
      }
      offset = dataStart + size + (size % 2);
    }
  }

  const capturedAt = parseExifTimestamp(capturedRaw);
  const modifiedAt = parseExifTimestamp(modifiedRaw);
  const metadataStripped = container === 'jpeg' && !sawExifSegment && textChunks.length === 0;

  const combinedMetaText = [
    software ?? '',
    model ?? '',
    opts?.filename ?? '',
    ...textChunks.map((c) => `${c.key}: ${c.value}`),
  ].join(' | ');

  const editingSoftwareDetected = [
    ...new Set(
      EDITING_TOOLS.filter(([re]) => re.test(combinedMetaText)).map(([, name]) => name),
    ),
  ];
  const screenshotMarkers = [
    ...new Set(
      SCREENSHOT_PATTERNS.filter(([re]) => re.test(combinedMetaText)).map(([, name]) => name),
    ),
  ];

  const findings: DocumentFinding[] = [];
  const nextStep =
    'A person compares this image with the original file or requests the original directly from the claimant or issuing source.';

  if (editingSoftwareDetected.length > 0) {
    findings.push({
      finding_id: nextId(),
      kind: 'pdf_incremental_updates',
      severity: 'review',
      evidence_class: 'verified_fact',
      summary: `${label} carries editing or layout software metadata (${editingSoftwareDetected.join(', ')}), an inconsistency to review.`,
      details: {
        forensic_signal: 'image_editing_software',
        software: software ?? editingSoftwareDetected.join(', '),
        editing_software_detected: editingSoftwareDetected,
      },
      innocent_explanations: [
        'Scanning apps, photo-cropping tools and PDF/image converters often stamp their software name when rotating, resizing or exporting a clean scan.',
      ],
      next_human_step: nextStep,
    });
  }

  if (screenshotMarkers.length > 0) {
    findings.push({
      finding_id: nextId(),
      kind: 'pdf_date_mismatch',
      severity: 'info',
      evidence_class: 'verified_fact',
      summary: `${label} carries screen-capture markers (${screenshotMarkers.join(', ')}), indicating a screenshot copy rather than a direct camera or scanner file.`,
      details: {
        forensic_signal: 'image_screenshot_marker',
        screenshot_markers: screenshotMarkers,
      },
      innocent_explanations: [
        'Claimants commonly take a phone screenshot of an e-mailed statement, SMS confirmation or digital document instead of attaching the original file.',
      ],
      next_human_step: 'Ask for the original PDF or document file if the screenshot resolution or cropping hides required details.',
    });
  }

  if (capturedAt && modifiedAt && modifiedAt < capturedAt) {
    findings.push({
      finding_id: nextId(),
      kind: 'date_conflict',
      severity: 'review',
      evidence_class: 'verified_fact',
      summary: `${label} records a modification timestamp (${modifiedAt}) earlier than its capture timestamp (${capturedAt}), an inconsistency to review.`,
      details: {
        forensic_signal: 'image_modify_before_capture',
        captured_at: capturedAt,
        modified_at: modifiedAt,
      },
      innocent_explanations: [
        'Time-zone differences (UTC vs SAST) or an uncalibrated device clock between camera and computer.',
      ],
      next_human_step: nextStep,
    });
  }

  const capturedDate = capturedAt ? capturedAt.slice(0, 10) : null;
  const submittedDate = opts?.claim_submitted_at ? opts.claim_submitted_at.slice(0, 10) : null;
  const deathDate = opts?.claim_date_of_death ? opts.claim_date_of_death.slice(0, 10) : null;

  if (capturedDate && submittedDate && /^\d{4}-\d{2}-\d{2}$/.test(submittedDate) && capturedDate > submittedDate) {
    findings.push({
      finding_id: nextId(),
      kind: 'date_conflict',
      severity: 'review',
      evidence_class: 'verified_fact',
      summary: `${label} has an embedded capture date (${capturedDate}) later than the claim submission date (${submittedDate}), an inconsistency to review.`,
      details: {
        forensic_signal: 'image_captured_after_submission',
        captured_date: capturedDate,
        claim_submitted_date: submittedDate,
      },
      innocent_explanations: [
        'A supporting photo taken during post-submission follow-up, or an incorrect date setting on the capturing device.',
      ],
      next_human_step: nextStep,
    });
  }

  if (capturedDate && deathDate && /^\d{4}-\d{2}-\d{2}$/.test(deathDate) && capturedDate < deathDate) {
    findings.push({
      finding_id: nextId(),
      kind: 'date_conflict',
      severity: 'info',
      evidence_class: 'verified_fact',
      summary: `${label} has an embedded capture date (${capturedDate}) earlier than the reported date of death (${deathDate}). Check whether the image is intended to show a pre-incident or post-incident record.`,
      details: {
        forensic_signal: 'image_captured_before_death',
        captured_date: capturedDate,
        claim_date_of_death: deathDate,
      },
      innocent_explanations: [
        'Identity photos, policy schedules and pre-existing family or property photographs are legitimately captured before the date of death.',
      ],
      next_human_step: 'Confirm what the photograph represents on the claim file before treating the earlier capture date as an issue.',
    });
  }

  return {
    container,
    camera_make: make,
    camera_model: model,
    software,
    captured_at: capturedAt,
    modified_at: modifiedAt,
    has_gps: hasGps,
    metadata_stripped: metadataStripped,
    editing_software_detected: editingSoftwareDetected,
    screenshot_markers: screenshotMarkers,
    findings_count: findings.length,
    text_chunks: textChunks,
    findings,
  };
}

export function summarizeImageForensics(res: ImageForensicsResult): ImageForensicsSummary {
  return {
    container: res.container,
    camera_make: res.camera_make,
    camera_model: res.camera_model,
    software: res.software,
    captured_at: res.captured_at,
    modified_at: res.modified_at,
    has_gps: res.has_gps,
    metadata_stripped: res.metadata_stripped,
    editing_software_detected: res.editing_software_detected,
    screenshot_markers: res.screenshot_markers,
    findings_count: res.findings_count,
  };
}
