import { sanitizePopiaText } from './popia';
import { sha256Hex } from './vault';
import type { MediaCheckResult } from './mediaCheckTypes';
import {
  inspectImageForensics,
  summarizeImageForensics,
  type ImageForensicsSummary,
} from './imageForensics';

export type IngestionCaptureMode = 'drag_drop' | 'camera';

export type AllowedEvidenceMime =
  | 'application/pdf'
  | 'image/png'
  | 'image/jpeg'
  | 'image/webp'
  | 'video/mp4'
  | 'text/csv'
  | 'application/json'
  | 'text/plain';

export type InsuranceDocumentClass =
  | 'Death Notice / BI-1663'
  | 'Policy Schedule / Consent Record'
  | 'Claims Bordereaux (CSV)'
  | 'Structured Claim Record (JSON)'
  | 'Assessor Field Photo (Camera)'
  | 'Sheriff Return / Legal Process'
  | 'Bank / AVS-R Proof'
  | 'Insurance Document / Statement';

export type EvidenceExaminationStatus =
  | 'completed'
  | 'partial'
  | 'unavailable'
  | 'failed';

export const DEFAULT_INGESTION_SOFTWARE = 'ClaimTrace Evidence Ingestion Engine';
export const DEFAULT_INGESTION_VERSION = 'nahashield@1.0.0 (magic-header+popia-s19-v1)';

export interface IngestedAttachmentMeta {
  filename: string;
  mime_type: AllowedEvidenceMime;
  /** Raw MIME header supplied by the uploader before byte-signature verification, if any. */
  declared_mime_type?: string | null;
  /** MIME type verified directly from the file's magic bytes / UTF-8 structure. */
  detected_mime_type?: AllowedEvidenceMime;
  byte_size: number;
  binary_sha256: string;
  capture_mode: IngestionCaptureMode;
  document_class: InsuranceDocumentClass;
  pii_redactions_count: number;
  extracted_refs: string[];
  record_count: number | null;
  /** ISO-8601 UTC timestamp when raw document bytes entered ingestion. */
  ingested_at?: string;
  /** ISO-8601 UTC timestamp when automated header, text/PII, and media checks completed. */
  processed_at?: string;
  /** Processing engine / pipeline that inspected the document and produced derivatives. */
  processor_software?: string;
  /** Exact software, parser, and model version stamp used during processing. */
  processor_version?: string;
  /** Uniform automated examination status across document, structured, and media uploads. */
  examination_status?: EvidenceExaminationStatus;
  /** Plain-language summary of automated checks performed (leads and structure only, never verdicts). */
  examination_summary?: string;
  /** Deterministic SHA-256 digest of the structured examination output derivative. */
  examination_output_sha256?: string;
  /** Pure-TS EXIF / PNG / WebP container & editing-software forensics summary for images. */
  image_forensics?: ImageForensicsSummary;
  /** Synthetic-media lead from the automated media check (images/videos). */
  media_check?: MediaCheckResult;
}

export interface ProcessedEvidenceDocument {
  meta: IngestedAttachmentMeta;
  suggested_title: string;
  suggested_case_ref: string | null;
  extracted_summary: string;
  sanitized_note: string;
}

export const MAX_INGESTION_BYTES = 5 * 1024 * 1024; // 5 MB strict ceiling

export const ALLOWED_EVIDENCE_MIMES: ReadonlySet<AllowedEvidenceMime> = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'text/csv',
  'application/json',
  'text/plain',
]);

export const ALLOWED_MIME_EXTENSIONS: Record<AllowedEvidenceMime, string[]> = {
  'application/pdf': ['.pdf'],
  'image/png': ['.png'],
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/webp': ['.webp'],
  'video/mp4': ['.mp4', '.m4v'],
  'text/csv': ['.csv'],
  'application/json': ['.json'],
  'text/plain': ['.txt', '.log'],
};

const PROHIBITED_JSON_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function sanitizeIngestionFilename(rawName: string): string {
  const base = rawName.split(/[\\/]/).pop() || 'document';
  const cleaned = base
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/\.{2,}/g, '.')
    .replace(/^[._]+/, '');
  const bounded = cleaned.slice(0, 110);
  return bounded || 'evidence_document';
}

