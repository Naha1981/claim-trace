// Fictional six-month funeral book with leakage and the claim-form checks a
// claims department misses under a 48-hour deadline. Every name, number and
// amount is invented. ID numbers get their check digit at run time
// (syntheticSaId.ts); the repository stores none.
//
// Planted patterns (the claim references are returned so tests can score them):
//   gender digit against the recorded gender, ID check digit, birth date
//   one cellphone on ten unrelated claims
//   two unrelated claimants sharing an address, e-mail and bank account
//   impossible bank account numbers
//   paid twice, paid above cover, arrears not deducted, paid after premiums stopped
//   parlour paid more than its invoice, natural death in the waiting period
//   policy reinstated just before death, late registrations at one office
//   a family that was underpaid
// Honest look-alikes that must stay amber or green:
//   one family sharing a phone and a bank account; a parlour lodging claims
//   with its own phone number for many families.

import { syntheticValidSaId } from './syntheticSaId';

export type FuneralSamplePattern =
  | 'id_gender' | 'id_check_digit' | 'id_birth_date' | 'shared_cellphone' | 'shared_contact_pair' | 'impossible_account'
  | 'paid_twice' | 'paid_above_cover' | 'arrears_not_deducted' | 'premiums_stopped' | 'parlour_over_invoice'
  | 'waiting_period_natural' | 'reinstated' | 'late_registration_office' | 'underpaid';

export type FuneralSample = { csv: string; planted: Record<FuneralSamplePattern, string[]>; controls: string[] };

const COLUMNS = [
  'claim_ref', 'policy_ref', 'insured_id', 'insured_name', 'insured_gender', 'insured_birth_date', 'policyholder_id', 'claimant_name', 'claimant_id',
  'beneficiary_name', 'bank_account', 'account_holder', 'phone', 'email', 'address', 'document_hash', 'funeral_parlour', 'doctor', 'agent',
  'amount_zar', 'sum_assured_zar', 'benefit_due_zar', 'premium_arrears_zar', 'last_premium_date', 'reinstatement_date', 'parlour_invoice_zar', 'parlour_paid_zar',
  'claim_date', 'report_date', 'received_at', 'policy_inception_date', 'status', 'household', 'product', 'cause_of_death', 'province', 'dha_office', 'death_registered_date',
  'payment_ref', 'saps_case_number', 'saps_station', 'payment_date',
] as const;
type Row = Partial<Record<(typeof COLUMNS)[number], string>>;

const SURNAMES = ['Dlamini', 'Nkosi', 'Mokoena', 'Khumalo', 'Ndlovu', 'Zulu', 'Mthembu', 'Sithole', 'Molefe', 'Naidoo', 'Van Wyk', 'Botha', 'Mahlangu', 'Shabalala', 'Radebe', 'Maseko',
  'Mabaso', 'Ngcobo', 'Mkhize', 'Cele', 'Hlongwane', 'Masilela', 'Baloyi', 'Chauke', 'Pillay', 'Petersen', 'Mofokeng', 'Tshabalala', 'Nel', 'Govender'];
const FIRST_F = ['Thandi', 'Nomsa', 'Lerato', 'Zanele', 'Busi', 'Ayanda', 'Palesa', 'Anele', 'Precious', 'Marie', 'Lindiwe', 'Refilwe', 'Sizakele', 'Karabo', 'Naledi'];
const FIRST_M = ['Sipho', 'Themba', 'Bongani', 'Kagiso', 'Mandla', 'Pieter', 'Thabo', 'Lwazi', 'Sibusiso', 'Johan', 'Tumelo', 'Kabelo', 'Musa', 'Vusi', 'Andile'];
const FIRST_ALL = [...FIRST_F, ...FIRST_M];
const PARLOUR_WORDS = ['Ubuntu', 'Sizwe', 'Kgotso', 'Hope', 'Amandla', 'Lesedi', 'Imvelo', 'Phakama', 'Thembeka', 'Khanya', 'Masakhane', 'Bophelo', 'Siyakhula', 'Tshepo', 'Ikhaya', 'Nkanyezi', 'Lerato', 'Morena', 'Isibane', 'Thokoza'];
const PARLOUR_KIND = ['Funerals', 'Funeral Services (Pty) Ltd', 'Funeral Home'];
const PARLOURS = PARLOUR_WORDS.flatMap((w, i) => [`Fictional ${w} ${PARLOUR_KIND[i % 3]}`, `Fictional ${w} North ${PARLOUR_KIND[(i + 1) % 3]}`]);
const OFFICES = ['Fictional DHA Office North', 'Fictional DHA Office East', 'Fictional DHA Office South', 'Fictional DHA Office West', 'Fictional DHA Office Central'];
const PROVINCES = ['Gauteng', 'KwaZulu-Natal', 'Eastern Cape', 'Limpopo', 'Free State', 'North West'];
const COVER = [10000, 15000, 20000, 25000, 30000, 50000];

