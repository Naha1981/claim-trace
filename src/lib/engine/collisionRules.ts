// Collision rules (Fraud Network Investigation, Phase 2).
//
// Finds where claims meet: the same doctor, parlour, agent, bank account,
// phone, address or payer across claims. Each result is a LEAD for a person to
// check, never a finding of wrongdoing.
//
// Rules held here:
// * Rates, not presence. Doctors, parlours, agents and office-doctor pairs are
//   compared with peers in the same province (all areas when too few peers),
//   using the lower bound of a 95% Wilson interval so small numbers do not
//   flag. Shared contact points are compared with the book's own baseline.
// * Every lead carries the matched fields with their source, the date checked,
//   an identity-match confidence (separate from the strength of the pattern),
//   and the most likely innocent explanation.
// * Very few patterns may hold a payment. Everything else stays in the 4-hour
//   lane: the payment carries on while someone looks.
// * Thresholds are illustrative until set on the insurer's own past claims.
// * The insurer's own book only. Other insurers' claims need a shared feed
//   (see CROSS_INSURER_FEEDS, off), never pooled data.
//
// Pure: one engine for a look-back file (rows in memory) and for a stored book
// (party tokens from PostgreSQL). Party keys are opaque strings.
import { normaliseName, partiesFromRow, type PartyDraft } from './partyCards';
import { normaliseProviderName } from './claimDataChecks';
import type { ClaimRow } from './leakageEngine';

export type NetParty = { role: string; kind: string; key: string; label: string; source: string; local: boolean; confidence: number };

export type NetClaim = {
  ref: string;
  /** Policy key (number or token); '' when unknown. */
  policy: string;
  death: string | null;
  inception: string | null;
  registered: string | null;
  province: string;
  /** Province where the death happened (place of death); '' or missing when the file has no such column. */
  death_province?: string;
  office: string;
  /** Claimant link signals found at capture: policyholder, beneficiary, surname, family_relationship, household. Null when not checkable. */
  link: string[] | null;
  /** True when the informant is the funeral parlour on the claim; null when no informant was given. */
  parlour_informant: boolean | null;
  parties: NetParty[];
};

export const RULE_IDS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'j', 'k', 'l', 'm'] as const;
export type RuleId = (typeof RULE_IDS)[number];

type ParamSpec = { value: number; min: number; max: number; label: string };
export type RuleSpec = {
  id: RuleId;
  label: string;
  /** What has to be in the file for the rule to run. */
  needs: string;
  innocent: string;
  next_check: string;
  params: Record<string, ParamSpec>;
};

/** Defaults are illustrative, not calibrated: set them on the insurer's own past claims. */
export const RULES: Record<RuleId, RuleSpec> = {
  a: {
    id: 'a', label: 'Same deceased on more than one claim',
    needs: 'ID number of the deceased',
    innocent: 'Several policies on one life are allowed, and different relatives often each take cover on a parent.',
    next_check: 'Confirm each policy is separate and valid, and that no payment is made twice on one policy.',
    params: {
      minPolicies: { value: 3, min: 2, max: 20, label: 'Lead when one life is claimed on this many separate policies' },
      holdOnSamePolicy: { value: 1, min: 0, max: 1, label: 'Hold when two claims share one policy (1 = yes)' },
    },
  },
  b: {
    id: 'b', label: 'Doctor with a high early-claim rate against peers',
    needs: 'doctor, date of death and policy start date',
    innocent: 'Hospital, hospice and district doctors certify many deaths, often of older people who took cover recently.',
    next_check: 'Check the doctor on the HPCSA register and compare a sample of death notices with hospital records.',
    params: {
      earlyDays: { value: 365, min: 30, max: 1095, label: 'Early claim: death within this many days of policy start' },
      minClaims: { value: 8, min: 3, max: 500, label: 'Fewest claims before a doctor is rated' },
      minEvents: { value: 3, min: 1, max: 100, label: 'Fewest early claims before a lead' },
      multiple: { value: 2, min: 1.2, max: 20, label: 'Lowest rate as a multiple of peers' },
    },
  },
  c: {
    id: 'c', label: 'Funeral parlour as informant, or outside its area, against peers',
    needs: 'funeral parlour, plus informant or province',
    innocent: 'Families often ask the parlour to register the death, and burial at the family home in another province is common.',
    next_check: 'Ask the families who reported the death; check the parlour against the NFDA / undertaker lists.',
    params: {
      minClaims: { value: 8, min: 3, max: 500, label: 'Fewest claims before a parlour is rated' },
      minEvents: { value: 3, min: 1, max: 100, label: 'Fewest matching claims before a lead' },
      multiple: { value: 2, min: 1.2, max: 20, label: 'Lowest rate as a multiple of peers' },
    },
  },
  d: {
    id: 'd', label: 'Same bank account, phone or e-mail across unrelated households',
    needs: 'bank account, phone or e-mail',
    innocent: 'A relative or neighbour often receives a payout for a family without a bank account, and a parlour receives ceded benefits.',
    next_check: 'Confirm the account holder and their link to each claimant; call each claimant on a number from the policy file.',
    params: {
      minHouseholds: { value: 2, min: 2, max: 50, label: 'Fewest unrelated households before a lead' },
      holdMinHouseholds: { value: 3, min: 0, max: 50, label: 'Hold a payment when one bank account serves this many households (0 = never)' },
    },
  },
  e: {
    id: 'e', label: 'Same address across unrelated households, above the book baseline',
    needs: 'address',
    innocent: 'Flats, hostels, care homes, farms and shared postal addresses put unrelated families at one address.',
    next_check: 'Look up the address type (flat, hostel, PO box, business) and confirm where each claimant lives.',
    params: {
      minHouseholds: { value: 3, min: 2, max: 100, label: 'Fewest unrelated households before a lead' },
      percentile: { value: 99, min: 80, max: 100, label: 'Also above this percentile of the book' },
    },
  },
  f: {
    id: 'f', label: 'One policyholder paying on many lives, above the book baseline',
    needs: 'policyholder ID number and the deceased',
    innocent: 'A breadwinner often pays cover for parents, in-laws and grandparents; a burial society or employer pays for members.',
    next_check: 'Confirm the policyholder\'s insurable interest in each life and who paid the premiums.',
    params: {
      minLives: { value: 4, min: 2, max: 100, label: 'Fewest lives before a lead' },
      percentile: { value: 99, min: 80, max: 100, label: 'Also above this percentile of the book' },
    },
  },
  g: {
    id: 'g', label: 'Claimant with no recorded link to the deceased',
    needs: 'claimant and deceased names',
    innocent: 'Claimants are often relatives with another surname (married or extended family), or a friend or church member who paid for the funeral.',
    next_check: 'Ask the claimant for their relationship and a supporting document (affidavit, birth or marriage record).',
    params: {
      maxBookShare: { value: 0.15, min: 0.01, max: 1, label: 'Skip when this share of the book has no link (the file lacks the fields)' },
    },
  },
  h: {
    id: 'h', label: 'Agent with claims bunched just after the waiting period, against peers',
    needs: 'agent, date of death and policy start date',
    innocent: 'Agents selling to older clients see more claims soon after cover starts; a product launch bunches start dates.',
    next_check: 'Review the agent\'s sales calls and application forms for the bunched policies.',
    params: {
      waitingDays: { value: 180, min: 0, max: 730, label: 'Waiting period in days' },
      windowDays: { value: 90, min: 7, max: 365, label: 'Window after the waiting period, in days' },
      minClaims: { value: 5, min: 3, max: 500, label: 'Fewest claims before an agent is rated' },
      minEvents: { value: 3, min: 1, max: 100, label: 'Fewest bunched claims before a lead' },
      multiple: { value: 2, min: 1.2, max: 20, label: 'Lowest rate as a multiple of peers' },
    },
  },
  j: {
    id: 'j', label: 'Home Affairs office and doctor pair with late registrations, against peers',
    needs: 'Home Affairs office, doctor, date of death and registration date',
    innocent: 'Rural offices and holiday periods slow registration, and one district doctor uses the nearest office.',
    next_check: 'Request the death register entries from the office and check the doctor on the HPCSA register.',
    params: {
      lateDays: { value: 30, min: 3, max: 365, label: 'Late: registered this many days after death' },
      minClaims: { value: 4, min: 2, max: 500, label: 'Fewest claims before a pair is rated' },
      minEvents: { value: 4, min: 1, max: 100, label: 'Fewest late registrations before a lead' },
      multiple: { value: 2, min: 1.2, max: 20, label: 'Lowest rate as a multiple of peers' },
    },
  },
  k: {
    id: 'k', label: 'Lawyer whose claims mostly come with the same funeral parlour and doctor, against peers',
    needs: 'lawyer or claims representative, funeral parlour and doctor',
    innocent: 'In a small town there may be only one parlour, one doctor and one lawyer, so the same three meet on many honest claims. A parlour may also refer families to a lawyer it trusts.',
    next_check: 'Check the lawyer on the Legal Practice Council roll (a person searches it), and compare the mandates and fee agreements on these claims.',
    params: {
      minClaims: { value: 7, min: 3, max: 500, label: 'Fewest claims (with a parlour and doctor) before a lawyer is rated' },
      minEvents: { value: 5, min: 2, max: 100, label: 'Fewest claims with the same parlour and doctor before a lead' },
      multiple: { value: 2.5, min: 1.2, max: 20, label: 'Lowest share as a multiple of the pair\'s share of other lawyer claims' },
      minShare: { value: 0.3, min: 0.01, max: 1, label: 'Lowest share of the lawyer\'s claims with one pair, however busy the pair is' },
    },
  },
  l: {
    id: 'l', label: 'Doctor certifying many deaths of people who lived in another province, against peers',
    needs: 'doctor, home province and province where the death happened',
    innocent: 'People often die away from home: migrant workers, patients sent to a city hospital, and people visiting family. A referral hospital doctor sees many such deaths.',
    next_check: 'Ask for the hospital or clinic record of the death, check the doctor on the HPCSA register (a person searches it), and confirm where the person lived.',
    params: {
      minClaims: { value: 8, min: 3, max: 500, label: 'Fewest claims before a doctor is rated' },
      minEvents: { value: 6, min: 1, max: 100, label: 'Fewest far-from-home deaths before a lead' },
      multiple: { value: 2, min: 1.2, max: 20, label: 'Lowest rate as a multiple of peers' },
    },
  },
  m: {
    id: 'm', label: 'Same funeral parlour invoice on more than one claim',
    needs: 'funeral parlour and invoice number',
    innocent: 'One funeral is often paid from several policies on the same person, each paying part of the parlour invoice; a claim captured twice by mistake also carries the same invoice.',
    next_check: 'Add up what was paid against this invoice on every claim, compare it with the invoice total, and confirm with the parlour that it was paid once.',
    params: {
      minClaims: { value: 2, min: 2, max: 20, label: 'Lead when one parlour invoice appears on this many claims' },
    },
  },
};