export function normalizeAllowedMime(
  rawMime: string,
  filename: string,
): AllowedEvidenceMime | null {
  const mime = rawMime.trim().toLowerCase().split(';')[0];
  if (ALLOWED_EVIDENCE_MIMES.has(mime as AllowedEvidenceMime)) {
    return mime as AllowedEvidenceMime;
  }
  const lower = filename.trim().toLowerCase();
  if (lower.endsWith('.csv')) return 'text/csv';
  if (lower.endsWith('.json')) return 'application/json';
  if (lower.endsWith('.txt')) return 'text/plain';
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.mp4') || lower.endsWith('.m4v')) return 'video/mp4';
  return null;
}

export function verifyMagicBytes(
  bytes: Uint8Array,
  mime: AllowedEvidenceMime,
): { ok: boolean; reason?: string } {
  if (bytes.byteLength === 0) {
    return { ok: false, reason: 'Empty file payload rejected.' };
  }
  if (bytes.byteLength > MAX_INGESTION_BYTES) {
    return {
      ok: false,
      reason: `File exceeds ${Math.round(MAX_INGESTION_BYTES / (1024 * 1024))} MB security limit.`,
    };
  }

  if (mime === 'application/pdf') {
    // %PDF-
    const isPdf =
      bytes.length >= 5 &&
      bytes[0] === 0x25 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x44 &&
      bytes[3] === 0x46 &&
      bytes[4] === 0x2d;
    return isPdf
      ? { ok: true }
      : { ok: false, reason: 'PDF signature (%PDF-) verification failed.' };
  }

  if (mime === 'image/png') {
    const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    const ok =
      bytes.length >= sig.length && sig.every((b, idx) => bytes[idx] === b);
    return ok
      ? { ok: true }
      : { ok: false, reason: 'PNG file header signature verification failed.' };
  }

  if (mime === 'image/jpeg') {
    const ok =
      bytes.length >= 3 &&
      bytes[0] === 0xff &&
      bytes[1] === 0xd8 &&
      bytes[2] === 0xff;
    return ok
      ? { ok: true }
      : { ok: false, reason: 'JPEG SOI marker verification failed.' };
  }

  if (mime === 'image/webp') {
    const ok =
      bytes.length >= 12 &&
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50;
    return ok
      ? { ok: true }
      : { ok: false, reason: 'WebP RIFF header verification failed.' };
  }

  if (mime === 'video/mp4') {
    const ok =
      bytes.length >= 12 &&
      bytes[4] === 0x66 &&
      bytes[5] === 0x74 &&
      bytes[6] === 0x79 &&
      bytes[7] === 0x70;
    return ok
      ? { ok: true }
      : { ok: false, reason: 'MP4 ftyp header verification failed.' };
  }

  // Text-based formats: block NUL bytes (binary masquerading as CSV/JSON/TXT)
  const checkLen = Math.min(bytes.length, 8192);
  for (let i = 0; i < checkLen; i += 1) {
    if (bytes[i] === 0x00) {
      return {
        ok: false,
        reason: 'Unexpected binary NUL byte in text/structured claim record.',
      };
    }
  }
  return { ok: true };
}

export function classifyInsuranceDocument(params: {
  filename: string;
  mime: AllowedEvidenceMime;
  captureMode: IngestionCaptureMode;
  textSample?: string;
}): InsuranceDocumentClass {
  if (params.mime === 'text/csv') {
    return 'Claims Bordereaux (CSV)';
  }
  if (params.mime === 'application/json') {
    return 'Structured Claim Record (JSON)';
  }
  const hay = `${params.filename} ${params.textSample ?? ''}`.toLowerCase();
  if (
    hay.includes('1663') ||
    hay.includes('dha') ||
    hay.includes('death') ||
    hay.includes('mortuary') ||
    hay.includes('parlour')
  ) {
    return 'Death Notice / BI-1663';
  }
  if (hay.includes('sheriff') || hay.includes('summons') || hay.includes('judgment')) {
    return 'Sheriff Return / Legal Process';
  }
  if (hay.includes('avs') || hay.includes('bank') || hay.includes('eft') || hay.includes('proof')) {
    return 'Bank / AVS-R Proof';
  }
  if (hay.includes('consent') || hay.includes('policy') || hay.includes('schedule')) {
    return 'Policy Schedule / Consent Record';
  }
  if (params.captureMode === 'camera') {
    return 'Assessor Field Photo (Camera)';
  }
  return 'Insurance Document / Statement';
}

