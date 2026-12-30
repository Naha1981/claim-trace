// Deterministic traffic-light assessment. No model, no AI, no randomness: the
// same facts, book and catalogue version always give the same answer and the
// same inputs_sha256. ClaimTrace recommends a route; the insurer decides.
//
//   RED    an approved hard rule fired on source-linked evidence.
//   AMBER  one or more approved soft indicators, no hard rule. Pay normally;
//          a person reviews after payment. Three or more stay amber unless an
//          approved combination rule says otherwise.
//   GREEN  every required check ran and nothing was flagged.
//   NOT FULLY ASSESSED  a required check could not run (missing data, a source
//          that is unavailable or only simulated). Never green, never red.

import { sha256Hex } from '../vault';
import { saIdChecksumValid } from '../docForensics';
import { productTerms, ruleApplies, ruleCounts, type RuleCatalogue, type RuleDef } from './catalogue';

/** True when a name plainly reads as a funeral parlour (raw name — the provider normaliser strips these trade words, so it cannot answer this). Local on purpose: this module must keep importing nothing whose path reads as a model or AI client (routing.test.ts). */
const looksLikeFuneralParlour = (name: string | undefined): boolean => /\b(funeral|parlour|parlor|undertaker|memorial)\b/i.test((name ?? '').trim());
import type {
  Assessment, BookPolicy, CheckResult, CheckStatus, EvidenceRef, Fact, PolicyBook, RecommendedRoute, RouteLight, RoutingFacts,
} from './types';

const usable = (f: Fact<unknown> | undefined) => !!f && f.value !== null && f.value !== undefined && (f.source === 'insurer_record' || f.source === 'live_verification');
const simulatedOrGone = (f: Fact<unknown> | undefined) => !!f && (f.source === 'simulated' || f.source === 'unavailable');

const normBank = (v: string) => v.replace(/\D/g, '');
const normPhone = (v: string) => { const d = v.replace(/\D/g, ''); return d.startsWith('27') && d.length === 11 ? `0${d.slice(2)}` : d; };
const normText = (v: string) => v.trim().toLowerCase().replace(/\s+/g, ' ');
const normAddress = (v: string) => v.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;
export function addMonths(iso: string, months: number): string | null {
  const m = ISO.exec(iso);
  if (!m) return null;
  const y = Number(m[1]); const mo = Number(m[2]) - 1 + months; const d = Number(m[3]);
  const ty = y + Math.floor(mo / 12); const tm = ((mo % 12) + 12) % 12;
  const last = new Date(Date.UTC(ty, tm + 1, 0)).getUTCDate();
  return new Date(Date.UTC(ty, tm, Math.min(d, last))).toISOString().slice(0, 10);
}
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
const later = (a: string, b: string) => (a >= b ? a : b);

function base(r: RuleDef): CheckResult {
  return {
    rule_id: r.rule_id, rule_name: r.name, kind: r.kind, family: r.family, status: 'not_performed', counted: false,
    detail: '', evidence: [], related_policies: [], missing: [], simulated: false, exemption_applied: null, not_counted_reason: null,
    required_verification: null,
  };
}

const factLabel: Record<string, string> = {
  bank_account: 'bank account', phone: 'phone number', beneficiary_id: 'beneficiary', email: 'email address', physical_address: 'physical address', commencement_date: 'commencement date',
  cover_effective_date: 'cover effective date', death_date: 'date of death', death_type: 'type of death (natural or unnatural)',
  reinstatement_date: 'lapse and reinstatement history', waiting_period_exception: 'waiting-period exceptions on file',
};

// ---- H-01 and S-08: shared bank account, phone or beneficiary --------------
export type Shared = { field: 'bank_account' | 'phone' | 'beneficiary_id' | 'email' | 'physical_address'; policy: BookPolicy };
// bank_account, phone and beneficiary_id are the required shared fields; email and physical address
// (claim-form Section A) match across policies when present on both sides and never block a check.
const SHARED_KEYS: Array<[Shared['field'], (v: string) => string]> = [['bank_account', normBank], ['phone', normPhone], ['beneficiary_id', normText], ['email', normText], ['physical_address', normAddress]];