export type RuleConfig = { enabled: boolean; params: Record<string, number> };
export type CollisionConfig = Record<RuleId, RuleConfig>;

export function defaultConfig(): CollisionConfig {
  return Object.fromEntries(RULE_IDS.map((id) => [id, { enabled: true, params: Object.fromEntries(Object.entries(RULES[id].params).map(([k, p]) => [k, p.value])) }])) as CollisionConfig;
}

/** Takes a stored or submitted config and keeps only known rules and in-range numbers. */
export function cleanConfig(input: unknown): CollisionConfig {
  const out = defaultConfig();
  const src = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  for (const id of RULE_IDS) {
    const r = src[id];
    if (!r || typeof r !== 'object') continue;
    const rr = r as { enabled?: unknown; params?: unknown };
    if (typeof rr.enabled === 'boolean') out[id].enabled = rr.enabled;
    const params = (rr.params && typeof rr.params === 'object' ? rr.params : {}) as Record<string, unknown>;
    for (const [k, spec] of Object.entries(RULES[id].params)) {
      const v = Number(params[k]);
      if (params[k] !== undefined && params[k] !== null && params[k] !== '' && Number.isFinite(v)) out[id].params[k] = Math.min(spec.max, Math.max(spec.min, v));
    }
  }
  return out;
}

/** Other insurers' claims (rule a across insurers). Off: each insurer enables it with its own access and a data-sharing agreement. */
export const CROSS_INSURER_FEEDS = [
  { id: 'icb_veritas', label: 'Insurance Crime Bureau / Veritas import', enabled: false, note: 'Off. Needs the insurer\'s own access, a data-sharing agreement and the feed\'s field specification. No data is pooled across insurers.' },
] as const;

/** What these rules cannot catch, shown beside the results. */
export const HONEST_LIMITS = [
  'A genuine policy, a real death and the right beneficiary, including murder for money: the paperwork is correct.',
  'A corrupt Home Affairs official or doctor whose records look correct on paper.',
  'A false cause of death on an otherwise genuine certificate.',
  'Informal funerals and burials with no paper trail.',
  'It can wrongly point at honest doctors, parlours and agents who simply serve many families: every lead needs a person to check it.',
  'People are sometimes wrongly recorded as dead; a lead never stops a living person\'s cover.',
];

export type MatchedField = { claim_ref: string; role: string; label: string; source: string };
export type LeadMeasure = {
  basis: 'peer_rate' | 'book_baseline' | 'own_book';
  observed: string;
  baseline: string;
  count: number;
  total: number;
  rate: number | null;
  peer_rate: number | null;
  multiple: number | null;
};
export type NetLead = {
  id: string;
  rule: RuleId;
  rule_label: string;
  pattern: string;
  subject_kind: string;
  subject_label: string;
  claim_refs: string[];
  matched: MatchedField[];
  measure: LeadMeasure;
  /** How sure we are the matched records are the same party (0 to 1). Separate from the strength of the pattern. */
  match_confidence: number;
  match_basis: string;
  strength: 'moderate' | 'strong';
  innocent: string;
  next_check: string;
  hold: boolean;
  hold_reason: string | null;
  checked_at: string;
  /** Internal: the matching key of the subject (a token in the database). Removed before a look-back result leaves the worker. */
  subject_key?: string;
  /** Which form of the rule raised it, when a rule has more than one (rule c: informant or outside_area). */
  variant: string;
};
/** How one named provider compares with its peers on a rate rule, flagged or not. Asked for by name (fairness screen). */
export type PeerCheck = { rule: RuleId; variant: string; label: string; what: string; count: number; total: number; rate: number; lower: number; peer_rate: number; floor: number; multiple: number; flagged: boolean; reason: string };
export type RuleRun = { rule: RuleId; label: string; state: 'ran' | 'skipped' | 'off'; reason: string | null; considered: number; leads: number; baseline: string | null };
export type CollisionResult = {
  checked_at: string;
  claims: number;
  leads: NetLead[];
  rules: RuleRun[];
  lane: { hold_claims: string[]; in_lane: number };
  thresholds: 'illustrative';
  own_book_only: true;
  cross_insurer_feeds: typeof CROSS_INSURER_FEEDS;
  honest_limits: readonly string[];
  /** Only when explain names were passed: how those providers compare with peers. */
  peer_checks?: PeerCheck[];
};

