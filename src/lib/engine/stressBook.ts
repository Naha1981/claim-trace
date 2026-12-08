// Stress claim books with planted fraud and planted innocent controls, built to
// the Success Definition Part 7 recipe. Every name, ID and account is fictional
// (SYN- prefix). Deterministic: one seed gives the same book every time.
//
// Used by scripts/stress/run.mts and src/lib/engine/stressBook.test.ts to
// measure S2 (recall into High/Medium, rings into High) and S3 (controls in High).

import type { ClaimRow } from './leakageEngine';

export type StressPattern =
  | 'exact_copy_duplicate'
  | 'same_ref_later_payment'
  | 'same_insured_new_ref'
  | 'shared_bank_ring'
  | 'beneficiary_ring'
  | 'holder_many_lives'
  | 'same_life_many_policies'
  | 'reused_document'
  | 'early_claim'
  | 'agent_early_ring'
  | 'parlour_early_ring';

export type StressControl = 'family_shared_account' | 'matriarch_beneficiary' | 'busy_honest_parlour' | 'long_policy_late_claim';

export const RING_PATTERNS: ReadonlySet<StressPattern> = new Set([
  'shared_bank_ring', 'beneficiary_ring', 'holder_many_lives', 'same_life_many_policies', 'reused_document', 'agent_early_ring', 'parlour_early_ring',
]);

export type StressBook = {
  rows: ClaimRow[];
  planted: Map<string, StressPattern>; // claim_ref -> pattern
  controls: Map<string, StressControl>; // claim_ref -> control group
  columns: string[];
};

export type StressOptions = {
  seed?: number;
  claims?: number; // approximate base book size
  household?: boolean; // supply the household column
  thin?: boolean; // S6 thin file: no household, agent, parlour, doctor or product
};

const FULL_COLUMNS = [
  'claim_ref', 'policy_ref', 'insured_id', 'insured_name', 'policyholder_id', 'claimant_name', 'beneficiary_name', 'bank_account', 'phone',
  'document_hash', 'funeral_parlour', 'doctor', 'agent', 'amount_zar', 'claim_date', 'policy_inception_date', 'status', 'household', 'product',
];
const THIN_COLUMNS = ['claim_ref', 'insured_id', 'claimant_name', 'beneficiary_name', 'bank_account', 'amount_zar', 'claim_date', 'policy_inception_date', 'status'];