// Speed (17 Dec 2026 load test): every claim used to walk the whole policy book, so the claim-routing
// overview took 2 s on a 5,000-claim book and 5.4 s once bank accounts and phones were on it, growing
// with the square of the book. The book is now indexed once (normalised value -> policies, and
// policy -> position), in book order, so every answer is the same as the full walk
// (src/lib/engine/routing/assessSpeed.test.ts compares them).
type BookIndex = { policies: BookPolicy[]; length: number; byValue: Record<Shared['field'], Map<string, BookPolicy[]>>; positions: Map<string, number[]> };
const bookIndexes = new WeakMap<PolicyBook, BookIndex>();
function indexOf(book: PolicyBook): BookIndex {
  const known = bookIndexes.get(book);
  if (known && known.policies === book.policies && known.length === book.policies.length) return known;
  const byValue: Record<Shared['field'], Map<string, BookPolicy[]>> = { bank_account: new Map(), phone: new Map(), beneficiary_id: new Map(), email: new Map(), physical_address: new Map() };
  const positions = new Map<string, number[]>();
  book.policies.forEach((p, i) => {
    const at = positions.get(p.policy_ref); if (at) at.push(i); else positions.set(p.policy_ref, [i]);
    for (const [field, norm] of SHARED_KEYS) {
      const theirs = p[field];
      if (!theirs) continue;
      const key = norm(theirs);
      if (!key) continue; // a claim's own value is never empty here, so an empty key can never match
      const list = byValue[field].get(key); if (list) list.push(p); else byValue[field].set(key, [p]);
    }
  });
  const idx = { policies: book.policies, length: book.policies.length, byValue, positions };
  bookIndexes.set(book, idx);
  return idx;
}

/**
 * Every other policy in the book sharing this claim's bank account, phone or beneficiary, in book order.
 * Exported read-only for the Supporting Evidence panel (server/findingEvidence.ts), so the panel lists
 * exactly the matches H-01 used. Calling it changes nothing.
 */
export function sharedMatches(f: RoutingFacts, book: PolicyBook): Shared[] {
  const out: Shared[] = [];
  const idx = indexOf(book);
  for (const [field, norm] of SHARED_KEYS) {
    const fact = f[field];
    if (!fact || !usable(fact)) continue;
    const mine = norm(String(fact.value));
    if (!mine) continue;
    for (const p of idx.byValue[field].get(mine) ?? []) if (p.policy_ref !== f.policy_ref) out.push({ field, policy: p });
  }
  return out;
}

/** The book entries any check relates to, in book order (same as filtering the whole book). */
function policiesUsed(book: PolicyBook, checks: CheckResult[]): BookPolicy[] {
  const idx = indexOf(book);
  const at: number[] = [];
  for (const ref of new Set(checks.flatMap((c) => c.related_policies))) at.push(...(idx.positions.get(ref) ?? []));
  return at.sort((a, b) => a - b).map((i) => book.policies[i]);
}