// ---------------- helpers ----------------

const DAY = 86_400_000;
const days = (from: string | null, to: string | null): number | null => {
  if (!from || !to) return null;
  const a = Date.parse(from.slice(0, 10));
  const b = Date.parse(to.slice(0, 10));
  return Number.isFinite(a) && Number.isFinite(b) ? Math.round((b - a) / DAY) : null;
};
const pct = (x: number) => `${(x * 100).toFixed(x < 0.1 ? 1 : 0)}%`;
const plural = (n: number, one: string, many = one + 's') => `${n.toLocaleString('en-ZA')} ${n === 1 ? one : many}`;

/** Lower bound of the 95% Wilson interval for k events in n. */
export function wilsonLower(k: number, n: number, z = 1.96): number {
  if (n <= 0) return 0;
  const p = k / n;
  const d = 1 + (z * z) / n;
  const c = p + (z * z) / (2 * n);
  const m = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return Math.max(0, (c - m) / d);
}

function percentile(values: number[], p: number): number {
  if (!values.length) return 0;
  const s = [...values].sort((x, y) => x - y);
  const i = Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1));
  return s[i];
}

const partyOf = (c: NetClaim, kind: string, role?: string) => c.parties.find((p) => p.kind === kind && (!role || p.role === role) && !p.local);
const householdOf = (c: NetClaim): { key: string; basis: 'household' | 'claimant' | 'claim' } => {
  const h = c.parties.find((p) => p.kind === 'household');
  if (h) return { key: 'h:' + h.key, basis: 'household' };
  const cl = c.parties.find((p) => p.role === 'claimant');
  if (cl) return { key: 'c:' + cl.key, basis: 'claimant' };
  return { key: 'r:' + c.ref, basis: 'claim' };
};
const modal = (xs: string[]): string => {
  const m = new Map<string, number>();
  let best = '';
  let n = 0;
  for (const x of xs) { if (!x) continue; const v = (m.get(x) ?? 0) + 1; m.set(x, v); if (v > n) { n = v; best = x; } }
  return best;
};

const CONFIDENCE_BASIS: Record<string, string> = {
  bank_account: 'same account digits',
  phone: 'same number after reading it to +27 form',
  email: 'same e-mail address',
  address: 'same address after cleaning; spelling variants can be missed',
  person: 'same 13-digit ID number',
  funeral_parlour: 'same name after removing trading words; spelling variants can be missed or joined',
  doctor: 'same name after removing titles; spelling variants can be missed or joined',
  agent: 'same agent code or name',
  household: 'same household reference',
  lawyer: 'same name after removing titles and trading words; spelling variants can be missed or joined',
  invoice: 'same invoice number from the same parlour, after removing spaces and dashes',
  invoice_number: 'same invoice number of 10 or more letters and digits, after removing spaces and dashes; the parlour names differ',
};

type Ctx = { cfg: CollisionConfig; at: string; leads: NetLead[]; runs: RuleRun[]; explain?: Set<string>; peerChecks: PeerCheck[] };
let seq = 0;

function lead(ctx: Ctx, rule: RuleId, l: Omit<NetLead, 'id' | 'rule' | 'rule_label' | 'innocent' | 'next_check' | 'checked_at' | 'hold' | 'hold_reason'> & { hold?: boolean; hold_reason?: string | null; innocent?: string }): NetLead {
  const spec = RULES[rule];
  const { hold, hold_reason, innocent, ...rest } = l;
  const out: NetLead = {
    ...rest,
    id: `net-${rule}-${++seq}`, rule, rule_label: spec.label, innocent: innocent ?? spec.innocent, next_check: spec.next_check, checked_at: ctx.at,
    hold: !!hold, hold_reason: hold ? (hold_reason ?? null) : null,
  };
  ctx.leads.push(out);
  return out;
}

function matchedFor(claims: NetClaim[], kind: string, roles?: string[]): MatchedField[] {
  const out: MatchedField[] = [];
  for (const c of claims) {
    for (const p of c.parties) if (p.kind === kind && (!roles || roles.includes(p.role))) out.push({ claim_ref: c.ref, role: p.role, label: p.label, source: p.source });
  }
  return out;
}

/** Lowest identity-match confidence of the subject across its claims. */
const minConfidence = (claims: NetClaim[], kind: string, key: string) => {
  let m = 1;
  for (const c of claims) for (const p of c.parties) if (p.kind === kind && p.key === key) m = Math.min(m, p.confidence);
  return Math.round(m * 100) / 100;
};
const SEP = '\u001f';

// ---------------- rate rules (b, c, h, j) ----------------

type RateSubject = { key: string; label: string; kind: string; claims: NetClaim[] };
type RateSpec = {
  rule: RuleId;
  variant?: string;
  subjects: RateSubject[];
  /** null when the claim cannot be judged (missing dates or fields). */
  event: (c: NetClaim, s: RateSubject) => boolean | null;
  what: string; // e.g. "early claims"
  pattern: (s: RateSubject, k: number, n: number) => string;
  areaOf?: (c: NetClaim) => string;
  matchedKinds: string[];
};

