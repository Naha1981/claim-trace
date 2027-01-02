// Document and media forensics (pilot spec P1-5, pack Test 6). Sample data only.
// Every check produces a neutral "document finding": an inconsistency for a
// person to review, never a verdict and never the word "forged". Each finding
// carries an evidence class and an innocent explanation. Nothing here blocks
// a claim by itself.
import { parseSaId } from './claimDataChecks';

export type EvidenceClass = 'verified_fact' | 'documented_allegation' | 'inference' | 'hypothesis' | 'unknown';

export interface DocumentFinding {
  finding_id: string;
  kind:
    | 'pdf_incremental_updates'
    | 'pdf_date_mismatch'
    | 'perceptual_hash_match'
    | 'date_conflict'
    | 'serial_mismatch'
    | 'invalid_id_checksum'
    | 'invalid_id_birth_date'
    | 'signature_reuse'
    | 'cause_mismatch'
    | 'field_unread'
    | 'balance_math_mismatch'
    | 'contact_domain_review'
    | 'nomination_review'
    | 'document_mismatch'
    | 'document_unreadable';
  severity: 'info' | 'review' | 'priority_review';
  evidence_class: EvidenceClass;
  summary: string; // neutral wording: "inconsistency to review", never an accusation
  details: Record<string, unknown>;
  innocent_explanations: string[];
  next_human_step: string;
}

let seq = 0;
const fid = () => `df_${(++seq).toString(36).padStart(4, '0')}_${Date.now().toString(36)}`;
const review = 'A person reviews the source document and the claim file side by side before acting on this.';

// ---------- PDF edit detection ----------
// Byte-scan of the PDF structure: incremental updates leave multiple %%EOF
// markers; the Info dictionary carries Producer / CreationDate / ModDate.
export interface PdfEditScan {
  incremental_update_count: number;
  producer?: string;
  creation_date?: string;
  mod_date?: string;
  findings: DocumentFinding[];
}

// Reads an Info-dictionary string field. Literal strings may escape their
// parentheses (ReportLab writes e.g. "Producer (ReportLab PDF Library -
// \(opensource\))"), which a [^)] capture truncates at the first escaped
// close; the same value may also arrive as a hex string. An incrementally
// updated file repeats the Info dictionary, and the LAST occurrence is the
// current one — reading the first would report the pre-edit dates.
const readInfoField = (text: string, field: string): string | undefined => {
  const candidates: Array<{ index: number; value: string }> = [];
  const literal = new RegExp(`/${field}\\s*\\(((?:\\\\.|[^()\\\\]){0,240})\\)`, 'g');
  for (const m of text.matchAll(literal)) candidates.push({ index: m.index, value: m[1] });
  const hex = new RegExp(`/${field}\\s*<([0-9A-Fa-f\\s]{4,480})>`, 'g');
  for (const m of text.matchAll(hex)) {
    const bytes = (m[1].replace(/\s/g, '').match(/../g) ?? []).map((h) => parseInt(h, 16));
    if (bytes[0] === 0xfe && bytes[1] === 0xff) {
      let decoded = '';
      for (let i = 2; i + 1 < bytes.length; i += 2) decoded += String.fromCharCode((bytes[i] << 8) | bytes[i + 1]);
      candidates.push({ index: m.index, value: decoded });
    } else {
      candidates.push({ index: m.index, value: String.fromCharCode(...bytes) });
    }
  }
  candidates.sort((a, b) => a.index - b.index);
  return candidates[candidates.length - 1]?.value;
};
// PDF literal strings escape characters as \DDD (octal): real-world generators
// (Canva and others) write the date colon as \072, i.e. D\07220260527... A
// reader that only accepts the plain "D:" form silently reads no date at all
// on that whole family of files (verified on a fictional test pack, Jan 2027).
const unescapePdfString = (s: string): string =>
  s.replace(/\\([0-7]{1,3})/g, (_m, o: string) => String.fromCharCode(parseInt(o, 8))).replace(/\\(.)/g, '$1');
// PDF dates look like D:YYYYMMDDHHmmSS... -> YYYY-MM-DD for comparison.
const pdfDateToIso = (d: string | undefined): string | undefined => {
  if (!d) return undefined;
  const plain = unescapePdfString(d);
  const m = plain.match(/^D:(\d{4})(\d{2})(\d{2})/) ?? plain.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : undefined;
};