function evalShared(r: RuleDef, f: RoutingFacts, book: PolicyBook, mode: 'hard' | 'soft'): CheckResult {
  const res = base(r);
  const fields = ['bank_account', 'phone', 'beneficiary_id'] as const;
  if (book.source !== 'insurer_record' && book.source !== 'live_verification') {
    res.status = 'source_unavailable'; res.simulated = book.source === 'simulated';
    res.missing = ['policy_book'];
    res.detail = book.source === 'simulated' ? 'The policy book used for matching is simulated, so shared details were not checked.' : 'The insurer\'s policy book is unavailable, so shared details across policies were not checked.';
    return res;
  }
  const matches = sharedMatches(f, book);
  const linkFor = (ref: string) => f.declared_links.find((l) => l.policy_ref === ref);
  // Section C/D scheme funeral-parlour safeguard (pilot scope, Dec 2026): the
  // claim's own beneficiary is a funeral parlour named in Section C/D of the
  // nomination on file, and the matching policy names the same parlour — so the
  // shared bank account or beneficiary value belongs to the parlour's own
  // scheme payout, not to two unrelated households. The innocent explanation is
  // recorded as the exemption below. Anything else that matches (a different
  // counterparty, a shared phone, another pattern) still flags exactly as
  // before, and no other rule is touched.
  const section = String(f.beneficiary_section?.value ?? '').toUpperCase();
  const parlourOnFile = looksLikeFuneralParlour(String(f.beneficiary_id?.value ?? ''));
  const schemeParlour = (m: Shared): boolean => {
    if (!parlourOnFile || (section !== 'C' && section !== 'D')) return false;
    if (m.field !== 'beneficiary_id' && m.field !== 'bank_account') return false;
    const theirs = String(m.policy.beneficiary_id ?? '');
    return Boolean(theirs) && looksLikeFuneralParlour(theirs) && normText(theirs) === normText(String(f.beneficiary_id.value ?? ''));
  };
  const parlourExempt = matches.filter(schemeParlour);
  const unexplained = matches.filter((m) => !linkFor(m.policy.policy_ref) && !parlourExempt.includes(m));
  const toConfirm = matches.filter((m) => !parlourExempt.includes(m) && (() => { const l = linkFor(m.policy.policy_ref); return l && !l.verified; })());
  const exempt = matches.filter((m) => linkFor(m.policy.policy_ref)?.verified || parlourExempt.includes(m));
  const missing = fields.filter((k) => !usable(f[k]));
  const simulatedField = fields.some((k) => f[k]?.source === 'simulated');
  const hits = mode === 'hard' ? unexplained : toConfirm;
  const label = (m: Shared) => `${factLabel[m.field]} also on policy ${m.policy.policy_ref}`;
  if (hits.length) {
    // Source-linked both sides: the claim's own value and every matching policy must point to a record.
    const ownRefs = [...new Set(hits.map((m) => f[m.field]?.evidence_ref).filter(Boolean))] as string[];
    const unlinked = hits.filter((m) => !f[m.field]?.evidence_ref || !m.policy.evidence_ref);
    res.related_policies = [...new Set(hits.map((m) => m.policy.policy_ref))];
    res.evidence = [
      ...ownRefs.map((ref) => ({ ref, label: `This claim's record (${f.claim_ref})` })),
      ...hits.filter((m) => m.policy.evidence_ref).map((m) => ({ ref: m.policy.evidence_ref, label: label(m) })),
    ];
    if (unlinked.length) {
      res.status = 'incomplete';
      res.detail = `A shared ${factLabel[unlinked[0].field]} was found, but it is not linked to a source record on both sides, so it cannot count. Link the source records and reassess.`;
      res.missing = ['source_link'];
      return res;
    }
    res.status = 'done_flag';
    const kinds = [...new Set(hits.map((m) => factLabel[m.field]))].join(', ');
    if (mode === 'hard') {
      res.detail = `The same ${kinds} appears on ${res.related_policies.length + 1} policies (${[f.policy_ref, ...res.related_policies].join(', ')}) with no verified relationship that explains it. Families, representatives, parlours and group schemes share details lawfully, so a person checks before payout.`;
      res.required_verification = 'Confirm who holds the shared detail and how each policyholder is related to them, from independent sources, before payout.';
    } else {
      const kindsDeclared = [...new Set(hits.map((m) => linkFor(m.policy.policy_ref)!.kind.replace('_', ' ')))].join(', ');
      res.detail = `The same ${kinds} is shared with ${res.related_policies.join(', ')}. A ${kindsDeclared} relationship is declared but not yet verified. Pay normally and confirm the relationship after payment.`;
      res.required_verification = 'Confirm the declared relationship after payment.';
    }
    if (missing.length) res.missing = missing.slice();
    return res;
  }
  if (exempt.length && mode === 'hard') {
    const linked = exempt.filter((m) => linkFor(m.policy.policy_ref));
    const viaLink = [...new Set(linked.map((m) => linkFor(m.policy.policy_ref)!.kind.replace('_', ' ')))];
    const viaParlour = parlourExempt.some((m) => exempt.includes(m));
    res.exemption_applied = [
      viaLink.length ? `Verified ${viaLink.join(', ')} relationship with ${[...new Set(linked.map((m) => m.policy.policy_ref))].join(', ')}` : '',
      viaParlour ? 'Section C/D funeral-parlour beneficiary on file: the shared detail belongs to the parlour itself, not two households' : '',
    ].filter(Boolean).join('; ');
  }
  if (missing.length && mode === 'hard') {
    res.status = simulatedField ? 'source_unavailable' : 'info_missing';
    res.simulated = simulatedField;
    res.missing = missing.slice();
    res.detail = `Shared details could not be fully checked: the claim has no usable ${missing.map((m) => factLabel[m]).join(', ')}${simulatedField ? ' (simulated values never count)' : ''}.`;
    return res;
  }
  res.status = 'done_no_flag';
  res.detail = mode === 'hard'
    ? (res.exemption_applied ? `Shared details found, explained by a ${res.exemption_applied}. Nothing flagged.` : 'No bank account, phone, beneficiary, email or address on this claim appears on another policy in the insurer\'s book.')
    : 'No shared details with a relationship still to confirm.';
  return res;
}