function runRate(ctx: Ctx, spec: RateSpec): { considered: number; leads: number; baseline: string | null } {
  const p = ctx.cfg[spec.rule].params;
  const stats = spec.subjects.map((s) => {
    let k = 0, n = 0;
    for (const c of s.claims) { const e = spec.event(c, s); if (e === null) continue; n++; if (e) k++; }
    return { s, k, n, area: spec.areaOf ? modal(s.claims.map(spec.areaOf)) : '' };
  });
  const judged = stats.filter((x) => x.n > 0);
  const totalK = judged.reduce((t, x) => t + x.k, 0);
  const totalN = judged.reduce((t, x) => t + x.n, 0);
  if (!totalN) return { considered: 0, leads: 0, baseline: null };
  const byArea = new Map<string, { k: number; n: number; count: number }>();
  for (const x of judged) { const a = byArea.get(x.area) ?? { k: 0, n: 0, count: 0 }; a.k += x.k; a.n += x.n; a.count++; byArea.set(x.area, a); }
  let made = 0;
  for (const x of judged) {
    const asked = ctx.explain?.has(x.s.label.toLowerCase().trim()) ?? false;
    const note = (flagged: boolean, reason: string, peer = 0, floor = 0) => {
      if (asked) ctx.peerChecks.push({ rule: spec.rule, variant: spec.variant ?? '', label: x.s.label, what: spec.what, count: x.k, total: x.n, rate: x.n ? x.k / x.n : 0, lower: wilsonLower(x.k, x.n), peer_rate: peer, floor, multiple: p.multiple, flagged, reason });
    };
    if (x.n < p.minClaims || x.k < p.minEvents) { note(false, x.n < p.minClaims ? `Fewer than ${p.minClaims} claims, so not rated.` : `Fewer than ${p.minEvents} matching claims, so not rated.`); continue; }
    const area = byArea.get(x.area);
    const useArea = !!x.area && !!area && area.count - 1 >= 3;
    const bookN = totalN - x.n;
    const bookRate = bookN > 0 ? (totalK - x.k) / bookN : 0;
    const peerK = (useArea ? area!.k : totalK) - x.k;
    const peerN = (useArea ? area!.n : totalN) - x.n;
    const peerCount = (useArea ? area!.count : judged.length) - 1;
    if (peerN <= 0 || peerCount < 1) { note(false, 'No peers to compare with.'); continue; }
    const localRate = peerK / peerN;
    // The higher of the local peer rate and the rest of the book, so a few unusually quiet peers cannot make an honest provider stand out.
    const peer = Math.max(localRate, bookRate);
    const lower = wilsonLower(x.k, x.n);
    const floor = Math.max(peer * p.multiple, 0.0001);
    if (lower < floor) { note(false, `Even the high end of chance gives at least ${pct(lower)}, which is below the line of ${pct(floor)} (${p.multiple} times the peer rate of ${pct(peer)}).`, peer, floor); continue; }
    note(true, `At least ${pct(lower)} after allowing for chance, which is above the line of ${pct(floor)} (${p.multiple} times the peer rate of ${pct(peer)}).`, peer, floor);
    const rate = x.k / x.n;
    const multiple = peer > 0 ? rate / peer : null;
    const group = useArea ? (spec.rule === 'j' ? 'other doctors at this office' : `peers in ${x.area}`) : (spec.rule === 'j' ? 'all offices: too few doctors at this office' : 'peers in all areas: too few in this province');
    lead(ctx, spec.rule, {
      pattern: spec.pattern(x.s, x.k, x.n), variant: spec.variant ?? '',
      subject_kind: x.s.kind, subject_label: x.s.label, subject_key: x.s.key,
      claim_refs: x.s.claims.map((c) => c.ref).sort(),
      matched: matchedFor(x.s.claims, x.s.kind === 'office_doctor' ? 'doctor' : x.s.kind)
        .concat(x.s.kind === 'office_doctor' ? x.s.claims.map((c) => ({ claim_ref: c.ref, role: 'home_affairs_office', label: c.office, source: 'column dha_office' })) : [])
        .concat(spec.matchedKinds.flatMap((k) => matchedFor(x.s.claims, k))),
      measure: {
        basis: 'peer_rate', count: x.k, total: x.n, rate, peer_rate: peer, multiple: multiple === null ? null : Math.round(multiple * 10) / 10,
        observed: `${x.k} of ${x.n} ${spec.what} (${pct(rate)})`,
        baseline: useArea && localRate < bookRate
          ? `${pct(peer)} across the rest of the book (higher than ${pct(localRate)} for ${plural(peerCount, 'peer')}, ${group})`
          : `${pct(peer)} across ${plural(peerCount, 'peer')} (${group})`,
      },
      match_confidence: minConfidence(x.s.claims, x.s.kind === 'office_doctor' ? 'doctor' : x.s.kind, x.s.kind === 'office_doctor' ? x.s.key.split(SEP)[1] : x.s.key),
      match_basis: CONFIDENCE_BASIS[x.s.kind === 'office_doctor' ? 'doctor' : x.s.kind] ?? 'same cleaned value',
      strength: lower >= peer * p.multiple * 1.5 && x.k >= p.minEvents * 2 ? 'strong' : 'moderate',
    });
    made++;
  }
  return { considered: judged.length, leads: made, baseline: `${pct(totalK / totalN)} of ${totalN.toLocaleString('en-ZA')} judged claims are ${spec.what}` };
}

function groupBy(claims: NetClaim[], kind: string, roles?: string[]): RateSubject[] {
  const m = new Map<string, RateSubject>();
  for (const c of claims) {
    const seen = new Set<string>();
    for (const p of c.parties) {
      if (p.kind !== kind || p.local || (roles && !roles.includes(p.role)) || seen.has(p.key)) continue;
      seen.add(p.key);
      const s = m.get(p.key) ?? { key: p.key, label: p.label, kind, claims: [] };
      s.claims.push(c);
      m.set(p.key, s);
    }
  }
  return [...m.values()];
}

// ---------------- the rules ----------------

function ruleA(ctx: Ctx, claims: NetClaim[]) {
  const lives = groupBy(claims, 'person', ['deceased']);
  if (!lives.length) return skip(ctx, 'a');
  const multi = lives.filter((l) => l.claims.length > 1);
  let made = 0;
  for (const l of multi) {
    const byPolicy = new Map<string, NetClaim[]>();
    for (const c of l.claims) if (c.policy) byPolicy.set(c.policy, [...(byPolicy.get(c.policy) ?? []), c]);
    const dupes = [...byPolicy.values()].filter((g) => g.length > 1);
    const samePolicy = dupes.length > 0;
    const hold = samePolicy && ctx.cfg.a.params.holdOnSamePolicy >= 1;
    const policies = new Set(l.claims.map((c) => c.policy || c.ref)).size;
    // Several policies on one life are common and lawful; only many, or a repeat on one policy, raise a lead.
    if (!samePolicy && policies < ctx.cfg.a.params.minPolicies) continue;
    lead(ctx, 'a', {
      pattern: samePolicy ? `Same deceased claimed twice on one policy` : `Same deceased on ${policies} policies`,
      subject_kind: 'person', subject_label: l.label, subject_key: l.key, variant: '',
      claim_refs: l.claims.map((c) => c.ref).sort(),
      matched: matchedFor(l.claims, 'person', ['deceased']),
      measure: { basis: 'own_book', count: l.claims.length, total: l.claims.length, rate: null, peer_rate: null, multiple: null, observed: `${plural(l.claims.length, 'claim')} on ${plural(policies, 'policy', 'policies')}`, baseline: `${pct(multi.length / lives.length)} of ${plural(lives.length, 'life', 'lives')} in this book have more than one claim` },
      match_confidence: minConfidence(l.claims, 'person', l.key), match_basis: CONFIDENCE_BASIS.person,
      strength: samePolicy ? 'strong' : 'moderate',
      hold, hold_reason: hold ? `Two claims on one policy for the same deceased (${dupes[0].map((c) => c.ref).join(', ')}). Confirm the first was not already paid.` : null,
      innocent: samePolicy ? 'A claim captured twice by mistake, or a claim re-lodged after a rejection.' : RULES.a.innocent,
    });
    made++;
  }
  done(ctx, 'a', lives.length, made, `${pct(multi.length / lives.length)} of lives have more than one claim`);
}

function ruleB(ctx: Ctx, claims: NetClaim[]) {
  const p = ctx.cfg.b.params;
  const subjects = groupBy(claims, 'doctor');
  if (!subjects.length) return skip(ctx, 'b');
  const r = runRate(ctx, {
    rule: 'b', subjects, what: 'early claims', matchedKinds: [],
    event: (c) => { const d = days(c.inception, c.death); return d === null || d < 0 ? null : d < p.earlyDays; },
    areaOf: (c) => c.province,
    pattern: (s, k, n) => `${s.label}: ${k} of ${n} certified deaths within ${p.earlyDays} days of cover starting`,
  });
  if (!r.considered) return skip(ctx, 'b', 'No claims with both a date of death and a policy start date.');
  done(ctx, 'b', r.considered, r.leads, r.baseline);
}