const SURNAMES = ['Dlamini', 'Nkosi', 'Mokoena', 'Naidoo', 'Botha', 'Khumalo', 'Mthembu', 'Van Wyk', 'Pillay', 'Ndlovu', 'Mahlangu', 'Sithole', 'Zulu', 'Ngcobo', 'Mabaso', 'Molefe', 'Nel', 'Jacobs', 'Petersen', 'Mkhize', 'Radebe', 'Maseko', 'Govender', 'Smith', 'Tshabalala', 'Baloyi', 'Hlongwane', 'Shabangu', 'Mabuza', 'Cele'];
const FIRST = ['Thandi', 'Sipho', 'Lerato', 'Johan', 'Ayesha', 'Pieter', 'Nomsa', 'Bongani', 'Zanele', 'Kagiso', 'Precious', 'Andile', 'Lindiwe', 'Themba', 'Busisiwe', 'Naledi', 'Mandla', 'Refilwe', 'Karabo', 'Sibusiso'];

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DAY = 86400000;
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export function buildStressBook(opts: StressOptions = {}): StressBook {
  const rnd = mulberry32(opts.seed ?? 20261208);
  const int = (lo: number, hi: number) => lo + Math.floor(rnd() * (hi - lo + 1));
  const pick = <T>(xs: readonly T[]) => xs[Math.floor(rnd() * xs.length)];
  const claims = opts.claims ?? 15000;
  const start = Date.parse('2026-01-01');
  const end = Date.parse('2026-06-30');
  const span = Math.round((end - start) / DAY);
  const parlourCount = Math.max(40, Math.round(claims / 260));
  const scale = Math.max(1, Math.round(claims / 15000));

  const rows: ClaimRow[] = [];
  const planted = new Map<string, StressPattern>();
  const controls = new Map<string, StressControl>();
  let n = 0;
  let uid = 0;
  // Unique given name per person (real books repeat names; that is tested elsewhere), shared surname where a family is meant.
  const person = (sur = pick(SURNAMES)) => `SYN ${pick(FIRST)}${++uid} ${sur}`;

  const make = (over: Partial<ClaimRow> = {}): ClaimRow => {
    n++;
    const id = String(n).padStart(6, '0');
    const claimMs = start + int(0, span) * DAY;
    const product = rnd() < 0.62 ? 'Funeral' : 'Life';
    const sur = pick(SURNAMES);
    const row: ClaimRow = {
      claim_ref: `SYN-CLM-${id}`,
      policy_ref: `SYN-POL-${id}`,
      insured_id: `SYN-INS-${id}`,
      insured_name: person(sur),
      policyholder_id: `SYN-INS-${id}`,
      claimant_name: person(sur),
      beneficiary_name: person(sur),
      bank_account: `SYN-ACC-${id}`,
      phone: `SYN-PH-${id}`,
      document_hash: `syn-doc-${id}`,
      funeral_parlour: `SYN Parlour ${int(1, parlourCount)}`,
      doctor: `SYN Doctor ${int(1, 600)}`,
      agent: `SYN Agent ${int(1, 400)}`,
      amount_zar: String(product === 'Funeral' ? int(150, 600) * 100 : int(500, 4000) * 100),
      claim_date: iso(claimMs),
      policy_inception_date: iso(claimMs - int(430, 3600) * DAY),
      status: rnd() < 0.1 ? 'Declined' : 'Paid',
      household: `SYN-HH-${id}`,
      product,
    } as ClaimRow;
    Object.assign(row, over);
    rows.push(row);
    return row;
  };
  const plant = (p: StressPattern, ...rs: ClaimRow[]) => { for (const r of rs) planted.set(r.claim_ref, p); };
  const control = (c: StressControl, ...rs: ClaimRow[]) => { for (const r of rs) controls.set(r.claim_ref, c); };

  for (let i = 0; i < claims; i++) make();
  const base = rows.slice();

  // Planted fraud.
  for (let i = 0; i < 10 * scale; i++) { // exact copy: the same payment row twice
    const src = base[50 + i * 97];
    src.status = 'Paid';
    rows.push({ ...src });
    plant('exact_copy_duplicate', src);
  }
  for (let i = 0; i < 10 * scale; i++) { // same reference paid again a few days later
    const src = base[80 + i * 101];
    src.status = 'Paid';
    rows.push({ ...src, claim_date: iso(Date.parse(src.claim_date) + int(3, 20) * DAY), document_hash: src.document_hash + '-b' });
    plant('same_ref_later_payment', src);
  }
  for (let i = 0; i < 10 * scale; i++) { // same insured, date and amount under a new reference
    const src = base[110 + i * 103];
    src.status = 'Paid';
    const dup = make({ insured_id: src.insured_id, insured_name: src.insured_name, claim_date: src.claim_date, amount_zar: src.amount_zar, policy_inception_date: src.policy_inception_date, status: 'Paid' });
    plant('same_insured_new_ref', src, dup);
  }
  for (let i = 0; i < 10 * scale; i++) { // one account across 4 unrelated claims
    const acc = `SYN-ACC-RING-${i}`;
    for (let j = 0; j < 4; j++) plant('shared_bank_ring', make({ bank_account: acc, status: 'Paid' }));
  }
  for (let i = 0; i < 8 * scale; i++) { // one beneficiary on 5 unrelated lives, claimant = beneficiary, no household
    const b = `SYN Collector${i} ${pick(SURNAMES)}`;
    for (let j = 0; j < 5; j++) plant('beneficiary_ring', make({ beneficiary_name: b, claimant_name: b, household: '', status: 'Paid' }));
  }
  for (let i = 0; i < 5 * scale; i++) { // one policyholder over 6 lives
    const holder = `SYN-HOLDER-${i}`;
    for (let j = 0; j < 6; j++) plant('holder_many_lives', make({ policyholder_id: holder, status: 'Paid' }));
  }
  for (let i = 0; i < 6 * scale; i++) { // same life under 4 policies with different policyholders
    const life = make({ status: 'Paid' });
    plant('same_life_many_policies', life);
    for (let j = 1; j < 4; j++) {
      plant('same_life_many_policies', make({ insured_id: life.insured_id, insured_name: life.insured_name, claim_date: life.claim_date, policyholder_id: `SYN-PH-MFM-${i}-${j}`, status: 'Paid' }));
    }
  }
  for (let i = 0; i < 8 * scale; i++) { // one document on 3 claims
    const d = `syn-doc-reused-${i}`;
    for (let j = 0; j < 3; j++) plant('reused_document', make({ document_hash: d, status: 'Paid' }));
  }
  const early = () => {
    const claimMs = start + int(80, span) * DAY;
    return { claim_date: iso(claimMs), policy_inception_date: iso(claimMs - int(10, 70) * DAY) };
  };
  for (let i = 0; i < 40 * scale; i++) plant('early_claim', make({ ...early(), status: 'Paid' }));
  for (let i = 0; i < 30; i++) plant('agent_early_ring', make({ ...early(), agent: 'SYN Agent Ring', status: 'Paid' }));
  for (let i = 0; i < 40; i++) {
    const isEarly = i < 30;
    const r = make({ ...(isEarly ? early() : {}), funeral_parlour: 'SYN Parlour Ring', status: 'Paid' });
    if (isEarly) plant('parlour_early_ring', r);
  }

  // Innocent controls. They must stay out of High.
  for (let i = 0; i < 40 * scale; i++) { // a large family sharing one account
    const sur = pick(SURNAMES);
    const acc = `SYN-ACC-FAMILY-${i}`;
    const hh = `SYN-HH-FAMILY-${i}`;
    for (let j = 0; j < 5; j++) control('family_shared_account', make({ bank_account: acc, household: hh, insured_name: person(sur), claimant_name: person(sur), status: 'Paid' }));
  }
  for (let i = 0; i < 30 * scale; i++) { // a matriarch as beneficiary for her clan
    const sur = pick(SURNAMES);
    const mother = `SYN Gogo${i} ${sur}`;
    const hh = `SYN-HH-CLAN-${i}`;
    for (let j = 0; j < 4; j++) control('matriarch_beneficiary', make({ beneficiary_name: mother, household: hh, insured_name: person(sur), claimant_name: person(sur), status: 'Paid' }));
  }
  const bigParlours = ['SYN Parlour Honest A', 'SYN Parlour Honest B', 'SYN Parlour Honest C'];
  for (const p of bigParlours) for (let j = 0; j < Math.round(claims * 0.06); j++) control('busy_honest_parlour', make({ funeral_parlour: p }));
  for (let i = 0; i < 200 * scale; i++) {
    const claimMs = start + int(0, span) * DAY;
    control('long_policy_late_claim', make({ claim_date: iso(claimMs), policy_inception_date: iso(claimMs - int(3650, 9000) * DAY), status: 'Paid' }));
  }

  if (opts.household === false || opts.thin) for (const r of rows) r.household = '';
  const columns = opts.thin ? THIN_COLUMNS : opts.household === false ? FULL_COLUMNS.filter((c) => c !== 'household') : FULL_COLUMNS;
  if (opts.thin) {
    for (const r of rows) for (const k of Object.keys(r)) if (!THIN_COLUMNS.includes(k)) (r as Record<string, string>)[k] = '';
  }
  return { rows, planted, controls, columns };
}

