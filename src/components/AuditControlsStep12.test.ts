// Step 12 (P-Audit, F25/F26/F45/F73): Audit controls.
// - ONE KPI row (Total actions logged / Decisions / Exports & prints / Role changes) whose
//   cards filter the SINGLE audit table; counts match the filtered rows exactly. The old
//   "Records by type" panel is gone; page views stay behind their toggle (default off).
// - Demo Preview: the same single table defaults to the six fictional examples (marked
//   Fictional, watermarked); a real workspace log is never mixed in, and examples never
//   appear in a signed-in insurer workspace.
// - Full tools: no "SA Insurance Regulatory Research" block (or its inner scrolling boxes);
//   one collapsible "Platform safeguards & rules" card with the LOCKED cross-insurer note
//   and plain-English rule checks (no Enum / SHA-256 Hash Chain titles, no "Basdeo"/IPILRA
//   clutter, CG-08/CG-09 property rules removed); no orphan information icon.
// - Route paths in the "On" column wrap only after slashes (zero-width break points).
import test from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { JSDOM } from 'jsdom';
import type { AuditLogRecord } from '../lib/engine/types';
import { COMPLIANCE_GUARDRAILS } from '../../db/seeds/syntheticData';

const dom = new JSDOM('<body></body>', { url: 'https://claimtrace.example.test/compliance' });
let overviewBody: Record<string, unknown> = { synthetic: true, signed_in: false, signed_out_summary: false };
const fakeFetch = async (url: string) => {
  const ok = String(url).includes('/api/v1/claim-routing/overview');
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
const row = (o: Partial<AuditLogRecord>): AuditLogRecord => ({
  audit_id: 'AUD-X', org_id: 'org-t', actor_role: 'claims_manager', actor_id: 'usr_t1',
  action: 'claim.decision_recorded', object_type: 'claim', object_id: 'CLM-1', details: {},
  created_at: '2026-12-01T08:00:00.000Z', ...o,
} as AuditLogRecord);
const fixtureLog: AuditLogRecord[] = [
  row({ audit_id: 'd1', action: 'claim.decision_recorded', actor_id: 'RealActor' }),
  row({ audit_id: 'd2', action: 'claim.decision_recorded', created_at: '2026-12-01T09:00:00.000Z' }),
  row({ audit_id: 'e1', action: 'ui.export_csv', object_id: 'red' }),
  row({ audit_id: 'e2', action: 'ui.download_pdf', object_id: 'SYN-CLM-002' }),
  row({ audit_id: 'r1', action: 'identity.role_assigned', actor_id: 'Admin A' }),
  row({ audit_id: 'r2', action: 'identity.role_change', actor_id: 'Admin B' }),
  row({ audit_id: 'v1', action: 'routing.manual_verification', object_id: 'CLM-9' }),
  row({ audit_id: 'p1', action: 'workspace.view_sensitive_workspace', object_id: '/compliance', created_at: '2026-12-01T10:00:00.000Z' }),
];

let seq = 0;
async function mountElement(el: React.ReactElement) {
  const { createRoot } = await import('react-dom/client');
  const container = dom.window.document.createElement('div');
  container.id = `audit-${seq++}`;
  dom.window.document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => root.render(el));
  await flush();
  const click = async (testid: string) => {
    const elx = container.querySelector(`[data-testid="${testid}"]`) as HTMLElement | null;
    assert.ok(elx, `${testid} present`);
    await act(async () => { elx.click(); });
    await flush();
  };
  return {
    container, click,
    text: () => (container.textContent ?? '').replace(/\s+/g, ' '),
    bodyRows: () => container.querySelectorAll('tbody tr').length,
    close: async () => { await act(async () => root.unmount()); container.remove(); },
  };
}
async function mountLead(log: AuditLogRecord[]) {
  const { AuditLead } = await import('./v2/SectionScreens');
  return mountElement(React.createElement(AuditLead, { log }));
}
async function setPreview(on: boolean) {
  overviewBody = { synthetic: true, signed_in: false, signed_out_summary: on };
  const { reloadClaimRouting } = await import('../lib/routing/useClaimRouting');
  await act(async () => { await reloadClaimRouting(); });
}
const kpiValue = (c: HTMLElement, testid: string) =>
  c.querySelector(`[data-testid="${testid}"]`)?.querySelector('strong')?.textContent?.trim();

