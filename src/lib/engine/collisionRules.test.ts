import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RULES, RULE_IDS, claimView, cleanConfig, collisionRulesForRows, defaultConfig, isFamilyRelationship, linkSignals, runCollisionRules, wilsonLower,
  type CollisionResult, type NetClaim, type RuleId,
} from './collisionRules';
import { buildCollisionSample, collisionSampleCsv, syntheticId } from './collisionRulesSample';
import { ingestCsvText } from './claimsFileIngest';
import { parseCsv } from './leakageEngine';
import { buildSizedBook as sizedBookForJ } from './patternLab';

const NOW = new Date('2026-12-12T08:00:00Z');
const sample = buildCollisionSample();
const result = collisionRulesForRows(sample.rows, { now: NOW });
const leadsFor = (r: CollisionResult, rule: RuleId) => r.leads.filter((l) => l.rule === rule);
const touches = (r: CollisionResult, refs: string[]) => r.leads.filter((l) => l.claim_refs.some((c) => refs.includes(c)));

function plantedLead(rule: RuleId) {
  const planted = new Set(sample.planted[rule]);
  const leads = leadsFor(result, rule).filter((l) => l.claim_refs.every((c) => planted.has(c)));
  assert.ok(leads.length >= 1, `rule ${rule}: planted pattern raised a lead`);
  const l = leads[0];
  assert.ok(l.matched.length > 0 && l.matched.every((m) => m.claim_ref && /^columns? /.test(m.source)), `rule ${rule}: matched fields carry their source`);
  assert.equal(l.checked_at, NOW.toISOString());
  assert.ok(l.match_confidence > 0 && l.match_confidence <= 1);
  assert.ok(l.innocent.length > 20, `rule ${rule}: innocent explanation`);
  assert.ok(l.measure.baseline.length > 5, `rule ${rule}: baseline stated`);
  return l;
}

/** False-positive guard: the innocent control raises no lead for this rule and is never held. */
function controlQuiet(rule: RuleId) {
  const refs = sample.controls[rule];
  assert.ok(refs.length > 0);
  assert.deepEqual(leadsFor(result, rule).filter((l) => l.claim_refs.some((c) => refs.includes(c))).map((l) => l.pattern), [], `rule ${rule}: innocent control raised no lead`);
  for (const ref of refs) assert.equal(claimView(result, ref).lane, 'in_lane', `rule ${rule}: ${ref} stays in the 4-hour lane`);
}

test('whole sample: every lead is a planted pattern and only planted claims are held', () => {
  const allPlanted = new Set(Object.values(sample.planted).flat());
  for (const l of result.leads) assert.ok(l.claim_refs.every((c) => allPlanted.has(c)), `unexpected lead: ${l.pattern}`);
  assert.deepEqual(result.lane.hold_claims, [...sample.planted.a, ...sample.planted.d].sort());
  assert.equal(result.lane.in_lane, result.claims - result.lane.hold_claims.length);
  assert.equal(result.thresholds, 'illustrative');
  assert.equal(result.own_book_only, true);
  assert.ok(result.cross_insurer_feeds.every((f) => f.enabled === false));
  assert.ok(result.honest_limits.length >= 5);
  assert.ok(result.rules.every((r) => r.state === 'ran'), 'every rule ran on the full sample');
});

test('rule a: same deceased twice on one policy is held', () => {
  const l = plantedLead('a');
  assert.equal(l.hold, true);
  assert.match(String(l.hold_reason), /one policy/);
  assert.equal(l.match_confidence, 0.99, 'joined by a valid ID number');
});
test('rule a false positive: one life on two separate policies raises nothing and is not held', () => controlQuiet('a'));
test('rule a: one life on three separate policies is a lead that stays in the lane', () => {
  const id = syntheticId(7001, 45);
  const claims: NetClaim[] = [1, 2, 3].map((i) => ({ ref: `A-${i}`, policy: `p${i}`, death: '2026-06-01', inception: '2020-01-01', registered: null, province: '', office: '', link: null, parlour_informant: null, parties: [{ role: 'deceased', kind: 'person', key: `person:${id}`, label: 'T. D.', source: 'column insured_id', local: false, confidence: 0.99 }] }));
  const r = runCollisionRules(claims, { now: NOW });
  assert.equal(leadsFor(r, 'a').length, 1);
  assert.equal(r.leads[0].hold, false);
  assert.equal(r.lane.hold_claims.length, 0);
});

