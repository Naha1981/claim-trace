// Step 10 (D8, AI workforce landing): ONE calm surface, three honest states, and the old panel
// gone. Demo Preview (signed out, sample book): four clickable cards reveal matching sample
// drafts badged "Advisory only · Simulated preview · Human approves every step" — with NO
// assistant API calls signed-out (no red sign-in banner is possible). Signed-in insurer with no
// AI host configured: exactly one calm not-connected card carrying the owner's sentence plus the
// server hint, sanitised so it can never push claimant data to unapproved external/US cloud AI.
// Signed-in insurer with AI connected: read-only reveals plus a link to Admin → Approvals &
// audit. No "Needs your OK (0)", no six task buttons, no Ask chat bar, no demo charts anywhere.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import React, { act } from 'react';
import { JSDOM } from 'jsdom';
import type { ClaimAgentProposalRecord, ClaimAgentRunRecord, ClaimPreviewRecord } from '../lib/engine/types';

// ---- Shared DOM + fetch stub (set before component modules are imported) ----
const dom = new JSDOM('<div id="root"></div>', { url: 'https://claimtrace.example.test/ai-agents' });
const calls: string[] = [];
let responder: (url: string) => Response = () => new Response(JSON.stringify({ error: 'unexpected call' }), { status: 500, headers: { 'content-type': 'application/json' } });
const fakeFetch = async (url: string) => { calls.push(String(url)); return responder(String(url)); };
for (const [k, v] of Object.entries({
  window: dom.window, document: dom.window.document, navigator: dom.window.navigator,
  localStorage: dom.window.localStorage, sessionStorage: dom.window.sessionStorage,
  IS_REACT_ACT_ENVIRONMENT: true, fetch: fakeFetch,
})) Object.defineProperty(globalThis, k, { configurable: true, writable: true, value: v });

