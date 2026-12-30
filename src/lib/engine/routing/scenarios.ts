// SYNTHETIC DATA, no real people. The twelve mandatory traffic-light scenarios,
// plus the routing facts for the existing fictional sample claims. Every value
// here is invented: account numbers, phones and beneficiaries are labelled SYN.

import { claimDocuments, documentDiscrepancies } from './claimDocuments';
import type { ClaimPreviewRecord } from '../types';
import type { BookPolicy, DeathType, DocumentInconsistency, Fact, PolicyBook, RoutingFacts } from './types';

const rec = <T,>(value: T | null, ref: string): Fact<T> => ({ value, source: 'insurer_record', evidence_ref: ref });

/** The document facts for a claim, built from its attached documents (Step 2, F3). */
function documentFactsFor(ref: string): { documents_supplied?: Fact<number>; document_inconsistencies?: Fact<DocumentInconsistency[]> } {
  const docs = claimDocuments(ref);
  if (docs.length === 0) return {};
  return {
    documents_supplied: { value: docs.length, source: 'insurer_record', evidence_ref: `claim-documents:${ref}` },
    document_inconsistencies: { value: documentDiscrepancies(ref), source: 'insurer_record', evidence_ref: `claim-documents:${ref}` },
  };
}

export type PaymentPlan = { paid_at: string; amount_paid_cents: number; payment_ref: string } | null;

export interface Scenario {
  no: number;
  /** Clearly fictional insured name for sample displays (Step 5) — never a real person. */
  insured: string;
  title: string;
  expect: 'green' | 'amber' | 'red' | 'not_assessed';
  facts: RoutingFacts;
  /** A scenario can use its own book (for example an unavailable one). */
  book?: PolicyBook;
  /** The insurer's own payment record for the claim, when it has been paid. */
  payment: PaymentPlan;
  note: string;
}

function baseFacts(n: number, over: Partial<RoutingFacts> = {}): RoutingFacts {
  const id = `SYN-TL-${String(n).padStart(2, '0')}`;
  const pol = `POL-TL-${String(n).padStart(2, '0')}`;
  const ref = `routing-scenario:${id}`;
  return {
    claim_ref: id, policy_ref: pol, product_code: 'SYN-FUN-STD', benefit_code: 'FUNERAL-CASH',
    amount_cents: 2_500_000 + n * 100_000,
    commencement_date: rec('2023-03-01', `${ref}#policy-schedule`),
    cover_effective_date: rec('2023-03-01', `${ref}#policy-schedule`),
    death_date: rec('2026-11-20', `${ref}#death-notification`),
    death_type: rec<DeathType>('natural', `${ref}#death-notification`),
    reinstatement_date: rec<string>(null, `${ref}#premium-history`),
    waiting_period_exception: rec(false, `${ref}#policy-schedule`),
    bank_account: rec(`SYN-ACC-${7000 + n}`, `${ref}#bank-details`),
    phone: rec(`SYN-PHONE-0${710000 + n}`, `${ref}#claimant-contact`),
    beneficiary_id: rec(`SYN-BEN-${8000 + n}`, `${ref}#beneficiary`),
    declared_links: [],
    // Step 2 (F3): the document facts come from the claim's attached documents — never a canned count.
    ...(documentFactsFor(id)),
    word_of_mouth_report: rec(false, `${ref}#death-notification`),
    registration_office_outlier: rec(false, `${ref}#registration`),
    certifier_cluster: rec<string>(null, `${ref}#medical-certificate`),
    agent_pattern: rec(false, `${ref}#agent-book`),
    living_person_signal: rec(false, `${ref}#activity`),
    late_registration_days: rec(3, `${ref}#registration`),
    ...over,
  };
}