// Small deterministic generator so the book is the same every time.
function rng(seed: number) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
const pad = (n: number, w = 4) => String(n).padStart(w, '0');
const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (date: string, n: number) => iso(new Date(Date.parse(date) + n * 86400000));

/** A fictional valid ID for a birth date and gender. */
function fictionalId(birth: string, gender: 'F' | 'M', serial: number): string {
  const yymmdd = birth.slice(2, 4) + birth.slice(5, 7) + birth.slice(8, 10);
  const ssss = String((gender === 'F' ? 1000 : 6000) + (serial % 3000)).padStart(4, '0');
  return syntheticValidSaId(yymmdd + ssss + '08');
}
const breakCheckDigit = (id: string) => id.slice(0, 12) + String((Number(id[12]) + 4) % 10);

export function funeralLeakageSample(claims = 420): FuneralSample {
  const r = rng(20261211);
  const pick = <T,>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)];
  const rows: Row[] = [];
  const planted = {} as Record<FuneralSamplePattern, string[]>;
  const plant = (p: FuneralSamplePattern, ref: string) => { (planted[p] ??= []).push(ref); };
  const controls: string[] = [];

  for (let i = 1; i <= claims; i++) {
    const gender: 'F' | 'M' = r() < 0.5 ? 'F' : 'M';
    // Names are unique per claim so name-only rules only fire where a pattern is planted.
    const surname = SURNAMES[Math.floor(i / 15) % SURNAMES.length];
    const first = (gender === 'F' ? FIRST_F : FIRST_M)[i % 15];
    const birth = iso(new Date(Date.UTC(1940 + Math.floor(r() * 50), Math.floor(r() * 12), 1 + Math.floor(r() * 27))));
    const death = iso(new Date(Date.UTC(2026, 5 + Math.floor(r() * 6), 1 + Math.floor(r() * 27))));
    const inception = iso(new Date(Date.UTC(2018 + Math.floor(r() * 6), Math.floor(r() * 12), 1 + Math.floor(r() * 27))));
    const cover = pick(COVER);
    const parlour = pick(PARLOURS);
    const invoice = Math.round(cover * (0.4 + r() * 0.3) / 100) * 100;
    const claimantFirst = FIRST_ALL[(i * 13) % FIRST_ALL.length];
    const registered = addDays(death, 2 + Math.floor(r() * 10));
    rows.push({
      claim_ref: `SYN-FUN-${pad(i)}`,
      policy_ref: `SYN-FPOL-${pad(i)}`,
      insured_id: fictionalId(birth, gender, i),
      insured_name: `${first} ${surname} (fictional)`,
      insured_gender: gender === 'F' ? 'Female' : 'Male',
      insured_birth_date: birth,
      policyholder_id: `SYN-FHOLD-${pad(i)}`,
      claimant_name: `${claimantFirst} ${surname} (fictional)`,
      claimant_id: '',
      beneficiary_name: `${claimantFirst} ${surname} (fictional)`,
      bank_account: String(6200000000 + Math.floor(r() * 99999999) + i),
      account_holder: `${claimantFirst} ${surname} (fictional)`,
      phone: `07${Math.floor(r() * 10)}${pad(Math.floor(r() * 10000000), 7)}`,
      email: `claimant${pad(i)}@example.test`,
      address: `${1 + Math.floor(r() * 400)} Fictional Street ${pad(i)}, ${pick(PROVINCES)}`,
      document_hash: `syn-cert-${pad(i)}`,
      funeral_parlour: parlour,
      doctor: `Fictional Dr ${pad(1 + Math.floor(r() * 120), 3)}`,
      agent: `Fictional agent ${1 + Math.floor(r() * 25)}`,
      amount_zar: String(cover),
      sum_assured_zar: String(cover),
      benefit_due_zar: String(cover),
      premium_arrears_zar: '0',
      last_premium_date: addDays(death, -(5 + Math.floor(r() * 20))),
      reinstatement_date: '',
      parlour_invoice_zar: String(invoice),
      parlour_paid_zar: String(invoice),
      claim_date: death,
      report_date: addDays(death, 1 + Math.floor(r() * 6)),
      received_at: addDays(death, 2 + Math.floor(r() * 6)),
      policy_inception_date: inception,
      status: i % 23 === 0 ? 'Declined' : i % 17 === 0 ? 'Pending' : 'Paid',
      household: `SYN-FHH-${pad(i)}`,
      product: 'Funeral',
      cause_of_death: r() < 0.88 ? 'Natural causes' : 'Unnatural (accident)',
      province: pick(PROVINCES),
      dha_office: pick(OFFICES),
      death_registered_date: registered,
      payment_ref: `SYN-EFT-${pad(i)}`,
      saps_case_number: '',
      saps_station: '',
      payment_date: '',
    });
    const last = rows[rows.length - 1];
    if (last.cause_of_death!.startsWith('Unnatural')) {
      last.saps_case_number = `CAS ${100 + (i % 800)}/${death.slice(5, 7)}/${death.slice(0, 4)}`;
      last.saps_station = `Fictional SAPS ${pick(['Central', 'Riverside', 'Hillcrest', 'Valley'])}`;
    }
    // Most claims are paid within two days of the documents arriving; some take longer.
    if (last.status === 'Paid') last.payment_date = addDays(last.received_at!, r() < 0.8 ? Math.floor(r() * 3) : 3 + Math.floor(r() * 6));
  }
  const at = (n: number) => rows[n - 1];
  const paidRow = (n: number) => { at(n).status = 'Paid'; return at(n); };

  // Claim-form checks.
  for (const n of [11, 57, 203]) { const x = paidRow(n); x.insured_gender = x.insured_gender === 'Female' ? 'Male' : 'Female'; plant('id_gender', x.claim_ref!); }
  for (const n of [88, 301]) { const x = paidRow(n); x.insured_id = breakCheckDigit(x.insured_id!); plant('id_check_digit', x.claim_ref!); }
  { const x = paidRow(145); x.insured_birth_date = addDays(x.insured_birth_date!, 400); plant('id_birth_date', x.claim_ref!); }
  for (const n of [20, 41, 66, 95, 120, 166, 214, 260, 333, 390]) { const x = paidRow(n); x.phone = '0825550199'; x.funeral_parlour = PARLOURS[(n * 7) % PARLOURS.length]; plant('shared_cellphone', x.claim_ref!); }
  {
    const a = paidRow(150), b = paidRow(275);
    a.claimant_name = a.beneficiary_name = a.account_holder = 'Joe Soap (fictional)';
    b.claimant_name = b.beneficiary_name = b.account_holder = 'Ms Staysoft (fictional)';
    for (const x of [a, b]) { x.address = '7 Fictional Close, Gauteng'; x.email = 'quickpay@example.test'; x.bank_account = '6211907744'; plant('shared_contact_pair', x.claim_ref!); }
  }
  { const x = paidRow(99); x.bank_account = '1234567890'; plant('impossible_account', x.claim_ref!); }
  { const x = paidRow(240); x.bank_account = '0000000000'; plant('impossible_account', x.claim_ref!); }

  // Leakage: money out of the door with nobody suspecting anything.
  for (const n of [33, 177]) { const x = paidRow(n); rows.push({ ...x, payment_ref: `${x.payment_ref}-B` }); plant('paid_twice', x.claim_ref!); }
  for (const n of [48, 129, 311]) { const x = paidRow(n); x.amount_zar = String(Number(x.sum_assured_zar) * 2); plant('paid_above_cover', x.claim_ref!); }
  for (const n of [61, 112, 222, 350]) { const x = paidRow(n); x.premium_arrears_zar = String(3 * (80 + (n % 5) * 20)); plant('arrears_not_deducted', x.claim_ref!); }
  for (const n of [74, 190, 288]) { const x = paidRow(n); x.last_premium_date = addDays(x.claim_date!, -(120 + n % 60)); plant('premiums_stopped', x.claim_ref!); }
  for (const n of [83, 199, 365]) { const x = paidRow(n); x.parlour_paid_zar = String(Number(x.parlour_invoice_zar) + 4500); plant('parlour_over_invoice', x.claim_ref!); }
  for (const n of [105, 230, 377]) { const x = paidRow(n); x.policy_inception_date = addDays(x.claim_date!, -(60 + n % 50)); x.cause_of_death = 'Natural causes'; x.last_premium_date = addDays(x.claim_date!, -10); plant('waiting_period_natural', x.claim_ref!); }
  for (const n of [137, 318]) { const x = paidRow(n); x.reinstatement_date = addDays(x.claim_date!, -(20 + n % 30)); plant('reinstated', x.claim_ref!); }
  for (const n of [25, 52, 79, 116, 158, 251, 296]) { const x = paidRow(n); x.dha_office = 'Fictional DHA Office Riverside'; x.death_registered_date = addDays(x.claim_date!, 70 + n % 40); plant('late_registration_office', x.claim_ref!); }
  for (const n of [5, 9, 13]) { const x = at(n); x.dha_office = 'Fictional DHA Office Riverside'; }
  for (const n of [160, 344]) { const x = paidRow(n); x.amount_zar = String(Number(x.sum_assured_zar) - 5000); plant('underpaid', x.claim_ref!); }

  // Some flagged claims are still open, so the front page shows money that can be held before payout.
  for (const n of [203, 377, 145, 260]) at(n).status = 'Pending';

  // Honest look-alikes.
  for (const n of [401, 402, 403]) { const x = paidRow(n); x.phone = '0825550101'; x.bank_account = '6209914455'; x.household = 'SYN-FHH-FAMILY-1'; x.address = '22 Fictional Avenue, Limpopo'; controls.push(x.claim_ref!); }
  for (const n of [404, 405, 406, 407, 408, 409, 410, 411]) { const x = paidRow(n); x.phone = '0115550123'; x.funeral_parlour = 'Fictional Sizwe Funeral Services (Pty) Ltd'; controls.push(x.claim_ref!); }

  return { csv: toCsv(rows), planted, controls };
}

