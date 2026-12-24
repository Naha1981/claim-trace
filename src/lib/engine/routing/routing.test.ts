// SYNTHETIC DATA, no real people. The insurer traffic-light engine: classification,
// completeness, versioning and the twelve mandatory scenarios.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { assessClaim, addMonths } from './assess';
import { changeRule, defaultCatalogue, withDefaultAdditions, RuleChangeRefused, DEFAULT_PRODUCTS } from './catalogue';
import { ROUTE_DISPLAY, FORBIDDEN_WORDS, oneLine, toOpenUiSpec, OPENUI_ACTION_ROUTES } from './display';
import { SCENARIOS, scenarioBook, factsFromPreview, bookFromFacts } from './scenarios';
import type { RoutingFacts } from './types';
import { SYNTHETIC_CLAIMS_PREVIEW } from '../../../../db/seeds/syntheticData';

const cat = defaultCatalogue();
const book = scenarioBook();
const sc = (n: number) => SCENARIOS.find((s) => s.no === n)!;
const run = (n: number, c = cat) => assessClaim(sc(n).facts, sc(n).book ?? book, c);
const withFacts = (n: number, over: Partial<RoutingFacts>) => assessClaim({ ...sc(n).facts, ...over }, book, cat);

test('all twelve mandatory scenarios land on their expected light', () => {
  assert.equal(SCENARIOS.length, 12);
  for (const s of SCENARIOS) assert.equal(run(s.no).light, s.expect, `scenario ${s.no}: ${s.title}`);
});

test('scenario 1 green: complete, nothing counted, normal process, no data check', () => {
  const a = run(1);
  assert.deepEqual([a.light, a.completeness, a.recommended_route, a.also_check_data], ['green', 'complete', 'normal_process', false]);
  assert.deepEqual([a.counted_hard, a.counted_soft], [[], []]);
});

test('scenarios 2 and 3 amber: one and two approved soft indicators route to post-payment review', () => {
  assert.deepEqual(run(2).counted_soft, ['S-01']);
  assert.deepEqual(run(3).counted_soft, ['S-02', 'S-06']);
  for (const n of [2, 3]) assert.equal(run(n).recommended_route, 'post_payment_review');
});

test('three or more soft indicators stay amber: the combination rule is proposed and never counts', () => {
  // Four soft indicators that do not include the living-person signal (that one
  // now holds under H-03, tested just below).
  const a = withFacts(3, { registration_office_outlier: { value: true, source: 'insurer_record', evidence_ref: 'r' }, certifier_cluster: { value: 'CL-1', source: 'insurer_record', evidence_ref: 'd' } });
  assert.equal(a.counted_soft.length, 4);
  assert.equal(a.light, 'amber');
  const combo = a.checks.find((c) => c.rule_id === 'C-01')!;
  assert.equal(combo.counted, false);
});

test('step 3 (D1): a possible living-person signal holds before payout (H-03 hard), and S-07 is not counted twice', () => {
  const a = withFacts(1, { living_person_signal: { value: true, source: 'insurer_record', evidence_ref: 'l' } });
  assert.equal(a.light, 'red');
  assert.equal(a.recommended_route, 'pre_payout_review');
  assert.deepEqual(a.counted_hard, ['H-03']);
  const h = a.checks.find((c) => c.rule_id === 'H-03')!;
  assert.equal(h.status, 'done_flag');
  assert.match(h.detail, /before payout/);
  const s07 = a.checks.find((c) => c.rule_id === 'S-07')!;
  assert.equal(s07.counted, false, 'same fact, same family: counted once, as the hard rule');
  assert.match(s07.not_counted_reason ?? '', /Related to hard rule H-03/);
});

test('step 3: the one line names every counted reason, so table, card and report agree', () => {
  const a = withFacts(3, { registration_office_outlier: { value: true, source: 'insurer_record', evidence_ref: 'r' }, certifier_cluster: { value: 'CL-1', source: 'insurer_record', evidence_ref: 'd' } });
  const line = oneLine(a);
  for (const name of ['Death reported by word of mouth', 'Unusual registration office', 'Shared certifying doctor', 'Agent pattern']) {
    assert.ok(line.includes(name), `${name} in: ${line}`);
  }
  assert.deepEqual(a.checks.filter((c) => c.counted).map((c) => c.rule_id), a.counted_soft.map((id) => id), 'the counted set the line reads');
});