/** Other policies in the fictional insurer's book. */
export const SCENARIO_BOOK_EXTRA: BookPolicy[] = [
  { policy_ref: 'POL-BOOK-201', bank_account: 'SYN-ACC-9201', phone: 'SYN-PHONE-0820201', beneficiary_id: 'SYN-BEN-9201', household: 'HH-201', evidence_ref: 'policy-book:POL-BOOK-201' },
  { policy_ref: 'POL-BOOK-305', bank_account: 'SYN-ACC-9305', phone: 'SYN-PHONE-0820305', beneficiary_id: 'SYN-BEN-9305', household: 'HH-305', evidence_ref: 'policy-book:POL-BOOK-305' },
  { policy_ref: 'POL-BOOK-410', bank_account: 'SYN-ACC-9410', phone: 'SYN-PHONE-0820410', beneficiary_id: 'SYN-BEN-9410', household: 'HH-410', evidence_ref: 'policy-book:POL-BOOK-410' },
  { policy_ref: 'POL-BOOK-520', bank_account: 'SYN-ACC-9520', phone: 'SYN-PHONE-0820520', beneficiary_id: 'SYN-BEN-9520', household: 'HH-520', evidence_ref: 'policy-book:POL-BOOK-520' },
  { policy_ref: 'POL-BOOK-630', bank_account: 'SYN-ACC-9630', phone: 'SYN-PHONE-0820630', beneficiary_id: 'SYN-BEN-9630', household: 'HH-630', evidence_ref: 'policy-book:POL-BOOK-630' },
  { policy_ref: 'POL-BOOK-740', bank_account: 'SYN-ACC-9740', phone: 'SYN-PHONE-0820740', beneficiary_id: 'SYN-BEN-9740', household: 'HH-740', evidence_ref: 'policy-book:POL-BOOK-740' },
  { policy_ref: 'POL-BOOK-741', bank_account: 'SYN-ACC-9741', phone: 'SYN-PHONE-0820741', beneficiary_id: 'SYN-BEN-9741', household: 'HH-741', evidence_ref: 'policy-book:POL-BOOK-741' },
];

const sref = (n: number, part: string) => `routing-scenario:SYN-TL-${String(n).padStart(2, '0')}#${part}`;
const paid = (n: number, day: string): PaymentPlan => ({ paid_at: `${day}T10:00:00.000Z`, amount_paid_cents: 2_500_000 + n * 100_000, payment_ref: `SYN-PAY-${String(n).padStart(2, '0')}` });

