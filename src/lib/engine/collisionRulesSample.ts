// Synthetic book for the collision rules (Fraud Network Investigation, Phase 2).
// Every name, ID number, account and phone number is fictional (SYN prefix,
// 555 numbers, made-up ID numbers). Deterministic: one seed gives one book.
//
// Each rule has a planted pattern and an innocent control that looks similar
// but must not raise a lead or hold a payment. The maps say which claim refs
// are which, so tests and the README can check both.
import type { ClaimRow } from './leakageEngine';
import type { RuleId } from './collisionRules';

export type NetSample = {
  rows: ClaimRow[];
  /** Planted pattern: rule -> claim refs that should be in its lead. */
  planted: Record<RuleId, string[]>;
  /** Innocent control: rule -> claim refs that must not be held (and, except where noted, not raise a lead). */
  controls: Record<RuleId, string[]>;
  columns: string[];
};

export const NET_SAMPLE_COLUMNS = [
  'claim_ref', 'policy_ref', 'insured_id', 'insured_name', 'policyholder_id', 'claimant_id', 'claimant_name', 'claimant_relationship', 'beneficiary_name',
  'bank_account', 'phone', 'address', 'household', 'funeral_parlour', 'informant', 'doctor', 'agent', 'province', 'dha_office',
  'lawyer', 'death_province', 'amount_zar', 'claim_date', 'policy_inception_date', 'death_registered_date', 'status',
  'parlour_invoice_ref',
];

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DAY = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** A 13-digit SA-style ID number with a valid Luhn check digit (fictional). */
export function syntheticId(n: number, yy = 50): string {
  const body = `${String(yy).padStart(2, '0')}0101${String(n % 10000).padStart(4, '0')}08`;
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    let d = Number(body[11 - i]);
    if (i % 2 === 0) { d *= 2; if (d > 9) d -= 9; }
    sum += d;
  }
  return body + String((10 - (sum % 10)) % 10);
}

const SURNAMES = ['Dlamini', 'Nkosi', 'Mokoena', 'Naidoo', 'Botha', 'Khumalo', 'Mthembu', 'Pillay', 'Ndlovu', 'Mahlangu', 'Sithole', 'Zulu', 'Ngcobo', 'Molefe', 'Jacobs', 'Mkhize', 'Radebe', 'Maseko', 'Govender', 'Baloyi'];
const FIRST = ['Thandi', 'Sipho', 'Lerato', 'Johan', 'Ayesha', 'Nomsa', 'Bongani', 'Zanele', 'Kagiso', 'Andile', 'Lindiwe', 'Themba', 'Naledi', 'Mandla', 'Refilwe', 'Karabo'];
const RELATIONS = ['son', 'daughter', 'spouse', 'brother', 'sister', 'mother', 'grandson', 'niece'];
const AREAS: { province: string; offices: string[] }[] = [
  { province: 'Gauteng', offices: ['SYN Soweto', 'SYN Germiston', 'SYN Pretoria Central'] },
  { province: 'KwaZulu-Natal', offices: ['SYN Umlazi', 'SYN Pietermaritzburg'] },
  { province: 'Eastern Cape', offices: ['SYN Mthatha', 'SYN Gqeberha'] },
  { province: 'Limpopo', offices: ['SYN Polokwane', 'SYN Thohoyandou'] },
];