export function scanPdfForEdits(pdfBytes: Uint8Array): PdfEditScan {
  const text = new TextDecoder('latin1').decode(pdfBytes);
  const eofCount = (text.match(/%%EOF/g) ?? []).length;
  const incrementalUpdates = Math.max(0, eofCount - 1);
  const producerField = readInfoField(text, 'Producer');
  const producer = producerField ? unescapePdfString(producerField) : undefined;
  const creation = readInfoField(text, 'CreationDate');
  const mod = readInfoField(text, 'ModDate');
  const findings: DocumentFinding[] = [];
  if (incrementalUpdates > 0) {
    findings.push({
      finding_id: fid(), kind: 'pdf_incremental_updates', severity: 'review', evidence_class: 'verified_fact',
      summary: `The PDF contains ${incrementalUpdates} incremental update${incrementalUpdates > 1 ? 's' : ''}, an inconsistency to review.`,
      details: { incremental_update_count: incrementalUpdates },
      innocent_explanations: [
        'Many scanners, print-to-PDF tools and form fillers add incremental updates to clean documents.',
        'E-signature platforms append a signature layer as an incremental update.',
      ],
      next_human_step: review,
    });
  }
  const cIso = pdfDateToIso(creation);
  const mIso = pdfDateToIso(mod);
  if (cIso && mIso && mIso < cIso) {
    findings.push({
      finding_id: fid(), kind: 'pdf_date_mismatch', severity: 'review', evidence_class: 'verified_fact',
      summary: `The PDF modification date (${mIso}) is earlier than its creation date (${cIso}), an inconsistency to review.`,
      details: { producer, creation_date: cIso, mod_date: mIso },
      innocent_explanations: ['Wrong device clock on the machine that created or edited the file is common.'],
      next_human_step: review,
    });
  }
  // The mirror case matters more for claims: a file changed long after it was
  // issued (fictional-pack fault 07: created 27 May, modified 25 Oct). Saving
  // a clean document legitimately updates ModDate, so only a long gap is a
  // lead — and the summary asks the question, it does not answer it.
  if (cIso && mIso && mIso > cIso) {
    const days = Math.round((Date.parse(`${mIso}T00:00:00Z`) - Date.parse(`${cIso}T00:00:00Z`)) / 86_400_000);
    if (days > 30) {
      findings.push({
        finding_id: fid(), kind: 'pdf_date_mismatch', severity: 'review', evidence_class: 'verified_fact',
        summary: `The PDF was modified ${days} days after it was created (${cIso} to ${mIso}), an inconsistency to review: was this document changed after it was issued?`,
        details: { producer, creation_date: cIso, mod_date: mIso, days_after_creation: days },
        innocent_explanations: [
          'The document was re-saved or re-issued later and the later version was uploaded to the claim.',
          'A form-filler, scanner or e-signature tool updated the file when it was prepared for upload.',
        ],
        next_human_step: review,
      });
    }
  }
  return { incremental_update_count: incrementalUpdates, producer, creation_date: cIso, mod_date: mIso, findings };
}

// ---------- dHash perceptual hashing ----------
// Classic dHash: downscale to 9x8 grayscale, compare each pixel to its right
// neighbour, 64 bits rendered as 16 hex chars. Works on any pixel source;
// the browser side decodes images with canvas and passes RGBA here.
function toGray(width: number, height: number, rgba: ArrayLike<number>): Float64Array {
  const out = new Float64Array(width * height);
  for (let i = 0; i < width * height; i++) {
    out[i] = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2];
  }
  return out;
}

export function dHashFromRgba(width: number, height: number, rgba: ArrayLike<number>): string {
  if (width <= 0 || height <= 0 || rgba.length < width * height * 4) throw new Error('invalid pixel buffer');
  const gray = toGray(width, height, rgba);
  const bits: number[] = [];
  for (let y = 0; y < 8; y++) {
    const sy = Math.min(height - 1, Math.floor((y * height) / 8));
    for (let x = 0; x < 8; x++) {
      const sx0 = Math.min(width - 1, Math.floor((x * width) / 9));
      const sx1 = Math.min(width - 1, Math.floor(((x + 1) * width) / 9));
      bits.push(gray[sy * width + sx0] > gray[sy * width + sx1] ? 1 : 0);
    }
  }
  let hex = '';
  for (let i = 0; i < 64; i += 4) {
    hex += ((bits[i] << 3) | (bits[i + 1] << 2) | (bits[i + 2] << 1) | bits[i + 3]).toString(16);
  }
  return hex;
}

