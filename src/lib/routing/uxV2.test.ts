// SYNTHETIC DATA, no real people. UX v2 (switch UI_V2, off by default): the pure helpers behind
// the new screens, the switch itself, and the honesty rules the insurers asked for.
// The screens live in src/components/v2; this file sits here so `npm test` runs it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { CheckResult } from '../engine/routing/types';
import {
  stateOfCheck, buildSections, firstSection, leadCheck, missingItems, draftRequest, rand, timeLeft, worst,
  demoLiteralsIn, DEMO_ONLY_LITERALS, EVIDENCE_RULES, evidenceButtonLabel, SECTIONS, HONEST_LABEL, ROUTE_WORDS, type ManualRecordView,
} from '../../components/v2/model';
import { resolveUi } from '../../components/v2/flag';
import { V2_NAV, RAIL_ROUTES } from '../../components/v2/nav';
import { previewCsv, guessMapping, assign, columnStatus, overrideOf, hasClaimRef } from '../../components/v2/importModel';
import { HonestStatus, RouteBadge } from '../../components/v2/Status';
import { Shell } from '../../components/v2/Shell';
import { SUPPORTED_EVIDENCE_RULES } from '../../../server/findingEvidence';

const check = (o: Partial<CheckResult>): CheckResult => ({
  rule_id: 'S-01', rule_name: 'Rule', kind: 'soft', family: 'waiting_period', status: 'done_no_flag', counted: false, detail: 'Detail.',
  evidence: [], related_policies: [], missing: [], simulated: false, exemption_applied: null, not_counted_reason: null, required_verification: null, ...o,
});
const memStore = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); } }; };

test('ONE DESIGN: every browser gets v2, no matter what a URL, localStorage key or old server flag says', () => {
  assert.equal(resolveUi(null, null), 'v2');
  assert.equal(resolveUi('v1', 'off'), 'v2', 'a stale browser preview key can never bring the old design back');
  assert.equal(resolveUi('v2', 'on'), 'v2');
  const src = fs.readFileSync(path.join(import.meta.dirname, '../../components/v2/flag.ts'), 'utf8');
  assert.ok(!src.includes('claimtrace-ui-preview'), 'the browser-stored design key must be gone');
  assert.ok(!src.includes('claimtrace-ui-server'), 'the cached server-flag key must be gone');
  assert.ok(!src.includes('/api/ui-flags'), 'the client must not consult a design switch endpoint');
  assert.ok(!/localStorage/.test(src), 'no design state lives in the browser');
});

test('a simulated result is never PASS, and a flag is MISMATCH only on a hard rule that counts', () => {
  assert.equal(stateOfCheck(check({ status: 'done_no_flag', simulated: true })), 'unavailable');
  assert.equal(stateOfCheck(check({ status: 'done_no_flag' })), 'pass');
  assert.equal(stateOfCheck(check({ status: 'done_flag', kind: 'hard', counted: true })), 'mismatch');
  assert.equal(stateOfCheck(check({ status: 'done_flag', kind: 'hard', counted: false })), 'review');
  assert.equal(stateOfCheck(check({ status: 'done_flag', kind: 'soft', counted: true })), 'review');
  assert.equal(stateOfCheck(check({ status: 'info_missing' })), 'missing');
  assert.equal(stateOfCheck(check({ status: 'source_unavailable' })), 'unavailable');
  assert.equal(stateOfCheck(check({ status: 'not_performed' })), 'not_checked');
  assert.equal(worst(['pass', 'review', 'missing']), 'review');
  assert.equal(worst([]), 'na');
  assert.deepEqual(Object.values(HONEST_LABEL), ['PASS', 'MISMATCH', 'REVIEW', 'MISSING', 'NOT CHECKED', 'UNAVAILABLE', 'NOT CONNECTED', 'N/A']);
});