test('step 3: a stored catalogue gains rules added in code (H-03) at a new version; its own settings are kept', () => {
  const stored = defaultCatalogue();
  stored.rules = stored.rules.filter((r) => r.rule_id !== 'H-03');
  stored.rules.find((r) => r.rule_id === 'S-02')!.enabled = false;
  const merged = withDefaultAdditions(stored);
  assert.ok(merged.rules.some((r) => r.rule_id === 'H-03'), 'H-03 carried over');
  assert.equal(merged.rules.find((r) => r.rule_id === 'S-02')!.enabled, false, 'the workspace setting is kept');
  assert.equal(merged.version, stored.version + 1);
  assert.equal(withDefaultAdditions(merged), merged, 'nothing missing: the same catalogue, no version churn');
});

test('an approved combination rule is the only way soft indicators make red', () => {
  let c = changeRule(cat, 'C-01', { enabled: true }, { user_id: 'u1', role: 'compliance', kind: 'person' }, 'Pilot test of the combination rule', '2026-12-14T09:00:00Z');
  assert.equal(assessClaim({ ...sc(3).facts, registration_office_outlier: { value: true, source: 'insurer_record' } }, book, c).light, 'amber', 'enabled but still proposed: amber');
  c = changeRule(c, 'C-01', { approval: 'approve' }, { user_id: 'u1', role: 'compliance', kind: 'person' }, 'Approved for the synthetic pilot', '2026-12-14T09:05:00Z');
  const a = assessClaim({ ...sc(3).facts, registration_office_outlier: { value: true, source: 'insurer_record' } }, book, c);
  assert.equal(a.light, 'red');
  assert.deepEqual(a.counted_hard, ['C-01']);
});

test('scenarios 4 and 5 red: shared bank account, phone or beneficiary with source records on both sides', () => {
  const a = run(4);
  assert.deepEqual(a.counted_hard, ['H-01']);
  const h = a.checks.find((c) => c.rule_id === 'H-01')!;
  assert.deepEqual(h.related_policies, ['POL-BOOK-201']);
  assert.ok(h.evidence.some((e) => e.ref === 'policy-book:POL-BOOK-201') && h.evidence.some((e) => e.ref.includes('SYN-TL-04')));
  const b = run(5);
  assert.deepEqual(b.counted_hard, ['H-01'], 'phone and beneficiary are one rule, counted once');
  assert.match(b.checks.find((c) => c.rule_id === 'H-01')!.detail, /phone number, beneficiary/);
});

test('a shared detail without a source link on both sides is incomplete, never red', () => {
  const a = withFacts(4, { bank_account: { value: 'SYN-ACC-9201', source: 'insurer_record' } });
  assert.notEqual(a.light, 'red');
  assert.equal(a.checks.find((c) => c.rule_id === 'H-01')!.status, 'incomplete');
  assert.equal(a.light, 'not_assessed');
});

test('a verified family, representative, parlour or scheme link is an exemption: nothing flagged', () => {
  for (const kind of ['family', 'representative', 'funeral_parlour', 'group_scheme'] as const) {
    const a = withFacts(4, { declared_links: [{ policy_ref: 'POL-BOOK-201', kind, verified: true, evidence_ref: 'rel' }] });
    assert.equal(a.light, 'green', kind);
    assert.match(a.checks.find((c) => c.rule_id === 'H-01')!.exemption_applied ?? '', /Verified/);
  }
});

test('scenario 7: a declared but unverified family link is amber (S-08), not red', () => {
  const a = run(7);
  assert.deepEqual([a.light, a.counted_hard, a.counted_soft], ['amber', [], ['S-08']]);
});