export function dHashFromGray(width: number, height: number, gray: ArrayLike<number>): string {
  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    rgba[i * 4] = rgba[i * 4 + 1] = rgba[i * 4 + 2] = gray[i];
    rgba[i * 4 + 3] = 255;
  }
  return dHashFromRgba(width, height, rgba);
}

export function hammingDistance(a: string, b: string): number {
  const n = Math.min(a.length, b.length);
  let d = Math.abs(a.length - b.length) * 4;
  for (let i = 0; i < n; i++) {
    const x = parseInt(a[i], 16) ^ parseInt(b[i], 16);
    d += ((x >> 3) & 1) + ((x >> 2) & 1) + ((x >> 1) & 1) + (x & 1);
  }
  return d;
}

// Two images are "similar" within this distance (out of 64 bits).
export const DHASH_MATCH_THRESHOLD = 10;
export function perceptualHashesSimilar(a: string, b: string, threshold = DHASH_MATCH_THRESHOLD): { similar: boolean; distance: number } {
  const distance = hammingDistance(a, b);
  return { similar: distance <= threshold, distance };
}

export function perceptualMatchFinding(otherClaimId: string, distance: number): DocumentFinding {
  return {
    finding_id: fid(), kind: 'perceptual_hash_match', severity: 'priority_review', evidence_class: 'verified_fact',
    summary: `A document image is visually very close (hash distance ${distance}) to a document on claim ${otherClaimId}, an inconsistency to review.`,
    details: { matched_claim_id: otherClaimId, hamming_distance: distance, threshold: DHASH_MATCH_THRESHOLD },
    innocent_explanations: ['Similar-looking documents may be scans of one original, or the same blank form filled in twice.'],
    next_human_step: review,
  };
}

// ---------- Date / serial / signature / balance checks ----------
export function saIdChecksumValid(idNumber: string): boolean {
  if (!/^\d{13}$/.test(idNumber)) return false;
  const digits = idNumber.split('').map(Number);
  // Luhn over the first 12 digits, check digit last (SA ID).
  let sum = 0;
  for (let i = 0; i < 13; i++) {
    let d = digits[12 - i];
    if (i % 2 === 1) { d *= 2; if (d > 9) d -= 9; }
    sum += d;
  }
  return sum % 10 === 0;
}

export interface DocDateFacts {
  claim_id: string;
  claim_date_of_death: string;
  document_label: string;
  document_date_of_death?: string;
  document_issue_date?: string;
  claim_submitted_at?: string;
}

export function dateConflictFindings(f: DocDateFacts): DocumentFinding[] {
  const out: DocumentFinding[] = [];
  if (f.document_date_of_death && f.document_date_of_death !== f.claim_date_of_death) {
    out.push({
      finding_id: fid(), kind: 'date_conflict', severity: 'review', evidence_class: 'verified_fact',
      summary: `${f.document_label} records the date of death as ${f.document_date_of_death} but the claim records ${f.claim_date_of_death}, an inconsistency to review.`,
      details: { document_label: f.document_label, document_date: f.document_date_of_death, claim_date: f.claim_date_of_death },
      innocent_explanations: ['Capturing or transcription errors on either side are common, especially across date formats.'],
      next_human_step: 'A person confirms the date against the issuing authority record.',
    });
  }
  if (f.document_issue_date && f.claim_submitted_at && f.document_issue_date > f.claim_submitted_at.slice(0, 10)) {
    out.push({
      finding_id: fid(), kind: 'date_conflict', severity: 'review', evidence_class: 'verified_fact',
      summary: `${f.document_label} is dated ${f.document_issue_date}, after the claim was submitted (${f.claim_submitted_at.slice(0, 10)}), an inconsistency to review.`,
      details: { document_label: f.document_label, document_issue_date: f.document_issue_date, claim_submitted_at: f.claim_submitted_at },
      innocent_explanations: ['A replacement document issued later and uploaded to an earlier claim.'],
      next_human_step: review,
    });
  }
  return out;
}

export interface SerialFacts {
  claim_id: string;
  document_label: string;
  serial_number?: string;
  reference_serial_number?: string; // e.g. the same certificate's serial on another doc
  sa_id_number?: string;
}