test('rule b: doctor with a high early-claim rate against peers', () => {
  const l = plantedLead('b');
  assert.equal(l.measure.basis, 'peer_rate');
  assert.ok((l.measure.multiple ?? 0) >= 2);
  assert.equal(l.hold, false, 'rate leads never hold a payment');
});
test('rule b false positive: a busy hospital doctor at the normal rate raises nothing', () => controlQuiet('b'));

test('rule c: funeral parlour as informant against peers', () => {
  const l = plantedLead('c');
  assert.equal(l.variant, 'informant');
  assert.equal(l.hold, false);
});
test('rule c false positive: a busy parlour at the normal informant rate raises nothing', () => controlQuiet('c'));
test('rule c: parlour working outside its main province', () => {
  const claims: NetClaim[] = [];
  const parlour = (key: string, prov: string, i: number): NetClaim => ({ ref: `C-${key}-${i}`, policy: '', death: null, inception: null, registered: null, province: prov, office: '', link: null, parlour_informant: null, parties: [{ role: 'funeral_parlour', kind: 'funeral_parlour', key, label: key, source: 'column funeral_parlour', local: false, confidence: 0.8 }] });
  for (const k of ['p1', 'p2', 'p3', 'p4']) for (let i = 0; i < 10; i++) claims.push(parlour(k, 'gauteng', i));
  for (let i = 0; i < 12; i++) claims.push(parlour('far', i < 4 ? 'gauteng' : 'limpopo', i));
  const r = runCollisionRules(claims, { now: NOW });
  const out = leadsFor(r, 'c');
  assert.equal(out.length, 1);
  assert.equal(out[0].variant, 'outside_area');
  assert.equal(out[0].subject_label, 'far');
});

test('rule d: one bank account across unrelated households is held', () => {
  const l = plantedLead('d');
  assert.equal(l.subject_kind, 'bank_account');
  assert.equal(l.hold, true);
  assert.match(l.subject_label, /^•+ ?\d{4}$/, 'bank account shown as a mask only');
  assert.ok(l.matched.every((m) => !/\d{6,}/.test(m.label)), 'no full account number in matched fields');
});
test('rule d false positive: a family sharing one account in one household raises nothing and is not held', () => controlQuiet('d'));
test('rule d: two households on one account is a lead in the lane, not a hold', () => {
  const claims: NetClaim[] = [1, 2].map((i) => ({ ref: `D-${i}`, policy: '', death: null, inception: null, registered: null, province: '', office: '', link: null, parlour_informant: null, parties: [
    { role: 'payout_account', kind: 'bank_account', key: 'bank_account:1234567890', label: '•••• 7890', source: 'column bank_account', local: false, confidence: 1 },
    { role: 'household', kind: 'household', key: `household:h${i}`, label: `H${i}`, source: 'column household', local: false, confidence: 0.9 },
  ] }));
  const r = runCollisionRules(claims, { now: NOW });
  assert.equal(leadsFor(r, 'd').length, 1);
  assert.equal(r.leads[0].hold, false);
});

test('rule e: one address across unrelated households above the book baseline', () => { assert.equal(plantedLead('e').measure.basis, 'book_baseline'); });
test('rule e false positive: a family home with three claims raises nothing', () => controlQuiet('e'));

test('rule f: one policyholder paying on many lives', () => { assert.equal(plantedLead('f').measure.count, 7); });
test('rule f false positive: a breadwinner covering three relatives raises nothing', () => controlQuiet('f'));