export function buildCollisionSample(opts: { seed?: number; claims?: number } = {}): NetSample {
  const r = rng(opts.seed ?? 20261212);
  const int = (lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));
  const pick = <T>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)];
  const base = opts.claims ?? 640;
  const start = Date.parse('2026-05-01');
  const span = 183; // May to October 2026
  const rows: ClaimRow[] = [];
  const planted = {} as Record<RuleId, string[]>;
  const controls = {} as Record<RuleId, string[]>;
  let n = 0, idn = 0, fam = 0;

  // Providers per province: doctors and parlours serve one province; agents work two.
  const doctors = AREAS.map((a) => Array.from({ length: 6 }, (_, i) => `Dr SYN ${a.province.split(/[ -]/)[0]} ${i + 1}`));
  const parlours = AREAS.map((a) => Array.from({ length: 4 }, (_, i) => `SYN ${a.province.split(/[ -]/)[0]} Funerals ${i + 1}`));
  const agents = Array.from({ length: 12 }, (_, i) => `AG-SYN-${String(i + 1).padStart(2, '0')}`);
  const lawyers = AREAS.map((a) => Array.from({ length: 3 }, (_, i) => `SYN ${a.province.split(/[ -]/)[0]} Attorneys ${i + 1}`));

  type Opts = { area?: number; deathAt?: number; inceptionDays?: number; regDays?: number; set?: Record<string, string> };
  const make = (o: Opts = {}): ClaimRow => {
    n++;
    fam++;
    const ai = o.area ?? int(0, AREAS.length - 1);
    const area = AREAS[ai];
    const sn = pick(SURNAMES);
    const death = o.deathAt ?? start + int(0, span) * DAY;
    // About 8% of honest claims fall within a year of cover starting.
    const incDays = o.inceptionDays ?? (r() < 0.08 ? int(30, 360) : int(400, 5500));
    const reg = o.regDays ?? (r() < 0.06 ? int(31, 70) : int(1, 14));
    const claimantId = syntheticId(++idn, 75);
    const row: ClaimRow = {
      claim_ref: `NET-${String(n).padStart(4, '0')}`,
      policy_ref: `POL-SYN-${String(n).padStart(5, '0')}`,
      insured_id: syntheticId(++idn, 40),
      insured_name: `${pick(FIRST)} ${sn}`,
      policyholder_id: claimantId,
      claimant_id: claimantId,
      claimant_name: `${pick(FIRST)} ${sn}`,
      claimant_relationship: pick(RELATIONS),
      beneficiary_name: '',
      bank_account: String(620000000 + n * 7919).slice(0, 10),
      phone: `08255${String(n).padStart(5, '0')}`,
      address: `${n} SYN Street, ${area.offices[0].replace('SYN ', '')}`,
      household: `HH-SYN-${fam}`,
      funeral_parlour: pick(parlours[ai]),
      informant: `${pick(FIRST)} ${sn}`,
      doctor: pick(doctors[ai]),
      agent: agents[(ai * 3 + int(0, 2)) % agents.length],
      province: area.province,
      dha_office: pick(area.offices),
      amount_zar: String(pick([10000, 15000, 20000, 30000])),
      claim_date: iso(death),
      policy_inception_date: iso(death - incDays * DAY),
      death_registered_date: iso(death + reg * DAY),
      status: 'paid',
    };
    row.beneficiary_name = row.claimant_name;
    // A small share of honest families ask the parlour to report the death.
    if (r() < 0.1) row.informant = row.funeral_parlour;
    // One claim in seven names a lawyer; one death in 25 happens in another province. Set by claim number, not the random
    // stream, so the other columns stay as they were before these two columns were added.
    row.lawyer = n % 7 === 0 ? lawyers[ai][Math.floor(n / 7) % 3] : '';
    row.death_province = n % 25 === 0 ? AREAS[(ai + 1 + (n % 3)) % AREAS.length].province : area.province;
    // Every claim has its own parlour invoice number (set by claim number, so the other columns stay as they were).
    row.parlour_invoice_ref = `SYN-INV-${String(n).padStart(5, '0')}`;
    Object.assign(row, o.set ?? {});
    rows.push(row);
    return row;
  };

  for (let i = 0; i < base; i++) make();

  // a. Same deceased: twice on one policy (planted), and on two separate policies (control).
  {
    const first = make({ area: 0 });
    const again = make({ area: 0, set: { insured_id: first.insured_id, insured_name: first.insured_name, policy_ref: first.policy_ref, claimant_id: first.claimant_id, policyholder_id: first.policyholder_id, claimant_name: first.claimant_name, beneficiary_name: first.beneficiary_name, household: first.household, bank_account: first.bank_account, phone: first.phone, address: first.address } });
    planted.a = [first.claim_ref, again.claim_ref];
    const mum = make({ area: 1 });
    const second = make({ area: 1, set: { insured_id: mum.insured_id, insured_name: mum.insured_name, claimant_name: `Lerato ${String(mum.insured_name).split(' ')[1]}`, claimant_relationship: 'daughter' } });
    controls.a = [mum.claim_ref, second.claim_ref];
  }

  // b. A doctor certifying many deaths soon after cover starts (planted) and a busy hospital doctor at the normal rate (control).
  {
    const ring = Array.from({ length: 12 }, (_, i) => make({ area: 3, inceptionDays: i < 9 ? int(40, 300) : int(500, 3000), set: { doctor: 'Dr SYN Ring Certifier' } }));
    planted.b = ring.map((x) => x.claim_ref);
    const busy = Array.from({ length: 60 }, (_, i) => make({ area: 0, inceptionDays: i % 12 === 0 ? int(60, 330) : int(400, 6000), set: { doctor: 'Dr SYN Hospital Busy' } }));
    controls.b = busy.map((x) => x.claim_ref);
  }

  // c. A parlour reporting most deaths itself (planted) and a busy parlour at the normal rate (control).
  {
    const ring = Array.from({ length: 12 }, (_, i) => make({ area: 2, set: { funeral_parlour: 'SYN Ring Undertakers', informant: i < 10 ? 'SYN Ring Undertakers' : 'Family member' } }));
    planted.c = ring.map((x) => x.claim_ref);
    const busy = Array.from({ length: 50 }, (_, i) => make({ area: 1, set: { funeral_parlour: 'SYN Busy Family Funerals', informant: i % 10 === 0 ? 'SYN Busy Family Funerals' : 'Family member' } }));
    controls.c = busy.map((x) => x.claim_ref);
  }

  // d. One bank account receiving payouts for four unrelated households (planted; held),
  //    and one family sharing an account across three claims in one household (control).
  {
    const ring = Array.from({ length: 4 }, () => make({ area: 0, set: { bank_account: '6200999991' } }));
    planted.d = ring.map((x) => x.claim_ref);
    const head = make({ area: 2 });
    const fam2 = [head, make({ area: 2, set: { household: head.household, bank_account: head.bank_account } }), make({ area: 2, set: { household: head.household, bank_account: head.bank_account } })];
    controls.d = fam2.map((x) => x.claim_ref);
  }

  // e. One address used by six unrelated households (planted) and a family home with three claims (control).
  {
    const ring = Array.from({ length: 6 }, () => make({ area: 1, set: { address: '17 SYN Ring Road, Umlazi' } }));
    planted.e = ring.map((x) => x.claim_ref);
    const head = make({ area: 3 });
    const home = [head, make({ area: 3, set: { household: head.household, address: head.address } }), make({ area: 3, set: { household: head.household, address: head.address } })];
    controls.e = home.map((x) => x.claim_ref);
  }

  // f. One policyholder paying on seven unrelated lives (planted), and a breadwinner covering three relatives (control).
  {
    const payer = syntheticId(9001, 70);
    const ring = Array.from({ length: 7 }, () => make({ area: 0, set: { policyholder_id: payer } }));
    planted.f = ring.map((x) => x.claim_ref);
    const earner = syntheticId(9002, 72);
    const kin = Array.from({ length: 3 }, () => make({ area: 2, set: { policyholder_id: earner, claimant_id: earner, claimant_name: 'Sipho SYN Earner' } }));
    controls.f = kin.map((x) => x.claim_ref);
  }

  // g. Claimants with no link to the deceased (planted), and a daughter-in-law with another surname (control).
  {
    const ring = Array.from({ length: 3 }, (_, i) => make({ area: 3, set: { claimant_id: syntheticId(9100 + i, 80), claimant_name: `Unrelated SYN Claimant${i}`, claimant_relationship: '' } }));
    planted.g = ring.map((x) => x.claim_ref);
    const inLaw = make({ area: 3, set: { claimant_id: syntheticId(9110, 82), claimant_name: 'Precious SYN Otherfamily', claimant_relationship: 'daughter-in-law' } });
    controls.g = [inLaw.claim_ref];
  }

  // h. An agent whose claims bunch just after the 180-day waiting period (planted), and a busy agent at the normal rate (control).
  {
    const ring = Array.from({ length: 10 }, (_, i) => make({ area: 1, inceptionDays: i < 8 ? int(185, 260) : int(800, 3000), set: { agent: 'AG-SYN-RING' } }));
    planted.h = ring.map((x) => x.claim_ref);
    const busy = Array.from({ length: 40 }, () => make({ area: 1, set: { agent: 'AG-SYN-BUSY' } }));
    controls.h = busy.map((x) => x.claim_ref);
  }

  // j. One office and doctor pair with many late registrations (planted), and a slow rural office where every doctor is late (control).
  {
    const ring = Array.from({ length: 7 }, (_, i) => make({ area: 0, regDays: i < 6 ? int(45, 120) : int(2, 10), set: { dha_office: 'SYN Germiston', doctor: 'Dr SYN Late Pair' } }));
    planted.j = ring.map((x) => x.claim_ref);
    const rural: ClaimRow[] = [];
    for (let d = 0; d < 5; d++) for (let i = 0; i < 6; i++) rural.push(make({ area: 3, regDays: i < 3 ? int(35, 80) : int(3, 20), set: { dha_office: 'SYN Rural Office', doctor: `Dr SYN Rural ${d + 1}` } }));
    controls.j = rural.map((x) => x.claim_ref);
  }

  // k. A lawyer whose claims mostly come with one parlour and doctor (planted), and a big law firm working with every
  //    parlour and doctor in its province (control).
  {
    const ring = Array.from({ length: 6 }, () => make({ area: 0, set: { lawyer: 'SYN Ring Attorneys', funeral_parlour: parlours[0][1], doctor: doctors[0][2] } }));
    make({ area: 0, set: { lawyer: 'SYN Ring Attorneys' } });
    planted.k = ring.map((x) => x.claim_ref);
    const firm = Array.from({ length: 40 }, () => make({ area: 2, set: { lawyer: 'SYN Big Law Firm' } }));
    controls.k = firm.map((x) => x.claim_ref);
  }

  // l. A doctor certifying mostly deaths of people from other provinces (planted), and a province where every doctor
  //    sees many deaths of migrant workers (control).
  {
    const ring = Array.from({ length: 9 }, (_, i) => make({ area: i < 7 ? [0, 2, 3][i % 3] : 1, set: { doctor: 'Dr SYN Far Certifier', death_province: AREAS[1].province, dha_office: AREAS[1].offices[i % 2] } }));
    planted.l = ring.map((x) => x.claim_ref);
    const migrant: ClaimRow[] = [];
    for (const doctor of doctors[0]) for (let i = 0; i < 4; i++) migrant.push(make({ area: 1 + (i % 3), set: { doctor, death_province: AREAS[0].province, dha_office: AREAS[0].offices[i % 3] } }));
    controls.l = migrant.map((x) => x.claim_ref);
  }

  // m. One parlour invoice on claims for two different people (planted), and one distinctive invoice number
  //    under two parlour names (planted). Controls: two parlours that both issue the short invoice 1001, and the
  //    same short number on a claim with no parlour named; neither is joined.
  {
    const first = make({ area: 3, set: { funeral_parlour: parlours[3][0], parlour_invoice_ref: 'SYN-7001' } });
    const again = make({ area: 3, set: { funeral_parlour: parlours[3][0], parlour_invoice_ref: 'SYN 7001' } });
    const xa = make({ area: 2, set: { funeral_parlour: parlours[2][1], parlour_invoice_ref: 'SYN-XINV-2026-0042' } });
    const xb = make({ area: 2, set: { funeral_parlour: parlours[2][2], parlour_invoice_ref: 'SYN XINV 2026 0042' } });
    planted.m = [first.claim_ref, again.claim_ref, xa.claim_ref, xb.claim_ref];
    const p1 = make({ area: 0, set: { funeral_parlour: parlours[0][0], parlour_invoice_ref: '1001' } });
    const p2 = make({ area: 1, set: { funeral_parlour: parlours[1][0], parlour_invoice_ref: '1001' } });
    const none = make({ area: 3, set: { funeral_parlour: '', parlour_invoice_ref: 'SYN-7001' } });
    controls.m = [p1.claim_ref, p2.claim_ref, none.claim_ref];
  }

  return { rows, planted, controls, columns: NET_SAMPLE_COLUMNS };
}

export function collisionSampleCsv(sample: NetSample = buildCollisionSample()): string {
  const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return [sample.columns.join(','), ...sample.rows.map((row) => sample.columns.map((c) => esc(String(row[c] ?? ''))).join(','))].join('\n');
}