// ---- H-02: natural death inside the product's verified waiting period ------
function evalWaiting(r: RuleDef, f: RoutingFacts, cat: RuleCatalogue): CheckResult {
  const res = base(r);
  const terms = productTerms(cat, f.product_code);
  if (!f.product_code) { res.status = 'info_missing'; res.missing = ['product']; res.detail = 'The claim has no product code, so the waiting period cannot be checked. ClaimTrace never assumes a generic waiting period.'; return res; }
  if (!terms) { res.status = 'info_missing'; res.missing = ['product_terms']; res.detail = `Product ${f.product_code} has no terms in the catalogue, so the waiting period cannot be checked. ClaimTrace never invents terms.`; return res; }
  if (!terms.terms_verified) { res.status = 'incomplete'; res.missing = ['product_terms_verified']; res.detail = `Product ${terms.product_code} terms are on file but not verified (${terms.terms_source}), so the waiting period cannot be applied.`; return res; }
  const needed = ['commencement_date', 'cover_effective_date', 'death_date', 'death_type', 'waiting_period_exception'] as const;
  const missing: string[] = needed.filter((k) => !usable(f[k]));
  // Reinstatement: null with an insurer record means "never lapsed"; anything else must be usable.
  const reinstOk = f.reinstatement_date && (f.reinstatement_date.source === 'insurer_record' || f.reinstatement_date.source === 'live_verification');
  if (!reinstOk) missing.push('reinstatement_date');
  if (missing.length) {
    const sim = [...needed, 'reinstatement_date' as const].some((k) => simulatedOrGone(f[k]));
    res.status = sim ? 'source_unavailable' : 'info_missing';
    res.simulated = [...needed, 'reinstatement_date' as const].some((k) => f[k]?.source === 'simulated');
    res.missing = missing;
    res.detail = `Waiting period not checked: ${missing.map((m) => factLabel[m] ?? m).join(', ')} ${missing.length > 1 ? 'are' : 'is'} missing${sim ? ' or only simulated/unavailable' : ''}. The policy month alone is never enough.`;
    return res;
  }
  const commencement = String(f.commencement_date.value); const effective = String(f.cover_effective_date.value);
  const death = String(f.death_date.value); const type = f.death_type.value;
  res.evidence = [f.commencement_date, f.cover_effective_date, f.death_date, f.death_type].filter((x) => x.evidence_ref).map((x) => ({ ref: x.evidence_ref!, label: 'Insurer record' }));
  res.evidence.push({ ref: `catalogue:${terms.product_code}:v${terms.version}`, label: `${terms.name} terms (${terms.terms_source})` });
  if (![commencement, effective, death].every((d) => ISO.test(d))) { res.status = 'incomplete'; res.missing = ['date_format']; res.detail = 'A date on the claim is not a full calendar date, so the waiting period cannot be worked out.'; return res; }
  if (type === 'undetermined') { res.status = 'incomplete'; res.missing = ['death_type']; res.detail = 'The type of death is still undetermined, so the waiting period cannot be applied yet.'; return res; }
  if (type === 'unnatural') { res.status = 'done_no_flag'; res.exemption_applied = 'Unnatural death: covered from the start'; res.detail = `Unnatural death. ${terms.name} has an accidental-death waiting period of ${terms.accidental_death_waiting_months} months, so nothing is flagged.`; return res; }
  let start = later(commencement, effective);
  const reinst = f.reinstatement_date.value;
  if (reinst && terms.reinstatement_restarts_waiting) start = later(start, String(reinst));
  if (death < start) { res.status = 'incomplete'; res.missing = ['dates_conflict']; res.detail = `The date of death (${death}) is before the cover start (${start}). That is a data question for a person, not a waiting-period finding.`; return res; }
  const end = addMonths(start, terms.natural_death_waiting_months)!;
  const inside = death < end;
  if (inside && f.waiting_period_exception.value === true) {
    res.status = 'done_no_flag'; res.exemption_applied = terms.exceptions[0] ?? 'Waiting-period exception on file';
    res.detail = `Natural death inside the ${terms.natural_death_waiting_months}-month waiting period, but an exception is on file (${res.exemption_applied}). Nothing flagged.`;
    return res;
  }
  if (!inside) {
    res.status = 'done_no_flag';
    res.detail = `Natural death on ${death}, ${daysBetween(start, death)} days after cover started on ${start}. ${terms.name}'s verified ${terms.natural_death_waiting_months}-month waiting period ended on ${end}.`;
    return res;
  }
  res.status = 'done_flag';
  res.detail = `Natural death on ${death}, ${daysBetween(start, death)} days after cover started on ${start}${reinst && terms.reinstatement_restarts_waiting ? ` (reinstated ${reinst}, which restarts the waiting period under these terms)` : ''}. ${terms.name}'s verified terms set a ${terms.natural_death_waiting_months}-month waiting period for natural death, ending ${end}. No exception is on file.`;
  res.required_verification = 'Confirm the dates against the policy schedule and premium history, and the type of death against the death notification, before payout.';
  return res;
}