export type StressScore = {
  rows: number;
  planted: number;
  found: number;
  high_or_medium: number;
  recall_high_or_medium: number; // S2a, target >= 0.95
  ring_claims: number;
  ring_high: number;
  ring_recall_high: number; // S2b, target >= 0.70
  controls: number;
  controls_flagged: number;
  controls_high: number;
  control_high_rate: number; // S3, target <= 0.02
  tiers: { High: number; Medium: number; Low: number };
  by_pattern: Record<string, { planted: number; found: number; high_or_medium: number; high: number }>;
  by_control: Record<string, { claims: number; flagged: number; high: number }>;
};

// Patterns a thin file cannot carry: their linking column is not in it.
export const THIN_FILE_BLIND: ReadonlySet<StressPattern> = new Set(['holder_many_lives', 'reused_document', 'agent_early_ring', 'parlour_early_ring']);

export function scoreStressBook(book: StressBook, suspicious: Array<{ claim_ref: string; risk_tier: string }>, skip: ReadonlySet<StressPattern> = new Set()): StressScore {
  if (skip.size) book = { ...book, planted: new Map([...book.planted].filter(([, p]) => !skip.has(p))) };
  const tier = new Map(suspicious.map((s) => [s.claim_ref, s.risk_tier]));
  const by: StressScore['by_pattern'] = {};
  let found = 0, hm = 0, ringN = 0, ringHigh = 0;
  for (const [ref, p] of book.planted) {
    const t = tier.get(ref);
    const b = (by[p] ??= { planted: 0, found: 0, high_or_medium: 0, high: 0 });
    b.planted++;
    if (t) { b.found++; found++; }
    if (t === 'High' || t === 'Medium') { b.high_or_medium++; hm++; }
    if (t === 'High') b.high++;
    if (RING_PATTERNS.has(p)) { ringN++; if (t === 'High') ringHigh++; }
  }
  let cFlag = 0, cHigh = 0;
  const byControl: StressScore['by_control'] = {};
  for (const [ref, c] of book.controls) {
    const t = tier.get(ref);
    const b = (byControl[c] ??= { claims: 0, flagged: 0, high: 0 });
    b.claims++;
    if (t) { cFlag++; b.flagged++; }
    if (t === 'High') { cHigh++; b.high++; }
  }
  const tiers = { High: 0, Medium: 0, Low: 0 };
  for (const s of suspicious) if (s.risk_tier in tiers) tiers[s.risk_tier as keyof typeof tiers]++;
  return {
    rows: book.rows.length,
    planted: book.planted.size,
    found,
    high_or_medium: hm,
    recall_high_or_medium: book.planted.size ? hm / book.planted.size : 1,
    ring_claims: ringN,
    ring_high: ringHigh,
    ring_recall_high: ringN ? ringHigh / ringN : 1,
    controls: book.controls.size,
    controls_flagged: cFlag,
    controls_high: cHigh,
    control_high_rate: book.controls.size ? cHigh / book.controls.size : 0,
    tiers,
    by_pattern: by,
    by_control: byControl,
  };
}
