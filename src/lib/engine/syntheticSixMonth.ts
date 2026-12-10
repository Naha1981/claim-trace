import { LEAKAGE_COLUMNS } from './leakageEngine';
import { policyAge, waitingRuleApplies } from './policyAge';

// Synthetic six-month life and funeral claims file, for testing and demos only.
// Every name, number and account is fictional and starts with SYN. The pattern
// groups below are planted on purpose, so the review can be checked against a
// known answer. When a real insurer file arrives it goes through the same
// upload path; nothing here is ever presented as real data.

export const SYNTHETIC_SIX_MONTH_START = '2026-05-01';
export const SYNTHETIC_SIX_MONTH_END = '2026-10-31';

export const SYNTHETIC_PRODUCT_COLUMN = 'product';
export const SYNTHETIC_CAUSE_COLUMN = 'cause_of_death';

export type PlantedTruth = {
  total_rows: number;
  duplicate_ref_refs: string[]; // claim refs that appear twice
  same_insured_date_amount_refs: string[];
  shared_bank_refs: string[];
  beneficiary_refs: string[];
  reused_document_refs: string[];
  early_claim_refs: string[];
  waiting_natural_refs: string[]; // funeral claims in months 1-6 with a natural death recorded
  other_life_holder_refs: string[];
  parlour_concentration_parlour: string;
  parlour_concentration_count: number;
  all_planted_refs: string[];
};

// Small deterministic generator so the same file comes out every time.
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

const dayMs = 86400000;
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const pad = (n: number, w = 5) => String(n).padStart(w, '0');