test('rule g: claimant with no recorded link to the deceased', () => {
  const planted = new Set(sample.planted.g);
  assert.equal(leadsFor(result, 'g').filter((l) => planted.has(l.claim_refs[0])).length, sample.planted.g.length);
});
test('rule g false positive: a daughter-in-law with another surname raises nothing', () => {
  controlQuiet('g');
  assert.ok(isFamilyRelationship('Daughter-in-law') && isFamilyRelationship('grandmother') && isFamilyRelationship('Moeder'));
  assert.ok(!isFamilyRelationship('friend') && !isFamilyRelationship('neighbour') && !isFamilyRelationship(''));
  assert.deepEqual(linkSignals({ claim_ref: 'X', claimant_name: 'Precious Mokoena', insured_name: 'Sipho Dlamini', claimant_relationship: 'daughter-in-law' }), ['family_relationship']);
});
test('rule g: skipped when most of the book has no link (the file lacks the fields)', () => {
  const rows = sample.rows.slice(0, 200).map((r) => ({ ...r, claimant_relationship: '', claimant_id: '', policyholder_id: '', beneficiary_name: '', claimant_name: `Somebody${r.claim_ref}` }));
  const r = collisionRulesForRows(rows, { now: NOW });
  assert.equal(leadsFor(r, 'g').length, 0);
  assert.match(String(r.rules.find((x) => x.rule === 'g')?.baseline), /lacks relationship/);
});

test('rule h: agent with claims bunched just after the waiting period', () => { assert.ok(plantedLead('h').measure.observed.includes('180 to 270')); });
test('rule h false positive: a busy agent at the normal rate raises nothing', () => controlQuiet('h'));

test('rule j: office and doctor pair with late registrations against other doctors at the office', () => { assert.match(plantedLead('j').measure.baseline, /office/); });
test('rule j false positive: a slow rural office where every doctor is late raises nothing', () => controlQuiet('j'));

test('rule k: a lawyer whose claims mostly come with one parlour and doctor', () => {
  const l = plantedLead('k');
  assert.equal(l.subject_kind, 'lawyer');
  assert.equal(l.subject_label, 'SYN Ring Attorneys');
  assert.deepEqual(l.claim_refs, [...sample.planted.k].sort(), 'the lead holds exactly the six claims with the same three');
  assert.ok(['lawyer', 'funeral_parlour', 'certifying_doctor'].every((role) => l.matched.some((m) => m.role === role)), 'lawyer, parlour and doctor are all shown');
  assert.equal(l.hold, false, 'a network lead never holds a payment on its own');
});
test('rule k false positive: a big law firm working with every parlour and doctor raises nothing', () => controlQuiet('k'));
test('rule k: the lawyer cannot raise its own baseline (its claims are left out of the pair share)', () => {
  // Every claim of the pair names the ring lawyer, so with its own claims counted the pair share would be 100% and nothing would flag.
  const l = plantedLead('k');
  assert.ok((l.measure.peer_rate ?? 1) < 0.2, `pair share without the lawyer: ${l.measure.peer_rate}`);
});
test('rule l: a doctor certifying mostly deaths of people from other provinces', () => {
  const l = plantedLead('l');
  assert.equal(l.subject_label, 'Dr SYN Far Certifier');
  assert.match(l.pattern, /7 of 9 deaths were of people who lived in another province/);
});
test('rule l false positive: a province where every doctor sees migrant workers raises nothing', () => controlQuiet('l'));
test('rules k and l skip with a plain reason when the file has no lawyer or place-of-death column', () => {
  const thin = sample.rows.map((r) => { const { lawyer: _l, death_province: _d, ...rest } = r; return rest; });
  const r = collisionRulesForRows(thin, { now: NOW });
  for (const id of ['k', 'l'] as const) {
    const run = r.rules.find((x) => x.rule === id)!;
    assert.equal(run.state, 'skipped', id);
    assert.ok(run.reason && run.reason.length > 10, id);
  }
  assert.equal(leadsFor(r, 'k').length + leadsFor(r, 'l').length, 0);
});