export const SCENARIOS: Scenario[] = [
  { no: 1, insured: 'Zanele Hadebe', title: 'Green: nothing flagged, all required data present', expect: 'green', facts: baseFacts(1), payment: paid(1, '2026-12-01'), note: 'No review task, no queue, no delay.' },
  {
    no: 2, insured: 'Kabelo Maseko', title: 'Amber: one document inconsistency', expect: 'amber',
    facts: baseFacts(2),
    payment: paid(2, '2026-12-01'), note: 'Paid normally; post-payment review item created once payment is recorded.',
  },
  {
    no: 3, insured: 'Elna Coetzee', title: 'Amber: two soft signals', expect: 'amber',
    facts: baseFacts(3, { word_of_mouth_report: rec(true, sref(3, 'death-notification')), agent_pattern: rec(true, sref(3, 'agent-book')) }),
    payment: null, note: 'Payment not recorded yet, so no review item exists yet. Nothing blocks payment.',
  },
  {
    no: 4, insured: 'Tumelo Sekhukhune', title: 'Red: shared bank account across policies', expect: 'red',
    facts: baseFacts(4, { bank_account: rec('SYN-ACC-9201', sref(4, 'bank-details')) }),
    payment: null, note: 'Pre-payout review record created; a person disposes it.',
  },
  {
    no: 5, insured: 'Marina Louw', title: 'Red: shared phone and beneficiary across policies', expect: 'red',
    facts: baseFacts(5, { phone: rec('SYN-PHONE-0820305', sref(5, 'claimant-contact')), beneficiary_id: rec('SYN-BEN-9305', sref(5, 'beneficiary')) }),
    payment: null, note: 'Two identifiers, one rule: counted once.',
  },
  {
    no: 6, insured: 'Ayanda Mthembu', title: 'Red: natural death in month two, verified product terms', expect: 'red',
    facts: baseFacts(6, { commencement_date: rec('2026-10-01', sref(6, 'policy-schedule')), cover_effective_date: rec('2026-10-01', sref(6, 'policy-schedule')), death_date: rec('2026-11-18', sref(6, 'death-notification')) }),
    payment: null, note: 'Uses SYN-FUN-STD verified 6-month terms, not the month number alone.',
  },
  {
    no: 7, insured: 'Fanie Roos', title: 'Family shares an account: declared link, cleared with an innocent explanation', expect: 'amber',
    facts: baseFacts(7, { bank_account: rec('SYN-ACC-9410', sref(7, 'bank-details')), declared_links: [{ policy_ref: 'POL-BOOK-410', kind: 'family', verified: false, evidence_ref: sref(7, 'relationship-declaration') }] }),
    payment: paid(7, '2026-12-02'), note: 'A declared but unverified family link is a soft indicator, not red. The reviewer records the innocent explanation after payment.',
  },
  {
    no: 8, insured: 'Precious Mabaso', title: 'Unavailable and simulated verification: not fully assessed, never green', expect: 'not_assessed',
    facts: baseFacts(8, { death_type: { value: 'natural', source: 'simulated', evidence_ref: sref(8, 'simulated-dha-lookup') }, bank_verification: { value: 'matched', source: 'simulated', evidence_ref: sref(8, 'simulated-avs-r') } }),
    book: { source: 'unavailable', policies: [] },
    payment: null, note: 'Simulated death type and an unavailable policy book: required checks cannot run.',
  },
  {
    no: 9, insured: 'Dirk Venter', title: 'Red cleared by an authorised reviewer (audited; ClaimTrace pays nothing)', expect: 'red',
    facts: baseFacts(9, { bank_account: rec('SYN-ACC-9520', sref(9, 'bank-details')) }),
    payment: null, note: 'Reviewer clears for normal processing with a reason and evidence.',
  },
  {
    no: 10, insured: 'Nomvula Zulu', title: 'Red: an unauthorised role tries to clear it', expect: 'red',
    facts: baseFacts(10, { beneficiary_id: rec('SYN-BEN-9630', sref(10, 'beneficiary')) }),
    payment: null, note: 'The API refuses, nothing changes, and the attempt is written to the security audit.',
  },
  {
    no: 11, insured: 'Hennie Grobler', title: 'Mixed signals: hard rule wins; related findings counted once', expect: 'red',
    facts: baseFacts(11, {
      bank_account: rec('SYN-ACC-9741', sref(11, 'bank-details')),
      phone: rec('SYN-PHONE-0820740', sref(11, 'claimant-contact')),
      declared_links: [{ policy_ref: 'POL-BOOK-740', kind: 'family', verified: false, evidence_ref: sref(11, 'relationship-declaration') }],
      word_of_mouth_report: rec(true, sref(11, 'death-notification')),
      late_registration_days: rec(45, sref(11, 'registration')),
    }),
    payment: null, note: 'H-01 counts; S-08 is related to H-01; S-03 shares a source with S-02; neither is counted twice.',
  },
  {
    no: 12, insured: 'Sibusiso Cele', title: 'Incomplete waiting-period data: no red, shown as incomplete', expect: 'not_assessed',
    facts: baseFacts(12, {
      commencement_date: rec('2026-10-01', sref(12, 'policy-schedule')),
      cover_effective_date: rec<string>(null, sref(12, 'policy-schedule')),
      reinstatement_date: { value: null, source: 'unavailable' },
      death_date: rec('2026-11-10', sref(12, 'death-notification')),
    }),
    payment: null, note: 'Month two, but no cover effective date and no lapse history: never red on the month alone.',
  },
];

export function scenarioBook(): PolicyBook {
  return {
    source: 'insurer_record',
    policies: [
      ...SCENARIO_BOOK_EXTRA,
      ...SCENARIOS.filter((s) => !s.book).map<BookPolicy>((s) => ({
        policy_ref: s.facts.policy_ref, claim_ref: s.facts.claim_ref,
        bank_account: s.facts.bank_account.value ?? undefined, phone: s.facts.phone.value ?? undefined, beneficiary_id: s.facts.beneficiary_id.value ?? undefined,
        evidence_ref: `policy-book:${s.facts.policy_ref}`,
      })),
    ],
  };
}

// ---- The existing fictional sample claims ----------------------------------
// The sample claim records predate this model and carry no product, dates or
// contact details. The fixture below adds invented ones for SYN-CLM-001..010 so
// the sample can be assessed. Claims without a fixture (for example an
// insurer's own synthetic upload) are assessed on what their record holds, and
// whatever is missing shows as missing.