const esc = (v: string) => (/[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v);
const toCsv = (rows: Row[]) => COLUMNS.join(',') + '\n' + rows.map((x) => COLUMNS.map((c) => esc(x[c] ?? '')).join(',')).join('\n') + '\n';

export type PayoutSamplePattern =
  | 'phone_from_old_ring' | 'impossible_account' | 'id_gender' | 'account_from_old_claims' | 'no_saps_case'
  | 'saps_case_before_death' | 'waiting_period_natural' | 'reinstated';

/**
 * Today's open claims on top of the six-month funeral book. Received dates are
 * set relative to `now`, so the 48-hour clocks are live. Some new claims reuse
 * a phone or bank account from older claims, which only a check against the
 * whole book can see.
 */
export function payoutQueueSample(now: Date = new Date()): { csv: string; planted: Record<PayoutSamplePattern, string[]>; clean: string[]; saps_clean: string[] } {
  const history = funeralLeakageSample();
  const today = new Date(now.getTime() + 2 * 3_600_000).toISOString().slice(0, 10); // SA date
  const planted = {} as Record<PayoutSamplePattern, string[]>;
  const clean: string[] = [];
  const sapsClean: string[] = [];
  const rows: Row[] = [];
  const parlours = ['Fictional Ubuntu Funerals', 'Fictional Hope Funeral Home', 'Fictional Lesedi Funeral Directors', 'Fictional Khanya Funerals'];
  for (let i = 1; i <= 24; i++) {
    const gender: 'F' | 'M' = i % 2 ? 'F' : 'M';
    const birth = `19${50 + (i * 3) % 40}-${String(1 + (i % 12)).padStart(2, '0')}-${String(1 + (i * 7) % 27).padStart(2, '0')}`;
    const ageDays = i % 3; // received today, yesterday or the day before
    const received = addDays(today, -ageDays);
    const death = addDays(received, -(2 + (i % 4)));
    const surname = SURNAMES[(i * 7) % SURNAMES.length];
    const first = (gender === 'F' ? FIRST_F : FIRST_M)[(i * 5) % 15];
    const claimant = FIRST_ALL[(i * 11) % FIRST_ALL.length];
    const cover = COVER[i % COVER.length];
    rows.push({
      claim_ref: `SYN-NEW-${pad(i, 3)}`, policy_ref: `SYN-NPOL-${pad(i, 3)}`, insured_id: fictionalId(birth, gender, 5000 + i),
      insured_name: `${first} ${surname} New (fictional)`, insured_gender: gender === 'F' ? 'Female' : 'Male', insured_birth_date: birth,
      policyholder_id: `SYN-NHOLD-${pad(i, 3)}`, claimant_name: `${claimant} ${surname} New (fictional)`, beneficiary_name: `${claimant} ${surname} New (fictional)`,
      bank_account: String(6300000000 + i * 7919), account_holder: `${claimant} ${surname} New (fictional)`, phone: `083${pad(4400000 + i * 37, 7)}`,
      email: `newclaimant${pad(i, 3)}@example.test`, address: `${10 + i} Fictional New Road, Gauteng`, document_hash: `syn-new-cert-${pad(i, 3)}`,
      funeral_parlour: parlours[i % parlours.length], doctor: `Fictional Dr N${pad(i, 3)}`, agent: `Fictional agent ${1 + (i % 25)}`,
      amount_zar: String(cover), sum_assured_zar: String(cover), benefit_due_zar: String(cover), premium_arrears_zar: '0',
      last_premium_date: addDays(death, -12), reinstatement_date: '', parlour_invoice_zar: '', parlour_paid_zar: '',
      claim_date: death, report_date: received, received_at: received, policy_inception_date: `20${19 + (i % 5)}-0${1 + (i % 9)}-15`,
      status: 'Pending', household: `SYN-NHH-${pad(i, 3)}`, product: 'Funeral', cause_of_death: 'Natural causes', province: PROVINCES[i % PROVINCES.length],
      dha_office: OFFICES[i % OFFICES.length], death_registered_date: addDays(death, 3), payment_ref: '', saps_case_number: '', saps_station: '', payment_date: '',
    });
  }
  const at = (n: number) => rows[n - 1];
  const plant = (p: PayoutSamplePattern, n: number) => { (planted[p] ??= []).push(at(n).claim_ref!); return at(n); };
  plant('phone_from_old_ring', 1).phone = '0825550199';
  plant('impossible_account', 2).bank_account = '1111111111';
  { const x = plant('id_gender', 3); x.insured_gender = x.insured_gender === 'Female' ? 'Male' : 'Female'; }
  { const x = plant('account_from_old_claims', 4); x.bank_account = '6211907744'; x.address = '7 Fictional Close, Gauteng'; x.claimant_name = x.account_holder = x.beneficiary_name = 'Thabo Quick New (fictional)'; }
  { const x = plant('no_saps_case', 5); x.cause_of_death = 'Unnatural (road accident)'; }
  { const x = plant('saps_case_before_death', 6); x.cause_of_death = 'Unnatural (assault)'; x.saps_case_number = 'CAS 41/01/2026'; x.saps_station = 'Fictional SAPS Hillcrest'; }
  { const x = plant('waiting_period_natural', 7); x.policy_inception_date = addDays(x.claim_date!, -75); }
  { const x = plant('reinstated', 8); x.reinstatement_date = addDays(x.claim_date!, -25); }
  for (const n of [9, 10]) {
    const x = at(n); x.cause_of_death = 'Unnatural (road accident)';
    x.saps_case_number = `CAS ${200 + n}/${x.claim_date!.slice(5, 7)}/${x.claim_date!.slice(0, 4)}`; x.saps_station = 'Fictional SAPS Central';
    sapsClean.push(x.claim_ref!);
  }
  for (let n = 11; n <= 24; n++) clean.push(at(n).claim_ref!);
  // The older book is settled: only today's claims are open.
  const settled = history.csv.replace(/,Pending,/g, ',Paid,');
  return { csv: settled + toCsv(rows).split('\n').slice(1).join('\n'), planted, clean, saps_clean: sapsClean };
}