test('model: KPI counts come from the same rows the table shows, page views excluded by default', async () => {
  const { auditActionRows, auditFilterRows, auditKpiCounts, auditIsRoleChange } = await import('./v2/sectionModel');
  const base = auditActionRows(fixtureLog, false, '');
  assert.equal(base.length, 7, 'meaningful actions only');
  assert.deepEqual(auditKpiCounts(base), { total: 7, decisions: 2, exports: 2, roleChanges: 2 });
  assert.equal(auditFilterRows(base, 'decision').length, 2);
  assert.equal(auditFilterRows(base, 'export').length, 2);
  assert.equal(auditFilterRows(base, 'role').length, 2);
  assert.equal(auditFilterRows(base, 'all').length, 7);
  assert.equal(auditActionRows(fixtureLog, true, '').length, 8, 'toggle adds the page view');
  assert.ok(auditIsRoleChange('identity.role_requested'));
  assert.ok(!auditIsRoleChange('auth.sign_in'));
});

test('insurer: four KPI cards filter the single table; no Records by type panel; slash-safe paths', async () => {
  await setPreview(false);
  const f = await mountLead(fixtureLog);
  try {
    assert.equal(kpiValue(f.container, 'v2-aud-total'), '7');
    assert.equal(kpiValue(f.container, 'v2-aud-decisions'), '2');
    assert.equal(kpiValue(f.container, 'v2-aud-exports'), '2');
    assert.equal(kpiValue(f.container, 'v2-aud-roles'), '2');
    assert.match(f.text(), /Actions logged \(7\)/);
    assert.equal(f.bodyRows(), 7);
    assert.equal(f.container.querySelectorAll('table').length, 1, 'exactly one table');
    assert.doesNotMatch(f.text(), /Records by type/);
    assert.doesNotMatch(f.text(), /Fictional/, 'no demo examples in a real workspace');

    await f.click('v2-aud-decisions');
    assert.match(f.text(), /Decisions \(2\)/);
    assert.equal(f.bodyRows(), 2);
    assert.equal((f.container.querySelector('[data-testid="v2-aud-decisions"]') as HTMLElement).getAttribute('aria-pressed'), 'true');

    await f.click('v2-aud-roles');
    assert.match(f.text(), /Role changes \(2\)/);
    assert.equal(f.bodyRows(), 2);

    await f.click('v2-aud-total');
    assert.equal(f.bodyRows(), 7, 'Total card resets the filter');

    // Page views behind the toggle; the route path breaks only after the slash.
    const toggle = [...f.container.querySelectorAll('input[type="checkbox"]')][0] as HTMLInputElement;
    assert.ok(toggle, 'page-view toggle present');
    await act(async () => { toggle.click(); });
    await flush();
    assert.equal(f.bodyRows(), 8);
    const cells = [...f.container.querySelectorAll('td')].map((td) => td.textContent ?? '');
    assert.ok(cells.includes('/\u200Bcompliance'), 'zero-width break after the slash — never mid-word');
  } finally { await f.close(); }
});

test('insurer: long lists say "Showing 25 of N" instead of silently capping', async () => {
  const many = Array.from({ length: 30 }, (_, i) => row({ audit_id: `x${i}`, action: 'ui.export_csv' }));
  const f = await mountLead(many);
  try {
    assert.equal(f.bodyRows(), 25);
    assert.match(f.text(), /Showing 25 of 30 actions/);
    assert.ok(f.container.querySelector('[data-testid="v2-aud-showing"]'));
  } finally { await f.close(); }
});