test('a rule without its columns is skipped with a reason, never guessed', () => {
  const thin = sample.rows.slice(0, 300).map((r) => ({ claim_ref: r.claim_ref, amount_zar: r.amount_zar, claim_date: r.claim_date, status: r.status }));
  const r = collisionRulesForRows(thin, { now: NOW });
  assert.equal(r.leads.length, 0);
  for (const run of r.rules) { assert.equal(run.state, 'skipped', run.rule); assert.ok(run.reason && run.reason.length > 10); }
});

test('settings: unknown keys dropped, numbers clamped, a rule can be turned off', () => {
  const c = cleanConfig({ b: { enabled: false, params: { minClaims: 99999, earlyDays: 'x', multiple: 0 } }, zz: { enabled: true }, d: { params: { holdMinHouseholds: 0 } } });
  assert.equal(c.b.enabled, false);
  assert.equal(c.b.params.minClaims, RULES.b.params.minClaims.max);
  assert.equal(c.b.params.earlyDays, RULES.b.params.earlyDays.value);
  assert.equal(c.b.params.multiple, RULES.b.params.multiple.min);
  assert.ok(!('zz' in c));
  const r = collisionRulesForRows(sample.rows, { now: NOW, config: c });
  assert.equal(r.rules.find((x) => x.rule === 'b')?.state, 'off');
  assert.equal(leadsFor(r, 'b').length, 0);
  assert.ok(leadsFor(r, 'd').every((l) => !l.hold), 'bank account hold switched off');
  assert.deepEqual(Object.keys(defaultConfig()).sort(), [...RULE_IDS].sort());
});

test('look-back output carries no matching keys or raw values', () => {
  const json = JSON.stringify(result);
  assert.ok(!json.includes('subject_key'));
  assert.ok(!json.includes('6200999991'), 'no full bank account number');
  for (const row of sample.rows.slice(0, 50)) assert.ok(!json.includes(String(row.insured_id)), 'no ID numbers');
});

test('wording: leads describe patterns, never people as guilty', () => {
  const text = JSON.stringify(result.leads) + JSON.stringify(RULES);
  assert.doesNotMatch(text, /\b(fraud\w*|fraudster|suspicious|suspect|collusion|colluding|syndicate|criminal|guilty|scam\w*)\b/i);
});

test('the sample reads back through the normal file ingest with the new columns', () => {
  const { rows, report } = ingestCsvText(collisionSampleCsv(sample), 'net-sample.csv', parseCsv);
  assert.equal(rows.length, sample.rows.length);
  const mapped = report.columns_mapped.map((c) => c.to);
  assert.ok(mapped.includes('claimant_relationship') && mapped.includes('informant'), 'relationship and informant columns recognised');
  const again = collisionRulesForRows(rows, { now: NOW });
  assert.deepEqual(again.leads.map((l) => l.pattern), result.leads.map((l) => l.pattern));
});

test('small numbers do not flag: Wilson lower bound', () => {
  assert.ok(wilsonLower(2, 2) < 0.35);
  assert.ok(wilsonLower(9, 12) > 0.45);
  assert.equal(wilsonLower(0, 0), 0);
});

test('scale: a 20,000-claim six-month book runs in a few seconds', () => {
  const big = buildCollisionSample({ claims: 20000, seed: 7 });
  const t = Date.now();
  const r = collisionRulesForRows(big.rows, { now: NOW });
  const ms = Date.now() - t;
  assert.ok(ms < 15000, `took ${ms} ms`);
  assert.ok(r.claims > 20000);
  const allPlanted = new Set(Object.values(big.planted).flat());
  for (const rule of RULE_IDS) assert.ok(leadsFor(r, rule).some((l) => l.claim_refs.some((c) => allPlanted.has(c))), `rule ${rule} still finds its pattern at scale`);
  assert.equal(touches(r, Object.values(big.controls).flat()).filter((l) => l.hold).length, 0, 'no control held at scale');
});