test('scenario 6 red: natural death in month two uses the product\'s verified terms', () => {
  const a = run(6);
  assert.deepEqual(a.counted_hard, ['H-02']);
  const h = a.checks.find((c) => c.rule_id === 'H-02')!;
  assert.match(h.detail, /6-month waiting period/);
  assert.ok(h.evidence.some((e) => e.ref === 'catalogue:SYN-FUN-STD:v3'));
});

test('waiting period: product-specific, exceptions, unnatural death, reinstatement and never the month alone', () => {
  // SYN-FUN-PLUS has a 3-month period: a month-four death is outside it.
  assert.equal(withFacts(6, { product_code: 'SYN-FUN-PLUS', death_date: { value: '2027-02-02', source: 'insurer_record', evidence_ref: 'd' } }).light, 'green');
  // Exception on file.
  const ex = withFacts(6, { waiting_period_exception: { value: true, source: 'insurer_record', evidence_ref: 'x' } });
  assert.equal(ex.light, 'green');
  assert.match(ex.checks.find((c) => c.rule_id === 'H-02')!.exemption_applied ?? '', /Continued cover/);
  // Unnatural death is covered from the start.
  assert.equal(withFacts(6, { death_type: { value: 'unnatural', source: 'insurer_record', evidence_ref: 't' } }).light, 'green');
  // Undetermined death type: incomplete, never red.
  assert.equal(withFacts(6, { death_type: { value: 'undetermined', source: 'insurer_record', evidence_ref: 't' } }).light, 'not_assessed');
  // Reinstatement restarts the waiting period on SYN-FUN-STD.
  const old = { commencement_date: { value: '2020-01-01', source: 'insurer_record' as const, evidence_ref: 'c' }, cover_effective_date: { value: '2020-01-01', source: 'insurer_record' as const, evidence_ref: 'c' } };
  assert.equal(withFacts(6, old).light, 'green');
  assert.equal(withFacts(6, { ...old, reinstatement_date: { value: '2026-10-15', source: 'insurer_record', evidence_ref: 'r' } }).light, 'red');
  // ...but not on SYN-FUN-PLUS, whose terms say it does not.
  assert.equal(withFacts(6, { ...old, product_code: 'SYN-FUN-PLUS', reinstatement_date: { value: '2026-10-15', source: 'insurer_record', evidence_ref: 'r' } }).light, 'green');
  // Unknown product or unverified terms: no generic period is assumed.
  assert.equal(withFacts(6, { product_code: 'SYN-UNKNOWN' }).light, 'not_assessed');
  assert.equal(withFacts(6, { product_code: 'SYN-FUN-NEW' }).light, 'not_assessed');
  assert.equal(withFacts(6, { product_code: null }).light, 'not_assessed');
  assert.ok(DEFAULT_PRODUCTS.every((p) => Number.isInteger(p.natural_death_waiting_months)), 'every product carries its own period');
});

test('scenario 12: month-two death with missing cover date and lapse history is incomplete, not red', () => {
  const a = run(12);
  assert.equal(a.light, 'not_assessed');
  assert.equal(a.recommended_route, 'check_data');
  const h = a.checks.find((c) => c.rule_id === 'H-02')!;
  assert.deepEqual(h.missing.sort(), ['cover_effective_date', 'reinstatement_date']);
});

test('scenario 8: simulated or unavailable verification is not fully assessed, never green, never counted', () => {
  const a = run(8);
  assert.deepEqual([a.light, a.completeness], ['not_assessed', 'not_fully_assessed']);
  const avs = a.checks.find((c) => c.rule_id === 'S-09')!;
  assert.equal(avs.status, 'source_unavailable');
  assert.equal(avs.simulated, true);
  assert.equal(avs.counted, false);
  // A simulated AVS-R result is never counted as an indicator and is never shown as
  // verified. It no longer blocks the light: this claim's own facts are clean and
  // every required check ran, so it can be green, and the row says in words that
  // the bank-holder check was not verified here (19 Dec 2026: a simulated check that
  // blocked every claim forever made green unreachable, which was a defect).
  const sim = withFacts(1, { bank_verification: { value: 'mismatch', source: 'simulated' } });
  assert.deepEqual([sim.light, sim.counted_soft], ['green', []]);
  const avsCheck = sim.checks.find((c) => c.rule_id === 'S-09')!;
  assert.equal(avsCheck.simulated, true);
  assert.equal(avsCheck.counted, false);
  assert.match(oneLine(sim), /Not verified here: Bank account holder check/);
  // A LIVE mismatch does count (soft).
  assert.deepEqual(withFacts(1, { bank_verification: { value: 'mismatch', source: 'live_verification', evidence_ref: 'avs' } }).counted_soft, ['S-09']);
});