const SAMPLE_FIXTURE: Record<string, { product: string; death_type: DeathType; email?: string; physical_address?: string; employer_policy?: boolean }> = {
  // CLM-001 mirrors the sealed synthetic TR4716 pack: an individual (non-employer) policy, so Sections G/H do not apply.
  'SYN-CLM-001': { product: 'SYN-FUN-STD', death_type: 'natural', email: 'sipho.mokoena@example.test', physical_address: '14 Example Street, Johannesburg, 2001', employer_policy: false },
  'SYN-CLM-002': { product: 'SYN-FUN-STD', death_type: 'natural' },
  'SYN-CLM-003': { product: 'SYN-FUN-STD', death_type: 'natural' },
  'SYN-CLM-004': { product: 'SYN-FUN-STD', death_type: 'natural' },
  'SYN-CLM-005': { product: 'SYN-FUN-STD', death_type: 'natural' },
  'SYN-CLM-006': { product: 'SYN-FUN-STD', death_type: 'unnatural' },
  'SYN-CLM-007': { product: 'SYN-FUN-STD', death_type: 'natural' },
  'SYN-CLM-008': { product: 'SYN-FUN-STD', death_type: 'natural' },
  'SYN-CLM-009': { product: 'SYN-FUN-PLUS', death_type: 'natural' },
  'SYN-CLM-010': { product: 'SYN-FUN-STD', death_type: 'natural' },
};

const isoDay = (iso: string) => (Number.isFinite(Date.parse(iso)) ? new Date(Date.parse(iso)).toISOString().slice(0, 10) : null);
const minusDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);

/** A cause of death in plain words, as a claim file writes it. An unnatural death is covered from the start. */
/** The clearly fictional insured name for a scenario row (Step 5), so sample lists never read "Not on file". */
export function scenarioInsuredName(ref: string): string | undefined {
  const m = /^SYN-TL-(\d+)$/.exec(ref);
  return m ? SCENARIOS.find((s) => s.no === Number(m[1]))?.insured : undefined;
}

export function deathTypeOf(cause: string | undefined): DeathType | null {
  const t = String(cause ?? '').toLowerCase().trim();
  if (!t) return null;
  if (/unnatural|accident|homicide|murder|suicide|gunshot|stab|assault|vehicle|motor|crash|collision|drown|burn|electrocut|poison|overdose/.test(t)) return 'unnatural';
  return 'natural';
}

const daysFromTo = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/**
 * The routing facts for one claim.
 *
 * A claim added from the insurer's own file is built from that row: its product,
 * its dates, its bank account, phone, beneficiary, cause of death, registration
 * date, informant and documents. The fixture table below is used only for the
 * built-in sample claims, which carry none of those columns, so nothing that
 * works today changes.
 *
 * Where the file has no column at all (a reinstatement history, a waiting-period
 * exception), the fact is recorded as the record showing none, and the report
 * says what the file did not carry. ClaimTrace never invents a value.
 */