function ruleC(ctx: Ctx, claims: NetClaim[]) {
  const subjects = groupBy(claims, 'funeral_parlour');
  if (!subjects.length) return skip(ctx, 'c');
  const hasInformant = claims.some((c) => c.parlour_informant !== null);
  const hasProvince = claims.some((c) => c.province);
  if (!hasInformant && !hasProvince) return skip(ctx, 'c', 'Needs an informant or a province column.');
  let considered = 0, made = 0;
  const baselines: string[] = [];
  if (hasInformant) {
    const r = runRate(ctx, {
      rule: 'c', variant: 'informant', subjects, what: 'deaths reported by the parlour itself', matchedKinds: [],
      event: (c) => c.parlour_informant,
      areaOf: (c) => c.province,
      pattern: (s, k, n) => `${s.label}: informant on ${k} of ${n} deaths it handled`,
    });
    considered = Math.max(considered, r.considered); made += r.leads; if (r.baseline) baselines.push(r.baseline);
  }
  if (hasProvince) {
    const home = new Map(subjects.map((s) => [s.key, modal(s.claims.map((c) => c.province))]));
    const r = runRate(ctx, {
      rule: 'c', variant: 'outside_area', subjects, what: 'claims outside the parlour\'s main province', matchedKinds: [],
      event: (c, s) => (c.province ? c.province !== home.get(s.key) : null),
      pattern: (s, k, n) => `${s.label}: ${k} of ${n} claims outside its main province (${home.get(s.key) || 'unknown'})`,
    });
    considered = Math.max(considered, r.considered); made += r.leads; if (r.baseline) baselines.push(r.baseline);
  }
  done(ctx, 'c', considered, made, baselines.join('; ') || null);
}

function ruleD(ctx: Ctx, claims: NetClaim[]) {
  const p = ctx.cfg.d.params;
  let considered = 0, made = 0;
  const baselines: string[] = [];
  for (const kind of ['bank_account', 'phone', 'email']) {
    const subjects = groupBy(claims, kind);
    if (!subjects.length) continue;
    considered += subjects.length;
    let shared = 0;
    for (const s of subjects) {
      const hh = new Map<string, 'household' | 'claimant' | 'claim'>();
      for (const c of s.claims) { const h = householdOf(c); hh.set(h.key, h.basis); }
      if (hh.size < 2) continue;
      shared++;
      if (hh.size < p.minHouseholds) continue;
      const proxy = [...hh.values()].some((b) => b !== 'household');
      // Funeral Parlour Cession Safeguard ("Lawrence's Rule"): when the shared account
      // is the cession account of the ONE funeral parlour named on every claim in the
      // group, frequency alone never holds a payment — the lead stays visible with an
      // innocent note, the hold goes. Parlour-area (rule c), duplicate-invoice (rule m)
      // and parlour–doctor collusion rules are unaffected and still fire on their own facts.
      const parlourKeys = kind === 'bank_account' ? new Set(s.claims.map((c) => partyOf(c, 'funeral_parlour')?.key).filter(Boolean)) : new Set<string>();
      // Collusion guard: the same doctor on every claim too (parlour + doctor + account)
      // is the ring pattern, not a plain cession — the hold stays for that.
      const doctorKeys = kind === 'bank_account' ? new Set(s.claims.map((c) => partyOf(c, 'doctor')?.key).filter(Boolean)) : new Set<string>();
      const sharedDoctor = doctorKeys.size === 1 && s.claims.every((c) => partyOf(c, 'doctor') !== undefined);
      const parlourCession = kind === 'bank_account' && !sharedDoctor && parlourKeys.size === 1 && s.claims.every((c) => partyOf(c, 'funeral_parlour') !== undefined);
      const hold = kind === 'bank_account' && !parlourCession && p.holdMinHouseholds > 0 && hh.size >= p.holdMinHouseholds;
      const word = kind === 'bank_account' ? 'bank account' : kind === 'email' ? 'e-mail address' : 'phone';
      lead(ctx, 'd', {
        pattern: `One ${word} on claims from ${hh.size} unrelated households`,
        subject_kind: kind, subject_label: s.label, subject_key: s.key, variant: kind,
        claim_refs: s.claims.map((c) => c.ref).sort(),
        matched: matchedFor(s.claims, kind),
        measure: { basis: 'book_baseline', count: hh.size, total: s.claims.length, rate: null, peer_rate: null, multiple: null, observed: `${plural(hh.size, 'household')} across ${plural(s.claims.length, 'claim')}${proxy ? ' (households judged by claimant where no household column)' : ''}${parlourCession ? ' Shared account is the cession account of the funeral parlour named on every claim — frequency alone does not hold these payouts.' : ''}`, baseline: '' },
        match_confidence: minConfidence(s.claims, kind, s.key), match_basis: CONFIDENCE_BASIS[kind],
        strength: hh.size >= Math.max(3, p.minHouseholds + 1) ? 'strong' : 'moderate',
        hold, hold_reason: hold ? `One bank account would receive payouts for ${hh.size} unrelated households. Confirm the account holder before paying.` : null,
      });
      made++;
    }
    const b = `${pct(shared / subjects.length)} of ${plural(subjects.length, kind === 'bank_account' ? 'bank account' : kind === 'email' ? 'e-mail address' : 'phone')} appear for more than one household`;
    baselines.push(b);
    for (const l of ctx.leads) if (l.rule === 'd' && l.subject_kind === kind && !l.measure.baseline) l.measure.baseline = b;
  }
  if (!considered) return skip(ctx, 'd');
  done(ctx, 'd', considered, made, baselines.join('; '));
}

function ruleE(ctx: Ctx, claims: NetClaim[]) {
  const p = ctx.cfg.e.params;
  const subjects = groupBy(claims, 'address');
  if (!subjects.length) return skip(ctx, 'e');
  const counts = subjects.map((s) => new Set(s.claims.map((c) => householdOf(c).key)).size);
  const cut = Math.max(p.minHouseholds, percentile(counts, p.percentile) + 1);
  let made = 0;
  subjects.forEach((s, i) => {
    if (counts[i] < cut) return;
    lead(ctx, 'e', {
      pattern: `One address on claims from ${counts[i]} unrelated households`,
      subject_kind: 'address', subject_label: s.label, subject_key: s.key, variant: '',
      claim_refs: s.claims.map((c) => c.ref).sort(),
      matched: matchedFor(s.claims, 'address'),
      measure: { basis: 'book_baseline', count: counts[i], total: s.claims.length, rate: null, peer_rate: null, multiple: null, observed: `${plural(counts[i], 'household')} at one address`, baseline: `${pct(counts.filter((x) => x > 1).length / counts.length)} of ${plural(counts.length, 'address', 'addresses')} in this book have more than one household; leads start at ${cut}` },
      match_confidence: minConfidence(s.claims, 'address', s.key), match_basis: CONFIDENCE_BASIS.address,
      strength: counts[i] >= cut * 2 ? 'strong' : 'moderate',
    });
    made++;
  });
  done(ctx, 'e', subjects.length, made, `Lead at ${cut} or more households per address`);
}