export function extractInsuranceReferences(text: string): string[] {
  const matches =
    text.match(/\b(?:SYN-CLM-\d+|SYN-RC-\d+|SYN-POL-\d+|CLM-[A-Z0-9-]+|POL-[A-Z0-9-]+)\b/g) ??
    [];
  return Array.from(new Set(matches)).slice(0, 8);
}

/** Policy references name a policy, not a claim: POL-… and the synthetic SYN-POL-…. */
export function isPolicyInsuranceReference(ref: string): boolean {
  return /^(?:POL-|SYN-POL-)/i.test(ref.trim());
}

export function isClaimInsuranceReference(ref: string): boolean {
  return !isPolicyInsuranceReference(ref);
}

/**
 * The suggested claim for a freshly ingested document: the first claim-like
 * extracted reference, so a document that mentions its policy reference
 * before its claim reference still suggests the claim (CT-UX-006b). Falls
 * back to the first extracted reference when the document names only
 * policies, and to null when it names nothing.
 */
export function preferredSuggestedCaseRef(extractedRefs: readonly string[]): string | null {
  return extractedRefs.find((ref) => isClaimInsuranceReference(ref)) ?? extractedRefs[0] ?? null;
}

export interface IngestReferenceBindingResult {
  ok: boolean;
  /** Why the seal was refused, when ok is false. */
  reason: 'mismatched_claim_reference' | 'ambiguous_claim_references' | 'mismatched_policy_reference' | null;
}

/**
 * Fail-closed check between the references a document itself carries and the
 * claim the investigator selected (CT-UX-006b):
 *
 * - Claim-like references present: the selected claim must be the only
 *   distinct claim-like reference named (case-insensitive). A different
 *   claim, or several different claims, is refused — never sealed silently.
 * - Only policy references present: one must be the selected claim's own
 *   policy (`selectedClaimPolicyRef`), otherwise refused.
 * - No references present: the explicit selection stands.
 */
export function evaluateIngestReferenceBinding(input: {
  extractedRefs: readonly string[];
  selectedCaseRef: string;
  selectedClaimPolicyRef?: string | null;
}): IngestReferenceBindingResult {
  const selected = input.selectedCaseRef.trim().toLowerCase();
  const uniqueByLower = new Map<string, string>();
  for (const ref of input.extractedRefs) {
    const trimmed = ref.trim();
    if (trimmed && !uniqueByLower.has(trimmed.toLowerCase())) uniqueByLower.set(trimmed.toLowerCase(), trimmed);
  }
  const refs = [...uniqueByLower.values()];
  const claimRefs = refs.filter((ref) => isClaimInsuranceReference(ref));
  const policyRefs = refs.filter((ref) => isPolicyInsuranceReference(ref));
  if (claimRefs.length > 0) {
    if (!claimRefs.some((ref) => ref.toLowerCase() === selected)) {
      return { ok: false, reason: 'mismatched_claim_reference' };
    }
    if (claimRefs.length > 1) return { ok: false, reason: 'ambiguous_claim_references' };
    return { ok: true, reason: null };
  }
  if (policyRefs.length > 0) {
    const policyRef = input.selectedClaimPolicyRef?.trim().toLowerCase() ?? '';
    if (policyRef && policyRefs.some((ref) => ref.toLowerCase() === policyRef)) {
      return { ok: true, reason: null };
    }
    return { ok: false, reason: 'mismatched_policy_reference' };
  }
  return { ok: true, reason: null };
}

