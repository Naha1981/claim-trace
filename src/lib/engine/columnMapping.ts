// Column mapping for the six-month look-back.
// After a file is uploaded, each of our fields is matched to one of the file's
// column headings: first by exact name and known synonyms ("Policy No",
// "policy_number", "PolNum"), then by name similarity. Similar-name matches are
// marked for a person to check. A person can change any choice. Rules that need
// a field nobody mapped are skipped with a plain reason: a rule never guesses.
import { aliasFor, mapHeaders, type CanonicalColumn } from './claimsFileIngest';
import { RULES, RULE_IDS, type RuleId } from './collisionRules';

export type MappableField = { column: CanonicalColumn; label: string; hint: string };

/** The fields the look-back reads, in the order a person sees them. */
export const MAPPABLE_FIELDS: MappableField[] = [
  { column: 'claim_ref', label: 'Claim number', hint: 'Required. One per claim.' },
  { column: 'policy_ref', label: 'Policy number', hint: 'Finds a claim paid twice on one policy.' },
  { column: 'insured_id', label: 'ID number of the deceased', hint: '13-digit SA ID number.' },
  { column: 'insured_name', label: 'Name of the deceased', hint: 'Used to judge the claimant\'s link.' },
  { column: 'policyholder_id', label: 'Policyholder ID number', hint: 'Who pays the premiums.' },
  { column: 'claimant_id', label: 'Claimant ID number', hint: '' },
  { column: 'claimant_name', label: 'Claimant name', hint: '' },
  { column: 'claimant_relationship', label: 'Claimant\'s relationship to the deceased', hint: 'For example son, spouse.' },
  { column: 'beneficiary_name', label: 'Beneficiary name', hint: '' },
  { column: 'bank_account', label: 'Payout bank account', hint: '' },
  { column: 'phone', label: 'Phone number', hint: '' },
  { column: 'email', label: 'E-mail address', hint: '' },
  { column: 'address', label: 'Address', hint: '' },
  { column: 'household', label: 'Household or family reference', hint: 'Keeps one family from looking like many.' },
  { column: 'funeral_parlour', label: 'Funeral parlour', hint: '' },
  { column: 'informant', label: 'Informant (who reported the death)', hint: '' },
  { column: 'doctor', label: 'Certifying doctor', hint: '' },
  { column: 'agent', label: 'Agent or broker', hint: '' },
  { column: 'province', label: 'Province', hint: '' },
  { column: 'death_province', label: 'Province where the death happened', hint: 'Compared with the home province (rule l).' },
  { column: 'lawyer', label: 'Lawyer or claims representative', hint: 'Seen with the same parlour and doctor (rule k).' },
  { column: 'parlour_invoice_ref', label: 'Funeral parlour invoice number', hint: 'The same invoice on two claims (rule m).' },
  { column: 'dha_office', label: 'Home Affairs office', hint: 'Where the death was registered.' },
  { column: 'claim_date', label: 'Claim date', hint: 'When the claim was lodged, if the file carries it.' },
  { column: 'date_of_death', label: 'Date of death', hint: 'When the insured person died. A future date is not accepted.' },
  { column: 'policy_inception_date', label: 'Policy start date', hint: '' },
  { column: 'death_registered_date', label: 'Death registration date', hint: '' },
  { column: 'amount_zar', label: 'Amount paid (rand)', hint: '' },
  { column: 'status', label: 'Claim status', hint: '' },
  { column: 'prior_policy_end_date', label: 'Prior policy end date', hint: 'End date of the previous insurer\'s policy; feeds the 31-day continuity waiver.' },
  { column: 'continuity_verified', label: 'Continuity verified', hint: 'Yes when the prior-insurer continuity was checked; waiver needs Yes plus a prior end date within 31 days.' },
];

const FIELD_LABEL = Object.fromEntries(MAPPABLE_FIELDS.map((f) => [f.column, f.label])) as Record<string, string>;

