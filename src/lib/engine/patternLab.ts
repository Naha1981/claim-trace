// Pattern lab: synthetic six-month books for the look-back demo.
// SYNTHETIC DATA, no real people. Every name, ID number, account, phone and
// address is made up (SYN prefix, fictional ID numbers, 555-style numbers).
//
// A book has ordinary claims, planted patterns (what the collision rules are
// built to find) and innocent look-alikes (busy doctor, large parlour, big
// household, burial society, busy agent, slow rural office) that must be left
// alone. Planted claims are shuffled in and renumbered, and their providers get
// ordinary-looking names, so nothing on screen gives the answer away before the
// planted list is revealed. One seed always gives the same book.
import type { ClaimRow } from './leakageEngine';
import type { CollisionResult, NetLead, RuleId } from './collisionRules';

export const SYNTHETIC_LABEL = 'SYNTHETIC DATA, no real people';

export const PATTERN_KINDS = ['same_policy_twice', 'many_policies', 'doctor_early', 'parlour_informant', 'shared_bank', 'shared_phone', 'shared_address', 'one_payer', 'no_link', 'agent_bunch', 'late_registration', 'lawyer_trio', 'far_from_home'] as const;
export type PatternKind = (typeof PATTERN_KINDS)[number];

export const PATTERNS: Record<PatternKind, { label: string; rule: RuleId; plain: string }> = {
  same_policy_twice: { label: 'Same deceased claimed twice on one policy', rule: 'a', plain: 'One person\'s death claimed twice on the same policy.' },
  many_policies: { label: 'Same deceased on three separate policies', rule: 'a', plain: 'One person\'s death claimed on three policies by three different households.' },
  doctor_early: { label: 'Same doctor on many unrelated early claims', rule: 'b', plain: 'One doctor certifies most of their deaths within a year of cover starting.' },
  parlour_informant: { label: 'Funeral parlour reporting most deaths itself', rule: 'c', plain: 'One parlour is the informant on most of its own claims.' },
  shared_bank: { label: 'Shared bank account across unrelated households', rule: 'd', plain: 'One bank account receives payouts for four unrelated households.' },
  shared_phone: { label: 'Shared phone number across unrelated households', rule: 'd', plain: 'One phone number on claims from three unrelated households.' },
  shared_address: { label: 'Shared address across unrelated households', rule: 'e', plain: 'One address used by six unrelated households.' },
  one_payer: { label: 'One payer for many unrelated lives', rule: 'f', plain: 'One policyholder pays cover on seven unrelated lives.' },
  no_link: { label: 'Claimant with no link to the deceased', rule: 'g', plain: 'A claimant who is not the policyholder or beneficiary, with no shared surname and no family relationship.' },
  agent_bunch: { label: 'Agent with claims bunched just after the waiting period', rule: 'h', plain: 'One agent\'s claims bunch just after the 180-day waiting period ends.' },
  late_registration: { label: 'Home Affairs office and doctor with late registrations', rule: 'j', plain: 'One office and doctor pair registers most deaths more than a month late.' },
  lawyer_trio: { label: 'Lawyer, parlour and doctor appearing together', rule: 'k', plain: 'Eight of one lawyer\'s nine claims come with the same parlour and doctor.' },
  far_from_home: { label: 'Doctor certifying deaths of people from other provinces', rule: 'l', plain: 'One doctor certifies mostly deaths of people whose home is in another province.' },
};

export const LOOKALIKE_KINDS = ['busy_doctor', 'large_parlour', 'big_household', 'burial_society', 'busy_agent', 'rural_office', 'big_law_firm', 'migrant_area'] as const;
export type LookalikeKind = (typeof LOOKALIKE_KINDS)[number];
export const LOOKALIKES: Record<LookalikeKind, { label: string; plain: string; rules: RuleId[] }> = {
  busy_doctor: { label: 'Busy hospital doctor', plain: 'Certifies four times as many deaths as other doctors, at the normal early-claim rate.', rules: ['b', 'j'] },
  large_parlour: { label: 'Large funeral parlour', plain: 'Buries four times as many people as other parlours and reports deaths at the normal rate.', rules: ['c'] },
  big_household: { label: 'Big household', plain: 'Five deaths in one family, sharing one address, bank account and phone.', rules: ['d', 'e'] },
  burial_society: { label: 'Burial society', plain: 'A society pays cover for fifteen members; its policyholder number is an organisation registration number.', rules: ['f'] },
  busy_agent: { label: 'Busy agent', plain: 'Sells four times as many policies as other agents, with claims at the normal timing.', rules: ['h'] },
  rural_office: { label: 'Slow rural Home Affairs office', plain: 'Every doctor at this office has many late registrations, because the office is slow.', rules: ['j'] },
  big_law_firm: { label: 'Big law firm', plain: 'One firm handles four in ten claims that name a lawyer in its province, with every parlour and doctor.', rules: ['k'] },
  migrant_area: { label: 'Province with many migrant workers', plain: 'About one in ten deaths in this province, for every doctor, are of people whose home is elsewhere, because many people work there.', rules: ['l'] },
};

