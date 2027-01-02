import test from 'node:test';
import assert from 'node:assert/strict';
import {
  scanPdfForEdits, dHashFromGray, hammingDistance, perceptualHashesSimilar,
  dateConflictFindings, serialFindings, saIdChecksumValid, signatureReuseFindings,
  balanceMathFindings,
} from './docForensics';
import { syntheticValidSaId } from './syntheticSaId';

// Minimal synthetic PDF with a given number of incremental updates and Info dates.
function makePdf(opts: { updates: number; creation?: string; mod?: string; producer?: string }): Buffer {
  const info = `<< /Producer (${opts.producer ?? 'Sample Scanner 1.0'})${opts.creation ? ` /CreationDate (${opts.creation})` : ''}${opts.mod ? ` /ModDate (${opts.mod})` : ''} >>`;
  let body = '%PDF-1.4\n1 0 obj ' + info + '\nendobj\ntrailer <<>>\n%%EOF';
  for (let i = 0; i < opts.updates; i++) body += `\n3 ${i} obj << /Annots [] >> endobj\n%%EOF`;
  return Buffer.from(body, 'latin1');
}

test('PDF edit detection: incremental updates + ModDate/CreationDate mismatch', () => {
  const clean = scanPdfForEdits(makePdf({ updates: 0, creation: 'D:20261101090000', mod: 'D:20261102090000' }));
  assert.equal(clean.findings.length, 0);
  assert.equal(clean.incremental_update_count, 0);
  const edited = scanPdfForEdits(makePdf({ updates: 2, creation: 'D:20261105090000', mod: 'D:20261101090000' }));
  assert.equal(edited.incremental_update_count, 2);
  const kinds = edited.findings.map((f) => f.kind);
  assert.ok(kinds.includes('pdf_incremental_updates') && kinds.includes('pdf_date_mismatch'));
  for (const f of edited.findings) {
    assert.equal(f.evidence_class, 'verified_fact');
    assert.ok(f.innocent_explanations.length >= 1);
    assert.match(f.summary, /inconsistency to review/);
    assert.doesNotMatch(f.summary, /forg|fraud|fake|criminal/i);
  }
});

test('PDF dates: escaped-colon form D\\072... is read, and a modification months after creation is a lead', () => {
  // Fictional-pack pattern (Jan 2027): Canva-written files escape the colon as
  // \072. A plain "D:" reader sees no dates at all (Created n/a) and both date
  // checks stay silent on the whole family.
  const late = scanPdfForEdits(makePdf({ updates: 0, producer: 'Canva', creation: 'D\\07220260527091200', mod: 'D\\07220261025120000' }));
  assert.equal(late.creation_date, '2026-05-27');
  assert.equal(late.mod_date, '2026-10-25');
  assert.equal(late.producer, 'Canva');
  const mismatch = late.findings.find((f) => f.kind === 'pdf_date_mismatch');
  assert.ok(mismatch, 'five-months-later modification is flagged');
  assert.match(mismatch.summary, /modified 151 days after it was created/);
  assert.equal(mismatch.details.days_after_creation, 151);

  const soon = scanPdfForEdits(makePdf({ updates: 0, creation: 'D\\07220261001090000', mod: 'D\\07220261020150000' }));
  assert.equal(soon.creation_date, '2026-10-01');
  assert.equal(soon.mod_date, '2026-10-20');
  assert.equal(soon.findings.length, 0, 'a routine re-save within a month is not flagged');
});

test('serial findings: an ID with a valid check digit but an impossible birth date (month 13) is flagged', () => {
  const impossible = syntheticValidSaId('631322020208'); // YYMMDD = 63/13/22: checksum right, date impossible
  assert.ok(saIdChecksumValid(impossible), 'fixture really does pass Luhn');
  const findings = serialFindings({ claim_id: 'SYN-1', document_label: 'the ID document', sa_id_number: impossible });
  assert.ok(!findings.some((f) => f.kind === 'invalid_id_checksum'), 'checksum itself agrees');
  const dob = findings.find((f) => f.kind === 'invalid_id_birth_date');
  assert.ok(dob, 'impossible birth date is its own finding');
  assert.match(dob.summary, /631322.*not a real date of birth/);
});

test('dHash: identical images match, a one-pixel change stays within threshold, different content does not', () => {
  const w = 36, h = 24;
  const base = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) base[y * w + x] = (x * 7 + y * 3) % 256;
  const h1 = dHashFromGray(w, h, base);
  assert.match(h1, /^[0-9a-f]{16}$/);
  assert.equal(hammingDistance(h1, h1), 0);
  const noisy = Uint8Array.from(base); noisy[0] = (noisy[0] + 40) % 256;
  const h2 = dHashFromGray(w, h, noisy);
  assert.ok(perceptualHashesSimilar(h1, h2).similar, `distance ${hammingDistance(h1, h2)}`);
  let s0 = 42;
  const rnd = () => { s0 = (s0 * 1103515245 + 12345) & 0x7fffffff; return s0 % 256; };
  const different = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) different[i] = rnd();
  const h3 = dHashFromGray(w, h, different);
  assert.ok(hammingDistance(h1, h3) > 10, `distance ${hammingDistance(h1, h3)}`);
});