export function factsFromPreview(c: ClaimPreviewRecord): RoutingFacts {
  const ref = `claims_preview:${c.claim_id}`;
  const fx = SAMPLE_FIXTURE[c.claim_id];
  const src = c.routing_source;
  const fromFile = !!src;
  const none = <T,>(): Fact<T> => ({ value: null, source: 'insurer_record' });
  const submitted = isoDay(c.submitted_at);
  // Step 3: the date of death is its own field. An imported row's death date
  // comes from it when the file carried it; older files only had claim_date.
  const death = fromFile
    ? (src?.date_of_death ? isoDay(src.date_of_death) : src?.claim_date ? isoDay(src.claim_date) : null)
    : fx && submitted ? minusDays(submitted, 2) : null;
  const commencement = fromFile
    ? (src?.policy_inception_date ? isoDay(src.policy_inception_date) : null)
    : death && Number.isFinite(c.inception_to_death_days) ? minusDays(death, c.inception_to_death_days) : null;
  const n = c.claim_id.replace(/\D/g, '');
  const registered = fromFile && src?.death_registered_date ? isoDay(src.death_registered_date) : null;
  const lateDays = fromFile
    ? (death && registered ? Math.max(0, daysFromTo(death, registered)) : null)
    : Number.isFinite(c.death_to_reg_days) ? c.death_to_reg_days : null;
  const deathType = fromFile ? deathTypeOf(src?.cause_of_death) : fx ? fx.death_type : null;
  const wordOfMouth = fromFile
    ? (c.bi1663_box24_word_of_mouth || /word\s*of\s*mouth|\bwom\b|verbal/i.test(String(src?.informant ?? '')))
    : c.bi1663_box24_word_of_mouth;
  const documentRef = fromFile ? src?.document_ref : undefined;
  return {
    claim_ref: c.claim_id, policy_ref: c.policy_ref,
    product_code: fromFile ? (src?.product_code ?? null) : fx?.product ?? null,
    benefit_code: (fromFile ? !!src?.product_code : !!fx) ? 'FUNERAL-CASH' : null,
    amount_cents: Math.round(Number(c.claim_amount || 0) * 100),
    commencement_date: commencement ? rec(commencement, `${ref}#policy-schedule`) : none(),
    cover_effective_date: commencement ? rec(commencement, `${ref}#policy-schedule`) : none(),
    death_date: death ? rec(death, `${ref}#death-notification`) : none(),
    death_type: deathType ? rec<DeathType>(deathType, `${ref}#death-notification`) : none(),
    // The file carries no reinstatement column: the record we hold shows no lapse.
    reinstatement_date: fromFile || fx ? rec<string>(null, `${ref}#premium-history`) : { value: null, source: 'unavailable' },
    waiting_period_exception: fromFile || fx ? rec(false, `${ref}#policy-schedule`) : none(),
    bank_account: fromFile
      ? (src?.bank_account ? rec(src.bank_account, `${ref}#bank-details`) : none())
      : fx ? rec(`SYN-ACC-S${n}`, `${ref}#bank-details`) : none(),
    phone: fromFile
      ? (src?.phone ? rec(src.phone, `${ref}#claimant-contact`) : none())
      : fx ? rec(`SYN-PHONE-S${n}`, `${ref}#claimant-contact`) : none(),
    beneficiary_id: fromFile
      ? (src?.beneficiary_name ? rec(src.beneficiary_name, `${ref}#beneficiary`) : none())
      : fx ? rec(`SYN-BEN-S${n}`, `${ref}#beneficiary`) : none(),
    beneficiary_section: fromFile && src?.beneficiary_section
      ? rec(src.beneficiary_section.trim().toUpperCase(), `${ref}#beneficiary-nomination`)
      : undefined,
    // Section A contact details: matched across policies when the file carries them; never invented.
    email: fromFile
      ? (src?.email ? rec(src.email.trim().toLowerCase(), `${ref}#claimant-contact`) : none())
      : fx?.email ? rec(fx.email, `${ref}#claimant-contact`) : undefined,
    physical_address: fromFile
      ? (src?.physical_address ? rec(src.physical_address, `${ref}#section-a`) : none())
      : fx?.physical_address ? rec(fx.physical_address, `${ref}#section-a`) : undefined,
    certifier_province: fromFile && src?.doctor_province ? rec(src.doctor_province, `${ref}#medical-certificate`) : undefined,
    death_province: fromFile && src?.death_province ? rec(src.death_province, `${ref}#death-notification`) : undefined,
    employer_policy: fromFile
      ? (src?.employer_policy !== undefined ? rec(src.employer_policy, `${ref}#policy-schedule`) : undefined)
      : fx?.employer_policy !== undefined ? rec(fx.employer_policy, `${ref}#policy-schedule`) : undefined,
    deceased_id: fromFile && src?.insured_id ? rec(src.insured_id.replace(/\D/g, ''), `${ref}#identity-document`) : undefined,
    parlour_invoice_ref: fromFile && src?.parlour_invoice_ref ? rec(src.parlour_invoice_ref.trim(), `${ref}#parlour-invoice`) : undefined,
    sum_assured_cents: (() => {
      const raw = fromFile ? src?.sum_assured_zar : undefined;
      const n = raw ? Number(String(raw).replace(/[^0-9.]/g, '')) : NaN;
      return Number.isFinite(n) && n > 0 ? rec(Math.round(n * 100), `${ref}#policy-schedule`) : undefined;
    })(),
    interim_death_certificate: fromFile && src?.interim_death_certificate !== undefined
      ? rec(src.interim_death_certificate, `${ref}#death-certificate`) : undefined,
    declared_links: [],
    word_of_mouth_report: rec(wordOfMouth, `${ref}#death-notification`),
    registration_office_outlier: rec(c.dha_office_outlier, `${ref}#registration`),
    certifier_cluster: rec(fromFile ? (src?.doctor ?? c.certifier_cluster_id) : c.certifier_cluster_id, `${ref}#medical-certificate`),
    agent_pattern: rec(c.agent_churn_flag, `${ref}#agent-book`),
    living_person_signal: rec(c.living_person_signal, `${ref}#activity`),
    late_registration_days: lateDays === null ? undefined : rec(lateDays, `${ref}#registration`),
    // How many documents the file says it carries. Zero is a real answer: the document check cannot run.
    documents_supplied: fromFile ? rec(documentRef ? 1 : 0, documentRef ? `${ref}#documents/${documentRef}` : `${ref}#documents`) : undefined,
    // AVS-R is simulated in ClaimTrace (docs/LIMITATIONS.md). Never verified, never counted.
    bank_verification: c.avs_r_status ? { value: c.avs_r_status === 'MISMATCH' ? 'mismatch' : c.avs_r_status === 'MATCHED' ? 'matched' : 'unverified', source: 'simulated', evidence_ref: `${ref}#avs-r-simulated` } : undefined,
  };
}