test('scenario 11 mixed: hard wins; related and same-source findings are not double-counted', () => {
  const a = run(11);
  assert.equal(a.light, 'red');
  assert.deepEqual(a.counted_hard, ['H-01']);
  assert.deepEqual(a.counted_soft, ['S-01', 'S-02']);
  const s08 = a.checks.find((c) => c.rule_id === 'S-08')!;
  assert.match(s08.not_counted_reason ?? '', /Related to hard rule H-01/);
  const s03 = a.checks.find((c) => c.rule_id === 'S-03')!;
  assert.match(s03.not_counted_reason ?? '', /Same source/);
});

test('missing data is never green and never automatically red', () => {
  const blank = factsFromPreview({ ...SYNTHETIC_CLAIMS_PREVIEW[4], claim_id: 'SYN-UPLOAD-1' });
  const a = assessClaim(blank, bookFromFacts([blank]), cat);
  assert.equal(a.light, 'not_assessed');
  assert.equal(a.counted_hard.length, 0);
});

test('deterministic and idempotent: same inputs give the same hash; a catalogue change gives a new one', () => {
  assert.equal(run(4).inputs_sha256, run(4).inputs_sha256);
  assert.deepEqual(run(11), run(11));
  const c2 = changeRule(cat, 'S-06', { enabled: false }, { user_id: 'u', role: 'compliance', kind: 'person' }, 'Agent data under review', '2026-12-14T10:00:00Z');
  assert.notEqual(assessClaim(sc(3).facts, book, c2).inputs_sha256, run(3).inputs_sha256);
  assert.deepEqual(assessClaim(sc(3).facts, book, c2).counted_soft, ['S-02'], 'a disabled rule never counts');
});

test('versioning: every change is a new version with history; AI, agents and blank reasons are refused', () => {
  const c2 = changeRule(cat, 'S-03', { approval: 'revoke' }, { user_id: 'cmp1', role: 'compliance', kind: 'person' }, 'Threshold not approved yet', '2026-12-14T11:00:00Z');
  assert.equal(c2.version, cat.version + 1);
  assert.equal(cat.rules.find((r) => r.rule_id === 'S-03')!.approval.status, 'approved', 'the old version is untouched');
  assert.equal(c2.history.at(-1)!.by, 'cmp1');
  for (const kind of ['ai', 'agent', 'system'] as const) assert.throws(() => changeRule(cat, 'S-03', { enabled: false }, { user_id: 'bot', role: 'compliance', kind }, 'An agent tries', 'x'), RuleChangeRefused);
  assert.throws(() => changeRule(cat, 'S-03', { enabled: false }, { user_id: 'u', role: 'compliance', kind: 'person' }, '  ', 'x'), RuleChangeRefused);
});

test('the catalogue is complete and honest: every rule has the required fields; thresholds are labelled', () => {
  for (const r of cat.rules) {
    for (const k of ['rule_id', 'name', 'description', 'kind', 'enabled', 'products', 'benefits', 'conditions', 'required_evidence', 'completeness_requirement', 'exemptions', 'version', 'effective_date', 'approval'] as const) assert.ok(r[k] !== undefined, `${r.rule_id}.${k}`);
    assert.match(r.approval.reference, /SYNTHETIC|Proposed/, 'approval labelled as synthetic or proposed');
  }
  assert.deepEqual(cat.rules.filter((r) => r.kind === 'hard').map((r) => r.rule_id), ['H-01', 'H-02', 'H-03'], 'the approved hard rules: shared details, waiting period, and (step 3, D1) the living-person hold');
  assert.match(cat.rules.find((r) => r.rule_id === 'S-03')!.threshold_note!, /illustrative/);
  assert.equal(cat.review.status, 'proposed');
});