test('date, serial, signature, balance checks stay neutral and carry evidence class', () => {
  const dates = dateConflictFindings({ claim_id: 'c1', claim_date_of_death: '2026-11-20', document_label: 'BI-1663', document_date_of_death: '2026-11-21', document_issue_date: '2026-11-25', claim_submitted_at: '2026-11-24T10:00:00Z' });
  assert.equal(dates.length, 2);
  // A checksum-valid fictional ID built at run time, and an invalid one.
  const valid = syntheticValidSaId('800101500908');
  assert.equal(saIdChecksumValid(valid), true);
  const serials = serialFindings({ claim_id: 'c1', document_label: 'Death certificate', serial_number: 'SN-001', reference_serial_number: 'SN-002', sa_id_number: '8001015009088' });
  assert.equal(serials.length, 2);
  assert.ok(serials.some((f) => f.kind === 'invalid_id_checksum'));
  const sig = signatureReuseFindings([
    { claim_id: 'c1', doctor_id: 'dr_a', signature_hash: 'sha256:' + 'a'.repeat(16) },
    { claim_id: 'c2', doctor_id: 'dr_b', signature_hash: 'sha256:' + 'a'.repeat(16) },
    { claim_id: 'c3', doctor_id: 'dr_a', signature_hash: 'sha256:' + 'b'.repeat(16) },
  ]);
  assert.equal(sig.length, 1);
  assert.equal(sig[0].severity, 'priority_review');
  const bal = balanceMathFindings({ document_label: 'Bank statement', opening_balance_cents: 100000, closing_balance_cents: 150000, transactions: [{ amount_cents: 40000 }] });
  assert.equal(bal.length, 1);
  assert.match(bal[0].summary, /does not add up/);
  const balOk = balanceMathFindings({ document_label: 'Bank statement', opening_balance_cents: 100000, closing_balance_cents: 140000, transactions: [{ amount_cents: 40000 }] });
  assert.equal(balOk.length, 0);
  for (const f of [...dates, ...serials, ...sig, ...bal]) {
    assert.ok(f.evidence_class);
    assert.ok(f.next_human_step.startsWith('A person'));
    assert.doesNotMatch(f.summary, /forg|fraud|fake|criminal/i);
  }
});

test('PDF Info reading: ReportLab escaped-paren Producer reads in full', () => {
  const bytes = Buffer.from(
    '%PDF-1.4\n1 0 obj << /Producer (ReportLab PDF Library - \\(opensource\\)) /CreationDate (D:20261229110955+00\'00\') /ModDate (D:20261229110955+00\'00\') >> endobj\ntrailer <<>>\n%%EOF',
    'latin1',
  );
  const scan = scanPdfForEdits(bytes);
  assert.equal(scan.producer, 'ReportLab PDF Library - (opensource)');
  assert.equal(scan.creation_date, '2026-12-29');
  assert.equal(scan.mod_date, '2026-12-29');
});

test('PDF Info reading: in an incrementally updated file the LAST Info dictionary wins', () => {
  const bytes = Buffer.from([
    '%PDF-1.4',
    '1 0 obj << /Producer (Fictional Maker 1) /CreationDate (D:20260527090000) /ModDate (D:20260528090000) >> endobj',
    'trailer <<>>',
    '%%EOF',
    '2 0 obj << /Producer (Fictional Maker 1) /CreationDate (D:20260527090000) /ModDate (D:20261025120000) >> endobj',
    'trailer <<>>',
    '%%EOF',
  ].join('\n'), 'latin1');
  const scan = scanPdfForEdits(bytes);
  assert.equal(scan.creation_date, '2026-05-27');
  assert.equal(scan.mod_date, '2026-10-25', 'the later update supersedes the original ModDate');
  const mismatch = scan.findings.find((f) => f.kind === 'pdf_date_mismatch');
  assert.ok(mismatch, 'modified 151 days after creation is flagged in the right direction');
  assert.match(mismatch.summary, /modified 151 days after it was created/);
});

test('PDF Info reading: hex-string dates decode', () => {
  const hex = (v: string) => Buffer.from(v, 'latin1').toString('hex').toUpperCase();
  const bytes = Buffer.from(
    `%PDF-1.4\n1 0 obj << /Producer (Fictional Maker 1) /CreationDate <${hex('D:20261101090000')}> /ModDate <${hex('D:20261001090000')}> >> endobj\ntrailer <<>>\n%%EOF`,
    'latin1',
  );
  const scan = scanPdfForEdits(bytes);
  assert.equal(scan.creation_date, '2026-11-01');
  assert.equal(scan.mod_date, '2026-10-01');
});
