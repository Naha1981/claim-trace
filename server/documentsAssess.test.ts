import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { intakeRoutes } from './insurerIntake';
import { syntheticValidSaId } from '../src/lib/engine/syntheticSaId';

// POST /documents/assess: reads uploaded claim documents (stateless), names
// each document type, pulls fields, and runs the existing pack checks on the
// extracted facts — the reading step the fictional pack could not reach.

const ID = syntheticValidSaId('790502461208');

async function pdfBase64(lines: string[]): Promise<string> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF();
  doc.setFontSize(10);
  lines.forEach((line, i) => doc.text(line, 10, 12 + i * 10));
  return Buffer.from(doc.output('arraybuffer')).toString('base64');
}

async function rig(withUser: boolean) {
  const app = express();
  app.use(express.json({ limit: '20mb' }));
  if (withUser) {
    app.use((req, _res, next) => {
      (req as unknown as { authUser?: unknown }).authUser = { user: { tenant_id: 'ten_assess_test', role: 'insurer_admin', user_id: 'usr_test' }, via: 'token' };
      next();
    });
  }
  app.use('/intake', intakeRoutes().router);
  const srv = app.listen(0);
  await new Promise((r) => srv.once('listening', r));
  const port = (srv.address() as { port: number }).port;
  const post = async (body: unknown) => {
    const res = await fetch(`http://127.0.0.1:${port}/intake/documents/assess`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    });
    return { status: res.status, json: JSON.parse(await res.text()) as Record<string, never> };
  };
  return { post, close: () => new Promise<void>((r) => srv.close(() => r())) };
}

test('documents/assess recognises a BI-1663, extracts its fields, and cross-checks it against the claim form', async () => {
  const r = await rig(true);
  try {
    const bi = await pdfBase64([
      'BI-1663 Notification of Death',
      'Deceased full names  Thandiwe Mokoena',
      `ID number  ${ID}`,
      'Date of birth  2 May 1979',
      'Date of death  22 November 2026',
      'Cause of death  Natural causes (fictional)',
    ]);
    const form = await pdfBase64([
      'TR4716 Claim Form',
      'Insured (deceased)  Thandiwe Mokoena',
      'Date of death  21 November 2026',
      'Amount claimed  R180 000',
    ]);
    const { status, json } = await r.post({ documents: [
      { file_name: '02_death_certificate.pdf', content_base64: bi },
      { file_name: '01_claim_form.pdf', content_base64: form },
    ] });
    assert.equal(status, 200);
    const docs = json.documents as Array<{ type: string; fields: Record<string, string> }>;
    assert.equal(docs[0].type, 'death_certificate');
    assert.equal(docs[0].fields.date_of_death, '2026-11-22');
    assert.equal(docs[0].fields.id_number, ID);
    assert.equal(docs[1].type, 'claim_form');
    const checks = (json.pack as { checks: Array<{ id: string; result: string }> }).checks;
    assert.equal(checks.find((c) => c.id === 'dc_date')?.result, 'inconsistent', '21 Nov (form) vs 22 Nov (BI-1663) is caught without retyping');
    assert.equal(checks.find((c) => c.id === 'dc_name')?.result, 'consistent');
  } finally { await r.close(); }
});

test('documents/assess refuses signed-out callers when sign-in is required, and bad input plainly', async () => {
  const prev = process.env.NAHASHIELD_LOGIN;
  process.env.NAHASHIELD_LOGIN = 'on';
  const r = await rig(false);
  try {
    const denied = await r.post({ documents: [{ file_name: 'x.pdf', content_base64: Buffer.from('%PDF-').toString('base64') }] });
    assert.equal(denied.status, 401);
  } finally { await r.close(); process.env.NAHASHIELD_LOGIN = prev; }

  const r2 = await rig(true);
  try {
    assert.equal((await r2.post({ documents: [] })).status, 400);
    const badType = await r2.post({ documents: [{ file_name: 'notes.docx', content_base64: Buffer.from('x').toString('base64') }] });
    assert.equal(badType.status, 200);
    assert.match(JSON.stringify(badType.json), /Only PDF or text documents/);
  } finally { await r2.close(); }
});

async function multiPagePdfBase64(pages: string[][]): Promise<string> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF();
  pages.forEach((lines, pi) => {
    if (pi) doc.addPage();
    doc.setFontSize(10);
    lines.forEach((line, i) => doc.text(line, 10, 12 + i * 10));
  });
  return Buffer.from(doc.output('arraybuffer')).toString('base64');
}