test('the workspace has the 16 sections in order; an empty section says NOT CHECKED, NOT CONNECTED or N/A with a reason', () => {
  assert.equal(SECTIONS.length, 16);
  const s = buildSections({ light: 'green', checks: [], manual: [], reviewOpen: false, reviewActions: 0, historyCount: 0 });
  assert.deepEqual(s.map((x) => x.n), Array.from({ length: 16 }, (_, i) => i + 1));
  for (const x of s.filter((x) => x.id !== 'overview')) {
    assert.ok(['not_checked', 'not_connected', 'na'].includes(x.state), `${x.id} is ${x.state}`);
    assert.ok(x.reason.length > 10, `${x.id} gives a reason`);
  }
  assert.equal(s.find((x) => x.id === 'external')!.state, 'not_connected');
  assert.equal(s.find((x) => x.id === 'phone')!.state, 'not_connected');
});

test('External checks turn PASS only from a logged manual record, never by themselves', () => {
  const rec: ManualRecordView = { kind: 'verification', record_id: 'mv1', check: 'dha', outcome: 'confirmed', reference: 'MAN-1', verifier_name: 'T. Synthetic', verified_on: '2026-12-20', proof_name: 'x.pdf', proof_sha256: 'sha256:' + 'a'.repeat(64), recorded_at: '2026-12-21T08:00:00Z' } as ManualRecordView;
  const ext = (manual: ManualRecordView[]) => buildSections({ light: 'red', checks: [], manual, reviewOpen: true, reviewActions: 0, historyCount: 1 }).find((x) => x.id === 'external')!;
  assert.equal(ext([]).state, 'not_connected');
  assert.equal(ext([rec]).state, 'pass');
  assert.equal(ext([{ ...rec, outcome: 'not_confirmed' } as ManualRecordView]).state, 'review');
});

test('the first section shown is the worst finding; its lead check is the worst check', () => {
  const checks = [
    check({ rule_id: 'S-02', family: 'waiting_period', status: 'done_flag', kind: 'soft', counted: true }),
    check({ rule_id: 'H-01', family: 'death_report', status: 'done_flag', kind: 'hard', counted: true }),
  ];
  const s = buildSections({ light: 'red', checks, manual: [], reviewOpen: true, reviewActions: 0, historyCount: 1 });
  const first = s.find((x) => x.id === firstSection(s))!;
  assert.equal(first.state, 'mismatch');
  assert.equal(leadCheck(checks)!.rule_id, 'H-01');
  assert.equal(s[0].state, 'mismatch', 'overview follows the server light');
});

test('not fully assessed: items come only from checks that could not finish; the draft is a template and lists them', () => {
  const items = missingItems([
    check({ status: 'info_missing', missing: ['Death certificate (DHA-1663)'], rule_name: 'Waiting period' }),
    check({ status: 'source_unavailable', rule_name: 'Home Affairs status' }),
    check({ status: 'source_unavailable', rule_name: 'Bank account holder check', simulated: true }),
    check({ status: 'done_no_flag' }),
    check({ status: 'incomplete', missing: ['death certificate (dha-1663)'] }),
  ]);
  assert.deepEqual(items.map((i) => [i.item, i.state, i.insurer_side]), [['Death certificate (DHA-1663)', 'MISSING', false], ['Home Affairs status', 'UNAVAILABLE', false], ['Bank account holder check', 'UNAVAILABLE', true]]);
  assert.equal(missingItems([check({ status: 'info_missing', missing: ['documents'] })])[0].item, 'Documents');
  const d = draftRequest('SYN-NA-01', items.map((i) => i.item));
  assert.match(d, /SYN-NA-01/);
  assert.match(d, /1\. Death certificate \(DHA-1663\)\n2\. Home Affairs status/);
  assert.equal(missingItems([check({ status: 'done_no_flag' })]).length, 0, 'nothing is invented');
});

test('rand and time-left read like the designs', () => {
  assert.equal(rand(124_800_000), 'R 1 248 000');
  assert.equal(rand(0), 'R 0');
  assert.equal(rand(-50_000), '−R 500');
  const now = Date.parse('2026-12-21T08:00:00Z');
  assert.equal(timeLeft('2026-12-22T15:30:00Z', now), '31h 30m left');
  assert.equal(timeLeft('2026-12-21T07:00:00Z', now), 'Overdue');
  assert.equal(timeLeft(null, now), '');
});