function ruleF(ctx: Ctx, claims: NetClaim[]) {
  const p = ctx.cfg.f.params;
  const payers = groupBy(claims, 'person', ['policyholder']);
  if (!payers.length) return skip(ctx, 'f');
  const livesOf = (s: RateSubject) => new Set(s.claims.map((c) => partyOf(c, 'person', 'deceased')?.key ?? 'r:' + c.ref)).size;
  const counts = payers.map(livesOf);
  const cut = Math.max(p.minLives, percentile(counts, p.percentile) + 1);
  let made = 0;
  payers.forEach((s, i) => {
    if (counts[i] < cut) return;
    lead(ctx, 'f', {
      pattern: `One policyholder on claims for ${counts[i]} different lives`,
      subject_kind: 'person', subject_label: s.label, subject_key: s.key, variant: '',
      claim_refs: s.claims.map((c) => c.ref).sort(),
      matched: matchedFor(s.claims, 'person', ['policyholder', 'deceased']),
      measure: { basis: 'book_baseline', count: counts[i], total: s.claims.length, rate: null, peer_rate: null, multiple: null, observed: `${plural(counts[i], 'life', 'lives')} under one policyholder`, baseline: `${pct(counts.filter((x) => x > 1).length / counts.length)} of ${plural(counts.length, 'policyholder')} in this book claim on more than one life; leads start at ${cut}` },
      match_confidence: minConfidence(s.claims, 'person', s.key), match_basis: CONFIDENCE_BASIS.person,
      strength: counts[i] >= cut * 2 ? 'strong' : 'moderate',
    });
    made++;
  });
  done(ctx, 'f', payers.length, made, `Lead at ${cut} or more lives per policyholder`);
}

function ruleG(ctx: Ctx, claims: NetClaim[]) {
  const p = ctx.cfg.g.params;
  const judged = claims.filter((c) => c.link !== null);
  if (!judged.length) return skip(ctx, 'g');
  const none = judged.filter((c) => c.link!.length === 0);
  const share = none.length / judged.length;
  if (share > p.maxBookShare) {
    return done(ctx, 'g', judged.length, 0, `${pct(share)} of claims have no recorded link, so the file probably lacks relationship or policyholder fields; no leads raised`);
  }
  for (const c of none) {
    lead(ctx, 'g', {
      pattern: 'Claimant is not the policyholder or beneficiary, shares no surname and gives no family relationship',
      subject_kind: 'person', subject_label: c.parties.find((x) => x.role === 'claimant')?.label ?? 'Claimant', subject_key: 'claim:' + c.ref, variant: '',
      claim_refs: [c.ref],
      matched: c.parties.filter((x) => ['claimant', 'deceased', 'policyholder', 'beneficiary'].includes(x.role)).map((x) => ({ claim_ref: c.ref, role: x.role, label: x.label, source: x.source })),
      measure: { basis: 'book_baseline', count: 1, total: 1, rate: null, peer_rate: null, multiple: null, observed: 'No link found on the claim', baseline: `${pct(share)} of ${plural(judged.length, 'claim')} in this book have no recorded link` },
      match_confidence: 1, match_basis: 'fields on this claim only; no cross-claim match',
      strength: 'moderate',
    });
  }
  done(ctx, 'g', judged.length, none.length, `${pct(share)} of claims have no recorded link`);
}

function ruleH(ctx: Ctx, claims: NetClaim[]) {
  const p = ctx.cfg.h.params;
  const subjects = groupBy(claims, 'agent');
  if (!subjects.length) return skip(ctx, 'h');
  const lo = p.waitingDays, hi = p.waitingDays + p.windowDays;
  const r = runRate(ctx, {
    rule: 'h', subjects, what: `claims ${lo} to ${hi} days after cover started`, matchedKinds: [],
    event: (c) => { const d = days(c.inception, c.death); return d === null || d < 0 ? null : d >= lo && d <= hi; },
    areaOf: (c) => c.province,
    pattern: (s, k, n) => `${s.label}: ${k} of ${n} claims fall just after the ${lo}-day waiting period`,
  });
  if (!r.considered) return skip(ctx, 'h', 'No claims with both a date of death and a policy start date.');
  done(ctx, 'h', r.considered, r.leads, r.baseline);
}

function ruleJ(ctx: Ctx, claims: NetClaim[]) {
  const p = ctx.cfg.j.params;
  const m = new Map<string, RateSubject>();
  for (const c of claims) {
    const doc = partyOf(c, 'doctor');
    if (!c.office || !doc) continue;
    const key = c.office + SEP + doc.key;
    const s = m.get(key) ?? { key, label: `${doc.label} at ${c.office.replace(/\b\w/g, (x) => x.toUpperCase())}`, kind: 'office_doctor', claims: [] };
    s.claims.push(c);
    m.set(key, s);
  }
  if (!m.size) return skip(ctx, 'j');
  const r = runRate(ctx, {
    rule: 'j', subjects: [...m.values()], what: `deaths registered more than ${p.lateDays} days late`, matchedKinds: [],
    event: (c) => { const d = days(c.death, c.registered); return d === null || d < 0 ? null : d > p.lateDays; },
    // Peers are the other doctors at the same office: rural offices and holidays slow every registration there.
    areaOf: (c) => c.office,
    pattern: (s, k, n) => `${s.label}: ${k} of ${n} deaths registered more than ${p.lateDays} days late`,
  });
  if (!r.considered) return skip(ctx, 'j', 'No claims with both a date of death and a registration date.');
  done(ctx, 'j', r.considered, r.leads, r.baseline);
}

/** Rule k: a lawyer whose claims mostly come with one funeral parlour and doctor, far more than that pair's share of the province's lawyer claims explains. */
function ruleK(ctx: Ctx, claims: NetClaim[]) {
  const p = ctx.cfg.k.params;
  const lawyered = claims.filter((c) => partyOf(c, 'lawyer'));
  if (!lawyered.length) return skip(ctx, 'k');
  const pairOf = (c: NetClaim) => { const par = partyOf(c, 'funeral_parlour'), doc = partyOf(c, 'doctor'); return par && doc ? { key: par.key + SEP + doc.key, label: `${par.label} with ${doc.label}` } : null; };
  const byLawyer = new Map<string, NetClaim[]>();
  const areaPair = new Map<string, number>();
  const areaTotal = new Map<string, number>();
  let paired = 0;
  for (const c of lawyered) {
    const lw = partyOf(c, 'lawyer')!;
    byLawyer.set(lw.key, [...(byLawyer.get(lw.key) ?? []), c]);
    const pr = pairOf(c);
    if (!pr) continue;
    paired++;
    areaTotal.set(c.province, (areaTotal.get(c.province) ?? 0) + 1);
    areaPair.set(c.province + SEP + pr.key, (areaPair.get(c.province + SEP + pr.key) ?? 0) + 1);
  }
  if (!paired) return skip(ctx, 'k', 'No claim names a lawyer together with a funeral parlour and a doctor.');
  let considered = 0, made = 0;
  for (const [lawyerKey, own] of byLawyer) {
    const withPair = own.filter((c) => pairOf(c));
    const n = withPair.length;
    if (n < p.minClaims) continue;
    considered++;
    const groups = new Map<string, NetClaim[]>();
    for (const c of withPair) { const k = pairOf(c)!.key; groups.set(k, [...(groups.get(k) ?? []), c]); }
    const [pairKey, trio] = [...groups.entries()].sort((x, y) => y[1].length - x[1].length || x[0].localeCompare(y[0]))[0];
    const k = trio.length;
    if (k < p.minEvents) continue;
    const area = modal(withPair.map((c) => c.province));
    // The pair's share of the province's other lawyer claims, leaving out this lawyer, so the lawyer cannot raise its own baseline.
    const ownInArea = withPair.filter((c) => c.province === area);
    const otherN = (areaTotal.get(area) ?? 0) - ownInArea.length;
    const otherK = (areaPair.get(area + SEP + pairKey) ?? 0) - ownInArea.filter((c) => pairOf(c)!.key === pairKey).length;
    const share = otherN > 0 ? Math.max(0, otherK) / otherN : 0;
    const floor = Math.max(share * p.multiple, p.minShare);
    const lower = wilsonLower(k, n);
    if (lower < floor) continue;
    const lw = partyOf(trio[0], 'lawyer')!;
    const pairLabel = pairOf(trio[0])!.label;
    const where = area ? ` in ${area.replace(/\b\w/g, (x) => x.toUpperCase())}` : '';
    lead(ctx, 'k', {
      pattern: `${lw.label}: ${k} of ${n} claims come with ${pairLabel}`, variant: '',
      subject_kind: 'lawyer', subject_label: lw.label, subject_key: lawyerKey,
      claim_refs: trio.map((c) => c.ref).sort(),
      matched: matchedFor(trio, 'lawyer').concat(matchedFor(trio, 'funeral_parlour'), matchedFor(trio, 'doctor')),
      measure: {
        basis: 'peer_rate', count: k, total: n, rate: k / n, peer_rate: share, multiple: share > 0 ? Math.round((k / n / share) * 10) / 10 : null,
        observed: `${k} of the lawyer's ${n} claims (${pct(k / n)}) come with this parlour and doctor`,
        baseline: `${pct(share)} of ${plural(Math.max(0, otherN), 'other lawyer claim')}${where} come with this pair`,
      },
      match_confidence: Math.min(minConfidence(trio, 'lawyer', lawyerKey), minConfidence(trio, 'funeral_parlour', pairKey.split(SEP)[0]), minConfidence(trio, 'doctor', pairKey.split(SEP)[1])),
      match_basis: CONFIDENCE_BASIS.lawyer,
      strength: lower >= floor * 1.5 && k >= p.minEvents * 2 ? 'strong' : 'moderate',
    });
    made++;
  }
  done(ctx, 'k', considered, made, `${plural(lawyered.length, 'claim')} name a lawyer`);
}