export function serialFindings(f: SerialFacts): DocumentFinding[] {
  const out: DocumentFinding[] = [];
  if (f.serial_number && f.reference_serial_number && f.serial_number !== f.reference_serial_number) {
    out.push({
      finding_id: fid(), kind: 'serial_mismatch', severity: 'review', evidence_class: 'verified_fact',
      summary: `${f.document_label} shows serial ${f.serial_number} while the reference record shows ${f.reference_serial_number}, an inconsistency to review.`,
      details: { document_label: f.document_label, serial_number: f.serial_number, reference_serial_number: f.reference_serial_number },
      innocent_explanations: ['A re-issued certificate carries a new serial number.'],
      next_human_step: 'A person verifies the serial with the issuing authority.',
    });
  }
  if (f.sa_id_number && !saIdChecksumValid(f.sa_id_number)) {
    out.push({
      finding_id: fid(), kind: 'invalid_id_checksum', severity: 'review', evidence_class: 'verified_fact',
      summary: `The SA ID number on ${f.document_label} fails the checksum, an inconsistency to review.`,
      details: { document_label: f.document_label },
      innocent_explanations: ['OCR misread or a capturing typo; a digit transposition is the most common cause.'],
      next_human_step: 'A person re-checks the ID number against the physical document.',
    });
  }
  // A correct check digit does not make the number a real ID: the first six
  // digits must also be a date that exists (month 13 passes Luhn happily).
  // parseSaId already reports birth_date null for impossible dates; surface
  // it as its own finding instead of letting the checksum pass stand alone.
  const parsedId = f.sa_id_number ? parseSaId(f.sa_id_number) : null;
  if (parsedId && !parsedId.birth_date) {
    out.push({
      finding_id: fid(), kind: 'invalid_id_birth_date', severity: 'review', evidence_class: 'verified_fact',
      summary: `The SA ID number on ${f.document_label} starts with ${parsedId.id.slice(0, 6)}, which is not a real date of birth, an inconsistency to review.`,
      details: { document_label: f.document_label, id_first_six_digits: parsedId.id.slice(0, 6) },
      innocent_explanations: ['A capturing typo in the birth-date digits; the check digit was then recomputed or coincidentally still agrees.'],
      next_human_step: 'A person re-checks the ID number against the physical document and confirms with Home Affairs.',
    });
  }
  return out;
}

// Doctor-signature reuse: the same signature image appearing under different
// doctor identities across claims.
export interface SignatureFact { claim_id: string; doctor_id: string; doctor_name?: string; signature_hash: string }

export function signatureReuseFindings(facts: SignatureFact[]): DocumentFinding[] {
  const out: DocumentFinding[] = [];
  const byHash = new Map<string, SignatureFact[]>();
  for (const f of facts) {
    const list = byHash.get(f.signature_hash) ?? [];
    list.push(f);
    byHash.set(f.signature_hash, list);
  }
  for (const [hash, list] of byHash) {
    const doctorIds = new Set(list.map((f) => f.doctor_id));
    if (doctorIds.size > 1) {
      out.push({
        finding_id: fid(), kind: 'signature_reuse', severity: 'priority_review', evidence_class: 'verified_fact',
        summary: `The same signature image appears for ${doctorIds.size} different doctor identities across ${list.length} claim(s), an inconsistency to review.`,
        details: { signature_hash: hash, doctor_ids: [...doctorIds], claim_ids: [...new Set(list.map((f) => f.claim_id))] },
        innocent_explanations: ['A practice stamp shared within one practice, or a scanned letterhead reused by an admin office.'],
        next_human_step: 'A person confirms the signatures directly with the practice(s).',
      });
    }
  }
  return out;
}

// Bank-statement running-balance math.
export interface BankStatementFacts {
  document_label: string;
  opening_balance_cents: number;
  closing_balance_cents: number;
  transactions: { amount_cents: number }[]; // signed: credit positive, debit negative
}

export function balanceMathFindings(f: BankStatementFacts): DocumentFinding[] {
  const computed = f.opening_balance_cents + f.transactions.reduce((s, t) => s + t.amount_cents, 0);
  if (computed === f.closing_balance_cents) return [];
  return [{
    finding_id: fid(), kind: 'balance_math_mismatch', severity: 'review', evidence_class: 'verified_fact',
    summary: `The running balance on ${f.document_label} does not add up: opening plus transactions is R${(computed / 100).toFixed(2)} but the statement closes at R${(f.closing_balance_cents / 100).toFixed(2)}, an inconsistency to review.`,
    details: { document_label: f.document_label, opening_balance_cents: f.opening_balance_cents, computed_closing_cents: computed, stated_closing_cents: f.closing_balance_cents, difference_cents: f.closing_balance_cents - computed },
    innocent_explanations: ['A transaction line missed by OCR, or bank fees/interest shown outside the transaction list.'],
    next_human_step: 'A person requests the statement directly from the bank with the customer\u2019s consent.',
  }];
}