test('menu: ten items in the insurers\' order; the workspace opens with the narrow rail', () => {
  assert.deepEqual(V2_NAV.map((n) => n.label), ['Daily Triage', 'Needs your OK', 'Claims & cases', 'Recoveries', 'Savings ledger', 'Reports', 'Evidence vault', 'AI workforce', 'Consent review', 'Audit controls']);
  const claims = V2_NAV.find((n) => n.label === 'Claims & cases')!;
  for (const r of ['/claims', '/intake', '/case-workspace', '/claim-report']) assert.ok(claims.match(r), r);
  assert.ok(RAIL_ROUTES.includes('/case-workspace'));
  assert.deepEqual(Object.values(ROUTE_WORDS).map((w) => w.action), ['Hold for human review', 'Pay, review after', 'Normal processing', 'Get missing info']);
});

test('import mapping: the server\'s first guess, one column per field, dates checked, nothing guessed', () => {
  const p = previewCsv('\ufeffClaim No;Policy;Date of death;Amount\n"C-1";P1;31/02/2026;100\n;P2;2026-01-04;200\n');
  assert.deepEqual(p.headers, ['Claim No', 'Policy', 'Date of death', 'Amount']);
  assert.equal(p.rows.length, 2);
  const m = guessMapping(p.headers);
  assert.equal(m['Claim No'], 'claim_ref');
  assert.ok(hasClaimRef(m));
  const moved = assign(m, 'Policy', 'claim_ref');
  assert.equal(moved['Claim No'], '', 'a field is fed by one column only');
  assert.equal(moved.Policy, 'claim_ref');
  assert.equal(hasClaimRef(assign(m, 'Claim No', '')), false, 'cannot run without a claim reference');
  const dated = assign(m, 'Date of death', 'report_date');
  assert.equal(columnStatus(dated, 'Date of death', p), 'check_date', '31 February is not a date');
  assert.equal(columnStatus(dated, 'Policy', p), m.Policy ? 'matched' : 'unused');
  assert.deepEqual(overrideOf({ A: 'claim_ref', B: '' }), { claim_ref: 'A' });
});

test('import mapping step 3: date of death is its own field, future dates are flagged, and the template maps onto it', async () => {
  const { fieldLabel, templateCsv, TEMPLATE_HEADINGS } = await import('../../components/v2/importModel');
  assert.equal(fieldLabel('date_of_death'), 'Date of death');
  assert.equal(fieldLabel('report_date'), 'Date reported', 'the report date no longer wears the date-of-death label');
  const p = previewCsv('Claim No;Claim date;Date of death;Amount\nC-1;2026-11-20;2026-11-01;100\nC-2;2026-11-20;2099-12-31;100\n');
  const m = guessMapping(p.headers);
  assert.equal(m['Date of death'], 'date_of_death');
  assert.equal(m['Claim date'], 'claim_date');
  assert.equal(columnStatus(m, 'Date of death', p), 'check_date', 'a future date of death is flagged before upload');
  // The downloadable template: headings only, and its Date of death column guesses onto the new field.
  const t = templateCsv();
  assert.equal(t.trim().split('\n').length, 1, 'blank template: no pre-filled claim row');
  assert.ok(TEMPLATE_HEADINGS.includes('Date of death'));
  const tm = guessMapping([...TEMPLATE_HEADINGS]);
  assert.equal(tm['Date of death'], 'date_of_death');
  assert.equal(tm['Claim date'], 'claim_date');
  assert.equal(tm['Claim No'], 'claim_ref');
});

test('status is never shown by colour alone: icon plus word, the compact form keeps the word for screen readers', () => {
  const full = renderToStaticMarkup(React.createElement(HonestStatus, { state: 'not_connected' }));
  assert.match(full, /NOT CONNECTED/);
  assert.match(full, /<svg/);
  const compact = renderToStaticMarkup(React.createElement(HonestStatus, { state: 'pass', compact: true }));
  assert.match(compact, /class="sr-only">PASS</);
  for (const l of ['red', 'amber', 'green', 'not_assessed'] as const) {
    const b = renderToStaticMarkup(React.createElement(RouteBadge, { light: l }));
    assert.match(b, /<svg/); assert.match(b, new RegExp(ROUTE_WORDS[l].word));
  }
});