/** Rule l: a doctor certifying far more deaths of people from another province than other doctors where the deaths happen. */
function ruleL(ctx: Ctx, claims: NetClaim[]) {
  const subjects = groupBy(claims, 'doctor');
  if (!subjects.length) return skip(ctx, 'l');
  if (!claims.some((c) => c.death_province && c.province)) return skip(ctx, 'l', 'Needs both a home province and a place-of-death province column.');
  const r = runRate(ctx, {
    rule: 'l', subjects, what: 'deaths of people who lived in another province', matchedKinds: [],
    event: (c) => (c.death_province && c.province ? c.death_province !== c.province : null),
    // Peers are doctors where the deaths happen: a province with many migrant workers raises every doctor there.
    areaOf: (c) => c.death_province ?? '',
    pattern: (s, k, n) => `${s.label}: ${k} of ${n} deaths were of people who lived in another province`,
  });
  if (!r.considered) return skip(ctx, 'l', 'No claims with both a home province and a place-of-death province.');
  done(ctx, 'l', r.considered, r.leads, r.baseline);
}

/** Rule m (Phase 2 F-18): one parlour invoice on several claims. Never a finding: the usual reason is
 *  one funeral paid from several policies; the check is that the invoice was paid once. */
function ruleM(ctx: Ctx, claims: NetClaim[]) {
  const p = ctx.cfg.m.params;
  const invoices = groupBy(claims, 'invoice');
  const numbers = groupBy(claims, 'invoice_number');
  if (!invoices.length && !numbers.length) return skip(ctx, 'm');
  const parlourOf = (c: NetClaim) => partyOf(c, 'funeral_parlour')?.key ?? `?${c.ref}`;
  // Same parlour, same invoice: any invoice number. Different parlours: only a distinctive number, and
  // only when the claims are not already all on one parlour (that is the first kind).
  const groups: { s: RateSubject; across: boolean }[] = [
    ...invoices.filter((s) => s.claims.length > 1).map((s) => ({ s, across: false })),
    ...numbers.filter((s) => s.claims.length > 1 && new Set(s.claims.map(parlourOf)).size > 1).map((s) => ({ s, across: true })),
  ];
  // Distinct invoices looked at: per parlour where the parlour is known, otherwise by distinctive number.
  const considered = Math.max(invoices.length, numbers.length);
  let made = 0;
  for (const { s, across } of groups) {
    if (s.claims.length < p.minClaims) continue;
    const deceased = new Set(s.claims.map((c) => partyOf(c, 'person', 'deceased')?.key ?? `?${c.ref}`));
    const known = s.claims.every((c) => partyOf(c, 'person', 'deceased'));
    const different = known && deceased.size > 1;
    const parlours = new Set(s.claims.map(parlourOf)).size;
    lead(ctx, 'm', {
      pattern: across
        ? `One invoice number under ${plural(parlours, 'parlour name')} on ${plural(s.claims.length, 'claim')}`
        : different ? `One parlour invoice on claims for ${deceased.size} different people` : `One parlour invoice on ${plural(s.claims.length, 'claim')}`,
      subject_kind: across ? 'invoice_number' : 'invoice', subject_label: s.label, subject_key: s.key, variant: across ? 'across_parlours' : 'same_parlour',
      claim_refs: s.claims.map((c) => c.ref).sort(),
      matched: matchedFor(s.claims, across ? 'invoice_number' : 'invoice').concat(matchedFor(s.claims, 'funeral_parlour')),
      measure: { basis: 'own_book', count: s.claims.length, total: s.claims.length, rate: null, peer_rate: null, multiple: null, observed: `${plural(s.claims.length, 'claim')} carry this invoice${across ? ` under ${plural(parlours, 'parlour name')}` : ''}${known ? ` (${plural(deceased.size, 'deceased person', 'deceased people')})` : ''}`, baseline: '' },
      match_confidence: minConfidence(s.claims, across ? 'invoice_number' : 'invoice', s.key), match_basis: CONFIDENCE_BASIS[across ? 'invoice_number' : 'invoice'],
      strength: !across && different ? 'strong' : 'moderate',
      innocent: across
        ? 'The parlour name was typed two ways, a parlour trades under a second name, or two billing systems happened to issue the same number.'
        : different ? 'An invoice number typed onto the wrong claim, or a parlour that reuses invoice numbers.' : RULES.m.innocent,
    });
    made++;
  }
  const repeated = groups.length;
  const baseline = `${pct(considered ? repeated / considered : 0)} of ${plural(considered, 'invoice')} in this book appear on more than one claim`;
  for (const l of ctx.leads) if (l.rule === 'm' && !l.measure.baseline) l.measure.baseline = baseline;
  done(ctx, 'm', considered, made, baseline);
}

function skip(ctx: Ctx, rule: RuleId, reason?: string) {
  ctx.runs.push({ rule, label: RULES[rule].label, state: 'skipped', reason: reason ?? `This file has no ${RULES[rule].needs}.`, considered: 0, leads: 0, baseline: null });
}
function done(ctx: Ctx, rule: RuleId, considered: number, leads: number, baseline: string | null) {
  ctx.runs.push({ rule, label: RULES[rule].label, state: 'ran', reason: null, considered, leads, baseline });
}

const RUNNERS: Record<RuleId, (ctx: Ctx, claims: NetClaim[]) => void> = { a: ruleA, b: ruleB, c: ruleC, d: ruleD, e: ruleE, f: ruleF, g: ruleG, h: ruleH, j: ruleJ, k: ruleK, l: ruleL, m: ruleM };