test('Demo Preview: the single table defaults to the 6 fictional examples; real log never mixed in', async () => {
  await setPreview(true);
  const f = await mountLead(fixtureLog);
  try {
    assert.match(f.text(), /Actions logged \(6\)/);
    assert.equal(f.bodyRows(), 6, 'six examples in the one table');
    assert.equal(f.container.querySelectorAll('table').length, 1, 'no second examples table');
    assert.equal(kpiValue(f.container, 'v2-aud-total'), '6');
    assert.equal(kpiValue(f.container, 'v2-aud-decisions'), '0');
    assert.equal(kpiValue(f.container, 'v2-aud-exports'), '2');
    assert.equal(kpiValue(f.container, 'v2-aud-roles'), '1');
    assert.match(f.text(), /SYNTHETIC SAMPLE · NOT REAL DATA/);
    assert.equal(f.container.querySelectorAll('.v2-tag').length, 6, 'every example tagged Fictional');
    assert.doesNotMatch(f.text(), /RealActor/, 'workspace log rows are not shown in the preview');
    assert.equal(f.container.querySelector('input[type="checkbox"]'), null, 'no page-view toggle among examples');

    await f.click('v2-aud-decisions');
    assert.ok(f.container.querySelector('[data-testid="v2-aud-empty"]'), 'honest empty state for 0 decisions');
    assert.match(f.text(), /No decisions recorded yet/);
  } finally { await f.close(); }
});

test('seed guardrails: 8 plain-English rules, property/IPILRA rows gone, no code-speak', () => {
  assert.equal(COMPLIANCE_GUARDRAILS.length, 8);
  const ids = COMPLIANCE_GUARDRAILS.map((g) => g.id);
  assert.ok(!ids.includes('CG-08') && !ids.includes('CG-09'));
  const joined = COMPLIANCE_GUARDRAILS.map((g) => `${g.title} ${g.detail}`).join(' ');
  assert.doesNotMatch(joined, /Enum|SHA-256|Basdeo|IPILRA|WinDeed|NOT NULL|UPDATE\/DELETE|org_id|\bRLS\b/i);
  assert.match(COMPLIANCE_GUARDRAILS.find((g) => g.id === 'CG-04')!.title, /fair deferment notices/);
});

test('Full tools page: safeguards card with LOCKED cross-insurer note and plain rules; no research panel, no orphan icon', async () => {
  const { ComplianceAuditView } = await import('./ComplianceAuditView');
  const f = await mountElement(React.createElement(ComplianceAuditView, {
    guardrails: COMPLIANCE_GUARDRAILS, auditLog: [], activeRole: 'head_of_forensics', onRefresh: async () => {},
  }));
  try {
    const text = f.text();
    assert.match(text, /Platform safeguards & rules/);
    assert.match(text, /Cross-insurer matching is locked/);
    assert.match(text, /LOCKED · NOT AUTHORISED/);
    assert.match(text, /Rule checks \(8\)/);
    assert.match(text, /A person approves every adverse decision/);
    assert.match(text, /Sealed documents cannot be quietly changed/);
    assert.match(text, /Consent never depends on age/);
    assert.match(text, /Governance, privacy and access readiness/, 'readiness card kept');
    assert.doesNotMatch(text, /SA Insurance Regulatory Research/);
    assert.doesNotMatch(text, /Free Provider Chain/);
    assert.doesNotMatch(text, /Rule catalogue/);
    assert.doesNotMatch(text, /Basdeo|IPILRA|WinDeed|SHA-256 Hash Chain|Evidence Tag Enum/);
    assert.equal(f.container.querySelector('input[aria-label="South African regulatory search query"]'), null, 'research search gone');
    assert.doesNotMatch(text, /About this/, 'no orphan information tooltip in the header');
    assert.equal(f.container.querySelectorAll('[class*="max-h-"]').length, 0, 'no inner scroll boxes left');
  } finally { await f.close(); }
});