// Synonyms on top of the intake aliases: short forms seen in insurer exports.
const EXTRA: Partial<Record<CanonicalColumn, string[]>> = {
  claim_ref: ['claimnum', 'clmno', 'clmnum', 'clmref', 'claimkey', 'claimcode'],
  policy_ref: ['polnum', 'polno', 'polnr', 'polref', 'policynum', 'polnumber', 'policycode', 'contractno', 'contractnumber'],
  insured_id: ['deceasedidno', 'deceasedidnumber', 'lifeid', 'lifeidnumber', 'insuredidno', 'idnr', 'deceasedsaid', 'mainlifeid'],
  insured_name: ['deceasedfullname', 'nameofdeceased', 'lifename', 'mainlife', 'mainlifename'],
  policyholder_id: ['phid', 'phidno', 'policyholderidno', 'policyholderidnumber', 'payerid', 'premiumpayerid', 'owneridno'],
  claimant_id: ['clmntid', 'claimantidnr'],
  claimant_name: ['clmnt', 'clmntname', 'claimantfullnames'],
  claimant_relationship: ['reltodeceased', 'relation', 'rel', 'relationshiptype'],
  beneficiary_name: ['benname', 'benef', 'beneficiaryfullnames'],
  bank_account: ['bankaccno', 'accnum', 'acctno', 'acctnumber', 'payoutacc', 'payeeaccount', 'beneficiaryaccountnumber'],
  phone: ['cellno', 'mobileno', 'contactno', 'telno', 'phonenr', 'cellnr'],
  email: ['mail', 'emailaddr'],
  address: ['addr', 'residentialaddr', 'physicaladdr', 'addressline1', 'streetaddr'],
  household: ['familyref', 'householdref', 'familycode', 'householdcode'],
  funeral_parlour: ['parlourname', 'funeralparlourname', 'funeralhomename', 'undertakername', 'servicer'],
  informant: ['informantfullname', 'reportedby', 'deathreportedby'],
  doctor: ['dr', 'doctorcertifying', 'certifiedby', 'medicaldoctor', 'gp'],
  agent: ['agentno', 'agentnumber', 'brokercode', 'brokerno', 'salesagent', 'agentid'],
  province: ['prov', 'provincename'],
  dha_office: ['dha', 'homeaffairs', 'registrationofficename', 'dhabranch', 'homeaffairsbranch'],
  date_of_death: ['dod', 'deathdate', 'dateofdeceased', 'datedied'],
  policy_inception_date: ['inceptdate', 'commdate', 'startofcover', 'policycommencement', 'datecommenced'],
  death_registered_date: ['registrationdate', 'dateregisteredatdha', 'dharegdate', 'regdate', 'deathregdate'],
  amount_zar: ['amountpaidzar', 'benefitpaid', 'claimamountpaid', 'payoutzar'],
  status: ['claimoutcome', 'outcome', 'decision'],
};

const norm = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, '');
const EXTRA_LOOKUP = new Map<string, CanonicalColumn>();
for (const [c, xs] of Object.entries(EXTRA) as [CanonicalColumn, string[]][]) for (const x of xs) if (!EXTRA_LOOKUP.has(x)) EXTRA_LOOKUP.set(x, c);
// Names used for the similarity score: our own field names and labels plus every synonym.
const SIMILAR_TARGETS: Array<[string, CanonicalColumn]> = [
  ...MAPPABLE_FIELDS.flatMap((f) => [[norm(f.column), f.column], [norm(f.label), f.column]] as Array<[string, CanonicalColumn]>),
  ...[...EXTRA_LOOKUP.entries()],
];