test('the frame: "(Demo)" and the synthetic pill only on a sample workspace; a real organisation sees its own name', () => {
  const render = (demo: boolean) => renderToStaticMarkup(React.createElement(Shell, { route: '/', onNavigate: () => {}, orgName: 'Lindiwe Mutual', demo, children: React.createElement('p', null, 'x') }));
  const real = render(false);
  assert.match(real, /Lindiwe Mutual/);
  assert.doesNotMatch(real, /\(Demo\)/);
  assert.match(real, /Authorised workspace\. No external APIs connected/);
  assert.doesNotMatch(real, /Synthetic data, no real people/);
  const demo = render(true);
  assert.match(demo, /Lindiwe Mutual \(Demo\)/);
  assert.match(demo, /Synthetic data, no real people/);
  assert.match(real, /placeholder="Search claim ref, policy, ID, bank"/);
});

test('no mockup figure or sample claim reference is written into the v2 screens; every number comes from the server', () => {
  assert.deepEqual(demoLiteralsIn('Net value R\u00a0518 375 for CLM-SYN-0412'), ['R 518 375', 'CLM-SYN-']);
  const dir = path.join(process.cwd(), 'src/components/v2');
  for (const f of fs.readdirSync(dir).filter((x) => /\.(tsx?|css)$/.test(x) && x !== 'model.ts')) {
    const src = fs.readFileSync(path.join(dir, f), 'utf8');
    const extra = ['1 248 000', '902 000', '117 000', '201 500'].filter((x) => src.includes(x));
    assert.deepEqual([...demoLiteralsIn(src), ...extra], [], `${f} hard-codes ${[...demoLiteralsIn(src), ...extra].join(', ')}`);
  }
  // 6 walkthrough literals + 4 P2-4 demo attribution figures (A, B, C, pilot fee).
  assert.equal(DEMO_ONLY_LITERALS.length, 10);
});

test('the v2 screens never call an external check Verified or Match, and never use emerald', () => {
  const dir = path.join(process.cwd(), 'src/components/v2');
  for (const f of fs.readdirSync(dir).filter((x) => /\.(tsx|css)$/.test(x))) {
    const src = fs.readFileSync(path.join(dir, f), 'utf8');
    assert.doesNotMatch(src, />\s*(Verified|Match)\s*</, `${f} shows a bare Verified/Match label`);
    assert.doesNotMatch(src, /emerald|#10b981|#059669|#34d399/i, `${f} uses emerald`);
    assert.doesNotMatch(src, /localhost|127\.0\.0\.1/, `${f} calls a local address from the browser`);
  }
});

test('the evidence drawer asks the server only for rules it can answer, so no screen shows a 404', () => {
  assert.deepEqual([...EVIDENCE_RULES], [...SUPPORTED_EVIDENCE_RULES]);
});

// Step 2 labelling: the workspace button may promise "supporting evidence" only where the
// server can actually build that pack (H-01). Other findings — H-03 on SYN-CLM-001 included —
// open the check's own detail, so the button says so instead of promising the pack.
test('only a server-backed evidence rule is promised "supporting evidence"; every other finding says "View finding details"', () => {
  assert.equal(evidenceButtonLabel('H-01'), 'Open supporting evidence');
  assert.equal(evidenceButtonLabel('H-03'), 'View finding details');
  assert.equal(evidenceButtonLabel('S-01'), 'View finding details');
  // The promise tracks the server's own list exactly, rule by rule.
  for (const rule of ['H-01', 'H-02', 'H-03', 'S-01', 'S-02']) {
    const promised = evidenceButtonLabel(rule) === 'Open supporting evidence';
    assert.equal(promised, SUPPORTED_EVIDENCE_RULES.includes(rule), `${rule}: label must match what the server can build`);
  }
});