// ---- Soft indicators from the claim's own fields ---------------------------
function evalBool(r: RuleDef, fact: Fact<boolean> | undefined, flagged: string, clear: string, verification: string): CheckResult {
  const res = base(r);
  if (!fact) { res.status = 'not_performed'; res.detail = 'This claim has no field for this check.'; return res; }
  if (simulatedOrGone(fact)) { res.status = 'source_unavailable'; res.simulated = fact.source === 'simulated'; res.detail = fact.source === 'simulated' ? 'Simulated result: never shown as verified and never counted.' : 'Source unavailable.'; return res; }
  if (fact.value === null) { res.status = 'info_missing'; res.missing = [r.completeness_facts[0]]; res.detail = 'The field is empty on this claim.'; return res; }
  res.status = fact.value ? 'done_flag' : 'done_no_flag';
  res.detail = fact.value ? flagged : clear;
  if (fact.value) { res.required_verification = verification; if (fact.evidence_ref) res.evidence = [{ ref: fact.evidence_ref, label: 'Insurer record' }]; }
  return res;
}

function evalSoft(r: RuleDef, f: RoutingFacts): CheckResult {
  switch (r.rule_id) {
    case 'S-01': {
      const res = base(r); const fact = f.document_inconsistencies;
      // Record-fact inconsistencies, independent of attached documents (master reference rows 5/15):
      // a deceased ID number that fails its check digit, and a claim amount above the sum assured.
      const extras: Array<{ summary: string; evidence_ref: string }> = [];
      if (usable(f.deceased_id)) {
        const digits = String(f.deceased_id!.value).replace(/\D/g, '');
        if (digits && !saIdChecksumValid(digits)) {
          extras.push({
            summary: 'Deceased ID number fails its check digit.',
            evidence_ref: f.deceased_id!.evidence_ref ?? `claims_preview:${f.claim_ref}#identity-document`,
          });
        }
      }
      if (usable(f.sum_assured_cents) && f.amount_cents > Number(f.sum_assured_cents!.value)) {
        extras.push({
          summary: 'Claim amount exceeds the sum assured on the policy schedule.',
          evidence_ref: f.sum_assured_cents!.evidence_ref ?? `claims_preview:${f.claim_ref}#policy-schedule`,
        });
      }
      if (!fact) {
        if (extras.length) {
          res.status = 'done_flag';
          res.detail = `${extras.length} document inconsistenc${extras.length === 1 ? 'y' : 'ies'}: ${extras.map((d) => d.summary).join('; ')}.`;
          res.evidence = extras.map((d) => ({ ref: d.evidence_ref, label: d.summary }));
          res.required_verification = 'Compare the documents with the originals after payment; most inconsistencies are capture errors.';
          return res;
        }
        // Nothing was compared. Which of the two situations this is decides whether
        // the claim can be assessed at all, so it is said, never passed over.
        const docs = f.documents_supplied;
        if (docs && docs.value && docs.value > 0) {
          res.status = 'not_performed';
          res.detail = `${docs.value} document${docs.value === 1 ? '' : 's'} on file, but the claim form and death notification needed for this comparison are not among the attached documents. Nothing was compared.`;
          return res;
        }
        res.status = 'source_unavailable';
        res.missing = ['documents'];
        res.detail = 'No document was supplied with this claim, so the document check could not run.';
        return res;
      }
      if (simulatedOrGone(fact)) { res.status = 'source_unavailable'; res.simulated = fact.source === 'simulated'; res.detail = 'Document check source unavailable or simulated; never counted.'; return res; }
      const list = [...(fact.value ?? []), ...extras];
      res.status = list.length ? 'done_flag' : 'done_no_flag';
      res.detail = list.length ? `${list.length} document inconsistenc${list.length === 1 ? 'y' : 'ies'}: ${list.map((d) => d.summary).join('; ')}.` : 'The documents on file agree with each other.';
      res.evidence = list.map((d) => ({ ref: d.evidence_ref, label: d.summary }));
      if (list.length) res.required_verification = 'Compare the documents with the originals after payment; most inconsistencies are capture errors.';
      return res;
    }
    case 'S-02': return evalBool(r, f.word_of_mouth_report, 'The death notification records the death as reported by word of mouth.', 'Death not reported by word of mouth.', 'Confirm the death with the registering office or the funeral parlour.');
    case 'S-03': {
      const res = base(r); const fact = f.late_registration_days;
      if (!fact) { res.detail = 'No registration delay recorded.'; return res; }
      if (simulatedOrGone(fact)) { res.status = 'source_unavailable'; res.simulated = fact.source === 'simulated'; res.detail = 'Registration source unavailable or simulated; never counted.'; return res; }
      if (fact.value === null) { res.status = 'info_missing'; res.missing = ['late_registration_days']; res.detail = 'Registration date not recorded.'; return res; }
      const late = fact.value > 30;
      res.status = late ? 'done_flag' : 'done_no_flag';
      res.detail = late ? `The death was registered ${fact.value} days after it happened (proposed threshold 30 days, illustrative).` : `Registered ${fact.value} days after the death.`;
      if (late) { res.required_verification = 'Ask why registration took long; rural and cross-border delays are common.'; if (fact.evidence_ref) res.evidence = [{ ref: fact.evidence_ref, label: 'Registration record' }]; }
      return res;
    }
    case 'S-04': return evalBool(r, f.registration_office_outlier, 'The registration office is unusual for this claim.', 'Registration office is usual.', 'Confirm the registration with the office.');
    case 'S-05': {
      const fact = f.certifier_cluster;
      const asBool: Fact<boolean> | undefined = fact ? { value: fact.value === null ? (fact.source === 'insurer_record' ? false : null) : true, source: fact.source, evidence_ref: fact.evidence_ref } : undefined;
      const clustered = evalBool(r, asBool, `The certifying doctor belongs to cluster ${fact?.value ?? ''} in the book.`, 'Certifying doctor not shared with a cluster of claims.', 'Confirm the certificate with the practice.');
      // Geography (TR4716 medical cross-check): a certifying doctor whose practice province is far
      // from the province of death is an anomaly on its own, cluster or not. Both provinces must be
      // usable insurer records; a missing province never flags.
      const docProv = f.certifier_province; const deathProv = f.death_province;
      const provUsable = (x?: Fact<string>) => Boolean(x?.value?.trim()) && (x!.source === 'insurer_record' || x!.source === 'live_verification');
      if (provUsable(docProv) && provUsable(deathProv) && normText(String(docProv!.value)) !== normText(String(deathProv!.value))) {
        const res = base(r);
        res.status = 'done_flag';
        res.detail = `The certifying doctor's practice province (${String(docProv!.value).trim()}) differs from the province of death (${String(deathProv!.value).trim()}).`;
        res.required_verification = 'Confirm the certificate with the practice and the registering office; a doctor far from the place of death needs an innocent explanation.';
        res.evidence = [docProv, deathProv].filter((x) => x!.evidence_ref).map((x) => ({ ref: x!.evidence_ref!, label: 'Insurer record' }));
        if (fact?.evidence_ref && fact.value) res.evidence.push({ ref: fact.evidence_ref, label: 'Medical certificate' });
        return res;
      }
      if (clustered.status === 'done_flag') {
        const size = f.certifier_cluster_size?.value;
        if (size && size > 1) clustered.detail += ` The doctor appears on ${size} claims in the book.`;
      }
      return clustered;
    }
    case 'S-06': return evalBool(r, f.agent_pattern, 'The selling agent shows an unusual pattern of early claims or lapses.', 'No agent pattern.', 'Look at the agent\'s recent book after payment.');
    case 'S-07': return evalBool(r, f.living_person_signal, 'A record suggests the person may still be active after the date of death.', 'No living-person signal.', 'Check the activity record; family members often use a shared account.');
    case 'S-09': {
      const res = base(r); const fact = f.bank_verification;
      if (!fact) { res.detail = 'No bank account verification was requested for this claim.'; return res; }
      if (fact.source !== 'live_verification') {
        res.status = 'source_unavailable'; res.simulated = fact.source === 'simulated';
        res.detail = fact.source === 'simulated' ? `Bank account verification (AVS-R) is simulated in ClaimTrace. The simulated result "${fact.value}" is never shown as verified and never counted.` : 'Bank account verification source unavailable.';
        return res;
      }
      if (fact.value === 'unverified' || fact.value === null) { res.status = 'incomplete'; res.detail = 'A live bank verification was requested but has not returned.'; return res; }
      res.status = fact.value === 'mismatch' ? 'done_flag' : 'done_no_flag';
      res.detail = fact.value === 'mismatch' ? 'Live bank verification: the account holder does not match.' : 'Live bank verification: account holder matches.';
      if (fact.value === 'mismatch') { res.required_verification = 'Confirm the account holder with the bank after payment.'; if (fact.evidence_ref) res.evidence = [{ ref: fact.evidence_ref, label: 'Bank verification response' }]; }
      return res;
    }
    default: { const res = base(r); res.detail = 'No evaluator for this rule; it was not run.'; return res; }
  }
}