test('display: fixed labels and sentences, never "safe" or "fraud-free", never a decline', () => {
  assert.deepEqual(Object.fromEntries(Object.entries(ROUTE_DISPLAY).map(([k, v]) => [k, [v.message, v.workflow]])), {
    green: ['No flags detected', 'Normal process'], amber: ['Review after payment', 'Pay normally'],
    red: ['Human review required', 'Reviewer before payout'], not_assessed: ['Information incomplete', 'Check data'],
  });
  assert.equal(ROUTE_DISPLAY.green.sentence, 'No flags detected. Normal claims process continues.');
  for (const s of SCENARIOS) {
    const a = run(s.no);
    const text = [oneLine(a), ROUTE_DISPLAY[a.light].sentence, ...a.checks.map((c) => c.detail)].join(' ');
    assert.doesNotMatch(text, FORBIDDEN_WORDS, `scenario ${s.no}`);
  }
});

test('OpenUI: renders the structured result only, never decides, and only allow-listed routes the viewer may use', () => {
  const spec = toOpenUiSpec(run(4), ['open_investigation', 'red_disposition', 'amber_action'], 'rrev_1');
  assert.equal(spec.decides, false);
  const buttons = spec.root.children!.filter((n) => n.type === 'button');
  assert.deepEqual(buttons.map((b) => b.props.action), ['open_investigation', 'red_disposition'], 'amber action is not offered on a red claim');
  const allowedPaths = Object.values(OPENUI_ACTION_ROUTES).map((r) => r.path.replace('{review_id}', 'rrev_1'));
  for (const b of buttons) assert.ok(allowedPaths.includes(String(b.props.path)));
  assert.deepEqual(toOpenUiSpec(run(4), ['open_investigation'], 'rrev_1').root.children!.filter((n) => n.type === 'button').map((b) => b.props.action), ['open_investigation'], 'no permission, no button');
  // An unknown action id is dropped.
  assert.equal(toOpenUiSpec(run(1), ['delete_claim' as never]).root.children!.filter((n) => n.type === 'button').length, 0);
});

test('legacy sample claims: simulated AVS-R keeps them from green; month-three natural death on verified terms is red', () => {
  const facts = SYNTHETIC_CLAIMS_PREVIEW.map(factsFromPreview);
  const b = bookFromFacts(facts);
  const lights = Object.fromEntries(facts.map((f) => [f.claim_ref, assessClaim(f, b, cat).light]));
  assert.equal(lights['SYN-CLM-002'], 'red');
  assert.ok(!Object.values(lights).includes('green'), 'a simulated bank check never leaves a claim green');
  assert.equal(lights['SYN-CLM-003'], 'not_assessed', 'a simulated AVS-R mismatch is neither a flag nor a pass');
});

test('addMonths clamps to the end of short months', () => {
  assert.equal(addMonths('2026-08-31', 6), '2027-02-28');
  assert.equal(addMonths('2026-10-01', 6), '2027-04-01');
});

test('the classification module never imports a model or AI client', () => {
  for (const f of ['assess.ts', 'catalogue.ts', 'display.ts', 'scenarios.ts', 'claimDocuments.ts']) {
    const src = fs.readFileSync(new URL(`./${f}`, import.meta.url), 'utf8');
    // Match whole path segments (./model, ../aiClient): a substring scan would flag "claimDocuments"
    // for the "ai" inside "claim".
    for (const m of src.matchAll(/from ['"]([^'"]+)['"]/g)) {
      const segments = m[1]!.split(/[\\/]+/).flatMap((seg) => seg.split(/[.]+/));
      assert.ok(!segments.some((seg) => /^(ai|model|llm|openai|anthropic|agent)/i.test(seg)), `${f} imports ${m[1]}`);
    }
  }
});
