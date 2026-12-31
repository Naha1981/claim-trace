// Step 11 (P-Vault, F50/F51/F59/V16): Evidence vault presentation.
// - Empty organisation: honest "0 documents" state, clean upload CTA, no ledger/form scaffolding,
//   and the integrity banner says "No documents sealed yet" (never "All 0 documents locked").
// - Insurer with records: upload card restacked with plain visible notes (no hidden "i" text, no
//   sheriff/bordereaux jargon); the file-less manual form sits behind the "Add record without a
//   file" toggle; sealed ledger lists the records.
// - Demo Preview: three closed Claim Folder Cards (SYN-CLM-001..003, 8 funeral documents each)
//   replace the 24-row wall; opening a folder shows ONLY that claim's compact 8-row table with
//   "← Back to Evidence vault"; a ?claim= deep link opens that folder directly. The sealed ledger
//   in the preview hides non-funeral adapter records, with a note saying so.
import test from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { JSDOM } from 'jsdom';
import type { EvidenceItemRecord, VaultVerificationResult } from '../lib/engine/types';

// ---- Shared DOM + routing stub (useDemoPreview reads the routing overview) ----
const dom = new JSDOM('<body></body>', { url: 'https://claimtrace.example.test/vault' });
let overviewBody: Record<string, unknown> = { synthetic: true, signed_in: false, signed_out_summary: false };
let verifyResponse: { status: number; body: unknown } = { status: 404, body: { error: 'test 404' } };
const fakeFetch = async (url: string) => {
  const u = String(url);
  if (u.includes('/api/vault/verify')) return new Response(JSON.stringify(verifyResponse.body), { status: verifyResponse.status, headers: { 'content-type': 'application/json' } });
  const ok = u.includes('/api/v1/claim-routing/overview');
  const body = ok ? overviewBody : { error: 'test 404' };
  return new Response(JSON.stringify(body), { status: ok ? 200 : 404, headers: { 'content-type': 'application/json' } });
};
for (const [k, v] of Object.entries({
  window: dom.window, document: dom.window.document, navigator: dom.window.navigator,
  localStorage: dom.window.localStorage, sessionStorage: dom.window.sessionStorage,
  IS_REACT_ACT_ENVIRONMENT: true, fetch: fakeFetch,
})) Object.defineProperty(globalThis, k, { configurable: true, writable: true, value: v });
dom.window.sessionStorage.setItem('ct-look-around', '1');