export type Planted = { id: string; kind: PatternKind; label: string; rule: RuleId; refs: string[]; subject: string };
export type Lookalike = { kind: LookalikeKind; label: string; plain: string; refs: string[]; subject: string };
export type LabBook = { seed: number; rows: ClaimRow[]; planted: Planted[]; lookalikes: Lookalike[]; columns: string[] };

export const LAB_COLUMNS = [
  'claim_ref', 'policy_ref', 'insured_id', 'insured_name', 'policyholder_id', 'claimant_id', 'claimant_name', 'claimant_relationship', 'beneficiary_name',
  'bank_account', 'phone', 'address', 'household', 'funeral_parlour', 'informant', 'doctor', 'agent', 'province', 'dha_office',
  'lawyer', 'death_province', 'amount_zar', 'claim_date', 'policy_inception_date', 'death_registered_date', 'status', 'product',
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

const PRIME = 1_000_003;
/** Spreads 0..999,999 over 0..1,000,002 without repeats, so values look random but never collide. */
const scramble = (n: number, mult: number) => (n * mult) % PRIME;
const DAY = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const pad = (n: number, w: number) => String(n).padStart(w, '0');

/** A fictional 13-digit SA-style ID number with a valid check digit. Unique for n below one million. */
export function labId(n: number, yy: number): string {
  const s = scramble(n, 7_919);
  const body = `${pad(yy, 2)}${pad(1 + (s % 12), 2)}${pad(1 + (Math.floor(s / 12) % 28), 2)}${pad(Math.floor(s / 336) % 10000, 4)}08`;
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
const STREETS = ['Protea', 'Acacia', 'Jacaranda', 'Marula', 'Baobab', 'Aloe', 'Fynbos', 'Karee', 'Umdoni', 'Msasa', 'Kiaat', 'Tambotie', 'Wild Fig', 'Erica', 'Strelitzia', 'Agapanthus', 'Clivia', 'Cycad', 'Yellowwood', 'Stinkwood'];
const AREAS: { province: string; short: string; towns: string[]; offices: string[] }[] = [
  { province: 'Gauteng', short: 'Gauteng', towns: ['Soweto', 'Germiston', 'Pretoria'], offices: ['SYN Soweto', 'SYN Germiston', 'SYN Pretoria Central'] },
  { province: 'KwaZulu-Natal', short: 'KZN', towns: ['Umlazi', 'Pietermaritzburg'], offices: ['SYN Umlazi', 'SYN Pietermaritzburg'] },
  { province: 'Eastern Cape', short: 'EC', towns: ['Mthatha', 'Gqeberha'], offices: ['SYN Mthatha', 'SYN Gqeberha'] },
  { province: 'Limpopo', short: 'Limpopo', towns: ['Polokwane', 'Thohoyandou'], offices: ['SYN Polokwane', 'SYN Thohoyandou'] },
];

type MakeOpts = { area?: number; deathAt?: number; inceptionDays?: number; regDays?: number; household?: string; set?: Record<string, string> };

/** A book being built. Use newLabBook, add patterns and look-alikes, then finish(). */
export class LabBuilder {
  readonly rows: ClaimRow[] = [];
  readonly planted: Planted[] = [];
  readonly lookalikes: Lookalike[] = [];
  private readonly r: () => number;
  /** A second stream for the lawyer and place-of-death columns, so adding them left every other column of older books unchanged. */
  private readonly r2: () => number;
  private n = 0;
  private idn = 0;
  private fam = 0;
  private extraDoctors = 0;
  private extraParlours = 0;
  private extraAgents = 0;
  private extraOffices = 0;
  readonly doctors: string[][];
  readonly parlours: string[][];
  readonly agents: string[];
  readonly lawyers: string[][];
  private extraLawyers = 0;
  private readonly start = Date.parse('2026-05-01');
  private readonly span = 183;

  constructor(readonly seed: number, readonly base: number) {
    this.r = rng(seed);
    this.r2 = rng(seed ^ 0x5bd1e995);
    // Provider pools grow with the book so each doctor, parlour and agent sees a realistic number of claims.
    const perProvince = Math.max(1, base / AREAS.length);
    const nd = Math.min(200, Math.max(6, Math.round(perProvince / 250)));
    const np = Math.min(120, Math.max(4, Math.round(perProvince / 400)));
    const na = Math.min(240, Math.max(12, Math.round(base / 600)));
    this.doctors = AREAS.map((a) => Array.from({ length: nd }, (_, i) => `Dr SYN ${a.short} ${i + 1}`));
    this.parlours = AREAS.map((a) => Array.from({ length: np }, (_, i) => `SYN ${a.short} Funerals ${i + 1}`));
    this.agents = Array.from({ length: na }, (_, i) => `AG-SYN-${pad(i + 1, 3)}`);
    const nl = Math.min(60, Math.max(3, Math.round(perProvince / 500)));
    this.lawyers = AREAS.map((a) => Array.from({ length: nl }, (_, i) => `SYN ${a.short} Attorneys ${i + 1}`));
    for (let i = 0; i < base; i++) this.make();
  }

  int(lo: number, hi: number) { return lo + Math.floor(this.r() * (hi - lo + 1)); }
  pick<T>(xs: readonly T[]): T { return xs[Math.floor(this.r() * xs.length)]; }
  chance(p: number) { return this.r() < p; }
  area() { return this.int(0, AREAS.length - 1); }
  areaOf(i: number) { return AREAS[i]; }

  /** New provider names that look like the ordinary pool, so a planted one does not stand out. */
  newDoctor(ai: number) { return `Dr SYN ${AREAS[ai].short} ${this.doctors[ai].length + ++this.extraDoctors}`; }
  newParlour(ai: number) { return `SYN ${AREAS[ai].short} Funerals ${this.parlours[ai].length + ++this.extraParlours}`; }
  newAgent() { return `AG-SYN-${pad(this.agents.length + ++this.extraAgents, 3)}`; }
  newOffice(ai: number) { return `SYN ${AREAS[ai].towns[0]} North ${++this.extraOffices}`; }
  newLawyer(ai: number) { return `SYN ${AREAS[ai].short} Attorneys ${this.lawyers[ai].length + ++this.extraLawyers}`; }
  /** Another province than ai, picked from the second stream. */
  otherArea(ai: number) { const k = 1 + Math.floor(this.r2() * (AREAS.length - 1)); return (ai + k) % AREAS.length; }
  newHousehold() { return `HH-SYN-${++this.fam}`; }
  newId(yy: number) { return labId(++this.idn, yy); }
  bankFor(n: number) { return `62${pad(scramble(n, 48_271), 8)}`; }
  phoneFor(n: number) { const s = scramble(n, 69_621); return `0${s % 2 ? 8 : 7}2${pad(Math.floor(s / 2), 7)}`; }
  addressFor(n: number, town: string) {
    const s = scramble(n, 16_807);
    const q = Math.floor(s / 10000);
    return `${(s % 10000) + 1} ${STREETS[q % STREETS.length]} Street, Ext ${Math.floor(q / STREETS.length) + 1}, ${town}`;
  }

  make(o: MakeOpts = {}): ClaimRow {
    const n = ++this.n;
    const ai = o.area ?? this.area();
    const area = AREAS[ai];
    const sn = this.pick(SURNAMES);
    const death = o.deathAt ?? this.start + this.int(0, this.span) * DAY;
    // About 8% of honest claims fall within a year of cover starting; about 6% are registered late.
    const incDays = o.inceptionDays ?? (this.chance(0.08) ? this.int(30, 360) : this.int(400, 5500));
    const reg = o.regDays ?? (this.chance(0.06) ? this.int(31, 70) : this.int(1, 14));
    const claimantId = this.newId(75);
    const town = this.pick(area.towns);
    const row: ClaimRow = {
      claim_ref: `TMP-${n}`,
      policy_ref: `TMPP-${n}`,
      insured_id: this.newId(40),
      insured_name: `${this.pick(FIRST)} ${sn}`,
      policyholder_id: claimantId,
      claimant_id: claimantId,
      claimant_name: `${this.pick(FIRST)} ${sn}`,
      claimant_relationship: this.pick(RELATIONS),
      beneficiary_name: '',
      bank_account: this.bankFor(n),
      phone: this.phoneFor(n),
      address: this.addressFor(n, town),
      household: o.household ?? this.newHousehold(),
      funeral_parlour: this.pick(this.parlours[ai]),
      informant: `${this.pick(FIRST)} ${sn}`,
      doctor: this.pick(this.doctors[ai]),
      agent: this.agents[(ai * Math.ceil(this.agents.length / AREAS.length) + this.int(0, Math.ceil(this.agents.length / AREAS.length) - 1)) % this.agents.length],
      province: area.province,
      dha_office: this.pick(area.offices),
      amount_zar: String(this.pick([10000, 15000, 20000, 30000])),
      claim_date: iso(death),
      policy_inception_date: iso(death - incDays * DAY),
      death_registered_date: iso(death + reg * DAY),
      status: 'paid',
      product: 'Family funeral plan',
    };
    row.beneficiary_name = row.claimant_name;
    // About 15% of claims name a lawyer or claims representative; about 4% of deaths happen in another province.
    const l2 = this.r2(), d2 = this.r2();
    row.lawyer = l2 < 0.15 ? this.lawyers[ai][Math.floor((l2 / 0.15) * this.lawyers[ai].length)] : '';
    row.death_province = area.province;
    const fx = o.set ?? {};
    if (d2 < 0.04 && !('death_province' in fx) && !('province' in fx) && !('funeral_parlour' in fx && 'doctor' in fx)) {
      const away = AREAS[this.otherArea(ai)];
      const wi = AREAS.indexOf(away);
      if ('doctor' in fx || 'dha_office' in fx) {
        // The doctor or office is fixed: the person lived in another province and died here. The family's parlour is back home.
        row.province = away.province;
        row.address = this.addressFor(800_000 + n, away.towns[0]);
        if (!('funeral_parlour' in fx)) row.funeral_parlour = this.parlours[wi][Math.floor(this.r2() * this.parlours[wi].length)];
      } else {
        // Died away from home: certified by a doctor and registered at an office where the death happened.
        row.death_province = away.province;
        row.doctor = this.doctors[wi][Math.floor(this.r2() * this.doctors[wi].length)];
        row.dha_office = away.offices[Math.floor(this.r2() * away.offices.length)];
      }
    }
    // A small share of honest families ask the parlour to report the death.
    if (this.chance(0.1)) row.informant = row.funeral_parlour;
    Object.assign(row, o.set ?? {});
    this.rows.push(row);
    return row;
  }

  plant(kind: PatternKind): Planted {
    const refs: string[] = [];
    const add = (r: ClaimRow) => { refs.push(r.claim_ref); return r; };
    let subject = '';
    const ai = this.area();
    switch (kind) {
      case 'same_policy_twice': {
        const first = add(this.make({ area: ai }));
        add(this.make({ area: ai, household: first.household, set: { insured_id: first.insured_id, insured_name: first.insured_name, policy_ref: first.policy_ref, claimant_id: first.claimant_id, policyholder_id: first.policyholder_id, claimant_name: first.claimant_name, beneficiary_name: first.beneficiary_name, bank_account: first.bank_account, address: first.address, phone: first.phone, claim_date: first.claim_date, policy_inception_date: first.policy_inception_date, death_registered_date: first.death_registered_date } }));
        subject = `Deceased ID ending ${first.insured_id.slice(-4)}`;
        break;
      }
      case 'many_policies': {
        const first = add(this.make({ area: ai }));
        for (let i = 0; i < 2; i++) add(this.make({ area: ai, set: { insured_id: first.insured_id, insured_name: first.insured_name, claim_date: first.claim_date, death_registered_date: first.death_registered_date } }));
        subject = `Deceased ID ending ${first.insured_id.slice(-4)}`;
        break;
      }
      case 'doctor_early': {
        subject = this.newDoctor(ai);
        const size = this.int(11, 14);
        const early = Math.ceil(size * 0.75);
        for (let i = 0; i < size; i++) add(this.make({ area: ai, inceptionDays: i < early ? this.int(40, 300) : this.int(500, 3000), set: { doctor: subject } }));
        break;
      }
      case 'parlour_informant': {
        subject = this.newParlour(ai);
        const size = this.int(11, 14);
        const inf = Math.ceil(size * 0.8);
        for (let i = 0; i < size; i++) add(this.make({ area: ai, set: { funeral_parlour: subject, informant: i < inf ? subject : 'Family member' } }));
        break;
      }
      case 'shared_bank': {
        const n = ++this.n;
        const acct = this.bankFor(n);
        for (let i = 0; i < 4; i++) add(this.make({ area: ai, set: { bank_account: acct } }));
        subject = `Bank account ending ${acct.slice(-4)}`;
        break;
      }
      case 'shared_phone': {
        const n = ++this.n;
        const phone = this.phoneFor(n);
        for (let i = 0; i < 3; i++) add(this.make({ area: ai, set: { phone } }));
        subject = `Phone ending ${phone.slice(-4)}`;
        break;
      }
      case 'shared_address': {
        const n = ++this.n;
        const address = this.addressFor(n, AREAS[ai].towns[0]);
        for (let i = 0; i < 6; i++) add(this.make({ area: ai, set: { address } }));
        subject = address;
        break;
      }
      case 'one_payer': {
        const payer = this.newId(70);
        for (let i = 0; i < 7; i++) add(this.make({ area: ai, set: { policyholder_id: payer } }));
        subject = `Policyholder ID ending ${payer.slice(-4)}`;
        break;
      }
      case 'no_link': {
        const r = add(this.make({ area: ai }));
        const name = `${this.pick(FIRST)} ${this.pick(SURNAMES.filter((s) => !String(r.insured_name).endsWith(s)))}`;
        // The beneficiary stays the family member on the policy; the claimant is someone else.
        Object.assign(r, { claimant_id: this.newId(80), claimant_name: name, claimant_relationship: '' });
        subject = `Claimant on ${r.claim_ref}`;
        break;
      }
      case 'agent_bunch': {
        subject = this.newAgent();
        const size = this.int(9, 12);
        const bunched = Math.ceil(size * 0.75);
        for (let i = 0; i < size; i++) add(this.make({ area: ai, inceptionDays: i < bunched ? this.int(185, 260) : this.int(800, 3000), set: { agent: subject } }));
        break;
      }
      case 'lawyer_trio': {
        // An ordinary parlour and doctor pair, plus a lawyer who seldom works anywhere else.
        const parlour = this.pick(this.parlours[ai]);
        const doctor = this.pick(this.doctors[ai]);
        const lawyer = this.newLawyer(ai);
        for (let i = 0; i < 8; i++) add(this.make({ area: ai, set: { funeral_parlour: parlour, doctor, lawyer } }));
        this.make({ area: ai, set: { lawyer } });
        subject = `${lawyer} with ${parlour} and ${doctor}`;
        break;
      }
      case 'far_from_home': {
        subject = this.newDoctor(ai);
        for (let i = 0; i < 12; i++) {
          const home = i < 11 ? this.otherArea(ai) : ai;
          // The death is registered where it happened, not at home.
          add(this.make({ area: home, set: { doctor: subject, death_province: AREAS[ai].province, dha_office: AREAS[ai].offices[i % AREAS[ai].offices.length] } }));
        }
        break;
      }
      case 'late_registration': {
        const doctor = this.newDoctor(ai);
        const office = this.pick(AREAS[ai].offices);
        const size = this.int(7, 9);
        const late = size - 1;
        for (let i = 0; i < size; i++) add(this.make({ area: ai, regDays: i < late ? this.int(45, 120) : this.int(2, 10), set: { dha_office: office, doctor } }));
        subject = `${doctor} at ${office}`;
        break;
      }
    }
    const p: Planted = { id: `P${this.planted.length + 1}`, kind, label: PATTERNS[kind].label, rule: PATTERNS[kind].rule, refs, subject };
    this.planted.push(p);
    return p;
  }

  lookalike(kind: LookalikeKind): Lookalike {
    const refs: string[] = [];
    const add = (r: ClaimRow) => { refs.push(r.claim_ref); return r; };
    let subject = '';
    const ai = this.area();
    const perDoctor = Math.max(15, Math.round(this.base / AREAS.length / this.doctors[ai].length));
    switch (kind) {
      case 'busy_doctor': {
        subject = this.pick(this.doctors[ai]);
        const size = perDoctor * 3;
        for (let i = 0; i < size; i++) add(this.make({ area: ai, set: { doctor: subject } }));
        break;
      }
      case 'large_parlour': {
        subject = this.pick(this.parlours[ai]);
        const size = Math.max(40, Math.round(this.base / AREAS.length / this.parlours[ai].length) * 3);
        for (let i = 0; i < size; i++) add(this.make({ area: ai, set: { funeral_parlour: subject } }));
        break;
      }
      case 'big_household': {
        const head = add(this.make({ area: ai }));
        const sn = String(head.insured_name).split(' ').pop()!;
        for (let i = 0; i < 4; i++) add(this.make({ area: ai, household: head.household, set: { address: head.address, bank_account: head.bank_account, phone: head.phone, insured_name: `${this.pick(FIRST)} ${sn}`, claimant_name: `${this.pick(FIRST)} ${sn}` } }));
        for (const ref of refs) { const r = this.rows.find((x) => x.claim_ref === ref)!; r.beneficiary_name = r.claimant_name; }
        subject = `Household ${head.household}`;
        break;
      }
      case 'burial_society': {
        subject = `SYN ${AREAS[ai].towns[0]} Burial Society`;
        const reg = `2009/${pad(this.int(100000, 999999), 6)}/08`;
        for (let i = 0; i < 15; i++) add(this.make({ area: ai, set: { policyholder_id: reg, product: 'Burial society group scheme' } }));
        break;
      }
      case 'busy_agent': {
        subject = this.pick(this.agents);
        const size = Math.max(30, Math.round(this.base / this.agents.length) * 3);
        for (let i = 0; i < size; i++) add(this.make({ area: ai, set: { agent: subject } }));
        break;
      }
      case 'rural_office': {
        const office = this.newOffice(ai);
        subject = office;
        for (let d = 0; d < 5; d++) {
          const doctor = this.newDoctor(ai);
          for (let i = 0; i < 6; i++) add(this.make({ area: ai, regDays: i < 3 ? this.int(35, 80) : this.int(3, 20), set: { dha_office: office, doctor } }));
        }
        break;
      }
      case 'big_law_firm': {
        // Changes existing claims only (no new rows), so no other rule sees a different book.
        // Four in ten of the province's claims that name a lawyer move to one firm, with every parlour and doctor.
        subject = this.pick(this.lawyers[ai]);
        for (const r of this.rows.slice(0, this.base)) if (r.province === AREAS[ai].province && r.lawyer && this.r2() < 0.4) { r.lawyer = subject; add(r); }
        break;
      }
      case 'migrant_area': {
        // Changes existing claims only. About one in ten deaths in this province become people whose home is elsewhere:
        // the death is still certified and registered here, the family and the parlour are back home.
        subject = AREAS[ai].province;
        // Every claim so far, including other look-alikes, except those whose address or parlour is the point of the look-alike.
        const keep = new Set(this.lookalikes.filter((x) => x.kind === 'big_household' || x.kind === 'large_parlour').flatMap((x) => x.refs));
        for (const [i, r] of this.rows.entries()) {
          if (keep.has(r.claim_ref)) continue;
          if (r.death_province !== AREAS[ai].province || r.province !== AREAS[ai].province || this.r2() >= 0.1) continue;
          const home = AREAS[this.otherArea(ai)];
          const hi = AREAS.indexOf(home);
          Object.assign(r, { province: home.province, address: this.addressFor(900_000 + i, home.towns[0]), funeral_parlour: this.parlours[hi][Math.floor(this.r2() * this.parlours[hi].length)] });
          if (r.informant !== 'Family member' && /Funerals/.test(String(r.informant))) r.informant = r.funeral_parlour;
          add(r);
        }
        break;
      }
    }
    const l: Lookalike = { kind, label: LOOKALIKES[kind].label, plain: LOOKALIKES[kind].plain, refs, subject };
    this.lookalikes.push(l);
    return l;
  }

  /** Drops ordinary claims (never planted or look-alike ones) so the book has exactly this many claims. */
  trimTo(total: number) {
    const k = Math.min(this.base, Math.max(0, this.rows.length - total));
    if (k > 0) this.rows.splice(this.base - k, k);
  }

  /** Shuffles the claims and renumbers them, so planted claims sit anywhere in the file. */
  finish(): LabBook {
    const order = this.rows.map((_, i) => i);
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(this.r() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    const refMap = new Map<string, string>();
    const polMap = new Map<string, string>();
    const rows = order.map((i, k) => {
      const r = { ...this.rows[i] };
      const ref = `SYN-C-${pad(k + 1, 6)}`;
      refMap.set(r.claim_ref, ref);
      if (!polMap.has(r.policy_ref)) polMap.set(r.policy_ref, `SYN-P-${pad(polMap.size + 1, 6)}`);
      r.claim_ref = ref;
      r.policy_ref = polMap.get(r.policy_ref)!;
      return r;
    });
    const remap = (refs: string[]) => refs.map((x) => refMap.get(x) ?? x).sort();
    return {
      seed: this.seed,
      rows,
      planted: this.planted.map((p) => ({ ...p, refs: remap(p.refs), subject: p.subject.replace(/TMP-\d+/, (m) => refMap.get(m) ?? m) })),
      // A look-alike that changed ordinary claims may have had some of them trimmed away; keep only claims still in the book.
      lookalikes: this.lookalikes.map((l) => ({ ...l, refs: remap(l.refs.filter((x) => refMap.has(x))) })),
      columns: LAB_COLUMNS,
    };
  }
}

export const newLabBook = (seed: number, claims: number) => new LabBuilder(seed, claims);

/** A six-month book of ordinary claims with every look-alike and, optionally, chosen patterns. Used for the size tests. */
export function buildSizedBook(opts: { seed?: number; claims: number; patterns?: PatternKind[] }): LabBook {
  const b = new LabBuilder(opts.seed ?? 20261213, opts.claims);
  for (const k of LOOKALIKE_KINDS) b.lookalike(k);
  for (const k of opts.patterns ?? PATTERN_KINDS) b.plant(k);
  b.trimTo(opts.claims);
  return b.finish();
}

/** The hidden-pattern test book: a random set of patterns (from the seed) mixed with every look-alike. */
export function buildBlindBook(opts: { seed: number; claims?: number; extra?: PatternKind[] }): LabBook {
  const b = new LabBuilder(opts.seed, opts.claims ?? 20_000);
  const chosen: PatternKind[] = [];
  for (const k of PATTERN_KINDS) {
    if (!b.chance(0.6)) continue;
    chosen.push(k);
    if (b.chance(0.25)) chosen.push(k);
  }
  // At least four patterns, picked from the seed.
  while (new Set(chosen).size < 4) { const k = b.pick(PATTERN_KINDS); if (!chosen.includes(k)) chosen.push(k); }
  for (const k of LOOKALIKE_KINDS) b.lookalike(k);
  for (const k of chosen) b.plant(k);
  b.trimTo(opts.claims ?? 20_000);
  for (const k of opts.extra ?? []) b.plant(k);
  return b.finish();
}

// ---------------- scoring ----------------

export type PatternScore = Planted & { found: boolean; found_by: RuleId | null; lead_id: string | null; held: boolean };
export type LookalikeScore = Lookalike & { flagged: boolean; lead_rules: RuleId[] };
export type Scorecard = {
  planted: number;
  found: number;
  lookalikes: number;
  lookalikes_flagged: number;
  other_leads: number;
  claims: number;
  patterns: PatternScore[];
  lookalike_results: LookalikeScore[];
};

const overlap = (a: string[], b: Set<string>) => a.reduce((n, x) => n + (b.has(x) ? 1 : 0), 0);

/** Planted against found. A pattern is found when one lead holds at least half its claims (all of them for two-claim patterns). */
export function scoreBook(result: CollisionResult, book: Pick<LabBook, 'planted' | 'lookalikes'>): Scorecard {
  const patterns: PatternScore[] = book.planted.map((p) => {
    const want = new Set(p.refs);
    const need = p.refs.length <= 3 ? p.refs.length : Math.ceil(p.refs.length / 2);
    const hits = result.leads.filter((l) => overlap(l.claim_refs, want) >= need);
    const best = hits.find((l) => l.rule === p.rule) ?? hits[0] ?? null;
    return { ...p, found: Boolean(best), found_by: best?.rule ?? null, lead_id: best?.id ?? null, held: hits.some((l) => l.hold) };
  });
  const lookalike_results: LookalikeScore[] = book.lookalikes.map((l) => {
    const refs = new Set(l.refs);
    const touching = result.leads.filter((x) => overlap(x.claim_refs, refs) > 0);
    return { ...l, flagged: touching.length > 0, lead_rules: [...new Set(touching.map((x) => x.rule))] };
  });
  const known = new Set([...book.planted.flatMap((p) => p.refs), ...book.lookalikes.flatMap((l) => l.refs)]);
  const other = result.leads.filter((l) => overlap(l.claim_refs, known) === 0).length;
  return {
    planted: patterns.length, found: patterns.filter((p) => p.found).length,
    lookalikes: lookalike_results.length, lookalikes_flagged: lookalike_results.filter((l) => l.flagged).length,
    other_leads: other, claims: result.claims, patterns, lookalike_results,
  };
}

// ---------------- the story case ----------------

export type StoryCase = { refs: string[]; doctor: string; parlour: string; bank_account: string; rows: ClaimRow[] };

/** Four claims that each look normal, linked by one doctor, one parlour and one bank account. */
export function buildStoryBook(seed = 4_2026, claims = 2_000): LabBook & { story: StoryCase } {
  const b = new LabBuilder(seed, claims);
  for (const k of LOOKALIKE_KINDS) b.lookalike(k);
  const ai = 0;
  const doctor = b.pick(b.doctors[ai]);
  const parlour = b.pick(b.parlours[ai]);
  const acct = b.bankFor(999_000);
  const tmp: string[] = [];
  for (let i = 0; i < 4; i++) {
    const r = b.make({ area: ai, inceptionDays: b.int(800, 4000), regDays: b.int(2, 10), set: { doctor, funeral_parlour: parlour, bank_account: acct, informant: 'Family member' } });
    tmp.push(r.claim_ref);
  }
  b.planted.push({ id: 'S1', kind: 'shared_bank', label: 'Story case: one doctor, one parlour, one bank account', rule: 'd', refs: tmp, subject: `Bank account ending ${acct.slice(-4)}` });
  const book = b.finish();
  const refs = book.planted[0].refs;
  const set = new Set(refs);
  return { ...book, story: { refs, doctor, parlour, bank_account: acct, rows: book.rows.filter((r) => set.has(r.claim_ref)) } };
}

export type ClaimCheck = { label: string; ok: boolean; detail: string };
/** The checks a single claim passes on its own, without looking at any other claim. */
export function soloChecks(row: ClaimRow): ClaimCheck[] {
  const d = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);
  const cover = d(String(row.policy_inception_date), String(row.claim_date));
  const reg = d(String(row.claim_date), String(row.death_registered_date));
  const rel = String(row.claimant_relationship ?? '');
  return [
    { label: 'ID number of the deceased is well formed', ok: /^\d{13}$/.test(String(row.insured_id ?? '')), detail: '13 digits with a valid check digit' },
    { label: 'Cover started more than a year before death', ok: cover > 365, detail: `${cover.toLocaleString('en-ZA')} days` },
    { label: 'Death registered on time', ok: reg >= 0 && reg <= 30, detail: `${reg} days after death` },
    { label: 'Claimant is family', ok: Boolean(rel), detail: rel || 'no relationship given' },
    { label: 'Amount is a normal benefit', ok: Number(row.amount_zar) <= 30000, detail: `R${Number(row.amount_zar).toLocaleString('en-ZA')}` },
  ];
}

/** Fields the story claims share, and fields they do not (so the link is the shared provider and account, not the family). */
export function sharedFields(rows: ClaimRow[], fields = ['doctor', 'funeral_parlour', 'bank_account', 'address', 'phone', 'household', 'policyholder_id']): Array<{ field: string; shared: boolean; values: number }> {
  return fields.map((f) => { const v = new Set(rows.map((r) => String(r[f] ?? ''))); return { field: f, shared: v.size === 1, values: v.size }; });
}

export function labCsv(book: Pick<LabBook, 'rows' | 'columns'>): string {
  const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return [book.columns.join(','), ...book.rows.map((row) => book.columns.map((c) => esc(String(row[c] ?? ''))).join(','))].join('\n');
}

/** Leads that touch any of these claims. */
export const leadsTouching = (leads: NetLead[], refs: string[]) => { const s = new Set(refs); return leads.filter((l) => l.claim_refs.some((r) => s.has(r))); };