/**
 * A certifying doctor is only a cluster when the book shows more than one claim
 * with that doctor. Without this, every claim that names a doctor would flag,
 * which is the opposite of what the rule is for.
 */
export function markDoctorClusters(facts: RoutingFacts[]): RoutingFacts[] {
  const counts = new Map<string, number>();
  for (const f of facts) {
    const d = f.certifier_cluster?.value;
    if (d) counts.set(d, (counts.get(d) ?? 0) + 1);
  }
  return facts.map((f) => {
    const c = f.certifier_cluster;
    const d = c?.value;
    if (!c || !d) return f;
    const n = counts.get(d) ?? 0;
    if (n > 1) {
      // Clustered: record how large the cluster is, so the finding can say how concentrated one doctor is.
      return {
        ...f,
        certifier_cluster_size: {
          value: n, source: c.source,
          ...(c.evidence_ref ? { evidence_ref: c.evidence_ref } : {}),
        } as Fact<number>,
      };
    }
    return { ...f, certifier_cluster: { value: null, source: c.source, evidence_ref: c.evidence_ref } };
  });
}

/**
 * The same parlour invoice reference on more than one claim in the book is a
 * document inconsistency on each of those claims (master reference row 11:
 * duplicate invoices). Marked onto the inconsistency fact the document check
 * (S-01) reads, after the attached-document facts are built, so it survives.
 */
export function markInvoiceDuplicates(facts: RoutingFacts[]): RoutingFacts[] {
  const usableRef = (f: RoutingFacts): string | null => {
    const r = f.parlour_invoice_ref;
    const v = r?.value?.trim();
    return v && (r!.source === 'insurer_record' || r!.source === 'live_verification') ? v : null;
  };
  const counts = new Map<string, number>();
  for (const f of facts) {
    const r = usableRef(f);
    if (r) counts.set(r, (counts.get(r) ?? 0) + 1);
  }
  return facts.map((f) => {
    const r = usableRef(f);
    if (!r || (counts.get(r) ?? 0) < 2) return f;
    const dup: DocumentInconsistency = {
      id: `duplicate-parlour-invoice:${r}`,
      summary: `Funeral parlour invoice ${r} appears on ${counts.get(r)} claims in the book.`,
      evidence_ref: f.parlour_invoice_ref!.evidence_ref ?? `claims:${f.claim_ref}#parlour-invoice`,
    };
    const cur = f.document_inconsistencies;
    return {
      ...f,
      document_inconsistencies: {
        value: [...(cur?.value ?? []), dup],
        source: 'insurer_record' as const,
        evidence_ref: cur?.evidence_ref ?? dup.evidence_ref,
      },
    };
  });
}

export function bookFromFacts(all: RoutingFacts[]): PolicyBook {
  return {
    source: 'insurer_record',
    policies: all.map((f) => ({
      policy_ref: f.policy_ref, claim_ref: f.claim_ref,
      bank_account: f.bank_account.value ?? undefined, phone: f.phone.value ?? undefined, beneficiary_id: f.beneficiary_id.value ?? undefined,
      email: f.email?.value ?? undefined, physical_address: f.physical_address?.value ?? undefined,
      evidence_ref: `policy-book:${f.policy_ref}`,
    })),
  };
}