/** Runs every enabled rule over one insurer's book. */
export type RunOptions = {
  config?: CollisionConfig;
  now?: Date;
  /** Called before each rule runs (progress bars). */
  onRule?: (rule: RuleId, index: number, total: number) => void;
  /** Provider names to report peer comparisons for, flagged or not (fairness screen). */
  explain?: string[];
};

export function runCollisionRules(claims: NetClaim[], opts: RunOptions = {}): CollisionResult {
  const cfg = opts.config ?? defaultConfig();
  const ctx: Ctx = { cfg, at: (opts.now ?? new Date()).toISOString(), leads: [], runs: [], peerChecks: [], explain: opts.explain?.length ? new Set(opts.explain.map((x) => x.toLowerCase().trim())) : undefined };
  seq = 0;
  for (const [i, id] of RULE_IDS.entries()) {
    opts.onRule?.(id, i, RULE_IDS.length);
    if (!cfg[id].enabled) { ctx.runs.push({ rule: id, label: RULES[id].label, state: 'off', reason: 'Turned off in the settings.', considered: 0, leads: 0, baseline: null }); continue; }
    RUNNERS[id](ctx, claims);
  }
  const hold = new Set<string>();
  for (const l of ctx.leads) if (l.hold) l.claim_refs.forEach((r) => hold.add(r));
  ctx.leads.sort((x, y) => Number(y.hold) - Number(x.hold) || (x.strength === y.strength ? 0 : x.strength === 'strong' ? -1 : 1) || x.rule.localeCompare(y.rule));
  return {
    checked_at: ctx.at, claims: claims.length, leads: ctx.leads, rules: ctx.runs,
    lane: { hold_claims: [...hold].sort(), in_lane: claims.length - hold.size },
    thresholds: 'illustrative', own_book_only: true, cross_insurer_feeds: CROSS_INSURER_FEEDS, honest_limits: HONEST_LIMITS,
    ...(ctx.explain ? { peer_checks: ctx.peerChecks } : {}),
  };
}

/** Leads that touch one claim, and whether it stays in the 4-hour lane. */
export function claimView(result: CollisionResult, claimRef: string): { leads: NetLead[]; lane: 'in_lane' | 'hold'; hold_reasons: string[] } {
  const leads = result.leads.filter((l) => l.claim_refs.includes(claimRef));
  const holds = leads.filter((l) => l.hold);
  return { leads, lane: holds.length ? 'hold' : 'in_lane', hold_reasons: holds.map((l) => l.hold_reason ?? l.pattern) };
}

// ---------------- from a claims file ----------------

const FAMILY = /\b(self|mother|father|mom|mum|dad|parent|son|daughter|child|spouse|wife|husband|partner|brother|sister|sibling|aunt|uncle|cousin|niece|nephew|grand\w*|\w*in[ -]?law|step\w*|relative|family|guardian|ma|papa|mama|moeder|vader|seun|dogter|vrou|man|broer|suster)\b/;
export const isFamilyRelationship = (s: string): boolean => FAMILY.test(String(s ?? '').toLowerCase());
const surname = (name: string) => { const w = normaliseName(name).split(' ').filter(Boolean); return w.length > 1 ? w[w.length - 1] : ''; };

/** Link signals between claimant and deceased, from fields on one claim. Null when there is no claimant to judge. */
export function linkSignals(row: ClaimRow): string[] | null {
  const claimant = String(row.claimant_name ?? '').trim();
  const claimantId = String(row.claimant_id ?? '').replace(/\D/g, '');
  if (!claimant && !claimantId) return null;
  const out: string[] = [];
  const holder = String(row.policyholder_id ?? '').replace(/\D/g, '');
  if (claimantId && holder && claimantId === holder) out.push('policyholder');
  const ben = normaliseName(row.beneficiary_name);
  if (claimant && ben && normaliseName(claimant) === ben) out.push('beneficiary');
  const s1 = surname(claimant), s2 = surname(String(row.insured_name ?? ''));
  if (s1 && s2 && s1 === s2) out.push('surname');
  if (isFamilyRelationship(String(row.claimant_relationship ?? ''))) out.push('family_relationship');
  // Without a deceased name, a relationship column or a policyholder, there is nothing to judge.
  if (!out.length && !String(row.insured_name ?? '').trim() && !String(row.claimant_relationship ?? '').trim() && !holder) return null;
  return out;
}

const CONF: Record<string, number> = { invoice: 0.95, invoice_number: 0.85, bank_account: 1, email: 0.97, household: 0.9, agent: 0.95, address: 0.85, funeral_parlour: 0.8, doctor: 0.8, lawyer: 0.8 };
/** Identity-match confidence for one party, from how it was read. The same in a look-back file and in the stored book. */
export function partyConfidence(kind: string, notes: string, local: boolean): number {
  if (kind === 'phone') return notes.trim() ? 0.8 : 0.98;
  if (kind === 'person') return local ? 0.5 : /check digit/.test(notes) ? 0.85 : 0.99;
  return CONF[kind] ?? 0.8;
}
const confidenceOf = (p: PartyDraft) => partyConfidence(p.kind, p.notes.join(' '), p.claim_local);
/** A stored claim_party row is claim-local when partyCards marked it so (a person with no ID number). */
export const isLocalNote = (notes: string): boolean => /No ID number/.test(notes);

const iso = (v: string | undefined) => { const s = String(v ?? '').trim(); return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null; };

/** One claim from an ingested row (canonical columns). Keys are cleaned values, kept in memory only. */
export function netClaimFromRow(row: ClaimRow): NetClaim | null {
  const ref = String(row.claim_ref ?? '').trim();
  if (!ref || row.duplicate_export_row === 'true') return null;
  const parties: NetParty[] = partiesFromRow(row).map((p) => ({ role: p.role, kind: p.kind, key: p.match_key, label: p.label, source: p.source_field, local: p.claim_local, confidence: confidenceOf(p) }));
  const informant = String(row.informant ?? '').trim();
  const parlour = String(row.funeral_parlour ?? '').trim();
  const pi = informant && parlour ? normaliseProviderName(informant) === normaliseProviderName(parlour) : informant ? false : null;
  return {
    ref,
    policy: String(row.policy_ref ?? '').trim().toLowerCase(),
    // Step 3: the event date is the date of death when the file carries its
    // own column for it; older files mapped that date onto claim_date.
    death: iso(row.date_of_death) || iso(row.claim_date), inception: iso(row.policy_inception_date), registered: iso(row.death_registered_date),
    province: String(row.province ?? '').trim().toLowerCase(),
    death_province: String(row.death_province ?? '').trim().toLowerCase(),
    office: String(row.dha_office ?? '').trim().toLowerCase().replace(/\s+/g, ' '),
    link: linkSignals(row),
    parlour_informant: pi,
    parties,
  };
}

/** The network rules on a look-back file. Nothing is stored. */
export function collisionRulesForRows(rows: ClaimRow[], opts: RunOptions = {}): CollisionResult {
  const seen = new Set<string>();
  const claims: NetClaim[] = [];
  for (const r of rows) {
    const c = netClaimFromRow(r);
    if (!c || seen.has(c.ref)) continue;
    seen.add(c.ref);
    claims.push(c);
  }
  const out = runCollisionRules(claims, opts);
  for (const l of out.leads) delete l.subject_key;
  return out;
}