const SESSION = 'nahashield-auth-session';
const signIn = () => dom.window.localStorage.setItem(SESSION, JSON.stringify({ token: 'Synthetic-session-token', userId: 'usr_syn', email: 'syn@example.invalid', role: 'claims_manager', expiresAt: Date.now() + 3_600_000 }));
const signOut = () => dom.window.localStorage.removeItem(SESSION);
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const flush = async () => { for (let i = 0; i < 4; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };

const proposal = (o: Partial<ClaimAgentProposalRecord>): ClaimAgentProposalRecord => ({
  proposal_id: 'p-x', run_id: 'r1', org_id: 'org-t', claim_id: 'CLM-SYN-1', agent_id: 'triage' as ClaimAgentProposalRecord['agent_id'],
  proposal_type: 'draft_letter' as ClaimAgentProposalRecord['proposal_type'],
  title: 'Untitled draft', rationale: 'Because the sample says so.',
  proposed_payload: {}, lint_ok: true, lint_violations: [], status: 'pending',
  reviewed_by_role: null, reviewed_by_id: null, reviewed_by_name: null, reviewer_note: null,
  reviewed_at: null, committed_ref: null, created_at: '2026-12-01T08:00:00.000Z', ...o,
});
const proposals: ClaimAgentProposalRecord[] = [
  proposal({ proposal_id: 'p1', status: 'pending', title: 'Draft letter to the parlour', proposed_payload: { evidence_summary: 'Invoice not attached yet.' } }),
  proposal({ proposal_id: 'p2', status: 'approved', title: 'Hold note for reviewer' }),
  proposal({ proposal_id: 'p3', status: 'rejected', title: 'Letter with banned wording', lint_ok: false }),
];
const runs = [{
  run_id: 'r1', org_id: 'org-t', claim_id: 'CLM-SYN-1', agent_id: 'triage', agent_name: 'Triage helper',
  requested_by_role: 'head_of_forensics', requested_by_id: 'u1', prompt_text: 'probe', provider_label: 'synthetic',
  model_label: 'synthetic', synthetic_only: true, brief: { summary: 'Checked the documents.' }, created_at: '2026-12-01T08:00:00.000Z',
}] as unknown as ClaimAgentRunRecord[];
const demoClaims = [{ claim_id: 'CLM-SYN-1' }] as ClaimPreviewRecord[];
const ownClaims = [{ claim_id: 'INS-001' }] as ClaimPreviewRecord[];

async function mount(claims: ClaimPreviewRecord[]) {
  const { AiWorkforceLanding } = await import('./agentOps/AiWorkforceLanding');
  const { createRoot } = await import('react-dom/client');
  const container = dom.window.document.getElementById('root')!;
  const root = createRoot(container);
  await act(async () => root.render(React.createElement(AiWorkforceLanding, { claims, runs, proposals, onNavigate: () => {} })));
  await flush();
  const click = async (testid: string) => {
    const el = container.querySelector(`[data-testid="${testid}"]`) as HTMLButtonElement | null;
    assert.ok(el, `${testid} present`);
    await act(async () => { el.click(); });
    await flush();
  };
  return {
    container, click,
    text: () => (container.textContent ?? '').replace(/’/g, "'").replace(/\s+/g, ' '),
    close: async () => { await act(async () => root.unmount()); },
  };
}

const CALM = "ClaimTrace's deterministic rules, OCR, forensics & network run 100% without AI.";

test('Demo Preview: four clickable cards reveal sample drafts under the advisory marking, and no assistant API is called', async () => {
  signOut(); calls.length = 0;
  responder = () => json({ error: 'Sign in to use the Assistant.' }, 401);
  const f = await mount(demoClaims);
  try {
    assert.match(f.text(), /Advisory only · Simulated preview · Human approves every step/);
    for (const id of ['v2-ai-waiting', 'v2-ai-approved', 'v2-ai-refused', 'v2-ai-runs']) {
      assert.equal(f.container.querySelector(`[data-testid="${id}"]`)?.tagName, 'BUTTON', `${id} is a clickable card`);
    }
    await f.click('v2-ai-waiting');
    let text = f.text();
    assert.match(text, /Draft letter to the parlour/);
    assert.match(text, /Invoice not attached yet\./);
    assert.doesNotMatch(text, /Hold note for reviewer/, 'reveal shows only the matching group');

    await f.click('v2-ai-approved');
    text = f.text();
    assert.match(text, /Hold note for reviewer/);
    assert.doesNotMatch(text, /Draft letter to the parlour/);

    await f.click('v2-ai-runs');
    text = f.text();
    assert.match(text, /Triage helper/);
    assert.match(text, /Checked the documents\./);

    assert.doesNotMatch(text, /Needs your OK \(0\)/);
    assert.doesNotMatch(text, /Verify a doctor, lawyer or parlour/);
    assert.doesNotMatch(text, /Ask about a case/);
    assert.doesNotMatch(text, /Sample agent analytics/);
    assert.equal(f.container.querySelector('[role="alert"]'), null, 'no red alert banner is possible in the preview');
    assert.deepEqual(calls.filter((u) => u.includes('/api/assistant')), [], 'no assistant API calls signed-out');
  } finally { await f.close(); }
});

test('Demo Preview also recognises the seeded sample book ids (SYN-CLM-…), signed out', async () => {
  signOut(); calls.length = 0;
  responder = () => json({ error: 'Sign in to use the Assistant.' }, 401);
  const f = await mount([{ claim_id: 'SYN-CLM-001' }] as ClaimPreviewRecord[]);
  try {
    assert.match(f.text(), /Advisory only · Simulated preview · Human approves every step/);
    assert.equal(f.container.querySelector('[data-testid="v2-ai-waiting"]')?.tagName, 'BUTTON');
    assert.deepEqual(calls.filter((u) => u.includes('/api/assistant')), [], 'no assistant API calls signed-out');
  } finally { await f.close(); }
});

test('real insurer, no AI host configured: ONE calm not-connected card with the sanitised server hint', async () => {
  signIn(); calls.length = 0;
  const hint = "An administrator sets up the AI connection (Admin, AI connection) or this organisation's own Assistant copy. See docs/ops/GO-LIVE-MULTI-INSURER.md.";
  responder = () => json({ available: false, reason: 'not_set_up_for_your_organisation', engine: null, setup_hint: hint });
  const f = await mount(ownClaims);
  try {
    assert.ok(f.container.querySelector('[data-testid="v2-ai-not-connected"]'), 'the single status card');
    const text = f.text();
    assert.ok(text.includes(`AI Assistants: Not connected — ${CALM}`), 'owner wording, verbatim');
    assert.ok(text.includes('An administrator sets up the AI connection'), 'server hint shown underneath');
    assert.equal(f.container.querySelector('[data-testid="v2-ai-waiting"]'), null, 'no zero-KPI grid in this state');
    assert.doesNotMatch(text, /Needs your OK/);
    assert.doesNotMatch(text, /Ask about a case/);
    assert.ok(calls.some((u) => u.includes('/api/assistant/status')), 'status asked once, signed in');
  } finally { signOut(); await f.close(); }
});

test('real insurer, AI connected: read-only reveals plus the Admin → Approvals & audit link', async () => {
  signIn(); calls.length = 0;
  responder = () => json({ available: true, reason: null, engine: 'assistant_service', setup_hint: null });
  const f = await mount(ownClaims);
  try {
    assert.ok(f.container.querySelector('[data-testid="v2-ai-connected"]'));
    assert.equal(f.container.querySelector('[data-testid="v2-ai-waiting"]')?.tagName, 'BUTTON');
    await f.click('v2-ai-waiting');
    const text = f.text();
    assert.match(text, /Draft letter to the parlour/);
    assert.match(text, /Read-only preview/);
    const link = [...f.container.querySelectorAll('a')].find((a) => (a.textContent ?? '').includes('Admin → Approvals & audit'));
    assert.ok(link, 'approvals link present');
    assert.equal(link!.getAttribute('href'), '/ai-agents/approvals');
    assert.equal(f.container.querySelector('[data-testid="assistant-ask"]'), null, 'no chat bar even when connected (D8)');
    assert.equal(f.container.querySelector('[data-testid="assistant-tasks"]'), null, 'no task buttons even when connected (D8)');
  } finally { signOut(); await f.close(); }
});

test('status fetch failure signed-in: neutral card, never a red sign-in banner', async () => {
  signIn(); calls.length = 0;
  responder = () => json({ error: 'Sign in to use the Assistant.' }, 401);
  const f = await mount(ownClaims);
  try {
    assert.ok(f.container.querySelector('[data-testid="v2-ai-connection-error"]'));
    assert.ok(f.text().includes(CALM));
    assert.equal(f.container.querySelector('[role="alert"]'), null, 'no alert-role banner');
    assert.doesNotMatch(f.text(), /Sign in to use the Assistant/);
  } finally { signOut(); await f.close(); }
});

test('signed out without the sample book: sign-in card, and still no assistant API calls', async () => {
  signOut(); calls.length = 0;
  responder = () => json({ error: 'Sign in to use the Assistant.' }, 401);
  const f = await mount(ownClaims);
  try {
    assert.ok(f.container.querySelector('[data-testid="v2-ai-signed-out"]'));
    assert.ok(f.text().includes(CALM));
    assert.deepEqual(calls.filter((u) => u.includes('/api/assistant')), [], 'no assistant API calls signed-out');
  } finally { await f.close(); }
});

test('safeAiSetupHint never recommends unapproved external or US cloud AI', async () => {
  const { safeAiSetupHint, AI_SAFE_SETUP_HINT } = await import('./agentOps/AiWorkforceLanding');
  const serverHint = "An administrator sets up the AI connection (Admin, AI connection) or this organisation's own Assistant copy. See docs/ops/GO-LIVE-MULTI-INSURER.md.";
  assert.equal(safeAiSetupHint(serverHint), serverHint, 'the current server hint passes verbatim');
  assert.equal(safeAiSetupHint('Connect a US cloud provider: set CLAIMTRACE_AI_API_KEY and send claims to the external model API.'), AI_SAFE_SETUP_HINT);
  assert.equal(safeAiSetupHint('Use our oversea third-party AI service.'), AI_SAFE_SETUP_HINT);
  assert.equal(safeAiSetupHint(null), AI_SAFE_SETUP_HINT);
  assert.equal(safeAiSetupHint(undefined), AI_SAFE_SETUP_HINT);
  assert.equal(safeAiSetupHint(42), AI_SAFE_SETUP_HINT);
  assert.equal(safeAiSetupHint('   '), AI_SAFE_SETUP_HINT);
});

test('the retired panel and wrappers stay retired (source pins)', () => {
  const read = (rel: string) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
  const panel = read('./agentOps/AssistantPanel.tsx');
  assert.doesNotMatch(panel, /Ask about a case/);
  assert.doesNotMatch(panel, /Start a task/);
  assert.doesNotMatch(panel, /Verify a doctor, lawyer or parlour/);
  assert.doesNotMatch(panel, /export function AssistantPanel/);
  const agents = read('./AIAgentsView.tsx');
  assert.doesNotMatch(agents, /<AssistantPanel/);
  const app = read('../App.tsx');
  assert.doesNotMatch(app, /route === '\/ai-agents'\) lead/, 'no lead + Full tools wrapper for /ai-agents');
  const screens = read('./v2/SectionScreens.tsx');
  assert.doesNotMatch(screens, /Sample agent analytics/);
  assert.doesNotMatch(screens, /AgentAnalyticsDashboard/);
});