function redactAndCountPii(rawText: string): {
  masked: string;
  redactionCount: number;
} {
  const masked = sanitizePopiaText(rawText);
  const redactionCount = (
    masked.match(/\[(?:SA-ID|EMAIL|PHONE)-REDACTED\]/g) ?? []
  ).length;
  return { masked, redactionCount };
}

function parseCsvSummary(rawText: string): {
  recordCount: number;
  headers: string[];
  previewText: string;
} {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (lines.length === 0) {
    return { recordCount: 0, headers: [], previewText: 'Empty CSV file' };
  }
  const headers = lines[0]
    .split(',')
    .map((h) => h.replace(/^"|"$/g, '').trim())
    .filter(Boolean)
    .slice(0, 12);
  const recordCount = Math.max(0, lines.length - 1);
  const sampleRows = lines.slice(1, 4).join(' | ');
  return {
    recordCount,
    headers,
    previewText: `${recordCount} data row(s); columns [${headers.join(', ')}]${sampleRows ? `; sample: ${sampleRows}` : ''}`,
  };
}

function sanitizeJsonValue(val: unknown, depth = 0): unknown {
  if (depth > 4) return '[TRUNCATED]';
  if (Array.isArray(val)) {
    return val.slice(0, 20).map((item) => sanitizeJsonValue(item, depth + 1));
  }
  if (val && typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (PROHIBITED_JSON_KEYS.has(k)) continue;
      out[k] = sanitizeJsonValue(v, depth + 1);
    }
    return out;
  }
  return val;
}

function parseJsonSummary(rawText: string): {
  recordCount: number;
  previewText: string;
} {
  const parsed = JSON.parse(rawText) as unknown;
  const safe = sanitizeJsonValue(parsed);
  if (Array.isArray(safe)) {
    const keys =
      safe[0] && typeof safe[0] === 'object'
        ? Object.keys(safe[0] as Record<string, unknown>).slice(0, 10)
        : [];
    return {
      recordCount: safe.length,
      previewText: `JSON array (${safe.length} record(s))${keys.length ? `; fields [${keys.join(', ')}]` : ''}: ${JSON.stringify(safe.slice(0, 2)).slice(0, 240)}`,
    };
  }
  if (safe && typeof safe === 'object') {
    const keys = Object.keys(safe as Record<string, unknown>);
    return {
      recordCount: 1,
      previewText: `JSON object (${keys.length} fields: ${keys.slice(0, 10).join(', ')}): ${JSON.stringify(safe).slice(0, 260)}`,
    };
  }
  return {
    recordCount: 1,
    previewText: `JSON scalar value: ${String(safe).slice(0, 120)}`,
  };
}

export function detectMagicMime(
  bytes: Uint8Array,
  fallbackTextMime: AllowedEvidenceMime,
): AllowedEvidenceMime {
  if (
    bytes.length >= 5 &&
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46 &&
    bytes[4] === 0x2d
  ) {
    return 'application/pdf';
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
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
    return 'image/webp';
  }
  if (
    bytes.length >= 12 &&
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70
  ) {
    return 'video/mp4';
  }
  return fallbackTextMime;
}

export function computeExaminationOutputHash(
  meta: Pick<
    IngestedAttachmentMeta,
    | 'filename'
    | 'mime_type'
    | 'detected_mime_type'
    | 'byte_size'
    | 'binary_sha256'
    | 'document_class'
    | 'pii_redactions_count'
    | 'extracted_refs'
    | 'record_count'
    | 'examination_status'
    | 'examination_summary'
    | 'image_forensics'
    | 'media_check'
  >,
): string {
  const mediaDigest = meta.media_check
    ? {
        status: meta.media_check.status,
        kind: meta.media_check.kind,
        score: meta.media_check.score,
        threshold: meta.media_check.threshold,
        verdict_lead: meta.media_check.verdict_lead,
        model: meta.media_check.model,
        model_revision: meta.media_check.model_revision ?? null,
        frames_checked: meta.media_check.frames_checked ?? null,
        flagged_frames: meta.media_check.flagged_frames ?? null,
        reason: meta.media_check.reason ?? null,
      }
    : null;
  return sha256Hex(
    JSON.stringify({
      filename: meta.filename,
      detected_mime_type: meta.detected_mime_type ?? meta.mime_type,
      byte_size: meta.byte_size,
      binary_sha256: meta.binary_sha256,
      document_class: meta.document_class,
      pii_redactions_count: meta.pii_redactions_count,
      extracted_refs: meta.extracted_refs,
      record_count: meta.record_count,
      examination_status: meta.examination_status ?? null,
      examination_summary: meta.examination_summary ?? null,
      ...(meta.image_forensics ? { image_forensics: meta.image_forensics } : {}),
      media_check: mediaDigest,
    }),
  );
}