test('rule j needs 4 late registrations: an honest doctor with 3 late out of 5 by chance is not a lead', () => {
  // Synthetic book 600/51: Dr SYN Gauteng 2 at SYN Pretoria Central has 3 of 5 deaths registered late by
  // chance. With hundreds of office-doctor pairs, 3 of 5 happens; it flagged two honest look-alikes.
  const book = sizedBookForJ({ claims: 600, seed: 51 });
  const r = collisionRulesForRows(book.rows);
  assert.deepEqual(leadsFor(r, 'j').filter((l) => /Gauteng 2/.test(l.subject_label)).map((l) => l.pattern), []);
  assert.equal(defaultConfig().j.params.minEvents, 4);
  const planted = book.planted.find((p) => p.kind === 'late_registration');
  if (planted) assert.ok(leadsFor(r, 'j').some((l) => l.claim_refs.some((c) => planted.refs.includes(c))), 'the planted late-registration pair is still found');
});

// Phase 2 F-18 (TC-029): a repeated parlour invoice was dropped on upload and no rule looked at it.
test('F-18 rule m: one parlour invoice on two claims is a lead for review, never a hold or a finding', () => {
  plantedLead('m');
  const [a, b, c, d] = sample.planted.m;
  const m = leadsFor(result, 'm');
  const same = m.find((x) => x.variant === 'same_parlour');
  assert.ok(same, 'same-parlour repeat raised');
  assert.deepEqual(same!.claim_refs, [a, b].sort(), 'spaces and dashes in the invoice number do not hide the repeat');
  assert.equal(same!.strength, 'strong', 'two different people on one funeral invoice');
  assert.match(same!.pattern, /One parlour invoice on claims for 2 different people/);
  const across = m.find((x) => x.variant === 'across_parlours');
  assert.ok(across, 'a distinctive invoice number under two parlour names is raised');
  assert.deepEqual(across!.claim_refs, [c, d].sort());
  assert.equal(across!.strength, 'moderate');
  assert.match(across!.innocent, /typed two ways/);
  for (const l of m) {
    assert.equal(l.hold, false, 'ClaimTrace recommends; the insurer decides');
    assert.match(l.next_check, /paid once/);
    assert.doesNotMatch(JSON.stringify(l), /\b(fraud\w*|proof|suspicious)\b/i);
  }
  const ctl = touches(result, sample.controls.m).filter((x) => x.rule === 'm');
  assert.equal(ctl.length, 0, 'two parlours that both issue invoice 1001, and a claim with no parlour, are not joined');
  assert.equal(result.rules.find((r) => r.rule === 'm')?.state, 'ran');
});

test('F-18: an "Invoice Number" column is recognised on upload, and a file without one skips rule m with the reason', () => {
  const csv = 'Claim No,Funeral Parlour,Invoice Number,Amount\nINV-T1,SYN Test Funerals,A-77,100\nINV-T2,SYN Test Funerals,a77,100\nINV-T3,SYN Other Funerals,A-77,100\nINV-T4,SYN Test Funerals,SYN-INV-ALPHA-01,100\nINV-T5,SYN Fourth Funerals,SYN_INV_ALPHA_01,100\n';
  const { rows, report } = ingestCsvText(csv, 'inv.csv', parseCsv);
  assert.ok(report.columns_mapped.some((c) => c.to === 'parlour_invoice_ref'), 'Invoice Number is mapped, not dropped');
  const r = collisionRulesForRows(rows, { now: NOW });
  const m = leadsFor(r, 'm');
  assert.equal(m.length, 2);
  assert.deepEqual(m.find((x) => x.variant === 'same_parlour')?.claim_refs, ['INV-T1', 'INV-T2'], 'a short number joins within one parlour only');
  assert.deepEqual(m.find((x) => x.variant === 'across_parlours')?.claim_refs, ['INV-T4', 'INV-T5'], 'a distinctive number joins across parlour names');
  const none = collisionRulesForRows(ingestCsvText('Claim No,Amount\nX1,100\n', 'n.csv', parseCsv).rows, { now: NOW });
  assert.equal(none.rules.find((x) => x.rule === 'm')?.state, 'skipped');
  assert.match(none.rules.find((x) => x.rule === 'm')?.reason ?? '', /funeral parlour and invoice number/);
});