test('documents/assess: a PDF with no readable text layer says so plainly instead of silently reading nothing', async () => {
  const r = await rig(true);
  try {
    const blank = await pdfBase64([]);
    const { status, json } = await r.post({ documents: [{ file_name: 'scan.pdf', content_base64: blank }] });
    assert.equal(status, 200);
    const docs = json.documents as Array<{ type: string; error?: string; pages_read?: number; chars_extracted?: number }>;
    assert.equal(docs[0].type, 'unknown');
    assert.match(docs[0].error ?? '', /no readable text layer/);
    assert.equal(docs[0].pages_read, 1, 'the extraction pass states how many pages were read');
    assert.equal(docs[0].chars_extracted, 0, '...and how many characters came out');
    assert.doesNotMatch(docs[0].error ?? '', /probably a scan/i, 'never infer a scan from extraction returning nothing');
  } finally { await r.close(); }
});

test('documents/assess: differing serials across pages of one PDF produce a serial-mismatch finding', async () => {
  const r = await rig(true);
  try {
    const bi = await multiPagePdfBase64([
      ['BI-1663 Notification of Death', 'Form serial  BI-FIC-1663-004471', 'Date of death  22 November 2026'],
      ['BI-1663 Notification of Death (continued)', 'Form serial  BI-FIC-1663-004471'],
      ['BI-1663 Notification of Death (continued)', 'Form serial  BI-FIC-1663-004417'],
    ]);
    const { status, json } = await r.post({ documents: [{ file_name: '02_death_certificate.pdf', content_base64: bi }] });
    assert.equal(status, 200);
    const findings = json.findings as Array<{ kind: string; summary: string }>;
    const serial = findings.find((f) => f.kind === 'serial_mismatch');
    assert.ok(serial, 'page 3 serial differs from pages 1-2');
    assert.match(serial.summary, /004471/);
    assert.match(serial.summary, /004417/);
  } finally { await r.close(); }
});

test('documents/assess: an extraction failure reports the error itself, with zero pages read', async () => {
  const r = await rig(true);
  try {
    const garbage = Buffer.from('%PDF- definitely not a real pdf document').toString('base64');
    const { status, json } = await r.post({ documents: [{ file_name: 'broken.pdf', content_base64: garbage }] });
    assert.equal(status, 200);
    const docs = json.documents as Array<{ type: string; error?: string; pages_read?: number }>;
    assert.equal(docs[0].pages_read, 0);
    assert.match(docs[0].error ?? '', /could not be read:/);
    assert.doesNotMatch(docs[0].error ?? '', /probably a scan/i);
  } finally { await r.close(); }
});

test('documents/assess: a two-column death certificate pairs each label with its own value', async () => {
  const r = await rig(true);
  try {
    const { jsPDF } = await import('jspdf');
    const doc = new jsPDF();
    doc.setFontSize(10);
    doc.text('BI-1663 Notification of Death', 10, 12);
    const rows: Array<[string, string]> = [
      ['Deceased full names', 'Thandiwe Mokoena'],
      ['ID number', ID],
      ['Date of birth', '2 May 1979'],
      ['Date of death', '22 November 2026'],
      ['Sex', 'F'],
      ['Cause of death', 'Natural causes'],
    ];
    rows.forEach(([label, value], i) => {
      const y = 30 + i * 14;
      doc.text(label, 10, y);
      doc.text(value, 130, y + 5);
    });
    const b64 = Buffer.from(doc.output('arraybuffer')).toString('base64');
    const { status, json } = await r.post({ documents: [{ file_name: '02_death_certificate.pdf', content_base64: b64 }] });
    assert.equal(status, 200);
    const docs = json.documents as Array<{ type: string; fields: Record<string, string>; pages_read?: number }>;
    assert.equal(docs[0].type, 'death_certificate');
    assert.equal(docs[0].fields.id_number, ID, 'never the next label ("Date of birth")');
    assert.equal(docs[0].fields.date_of_death, '2026-11-22', 'never the next label ("Sex")');
    assert.equal(docs[0].fields.deceased_name, 'Thandiwe Mokoena');
    assert.equal(docs[0].pages_read, 1);
  } finally { await r.close(); }
});