const flush = async () => { for (let i = 0; i < 4; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
const verification = (count: number): VaultVerificationResult => ({
  merkle_root: count > 0 ? 'test-merkle-root' : null, valid: true, checked_count: count,
  failed_index: null, failed_evidence_id: null, reason: null,
});
const item = (o: Partial<EvidenceItemRecord>): EvidenceItemRecord => ({
  evidence_id: 'EVD-X', org_id: 'org-t', case_ref: 'INS-001', title: 'Untitled',
  content_summary: 'Summary.', evidence_tag: 'Verified Fact', source_adapter: 'Manual Investigator Upload',
  uploader_id: 'usr_t', access_authority: 'Test authority', created_at: '2026-12-01T08:00:00.000Z',
  sha256_content: 'a'.repeat(64), prev_chain_hash: 'b'.repeat(64), chain_hash: 'c'.repeat(64), custody_log: [], ...o,
});
const funeralItem = item({ evidence_id: 'EVD-9001', case_ref: 'CLM-SYN-4401', title: 'TR4716 Claim Form', source_adapter: 'Fictional funeral-claim document sample' });
const manualItem = item({ evidence_id: 'EVD-9002', case_ref: 'INS-001', title: 'Assessor note (manual)' });
const propertyItem = item({ evidence_id: 'EVD-9003', case_ref: 'SYN-RC-004', title: 'WinDeed freehold trace', source_adapter: 'Deeds / WinDeed / CIPC Registry Trace' });
const DEMO_REFS = ['SYN-CLM-001', 'SYN-CLM-002', 'SYN-CLM-003'];

let seq = 0;
async function mount(o: { items: EvidenceItemRecord[]; allowedClaimRefs: string[]; claimRef?: string; consentPolicies?: Array<{ policy_id: string }> }) {
  const { EvidenceVaultView } = await import('./EvidenceVaultView');
  const { createRoot } = await import('react-dom/client');
  const container = dom.window.document.createElement('div');
  container.id = `vault-${seq++}`;
  dom.window.document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => root.render(React.createElement(EvidenceVaultView, {
    items: o.items, verification: verification(o.items.length), tamperSimulated: false,
    activeRole: 'head_of_forensics', onRefresh: async () => {}, allowedClaimRefs: o.allowedClaimRefs, claimRef: o.claimRef,
    consentPolicies: o.consentPolicies ?? [],
  })));
  await flush();
  const click = async (testid: string) => {
    const el = container.querySelector(`[data-testid="${testid}"]`) as HTMLElement | null;
    assert.ok(el, `${testid} present`);
    await act(async () => { el.click(); });
    await flush();
  };
  return {
    container, click,
    text: () => (container.textContent ?? '').replace(/\s+/g, ' '),
    close: async () => { await act(async () => root.unmount()); container.remove(); },
  };
}

async function setPreview(on: boolean) {
  overviewBody = { synthetic: true, signed_in: false, signed_out_summary: on };
  const { reloadClaimRouting } = await import('../lib/routing/useClaimRouting');
  await act(async () => { await reloadClaimRouting(); });
}

test('empty organisation: honest 0-documents state, upload CTA, no ledger or form scaffolding', async () => {
  await setPreview(false);
  const f = await mount({ items: [], allowedClaimRefs: [] });
  try {
    const text = f.text();
    assert.match(text, /No documents sealed yet/);
    assert.doesNotMatch(text, /All 0 documents locked/);
    assert.ok(f.container.querySelector('[data-testid="vault-empty"]'), 'empty-state card');
    assert.match(text, /0 documents in this vault/);
    const cta = [...f.container.querySelectorAll('a')].find((a) => (a.textContent ?? '').trim() === 'Upload a document');
    assert.ok(cta, 'clean upload CTA');
    assert.equal(cta!.getAttribute('href'), '#vault-upload');
    assert.match(text, /Drop insurance document or claim record here/, 'the upload card itself remains the way in');
    assert.doesNotMatch(text, /Sealed Custody Ledger/, 'no empty ledger chrome');
    assert.equal(f.container.querySelector('#ev-title'), null, 'no manual form scaffolding');
    assert.equal(f.container.querySelector('[data-testid="vault-manual-toggle"]'), null, 'no manual toggle in the empty state');
    assert.equal(f.container.querySelector('[data-testid="vault-preview-docs"]'), null, 'zero sample documents');
  } finally { await f.close(); }
});

test('insurer with records: ledger, plain-text upload notes, manual form behind its toggle', async () => {
  const f = await mount({ items: [funeralItem, manualItem], allowedClaimRefs: ['INS-001', 'CLM-SYN-4401'] });
  try {
    const text = f.text();
    // Before any integrity check runs, the badge must not claim a pass.
    assert.match(text, /Documents not yet integrity-checked/);
    assert.match(text, /Not checked yet/);
    assert.doesNotMatch(text, /locked against tampering/);
    assert.doesNotMatch(text, /Check passed/);
    assert.match(text, /Sealed Custody Ledger \(2\)/);
    assert.match(text, /TR4716 Claim Form/);
    assert.match(text, /Assessor note \(manual\)/);
    assert.match(text, /Death notices, policy schedules, claim records and photos or clips · PDF, PNG, JPEG, WebP, MP4, CSV, JSON or TXT · max 5 MB/, 'formats note is plain visible text');
    assert.doesNotMatch(text, /sheriff/i, 'no sheriff/bordereaux jargon');
    assert.equal(f.container.querySelector('#ev-title'), null, 'manual form starts collapsed');
    const toggle = f.container.querySelector('[data-testid="vault-manual-toggle"]') as HTMLButtonElement;
    assert.ok(toggle, 'toggle present');
    assert.equal(toggle.textContent?.trim(), 'Add record without a file');
    assert.equal(toggle.getAttribute('aria-expanded'), 'false');
    await f.click('vault-manual-toggle');
    assert.ok(f.container.querySelector('#ev-title'), 'manual form opens from the toggle');
    assert.equal(toggle.getAttribute('aria-expanded'), 'true');
  } finally { await f.close(); }
});

test('Demo Preview: three closed folder cards, one claim per open folder, back navigation, adapter items hidden', async () => {
  await setPreview(true);
  const f = await mount({ items: [funeralItem, manualItem, propertyItem], allowedClaimRefs: DEMO_REFS });
  try {
    assert.ok(f.container.querySelector('[data-testid="vault-preview-docs"]'), 'folders section');
    for (const ref of DEMO_REFS) {
      const card = f.container.querySelector(`[data-testid="vault-folder-${ref}"]`);
      assert.ok(card, `folder card ${ref}`);
      assert.match(card!.textContent ?? '', /8 documents/);
    }
    assert.equal(f.container.querySelectorAll('[data-testid^="vault-folder-row-"]').length, 0, 'folders start closed — no 24-row wall');
    // Sealed ledger in the preview: funeral + manual only, with the explaining note.
    let text = f.text();
    assert.match(text, /TR4716 Claim Form/);
    assert.match(text, /Assessor note \(manual\)/);
    assert.doesNotMatch(text, /WinDeed freehold trace/, 'property adapter record hidden in the preview');
    const note = f.container.querySelector('[data-testid="vault-demo-filter-note"]');
    assert.ok(note, 'filter note present');
    assert.match(note!.textContent ?? '', /hidden in the Demo Preview/);

    await f.click('vault-folder-SYN-CLM-001');
    const back = f.container.querySelector('[data-testid="vault-folder-back"]') as HTMLButtonElement;
    assert.ok(back, 'back button present');
    assert.equal(back.textContent?.trim(), '← Back to Evidence vault');
    const rows = [...f.container.querySelectorAll('[data-testid^="vault-folder-row-"]')].map((r) => r.getAttribute('data-testid'));
    assert.equal(rows.length, 8, 'exactly one claim’s 8 documents');
    assert.ok(rows.includes('vault-folder-row-SYN-DOC-001-01') && rows.includes('vault-folder-row-SYN-DOC-001-08'));
    text = f.text();
    assert.match(text, /Safrican TR4716 Claim Form/);
    assert.match(text, /Bank statement \(less than 3 months old\)/);
    assert.match(text, /SAPS accident report \(AR\/CAS number\)/);
    assert.doesNotMatch(text, /SYN-DOC-002-/, 'only the opened claim’s folder is shown');

    await f.click('vault-folder-back');
    assert.ok(f.container.querySelector('[data-testid="vault-folder-SYN-CLM-002"]'), 'back returns to the closed cards');
    assert.equal(f.container.querySelectorAll('[data-testid^="vault-folder-row-"]').length, 0);
  } finally { await f.close(); }
});

test('scoped ?claim= deep link opens that claim’s folder directly', async () => {
  const f = await mount({ items: [funeralItem], allowedClaimRefs: DEMO_REFS, claimRef: 'SYN-CLM-002' });
  try {
    assert.ok(f.container.querySelector('[data-testid="vault-folder-back"]'), 'folder already open');
    const rows = [...f.container.querySelectorAll('[data-testid^="vault-folder-row-"]')].map((r) => r.getAttribute('data-testid'));
    assert.equal(rows.length, 8);
    assert.ok(rows.every((r) => r!.includes('SYN-DOC-002-')), 'only SYN-CLM-002 documents');
    assert.match(f.text(), /SYN-CLM-002 · funeral claim folder/);
  } finally { await f.close(); }
});

test('custody metadata & examination output hash render on ingested items', async () => {
  await setPreview(false);
  const ingestedItem = item({
    evidence_id: 'EVD-9010',
    case_ref: 'INS-001',
    title: 'Death Notice / BI-1663: sample.pdf',
    original_stored: true,
    attachment_meta: {
      filename: 'sample.pdf',
      mime_type: 'application/pdf',
      declared_mime_type: 'application/octet-stream',
      detected_mime_type: 'application/pdf',
      byte_size: 2048,
      binary_sha256: '1'.repeat(64),
      capture_mode: 'drag_drop',
      document_class: 'Death Notice / BI-1663',
      pii_redactions_count: 1,
      extracted_refs: ['INS-001'],
      record_count: 2,
      ingested_at: '2026-11-29T08:00:00.000Z',
      processed_at: '2026-11-29T08:00:01.000Z',
      processor_software: 'ClaimTrace Evidence Ingestion Engine',
      processor_version: 'nahashield@1.0.0 · pdfjs-dist@6.5.438',
      examination_status: 'completed',
      examination_summary: 'Magic-byte header matched application/pdf (2,048 B); 2 page marker(s) parsed; 1 POPIA s19 PII token(s) masked.',
      examination_output_sha256: '2'.repeat(64),
    },
  });
  const f = await mount({ items: [ingestedItem], allowedClaimRefs: ['INS-001'] });
  try {
    const text = f.text();
    assert.match(text, /Ingestion and processing timestamps/);
    assert.match(text, /Detected file type and size/);
    assert.match(text, /application\/pdf \(declared: application\/octet-stream\) · 2,048 bytes/);
    assert.match(text, /Processing software and version/);
    assert.match(text, /nahashield@1\.0\.0 · pdfjs-dist@6\.5\.438/);
    assert.match(text, /Examination status and results/);
    assert.match(text, /Examination output SHA-256/);
    assert.match(text, /2222222222222222222222222222222222222222222222222222222222222222/);
  } finally {
    await f.close();
  }
});

test('CT-UX-006c: ledger rows and the case filter name each reference namespace', async () => {
  await setPreview(false);
  const f = await mount({
    items: [
      item({ evidence_id: 'EVD-B1', case_ref: 'INS-001', title: 'Claim note' }),
      item({ evidence_id: 'EVD-B2', case_ref: 'POL-900', title: 'Consent response', binding_kind: 'policy' }),
      item({ evidence_id: 'EVD-B3', case_ref: 'SYN-RC-004', title: 'Synthetic trace', binding_kind: 'synthetic' }),
    ],
    allowedClaimRefs: ['INS-001'],
    consentPolicies: [{ policy_id: 'POL-900' }],
  });
  try {
    const badges = [...f.container.querySelectorAll('[data-testid="vault-binding-kind"]')].map((el) => el.textContent?.trim());
    assert.deepEqual([...badges].sort(), ['Claim-linked', 'Policy-linked (consent)', 'Synthetic test evidence']);
    const options = [...f.container.querySelectorAll('#vault-filter option')].map((o) => o.textContent?.trim());
    assert.ok(options.includes('Claim-linked · INS-001'), options.join(' | '));
    assert.ok(options.includes('Policy-linked (consent) · POL-900'), options.join(' | '));
    assert.ok(options.includes('Synthetic test evidence · SYN-RC-004'), options.join(' | '));
    // Option values stay the bare references, so filtering is unchanged.
    const values = [...f.container.querySelectorAll('#vault-filter option')].map((o) => (o as HTMLOptionElement).value);
    assert.deepEqual(values.sort(), ['ALL', 'INS-001', 'POL-900', 'SYN-RC-004'].sort());
  } finally { await f.close(); }
});

const sweep = (valid: boolean) => ({
  checked_at: '2026-12-24T10:00:00.000Z',
  valid,
  chain: { merkle_root: 'root', valid: true, checked_count: 2, failed_index: null, failed_evidence_id: null, reason: null },
  totals: {
    items_checked: 2, originals_expected: 1,
    originals_verified: valid ? 1 : 0,
    originals_mismatched: 0, originals_missing: valid ? 0 : 1,
    examination_hashes_checked: 0, examination_hashes_mismatched: 0,
  },
  mismatches: valid ? [] : [{
    evidence_id: 'EVD-9001', case_ref: 'CLM-SYN-4401', title: 'TR4716 Claim Form', chain_link_valid: true,
    original_status: 'missing_original', expected_binary_sha256: 'a'.repeat(64), actual_binary_sha256: null,
    byte_size_on_disk: null, examination_hash_status: 'not_recorded',
    expected_examination_sha256: null, actual_examination_sha256: null,
    mismatch_reasons: ['Retained original missing for EVD-9001'],
  }],
  items: [],
});

test('badge follows the last real check in both directions', async () => {
  await setPreview(false);
  const f = await mount({ items: [funeralItem, manualItem], allowedClaimRefs: ['INS-001', 'CLM-SYN-4401'] });
  try {
    const badge = () => f.container.querySelector('[data-testid="vault-integrity-badge"]')?.textContent ?? '';
    assert.match(badge(), /Not checked yet/, 'no fixed pass before any check');

    verifyResponse = { status: 200, body: { ok: true, integrity_sweep: sweep(false) } };
    await f.click('vault-run-check');
    assert.match(badge(), /Integrity check failed/, 'failing check fails the badge');
    assert.match(badge(), /Check failed/);
    assert.match(badge(), /1 missing/, 'plain missing count');
    assert.doesNotMatch(badge(), /Check passed/);
    assert.doesNotMatch(badge(), /locked against tampering/);
    assert.match(f.text(), /retained original missing/, 'per-record state in the sweep detail');

    verifyResponse = { status: 200, body: { ok: true, integrity_sweep: sweep(true) } };
    await f.click('vault-run-check');
    assert.match(badge(), /All 2 documents locked against tampering ✓/, 'passing check passes the badge');
    assert.match(badge(), /Check passed/);
    assert.doesNotMatch(badge(), /Check failed/);
  } finally { await f.close(); }
});

test('badge stays not-checked when the check itself is refused (signed-out visitor)', async () => {
  await setPreview(false);
  const f = await mount({ items: [funeralItem, manualItem], allowedClaimRefs: ['INS-001', 'CLM-SYN-4401'] });
  try {
    verifyResponse = { status: 403, body: { error: 'You are signed out, or your sign-in has expired.' } };
    await f.click('vault-run-check');
    const badge = f.container.querySelector('[data-testid="vault-integrity-badge"]')?.textContent ?? '';
    assert.match(badge, /Not checked yet/, 'a refused check is not a pass');
    assert.doesNotMatch(badge, /Check passed|locked against tampering/);
    assert.match(f.text(), /signed out/, 'the refusal itself is shown');
  } finally { verifyResponse = { status: 404, body: { error: 'test 404' } }; await f.close(); }
});