export function finalizeEvidenceExamination(
  meta: IngestedAttachmentMeta,
  opts?: {
    processedAt?: string;
    processorSoftware?: string;
    processorVersion?: string;
  },
): IngestedAttachmentMeta {
  const detectedMime = meta.detected_mime_type ?? meta.mime_type;
  const processedAt = opts?.processedAt ?? meta.processed_at ?? meta.ingested_at ?? new Date().toISOString();
  const processorSoftware = opts?.processorSoftware ?? meta.processor_software ?? DEFAULT_INGESTION_SOFTWARE;
  const processorVersion = opts?.processorVersion ?? meta.processor_version ?? DEFAULT_INGESTION_VERSION;

  let examinationStatus: EvidenceExaminationStatus = 'completed';
  const summaryParts: string[] = [
    `Magic-byte header matched ${detectedMime} (${meta.byte_size.toLocaleString('en-US')} B)`,
  ];
  if (meta.record_count !== null) {
    const unit =
      detectedMime === 'application/pdf'
        ? 'page marker(s)'
        : detectedMime === 'text/plain'
          ? 'non-empty line(s)'
          : 'record(s)';
    summaryParts.push(`${meta.record_count} ${unit} parsed`);
  }
  summaryParts.push(`${meta.pii_redactions_count} POPIA s19 PII token(s) masked`);
  if (meta.extracted_refs.length > 0) {
    summaryParts.push(`extracted claim/policy ref(s): ${meta.extracted_refs.join(', ')}`);
  }

  if (meta.image_forensics) {
    const imgf = meta.image_forensics;
    const exifBits: string[] = [];
    if (imgf.camera_make || imgf.camera_model) {
      exifBits.push(`device ${[imgf.camera_make, imgf.camera_model].filter(Boolean).join(' ')}`);
    }
    if (imgf.captured_at) exifBits.push(`captured ${imgf.captured_at}`);
    if (imgf.editing_software_detected.length > 0) {
      exifBits.push(`editing software trace (${imgf.editing_software_detected.join(', ')})`);
    } else if (imgf.software) {
      exifBits.push(`software ${imgf.software}`);
    }
    if (imgf.screenshot_markers.length > 0) {
      exifBits.push(`screen-capture marker (${imgf.screenshot_markers.join(', ')})`);
    }
    if (imgf.metadata_stripped) exifBits.push('JPEG EXIF stripped');
    summaryParts.push(
      `image header scan (${imgf.container.toUpperCase()}): ${
        exifBits.length > 0 ? exifBits.join(', ') : 'no editing or camera tags embedded'
      }`,
    );
  }

  if (meta.media_check) {
    if (meta.media_check.status === 'checked') {
      examinationStatus = 'completed';
      summaryParts.push(
        `synthetic-media lead check: ${meta.media_check.verdict_lead ?? 'checked'} (score ${
          meta.media_check.score !== null ? meta.media_check.score.toFixed(3) : 'n/a'
        })`,
      );
    } else {
      examinationStatus = 'partial';
      summaryParts.push(
        `synthetic-media model check unavailable (${meta.media_check.reason ?? 'not_run'})`,
      );
    }
  }

  const examinationSummary = `${summaryParts.join('; ')}.`;
  const next: IngestedAttachmentMeta = {
    ...meta,
    detected_mime_type: detectedMime,
    processed_at: processedAt,
    processor_software: processorSoftware,
    processor_version: processorVersion,
    examination_status: examinationStatus,
    examination_summary: examinationSummary,
  };
  next.examination_output_sha256 = computeExaminationOutputHash(next);
  return next;
}