export function syntheticSixMonthRows(seed = 20261130, baseClaims = 1800): { rows: Array<Record<string, string>>; truth: PlantedTruth } {
  const rnd = mulberry32(seed);
  const int = (lo: number, hi: number) => lo + Math.floor(rnd() * (hi - lo + 1));
  const start = Date.parse(SYNTHETIC_SIX_MONTH_START);
  const end = Date.parse(SYNTHETIC_SIX_MONTH_END);
  const span = Math.round((end - start) / dayMs);

  const rows: Array<Record<string, string>> = [];
  const truth: PlantedTruth = {
    total_rows: 0,
    duplicate_ref_refs: [],
    same_insured_date_amount_refs: [],
    shared_bank_refs: [],
    beneficiary_refs: [],
    reused_document_refs: [],
    early_claim_refs: [],
    waiting_natural_refs: [],
    other_life_holder_refs: [],
    parlour_concentration_parlour: 'SYN Parlour Hot',
    parlour_concentration_count: 0,
    all_planted_refs: [],
  };

  let n = 0;
  const makeClaim = (over: Partial<Record<string, string>> = {}) => {
    n++;
    const id = pad(n);
    const product = rnd() < 0.62 ? 'Funeral' : 'Life';
    const claimMs = start + int(0, span) * dayMs;
    const inceptionMs = claimMs - int(430, 2600) * dayMs; // always older than a year
    const amount = product === 'Funeral' ? int(150, 600) * 100 : int(500, 4000) * 100;
    // Pending only for claims made in the last 30 days of the window.
    const lateClaim = claimMs > end - 30 * dayMs;
    const roll = rnd();
    const status = lateClaim && roll < 0.4 ? 'Pending' : roll < 0.12 ? 'Declined' : 'Paid';
    const row: Record<string, string> = {
      claim_ref: `SYN-CLM-${id}`,
      policy_ref: `SYN-POL-${id}`,
      insured_id: `SYN-INS-${id}`,
      insured_name: `SYN Insured ${id}`,
      policyholder_id: `SYN-INS-${id}`,
      claimant_name: `SYN Claimant ${id}`,
      beneficiary_name: `SYN Beneficiary ${id}`,
      bank_account: `SYN-ACC-${id}`,
      phone: `SYN-PH-${id}`,
      document_hash: `syn-doc-${id}`,
      funeral_parlour: `SYN Parlour ${int(1, 700)}`,
      doctor: `SYN Doctor ${int(1, 600)}`,
      agent: `SYN Agent ${int(1, 30)}`,
      amount_zar: String(amount),
      claim_date: iso(claimMs),
      policy_inception_date: iso(inceptionMs),
      status,
      household: `SYN-HH-${id}`,
      [SYNTHETIC_PRODUCT_COLUMN]: product,
      // Set from the row number, not the random stream, so every other value stays the same.
      [SYNTHETIC_CAUSE_COLUMN]: n % 7 === 0 ? 'Unnatural - road accident' : 'Natural causes',
    };
    Object.assign(row, over);
    rows.push(row);
    return row;
  };

  for (let i = 0; i < baseClaims; i++) makeClaim();

  const planted = new Set<string>();
  const mark = (list: string[], ...refs: string[]) => {
    for (const r of refs) {
      list.push(r);
      planted.add(r);
    }
  };

  // 1. Duplicate payments: the same claim reference again a few days later.
  for (let i = 0; i < 14; i++) {
    const src = rows[10 + i * 40];
    if (src.status !== 'Paid') src.status = 'Paid';
    const later = iso(Math.min(Date.parse(src.claim_date) + int(2, 9) * dayMs, end));
    const dup = makeClaim({ claim_ref: src.claim_ref, claim_date: later, status: 'Paid', document_hash: src.document_hash + '-b' });
    // Keep every other field of the first claim, so it reads as a re-payment.
    for (const k of ['policy_inception_date', 'policy_ref', 'insured_id', 'insured_name', 'policyholder_id', 'claimant_name', 'beneficiary_name', 'bank_account', 'phone', 'household', 'amount_zar', 'product']) dup[k] = src[k];
    dup.claim_ref = src.claim_ref;
    mark(truth.duplicate_ref_refs, src.claim_ref);
  }

  // 2. Same insured, date and amount under a different claim reference.
  for (let i = 0; i < 9; i++) {
    const src = rows[25 + i * 61];
    if (planted.has(src.claim_ref)) continue;
    src.status = 'Paid';
    const dup = makeClaim({ claim_date: src.claim_date, amount_zar: src.amount_zar, insured_id: src.insured_id, insured_name: src.insured_name, policy_inception_date: src.policy_inception_date, status: i >= 6 ? 'Pending' : 'Paid' }); // the last three second claims are still held, so payment can still be prevented
    mark(truth.same_insured_date_amount_refs, src.claim_ref, dup.claim_ref);
  }

  // 3. One bank account paid for three unrelated claimants (6 accounts).
  for (let i = 0; i < 6; i++) {
    const acc = `SYN-ACC-SHARED-${i + 1}`;
    for (let j = 0; j < 3; j++) {
      const c = makeClaim({ bank_account: acc, status: 'Paid' });
      mark(truth.shared_bank_refs, c.claim_ref);
    }
  }

  // 4. One beneficiary across unrelated lives (5 beneficiaries, 3 lives each).
  for (let i = 0; i < 5; i++) {
    const b = `SYN Beneficiary Repeat ${i + 1}`;
    for (let j = 0; j < 3; j++) {
      const c = makeClaim({ beneficiary_name: b, status: 'Paid' });
      mark(truth.beneficiary_refs, c.claim_ref);
    }
  }

  // 5. One document digest on two unrelated claims (8 documents).
  for (let i = 0; i < 8; i++) {
    const d = `syn-doc-reused-${i + 1}`;
    for (let j = 0; j < 2; j++) {
      const c = makeClaim({ document_hash: d, status: 'Paid' });
      mark(truth.reused_document_refs, c.claim_ref);
    }
  }

  // 6. Claims soon after policy start (25).
  for (let i = 0; i < 25; i++) {
    const claimMs = start + int(20, span) * dayMs;
    const c = makeClaim({
      claim_date: iso(claimMs),
      policy_inception_date: iso(claimMs - int(20, 300) * dayMs),
      status: 'Paid',
      [SYNTHETIC_CAUSE_COLUMN]: i % 3 === 0 ? 'Unnatural - road accident' : 'Natural causes',
    });
    mark(truth.early_claim_refs, c.claim_ref);
    if (policyAge(c).band === 'waiting' && i % 3 !== 0 && waitingRuleApplies(c.product)) truth.waiting_natural_refs.push(c.claim_ref);
  }

  // 7. A policyholder with cover over three other lives (4 holders).
  for (let i = 0; i < 4; i++) {
    const holder = `SYN-HOLDER-${i + 1}`;
    for (let j = 0; j < 3; j++) {
      const c = makeClaim({ policyholder_id: holder, status: 'Paid' });
      mark(truth.other_life_holder_refs, c.claim_ref);
    }
  }

  // 8. One funeral parlour on a large share of the book (about 6%).
  const hot = Math.round((rows.length + 130) * 0.06);
  for (let i = 0; i < hot; i++) {
    const c = makeClaim({ funeral_parlour: truth.parlour_concentration_parlour, status: 'Paid' });
    planted.add(c.claim_ref);
    truth.parlour_concentration_count++;
  }

  truth.total_rows = rows.length;
  truth.all_planted_refs = [...planted];
  return { rows, truth };
}

export function syntheticSixMonthCsv(seed = 20261130, baseClaims = 1800): string {
  const cols = [...LEAKAGE_COLUMNS, SYNTHETIC_PRODUCT_COLUMN, SYNTHETIC_CAUSE_COLUMN];
  const { rows } = syntheticSixMonthRows(seed, baseClaims);
  const esc = (v: string) => (/[",\n]/.test(v) ? '"' + v.replaceAll('"', '""') + '"' : v);
  return [cols.join(','), ...rows.map((r) => cols.map((c) => esc(r[c] ?? '')).join(','))].join('\n');
}