const DONE: CheckStatus[] = ['done_no_flag', 'done_flag'];

export function assessClaim(f: RoutingFacts, book: PolicyBook, cat: RuleCatalogue): Assessment {
  const checks: CheckResult[] = [];
  for (const r of cat.rules) {
    if (r.kind === 'combination') continue;
    let res: CheckResult;
    if (!r.enabled) { res = base(r); res.detail = 'Rule switched off in the catalogue.'; }
    else if (!ruleApplies(r, f.product_code)) { res = base(r); res.detail = 'Rule does not apply to this product.'; }
    else if (r.rule_id === 'H-01') res = evalShared(r, f, book, 'hard');
    else if (r.rule_id === 'S-08') res = evalShared(r, f, book, 'soft');
    else if (r.rule_id === 'H-02') res = evalWaiting(r, f, cat);
    else if (r.rule_id === 'H-03') {
      // D1: the living-person signal holds before payout. Same fact as S-07;
      // the hard finding absorbs the soft one (same family), so it counts once.
      res = evalBool(r, f.living_person_signal, 'A record suggests the person may still be active after the date of death. Hold this claim for a person to check before payout.', 'No living-person signal.', 'Check the activity record against an authorised source before payout; family members often use a shared account.');
    }
    else res = evalSoft(r, f);
    if (res.status === 'done_flag' && r.approval.status !== 'approved') res.not_counted_reason = 'Proposed rule, not approved: shown, never counted.';
    checks.push(res);
  }
  const ruleOf = (c: CheckResult) => cat.rules.find((r) => r.rule_id === c.rule_id)!;
  const countable = (c: CheckResult) => c.status === 'done_flag' && ruleCounts(ruleOf(c));
  // Hard findings first; they absorb soft findings from the same family (no double counting).
  const hard = checks.filter((c) => c.kind === 'hard' && countable(c));
  for (const c of hard) c.counted = true;
  const hardFamilies = new Set(hard.map((c) => c.family));
  const seenFamily = new Set<string>();
  for (const c of checks.filter((x) => x.kind === 'soft' && countable(x))) {
    if (hardFamilies.has(c.family)) { c.not_counted_reason = `Related to hard rule ${hard.find((h) => h.family === c.family)!.rule_id}; not counted twice.`; continue; }
    if (seenFamily.has(c.family)) { c.not_counted_reason = `Same source as another counted indicator (${c.family.replace('_', ' ')}); not counted twice.`; continue; }
    seenFamily.add(c.family); c.counted = true;
  }
  const soft = checks.filter((c) => c.kind === 'soft' && c.counted);
  // Combination rules: only an approved and enabled one can lift amber to red.
  let comboRed: string | null = null;
  for (const r of cat.rules.filter((x) => x.kind === 'combination')) {
    const res = base(r);
    const would = soft.length >= 3;
    if (!r.enabled || r.approval.status !== 'approved') {
      res.detail = would ? `${soft.length} soft indicators would meet this proposed combination, but it is not approved, so the claim stays amber.` : 'Not approved; never counted.';
      res.not_counted_reason = would ? 'Combination rule not approved.' : null;
      res.status = r.enabled ? (would ? 'done_flag' : 'done_no_flag') : 'not_performed';
    } else {
      res.status = would ? 'done_flag' : 'done_no_flag';
      res.counted = would;
      res.detail = would ? `${soft.length} independent soft indicators meet approved combination rule ${r.rule_id}.` : 'Fewer than three independent soft indicators.';
      if (would) comboRed = r.rule_id;
    }
    checks.push(res);
  }
  // Gaps: a required check that did not finish, or ANY counted check that was
  // attempted on this claim but met a simulated or unavailable source. A
  // simulated verification is never a pass, so it can never leave a claim green.
  const requiredGaps = checks.filter((c) => {
    const r = ruleOf(c);
    if (r.kind === 'combination' || !ruleCounts(r) || !ruleApplies(r, f.product_code)) return false;
    // An OPTIONAL check this environment can only simulate was not performed on
    // the claim. It is recorded and shown as "simulated, not verified" and it
    // decides nothing in either direction. A REQUIRED check is different: if its
    // source was only simulated, the claim's own facts are unverified and the
    // claim stays unassessed. A source that is genuinely unavailable, or a check
    // that started and could not finish, still leaves the claim unassessed.
    if (c.simulated && r.completeness_requirement !== 'required') return false;
    if (r.completeness_requirement === 'required') return !DONE.includes(c.status);
    return c.status === 'source_unavailable' || c.status === 'incomplete';
  });
  const completeness = requiredGaps.length ? 'not_fully_assessed' : 'complete';
  const light: RouteLight = hard.length || comboRed ? 'red' : soft.length ? 'amber' : completeness === 'complete' ? 'green' : 'not_assessed';
  const route: RecommendedRoute = light === 'red' ? 'pre_payout_review' : light === 'amber' ? 'post_payment_review' : light === 'green' ? 'normal_process' : 'check_data';
  const bookUsed = policiesUsed(book, checks);
  // Only the book entries that matched go into the hash, so an unrelated new policy does not churn every assessment.
  const hashInput = JSON.stringify({ f, book: { source: book.source, used: bookUsed }, cat: [cat.catalogue_id, cat.version] });
  return {
    claim_ref: f.claim_ref, policy_ref: f.policy_ref, amount_cents: f.amount_cents,
    light, completeness, recommended_route: route,
    also_check_data: completeness === 'not_fully_assessed' && (light === 'red' || light === 'amber'),
    checks,
    counted_hard: [...hard.map((c) => c.rule_id), ...(comboRed ? [comboRed] : [])],
    counted_soft: soft.map((c) => c.rule_id),
    catalogue_id: cat.catalogue_id, catalogue_version: cat.version,
    inputs_sha256: sha256Hex(hashInput),
    engine: 'deterministic_rules', synthetic: true,
  };
}

/** Evidence across counted findings, for review records. */
export function countedEvidence(a: Assessment): EvidenceRef[] {
  const seen = new Set<string>();
  return a.checks.filter((c) => c.counted).flatMap((c) => c.evidence).filter((e) => (seen.has(e.ref) ? false : (seen.add(e.ref), true)));
}