export function processEvidencePayload(params: {
  bytes: Uint8Array;
  filename: string;
  mimeType: string;
  binarySha256: string;
  captureMode: IngestionCaptureMode;
  investigatorNote?: string;
  imageDimensions?: { width: number; height: number } | null;
  ingestedAt?: string;
  processedAt?: string;
  processorSoftware?: string;
  processorVersion?: string;
}): ProcessedEvidenceDocument {
  const ingestedAt = params.ingestedAt ?? new Date().toISOString();
  const declaredMimeRaw = params.mimeType.trim().toLowerCase().split(';')[0] || '';
  const declaredMime = declaredMimeRaw ? declaredMimeRaw.slice(0, 120) : null;
  const safeFilename = sanitizeIngestionFilename(params.filename);
  const mime = normalizeAllowedMime(params.mimeType, safeFilename);
  if (!mime) {
    throw new Error(
      'Unsupported file format. Allowed formats: PDF, PNG, JPEG, WebP, MP4, CSV, JSON, TXT.',
    );
  }

  const magicCheck = verifyMagicBytes(params.bytes, mime);
  if (!magicCheck.ok) {
    throw new Error(magicCheck.reason || 'File header validation failed.');
  }
  const detectedMime = detectMagicMime(params.bytes, mime);

  // Strict extension normalisation (Prompt 1 NEW-02): the stored name keeps only the
  // stem plus the single extension of the verified type, so "evil.png.exe" holding
  // PNG bytes is stored as "evil.png" — never with a second, misleading extension.
  const extByMime: Record<string, string> = {
    'application/pdf': 'pdf', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp',
    'video/mp4': 'mp4', 'text/csv': 'csv', 'application/json': 'json', 'text/plain': 'txt',
  };
  const storedFilename = `${safeFilename.replace(/(\.[a-zA-Z0-9]{1,10})+$/, '') || 'evidence_document'}.${extByMime[mime] ?? 'bin'}`;

  let rawExtract = '';
  let recordCount: number | null = null;

  if (mime === 'text/csv') {
    const text = new TextDecoder('utf-8', { fatal: false }).decode(params.bytes);
    const csvInfo = parseCsvSummary(text);
    recordCount = csvInfo.recordCount;
    rawExtract = csvInfo.previewText;
  } else if (mime === 'text/json' as string || mime === 'application/json') {
    const text = new TextDecoder('utf-8', { fatal: false }).decode(params.bytes);
    try {
      const jsonInfo = parseJsonSummary(text);
      recordCount = jsonInfo.recordCount;
      rawExtract = jsonInfo.previewText;
    } catch {
      throw new Error('Malformed JSON claim record rejected.');
    }
  } else if (mime === 'text/plain') {
    const text = new TextDecoder('utf-8', { fatal: false }).decode(params.bytes);
    const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
    recordCount = lines.length;
    rawExtract = `Text statement (${lines.length} non-empty line(s)): ${lines.slice(0, 4).join(' ').slice(0, 280)}`;
  } else if (mime === 'application/pdf') {
    const ascii = new TextDecoder('latin1').decode(params.bytes);
    // Active content is refused at the door (Prompt 1 NEW-03): a /JavaScript or /JS
    // action dictionary means scripts embedded in evidence. (Compressed object
    // streams can still hide one — this catches the plain-text dictionaries.)
    if (/\/(?:JavaScript|JS)(?![A-Za-z0-9])/.test(ascii)) {
      throw new Error('PDF rejected: embedded JavaScript (active content) is not accepted as evidence. Flatten or print the PDF to a new file and upload that instead.');
    }
    const versionMatch = ascii.match(/^%PDF-(\d+\.\d+)/);
    const pageMatches = ascii.match(/\/Type\s*\/Page\b/g);
    const pages = pageMatches ? pageMatches.length : 1;
    recordCount = pages;
    // Extract readable title/subject text segments if uncompressed
    const titleMatch = ascii.match(/\/Title\s*\(([^()]{2,80})\)/);
    rawExtract = `PDF v${versionMatch?.[1] ?? '1.x'} (${pages} page marker(s), ${params.bytes.byteLength.toLocaleString('en-US')} bytes)${titleMatch ? ` · Embedded Title: ${titleMatch[1]}` : ''}`;
  } else {
    const dims =
      params.imageDimensions &&
      params.imageDimensions.width > 0 &&
      params.imageDimensions.height > 0
        ? ` (${params.imageDimensions.width}x${params.imageDimensions.height}px)`
        : '';
    rawExtract = mime === 'video/mp4'
      ? `${params.captureMode === 'camera' ? 'Live camera video capture' : 'Video clip'} [${mime}], ${params.bytes.byteLength.toLocaleString('en-US')} bytes`
      : `${params.captureMode === 'camera' ? 'Live camera optical capture' : 'Image scan'} [${mime}]${dims}, ${params.bytes.byteLength.toLocaleString('en-US')} bytes`;
  }

  const fullTextForScanning =
    mime === 'text/csv' || mime === 'application/json' || mime === 'text/plain'
      ? new TextDecoder('utf-8', { fatal: false }).decode(params.bytes)
      : rawExtract;

  const extractedRefs = extractInsuranceReferences(
    `${storedFilename} ${fullTextForScanning} ${params.investigatorNote ?? ''}`,
  );
  const docClass = classifyInsuranceDocument({
    filename: storedFilename,
    mime,
    captureMode: params.captureMode,
    textSample: fullTextForScanning.slice(0, 2000),
  });

  const { masked: maskedExtract, redactionCount: extractRedactions } =
    redactAndCountPii(rawExtract);
  const { masked: maskedNote, redactionCount: noteRedactions } =
    redactAndCountPii((params.investigatorNote ?? '').trim().slice(0, 400));

  const totalRedactions = extractRedactions + noteRedactions;
  const modeLabel =
    params.captureMode === 'camera' ? 'Camera Capture' : 'Drag-and-Drop';
  const refNote =
    extractedRefs.length > 0 ? ` · Refs: ${extractedRefs.join(', ')}` : '';
  const piiNote =
    totalRedactions > 0
      ? ` · POPIA s19 masked ${totalRedactions} PII token(s)`
      : '';
  const noteSuffix = maskedNote ? ` · Investigator note: ${maskedNote}` : '';

  const extractedSummary = `[${docClass} · ${modeLabel}] File "${storedFilename}" (${params.bytes.byteLength} B, binary SHA-256 ${params.binarySha256.slice(0, 16)}…). ${maskedExtract}${refNote}${piiNote}${noteSuffix}`;

  const suggestedTitle =
    params.captureMode === 'camera'
      ? `${docClass} — ${storedFilename}`
      : `${docClass}: ${storedFilename}`;

  const imageForensics =
    mime === 'image/jpeg' || mime === 'image/png' || mime === 'image/webp'
      ? summarizeImageForensics(
          inspectImageForensics(params.bytes, { filename: storedFilename }),
        )
      : undefined;

  const finalizedMeta = finalizeEvidenceExamination(
    {
      filename: storedFilename,
      mime_type: mime,
      declared_mime_type: declaredMime,
      detected_mime_type: detectedMime,
      byte_size: params.bytes.byteLength,
      binary_sha256: params.binarySha256,
      capture_mode: params.captureMode,
      document_class: docClass,
      pii_redactions_count: totalRedactions,
      extracted_refs: extractedRefs,
      record_count: recordCount,
      ingested_at: ingestedAt,
      ...(imageForensics ? { image_forensics: imageForensics } : {}),
    },
    {
      processedAt: params.processedAt ?? new Date().toISOString(),
      processorSoftware: params.processorSoftware,
      processorVersion: params.processorVersion,
    },
  );

  return {
    meta: finalizedMeta,
    suggested_title: suggestedTitle.slice(0, 120),
    suggested_case_ref: preferredSuggestedCaseRef(extractedRefs),
    extracted_summary: extractedSummary,
    sanitized_note: maskedNote,
  };
}