function bigrams(s: string): Map<string, number> {
  const m = new Map<string, number>();
  for (let i = 0; i < s.length - 1; i++) { const b = s.slice(i, i + 2); m.set(b, (m.get(b) ?? 0) + 1); }
  return m;
}
/** Dice similarity of two cleaned names, 0 to 1. */
export function nameSimilarity(a: string, b: string): number {
  const x = norm(a), y = norm(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  if (x.length < 2 || y.length < 2) return 0;
  const bx = bigrams(x), by = bigrams(y);
  let both = 0;
  for (const [g, n] of bx) both += Math.min(n, by.get(g) ?? 0);
  return (2 * both) / (x.length - 1 + (y.length - 1));
}

export type MatchHow = 'name' | 'synonym' | 'similar' | 'person' | 'none';
export type FieldMatch = { column: CanonicalColumn; label: string; header: string | null; how: MatchHow; score: number };
export type ColumnMapping = Partial<Record<CanonicalColumn, string>>;

export const SIMILAR_MIN = 0.75;

/** Suggested match for every field. Exact names and synonyms first; then name similarity, marked for checking. */
export function suggestMapping(headers: string[]): FieldMatch[] {
  const clean = headers.map((h) => String(h ?? '').trim()).filter(Boolean);
  const used = new Set<string>();
  const out = new Map<CanonicalColumn, FieldMatch>();
  const fields = new Set(MAPPABLE_FIELDS.map((f) => f.column));
  // 1. Exact field name.
  for (const h of clean) {
    const c = MAPPABLE_FIELDS.find((f) => norm(f.column) === norm(h) || norm(f.label) === norm(h))?.column;
    if (c && !out.has(c)) { out.set(c, { column: c, label: FIELD_LABEL[c], header: h, how: 'name', score: 1 }); used.add(h); }
  }
  // 2. Known synonyms: our short-form list, then the intake aliases and contains-rules.
  for (const h of clean) {
    if (used.has(h)) continue;
    const c = EXTRA_LOOKUP.get(norm(h));
    if (c && fields.has(c) && !out.has(c)) { out.set(c, { column: c, label: FIELD_LABEL[c], header: h, how: 'synonym', score: 1 }); used.add(h); }
  }
  for (const h of clean) {
    if (used.has(h)) continue;
    const c = aliasFor(h);
    if (c && fields.has(c) && !out.has(c)) { out.set(c, { column: c, label: FIELD_LABEL[c], header: h, how: 'synonym', score: 1 }); used.add(h); }
  }
  // 3a. Headings that contain a telling word ("...bank...", "...date..."): a likely match, marked for checking.
  const intake = mapHeaders(clean.filter((h) => !used.has(h))).matched;
  for (const [c, h] of Object.entries(intake) as [CanonicalColumn, string][]) {
    if (!fields.has(c) || out.has(c) || used.has(h)) continue;
    out.set(c, { column: c, label: FIELD_LABEL[c], header: h, how: 'similar', score: 0.8 });
    used.add(h);
  }
  // 3b. Name similarity for what is left: best pair first, each header used once.
  const pairs: Array<{ c: CanonicalColumn; h: string; s: number }> = [];
  for (const h of clean) {
    if (used.has(h)) continue;
    const best = new Map<CanonicalColumn, number>();
    for (const [t, c] of SIMILAR_TARGETS) {
      if (out.has(c)) continue;
      const s = nameSimilarity(h, t);
      if (s > (best.get(c) ?? 0)) best.set(c, s);
    }
    for (const [c, s] of best) if (s >= SIMILAR_MIN) pairs.push({ c, h, s });
  }
  pairs.sort((x, y) => y.s - x.s);
  for (const p of pairs) {
    if (out.has(p.c) || used.has(p.h)) continue;
    out.set(p.c, { column: p.c, label: FIELD_LABEL[p.c], header: p.h, how: 'similar', score: Math.round(p.s * 100) / 100 });
    used.add(p.h);
  }
  return MAPPABLE_FIELDS.map((f) => out.get(f.column) ?? { column: f.column, label: f.label, header: null, how: 'none' as const, score: 0 });
}

export const mappingOf = (matches: FieldMatch[]): ColumnMapping =>
  Object.fromEntries(matches.filter((m) => m.header).map((m) => [m.column, m.header!])) as ColumnMapping;

/** Applies a saved mapping to a new file: only headings that are in the file are kept. */
export function applySavedMapping(headers: string[], saved: ColumnMapping, base: FieldMatch[] = suggestMapping(headers)): FieldMatch[] {
  const present = new Set(headers);
  const savedCols = new Set(Object.keys(saved));
  const used = new Set(Object.values(saved).filter((h): h is string => typeof h === 'string' && present.has(h)));
  return base.map((m) => {
    const h = saved[m.column];
    if (savedCols.has(m.column)) return h && present.has(h) ? { ...m, header: h, how: 'person' as const, score: 1 } : { ...m, header: null, how: 'none' as const, score: 0 };
    return m.header && used.has(m.header) ? { ...m, header: null, how: 'none' as const, score: 0 } : m;
  });
}

/** Problems that stop a run, in plain English. Empty when the mapping can be used. */
export function mappingProblems(headers: string[], mapping: ColumnMapping): string[] {
  const out: string[] = [];
  if (!mapping.claim_ref) out.push('Choose the column that holds the claim number. Every claim needs one.');
  const present = new Set(headers);
  const seen = new Map<string, string[]>();
  for (const [c, h] of Object.entries(mapping)) {
    if (!h) continue;
    if (!present.has(h)) out.push(`The column "${h}" is not in this file.`);
    seen.set(h, [...(seen.get(h) ?? []), FIELD_LABEL[c] ?? c]);
  }
  for (const [h, cols] of seen) if (cols.length > 1) out.push(`The column "${h}" is chosen for ${cols.join(' and ')}. Use each column once.`);
  return out;
}

// ---------------- which rules can run ----------------

/** Fields each rule needs: every group must have at least one of its fields mapped. Mirrors the engine's own checks. */
type NeedGroup = { cols: CanonicalColumn[]; label?: string };
const one = (c: CanonicalColumn): NeedGroup => ({ cols: [c] });
// Step 3: the date a timing rule needs is the date of death when the file
// carries one (its own field now), else the claim date older files used.
const eventDate = (): NeedGroup => ({ cols: ['date_of_death', 'claim_date'], label: 'date of death or claim date' });
export const RULE_NEEDS: Record<RuleId, NeedGroup[]> = {
  a: [one('insured_id')],
  b: [one('doctor'), eventDate(), one('policy_inception_date')],
  c: [one('funeral_parlour'), { cols: ['informant', 'province'], label: 'informant or province' }],
  d: [{ cols: ['bank_account', 'phone', 'email'], label: 'bank account, phone or e-mail' }],
  e: [one('address')],
  f: [one('policyholder_id')],
  g: [{ cols: ['claimant_name', 'claimant_id'], label: 'claimant name or ID' }, { cols: ['insured_name', 'claimant_relationship', 'policyholder_id', 'beneficiary_name'], label: 'name of the deceased, relationship, policyholder or beneficiary' }],
  h: [one('agent'), eventDate(), one('policy_inception_date')],
  j: [one('dha_office'), one('doctor'), eventDate(), one('death_registered_date')],
  k: [one('lawyer'), one('funeral_parlour'), one('doctor')],
  l: [one('doctor'), one('province'), one('death_province')],
  m: [one('funeral_parlour'), one('parlour_invoice_ref')],
};

/** Short plain names for the rules, used in "Rule d (shared bank account) skipped: ..." lines. */
export const RULE_SHORT: Record<RuleId, string> = {
  a: 'same deceased claimed more than once',
  b: 'doctor with many early claims',
  c: 'funeral parlour as informant or out of area',
  d: 'shared bank account, phone or e-mail',
  e: 'shared address',
  f: 'one policyholder for many lives',
  g: 'claimant with no link to the deceased',
  h: 'agent with claims just after the waiting period',
  j: 'Home Affairs office and doctor with late registrations',
  k: 'lawyer with the same parlour and doctor',
  l: 'doctor with many deaths far from home',
  m: 'same parlour invoice on more than one claim',
};

export type RulePlanLine = { rule: RuleId; label: string; runs: boolean; missing: string[]; text: string };

const lower = (s: string) => (/^(Home|ID)\b/.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1));

