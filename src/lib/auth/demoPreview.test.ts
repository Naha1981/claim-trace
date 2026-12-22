// 22 Dec 2026 walkthrough (P0 #1, #2, #8, #9): the signed-out Demo Preview is a strict gate plus
// fictional, clearly-marked content. These tests lock the gate, the wording and the watermarks so a
// real organisation can never be shown sample data and a sample screen can never read as verified.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CREATE_WORKSPACE_CTA,
  DEMO_PREVIEW_ROLE_LABEL,
  PREVIEW_CTA,
  SYNTHETIC_WATERMARK,
  CHECKLIST_STATUS_LABEL,
  demoPreviewGate,
  fakeHash,
  previewAuditExamples,
  previewCsvName,
  previewDocuments,
  tr4716Checklist,
  watermarkedCsv,
} from '../demoPreview';

test('the preview gate opens only when signed out, opted in, synthetic and server-confirmed', () => {
  const allOpen = { signedIn: false, optedIn: true, dataMode: 'synthetic', serverConfirmedSample: true };
  assert.equal(demoPreviewGate(allOpen), true);
  assert.equal(demoPreviewGate({ ...allOpen, signedIn: true }), false, 'a signed-in browser is never the preview');
  assert.equal(demoPreviewGate({ ...allOpen, optedIn: false }), false, 'no look-around opt-in, no preview');
  assert.equal(demoPreviewGate({ ...allOpen, dataMode: 'insurer' }), false, "an insurer's own data is never the preview");
  assert.equal(demoPreviewGate({ ...allOpen, serverConfirmedSample: false }), false, 'without the server confirmation nothing opens');
});

test('the walkthrough wording is exactly what the live demo needs', () => {
  assert.equal(DEMO_PREVIEW_ROLE_LABEL, 'Demo Preview · Head of Forensics (no sign-in)');
  assert.equal(SYNTHETIC_WATERMARK, 'SYNTHETIC SAMPLE · NOT REAL DATA');
  assert.equal(CREATE_WORKSPACE_CTA, 'Export your own claims — create a free isolated workspace →');
  assert.equal(PREVIEW_CTA, 'Explore worked example (no sign-in)');
});

test('a preview CSV carries the watermark on the header and on every row', () => {
  const csv = watermarkedCsv(['claim_ref', 'amount_zar'], [['SYN-CLM-002', '26000'], ['SYN-TL-01', '26000']]);
  const lines = csv.split('\n');
  assert.equal(lines.length, 3);
  const header = lines[0]!.split(',');
  assert.equal(header[header.length - 1], 'watermark');
  for (const line of lines.slice(1)) assert.equal(line.split(',').pop(), SYNTHETIC_WATERMARK);
  assert.equal(previewCsvName('red'), 'SYNTHETIC-SAMPLE-red.csv');
  assert.equal(previewCsvName(null), 'SYNTHETIC-SAMPLE-all.csv');
  assert.equal(previewCsvName('../../etc/passwd'), 'SYNTHETIC-SAMPLE-etcpasswd.csv', 'file names stay boring');
});

test('the TR4716 checklist has 12 items and never claims a verification', () => {
  const items = tr4716Checklist('red', [{ rule_id: 'H-02', status: 'done_flag', missing: ['bank account holder (AVS)'] }], 'unnatural');
  assert.equal(items.length, 12);
  assert.deepEqual(items.map((i) => i.n), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  const text = JSON.stringify(items).toLowerCase();
  assert.ok(!text.includes('verified'), 'a synthetic copy is never verified');
  assert.ok(!text.includes('passed'), 'the checklist never says a check passed');
  const bank = items.find((i) => i.item.includes('Bank statement'))!;
  assert.equal(bank.status, 'outstanding', 'the AVS gap stays visible');
  const saps = items.find((i) => i.item.includes('SAPS'))!;
  assert.equal(saps.status, 'not_connected', 'an unnatural death still cannot be checked against SAPS');
  const green = tr4716Checklist('green', []);
  assert.equal(green.find((i) => i.item.includes('Bank statement'))!.status, 'not_connected');
  assert.equal(green.find((i) => i.item.includes('SAPS'))!.status, 'not_applicable');
});

test('the fictional vault documents link to SYN-CLM claims and cover the walkthrough pack', () => {
  const docs = previewDocuments(['SYN-TL-01', 'SYN-CLM-003', 'SYN-CLM-002', 'SYN-CLM-001', 'CLM-SYN-4401']);
  assert.equal(docs.length, 24, 'three SYN-CLM claims × eight documents');
  assert.deepEqual([...new Set(docs.map((d) => d.claim_ref))], ['SYN-CLM-001', 'SYN-CLM-002', 'SYN-CLM-003']);
  assert.equal(new Set(docs.map((d) => d.doc_id)).size, docs.length, 'no duplicate document ids');
  const one = docs.filter((d) => d.claim_ref === 'SYN-CLM-002');
  const titles = one.map((d) => d.title);
  for (const want of [
    'Safrican TR4716 Claim Form', 'BI/DHA-1663 Notification of death', 'BI/DHA-1680 Home Affairs death form',
    'Death Certificate (abridged)', 'Smart ID card, front', 'Smart ID card, back',
    'Bank statement (less than 3 months old)', 'SAPS accident report (AR/CAS number)',
  ]) assert.ok(titles.includes(want), `missing ${want}`);
  assert.equal(one.find((d) => d.title.includes('DHA-1663'))!.pages, 3, 'BI/DHA-1663 is a 3-page form');
  assert.ok(docs.every((d) => /SYN-CLM-\d{3}/.test(d.claim_ref)));
});

test('fictional hashes are 64 hex characters, stable, and never collide between documents', () => {
  const h = fakeHash('SYN-DOC-002-01');
  assert.match(h, /^[0-9a-f]{64}$/);
  assert.equal(h, fakeHash('SYN-DOC-002-01'));
  assert.notEqual(h, fakeHash('SYN-DOC-002-02'));
});

test('the preview audit examples are marked fictional and cover the meaningful actions', () => {
  const rows = previewAuditExamples();
  assert.ok(rows.length >= 5);
  for (const row of rows) {
    assert.equal(row.details.fictional_example, true, `${row.audit_id} must be marked fictional`);
    assert.ok(row.audit_id.startsWith('SYN-AUD-'));
    assert.ok(row.actor_id.startsWith('Fictional'));
  }
  const actions = rows.map((r) => r.action);
  for (const want of ['routing.red_disposition', 'ui.export_csv', 'routing.manual_verification', 'evidence.upload', 'identity.role_change']) {
    assert.ok(actions.includes(want), `missing example ${want}`);
  }
});

test('every checklist status label stays honest about what a synthetic copy is', () => {
  for (const label of Object.values(CHECKLIST_STATUS_LABEL)) {
    assert.ok(!/verif|passed|confirmed/i.test(label), `label "${label}" over-claims`);
  }
});