/** Which rules will run on this mapping, and why each skipped rule is skipped. */
export function rulePlan(mapping: ColumnMapping): RulePlanLine[] {
  const has = (c: CanonicalColumn) => Boolean(mapping[c]);
  return RULE_IDS.map((rule) => {
    const missing = RULE_NEEDS[rule].filter((g) => !g.cols.some(has)).map((g) => g.label ?? lower(FIELD_LABEL[g.cols[0]] ?? g.cols[0]));
    const name = `Rule ${rule} (${RULE_SHORT[rule]})`;
    const runs = missing.length === 0 && has('claim_ref');
    const text = runs
      ? `${name} will run.`
      : !has('claim_ref') ? `${name} skipped: no claim number column chosen.`
        : `${name} skipped: no ${missing.join(', no ')} column found.`;
    return { rule, label: RULES[rule].label, runs, missing, text };
  });
}

export const INSURER_PROFILES = [
  { id: 'liberty', label: 'Liberty' },
  { id: 'uma', label: 'UMA' },
  { id: 'other', label: 'Other insurer' },
] as const;
export type InsurerProfileId = (typeof INSURER_PROFILES)[number]['id'];
export const isInsurerProfile = (x: unknown): x is InsurerProfileId => INSURER_PROFILES.some((p) => p.id === x);

/** Keeps only known fields with short string headings (a saved mapping holds headings only, never data). */
export function cleanMapping(input: unknown): ColumnMapping {
  const out: ColumnMapping = {};
  if (!input || typeof input !== 'object') return out;
  const known = new Set(MAPPABLE_FIELDS.map((f) => f.column as string));
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    if (known.has(k) && typeof v === 'string' && v.trim() && v.length <= 200) out[k as CanonicalColumn] = v;
  }
  return out;
}
