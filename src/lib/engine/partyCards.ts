// Party cards (Fraud Network Investigation, Phase 1): the people, providers and
// contact points on a claim, each read into a normalised form so the same party
// typed two ways on two claims becomes one party.
//
// This file is pure: no database, no network. server/partyCards.ts turns each
// normalised key into a keyed token (HMAC with a per-tenant key) and stores it.
//
// Rules:
// * A person joins across claims only by a 13-digit ID number. Without one the
//   person stays on their own claim: a name alone never merges two people.
// * A bank account never leaves this file as digits: only its matching key
//   (hashed by the store before it is saved) and a last-four mask.
// * Nothing here is a finding. A party seen on several claims is shown as a
//   count; Phase 2 rates that against a peer baseline and gives the innocent
//   explanation beside it.
import { parsePhoneNumberFromString } from 'libphonenumber-js/min';
import { normaliseProviderName, saIdLuhnOk } from './claimDataChecks';
import type { ClaimRow } from './leakageEngine';

/** What a party is. Plain strings so a new kind needs no schema change. */
export const PARTY_KINDS = ['person', 'bank_account', 'phone', 'email', 'address', 'funeral_parlour', 'doctor', 'agent', 'household', 'lawyer', 'invoice', 'invoice_number'] as const;
export type PartyKind = (typeof PARTY_KINDS)[number];

/** The part a party plays on one claim. Generic text in the database; these are the funeral and life roles. */
export const PARTY_ROLES = {
  deceased: 'Deceased (life insured)',
  policyholder: 'Policyholder',
  claimant: 'Claimant',
  beneficiary: 'Beneficiary',
  account_holder: 'Bank account holder',
  payout_account: 'Payout bank account',
  contact_phone: 'Contact phone',
  contact_email: 'Contact e-mail',
  address: 'Address',
  funeral_parlour: 'Funeral parlour',
  certifying_doctor: 'Certifying doctor',
  agent: 'Agent or broker',
  household: 'Household',
  lawyer: 'Lawyer or claims representative',
  parlour_invoice: 'Funeral parlour invoice',
} as const;
export type PartyRole = keyof typeof PARTY_ROLES;
export const roleLabel = (role: string): string => (PARTY_ROLES as Record<string, string>)[role] ?? role.replace(/_/g, ' ');

/** One party on one claim, before it is tokenised. */
export type PartyDraft = {
  role: PartyRole;
  kind: PartyKind;
  /** What the token is made from. Never shown or stored as is. */
  match_key: string;
  /** True when the party exists only on this claim (a person with no ID number). */
  claim_local: boolean;
  /** Safe for every reader: a mask, initials or an organisation name. */
  label: string;
  /** As given on the claim. Null for bank accounts. */
  raw_value: string | null;
  /** As read for matching. Null for bank accounts. */
  normalised: string | null;
  name_raw: string | null;
  name_normalised: string | null;
  /** Where the value came from, for example "column phone". */
  source_field: string;
  /** What reading the value showed, for the reviewer. Not a finding. */
  notes: string[];
};

// ---------------- Normalisers ----------------

/** South African phone numbers to E.164 (+27…). Three typings of one number give one value. */
export function normalisePhone(raw: string | undefined): { value: string; valid: boolean } | null {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  const p = parsePhoneNumberFromString(s, 'ZA');
  if (p && p.isPossible()) return { value: p.number, valid: p.isValid() };
  const d = s.replace(/\D/g, '');
  if (d.length < 7) return null;
  return { value: d, valid: false };
}

export function normaliseEmail(raw: string | undefined): string | null {
  const v = String(raw ?? '').trim().toLowerCase().replace(/\s+/g, '');
  return /^[^@]+@[^@]+\.[^@]+$/.test(v) ? v : null;
}

const TITLES = new Set(['mr', 'mrs', 'ms', 'miss', 'mx', 'dr', 'prof', 'rev', 'adv', 'me', 'mnr', 'mev', 'late', 'the']);

/** Names: no accents, no titles, no punctuation, single spaces. Used for display matching only, never to merge people. */
export function normaliseName(raw: string | undefined): string {
  return String(raw ?? '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9' -]+/g, ' ').replace(/['-]/g, ' ')
    .split(/\s+/).filter((w) => w && !TITLES.has(w)).join(' ');
}

export function initials(name: string): string {
  return normaliseName(name).split(' ').filter(Boolean).map((w) => `${w[0].toUpperCase()}.`).join(' ');
}

/** A 13-digit SA ID number, or null. The checksum is reported, not enforced. */
export function normaliseIdNumber(raw: string | undefined): { value: string; checksum_ok: boolean } | null {
  const d = String(raw ?? '').replace(/\D/g, '');
  return d.length === 13 ? { value: d, checksum_ok: saIdLuhnOk(d) } : null;
}

/** Bank account digits for matching. The branch code is left out, so an account typed with or without it still matches. */
export function bankAccountDigits(raw: string | undefined): string | null {
  const d = String(raw ?? '').replace(/\D/g, '');
  return d.length >= 6 && d.length <= 20 ? d : null;
}

export const maskTail = (digits: string): string => '•••• ' + digits.slice(-4);

// ---------------- Address normaliser adapter ----------------

export type AddressParse = { normalised: string; postal_code: string | null; engine: string };
export interface AddressNormaliser {
  readonly id: string;
  readonly enabled: boolean;
  /** Why the adapter is off, when it is. */
  readonly note: string;
  normalise(raw: string): AddressParse | null;
}

const STREET_WORDS: Record<string, string> = {
  st: 'street', str: 'street', rd: 'road', ave: 'avenue', av: 'avenue', dr: 'drive', drv: 'drive', cres: 'crescent', cr: 'crescent',
  ln: 'lane', pl: 'place', blvd: 'boulevard', hwy: 'highway', cnr: 'corner', ext: 'extension', sq: 'square', ct: 'court',
  cl: 'close', tce: 'terrace', pk: 'park', apt: 'unit', flat: 'unit', fl: 'unit', stand: 'erf', vlg: 'village', gdns: 'gardens', hts: 'heights',
};
const COUNTRY_TAIL = /\b(south africa|republic of south africa|rsa|za)\s*$/;

/** Rule-based: lower case, no punctuation, street words spelled out, postal code read from the end. */
export const ruleBasedAddress: AddressNormaliser = {
  id: 'rule_based',
  enabled: true,
  note: 'Built in. Spells out street abbreviations and reads the 4-digit postal code at the end.',
  normalise(raw: string): AddressParse | null {
    let s = String(raw ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
    if (!s) return null;
    s = s.replace(COUNTRY_TAIL, '').trim();
    const words = s.split(' ').filter((w) => w !== 'no' && w !== 'number');
    let postal: string | null = null;
    if (words.length > 1 && /^\d{4}$/.test(words[words.length - 1])) postal = words.pop()!;
    const out = words.map((w) => STREET_WORDS[w] ?? w).join(' ').trim();
    if (!out) return null;
    return { normalised: postal ? `${out} ${postal}` : out, postal_code: postal, engine: 'rule_based' };
  },
};

/** Slot for libpostal. Off: it needs its own always-on service (about 2 GB of memory), which the owner chose not to run. */
export const libpostalAddress: AddressNormaliser = {
  id: 'libpostal',
  enabled: false,
  note: 'Off. Needs a separate libpostal service; turn on only when one is run.',
  normalise: () => null,
};

export const ADDRESS_NORMALISERS: readonly AddressNormaliser[] = [ruleBasedAddress, libpostalAddress];
export function activeAddressNormaliser(list: readonly AddressNormaliser[] = ADDRESS_NORMALISERS): AddressNormaliser {
  return list.find((a) => a.enabled && a.id !== 'rule_based') ?? ruleBasedAddress;
}

// ---------------- Builder ----------------

const cell = (row: ClaimRow, col: string) => String(row[col] ?? '').trim();
const clip = (s: string, n = 300) => s.slice(0, n);

function person(role: PartyRole, claimRef: string, idRaw: string, nameRaw: string, idCol: string, nameCol: string): PartyDraft | null {
  if (!idRaw && !nameRaw) return null;
  const id = normaliseIdNumber(idRaw);
  const name = normaliseName(nameRaw);
  const notes: string[] = [];
  if (idRaw && !id) notes.push('ID number is not 13 digits, so this person is kept to this claim.');
  if (id && !id.checksum_ok) notes.push('ID number fails its check digit.');
  if (id) {
    return {
      role, kind: 'person', match_key: `id:${id.value}`, claim_local: false, label: `ID ${maskTail(id.value)}`,
      raw_value: clip(idRaw), normalised: id.value, name_raw: nameRaw ? clip(nameRaw) : null, name_normalised: name || null,
      source_field: nameRaw ? `columns ${idCol}, ${nameCol}` : `column ${idCol}`, notes,
    };
  }
  if (!name) return null;
  return {
    role, kind: 'person', match_key: `local:${claimRef}:${role}:${name}`, claim_local: true, label: initials(nameRaw) || 'Unnamed',
    raw_value: idRaw ? clip(idRaw) : null, normalised: null, name_raw: clip(nameRaw), name_normalised: name,
    source_field: idRaw ? `columns ${idCol}, ${nameCol}` : `column ${nameCol}`, notes: [...notes, 'No ID number: shown on this claim only, never joined by name.'],
  };
}

function bank(raw: string, holderName: string, col: string): PartyDraft | null {
  const digits = bankAccountDigits(raw);
  if (!digits) return null;
  return {
    role: 'payout_account', kind: 'bank_account', match_key: `bank:${digits}`, claim_local: false, label: maskTail(digits),
    raw_value: null, normalised: null, name_raw: null, name_normalised: null, source_field: `column ${col}`,
    notes: holderName ? [] : ['No account holder name given.'],
  };
}

/** Invoice numbers this long are distinctive enough to compare across parlours (a short number such as
 *  1001 is issued by every parlour and is compared within one parlour only). */
export const DISTINCTIVE_INVOICE_CHARS = 10;

/** The parlour's invoice number. Joined only within the same parlour (two parlours can both issue
 *  invoice 1001); with no parlour on the claim it stays on its own claim and is never joined.
 *  A distinctive number (see DISTINCTIVE_INVOICE_CHARS) is also kept on its own, so the same invoice
 *  under two parlour names can be seen; see invoiceNumber below. */
function invoice(raw: string, parlourRaw: string, ref: string): PartyDraft | null {
  const inv = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!inv) return null;
  const parlour = normaliseProviderName(parlourRaw);
  const label = clip(`Invoice ${raw.replace(/\s+/g, ' ').trim()}${parlourRaw.trim() ? ` (${parlourRaw.replace(/\s+/g, ' ').trim()})` : ''}`, 120);
  if (!parlour) {
    return { role: 'parlour_invoice', kind: 'invoice', match_key: `local:${ref}:invoice:${inv}`, claim_local: true, label, raw_value: clip(raw), normalised: inv, name_raw: null, name_normalised: null, source_field: 'column parlour_invoice_ref', notes: ['No funeral parlour on the claim: shown on this claim only, never joined.'] };
  }
  return { role: 'parlour_invoice', kind: 'invoice', match_key: `invoice:${parlour}\u001f${inv}`, claim_local: false, label, raw_value: clip(raw), normalised: `${parlour}|${inv}`, name_raw: null, name_normalised: null, source_field: 'columns parlour_invoice_ref, funeral_parlour', notes: [] };
}

/** A distinctive invoice number on its own, whatever parlour it came with. */
function invoiceNumber(raw: string, parlourRaw: string): PartyDraft | null {
  const inv = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (inv.length < DISTINCTIVE_INVOICE_CHARS) return null;
  const label = clip(`Invoice ${raw.replace(/\s+/g, ' ').trim()}`, 120);
  return { role: 'parlour_invoice', kind: 'invoice_number', match_key: `invoice_number:${inv}`, claim_local: false, label, raw_value: clip(raw), normalised: inv, name_raw: null, name_normalised: null, source_field: 'column parlour_invoice_ref', notes: parlourRaw.trim() ? [] : ['No funeral parlour on the claim.'] };
}

function plain(role: PartyRole, kind: PartyKind, raw: string, col: string, address = activeAddressNormaliser()): PartyDraft | null {
  if (!raw) return null;
  let norm: string | null = null;
  let label = '';
  const notes: string[] = [];
  if (kind === 'phone') {
    const p = normalisePhone(raw);
    if (!p) return null;
    norm = p.value; label = maskTail(p.value.replace(/\D/g, ''));
    if (!p.valid) notes.push('Not a valid South African number; matched on its digits only.');
  } else if (kind === 'email') {
    norm = normaliseEmail(raw);
    if (!norm) return null;
    label = `${norm[0]}•••@${norm.split('@')[1]}`;
  } else if (kind === 'address') {
    const a = address.normalise(raw);
    if (!a) return null;
    norm = a.normalised; label = a.postal_code ? `Address •••• ${a.postal_code}` : 'Address ••••';
    if (!a.postal_code) notes.push('No postal code at the end of the address.');
  } else if (kind === 'funeral_parlour' || kind === 'doctor' || kind === 'lawyer') {
    norm = normaliseProviderName(raw);
    if (!norm) return null;
    label = clip(raw.replace(/\s+/g, ' '), 120);
  } else {
    norm = raw.toLowerCase().replace(/\s+/g, ' ').trim();
    if (!norm) return null;
    label = kind === 'household' ? 'Household' : clip(raw.replace(/\s+/g, ' '), 120);
  }
  return { role, kind, match_key: `${kind}:${norm}`, claim_local: false, label, raw_value: clip(raw), normalised: norm, name_raw: null, name_normalised: null, source_field: `column ${col}`, notes };
}

/** Parties on one uploaded claim row (canonical columns from claimsFileIngest). */
export function partiesFromRow(row: ClaimRow, address: AddressNormaliser = activeAddressNormaliser()): PartyDraft[] {
  const ref = cell(row, 'claim_ref');
  if (!ref) return [];
  const out = [
    person('deceased', ref, cell(row, 'insured_id'), cell(row, 'insured_name'), 'insured_id', 'insured_name'),
    person('policyholder', ref, cell(row, 'policyholder_id'), '', 'policyholder_id', ''),
    person('claimant', ref, cell(row, 'claimant_id'), cell(row, 'claimant_name'), 'claimant_id', 'claimant_name'),
    person('beneficiary', ref, '', cell(row, 'beneficiary_name'), '', 'beneficiary_name'),
    person('account_holder', ref, '', cell(row, 'account_holder'), '', 'account_holder'),
    bank(cell(row, 'bank_account'), cell(row, 'account_holder'), 'bank_account'),
    plain('contact_phone', 'phone', cell(row, 'phone'), 'phone'),
    plain('contact_email', 'email', cell(row, 'email'), 'email'),
    plain('address', 'address', cell(row, 'address'), 'address', address),
    plain('funeral_parlour', 'funeral_parlour', cell(row, 'funeral_parlour'), 'funeral_parlour'),
    plain('certifying_doctor', 'doctor', cell(row, 'doctor'), 'doctor'),
    plain('agent', 'agent', cell(row, 'agent'), 'agent'),
    plain('household', 'household', cell(row, 'household'), 'household'),
    plain('lawyer', 'lawyer', cell(row, 'lawyer'), 'lawyer'),
    invoice(cell(row, 'parlour_invoice_ref'), cell(row, 'funeral_parlour'), ref),
    invoiceNumber(cell(row, 'parlour_invoice_ref'), cell(row, 'funeral_parlour')),
  ];
  return dedupe(out);
}

/** Parties on a claim lodged by hand or by API (the intake fields). */
export function partiesFromLodge(claimRef: string, fields: Partial<Record<string, string>>): PartyDraft[] {
  const ref = String(claimRef ?? '').trim();
  if (!ref) return [];
  const identity = String(fields.claimant_identity ?? '').trim();
  const idMatch = identity.match(/\d[\d\s-]{11,}\d/);
  const idRaw = idMatch && normaliseIdNumber(idMatch[0]) ? idMatch[0] : '';
  const nameRaw = (idRaw ? identity.replace(idRaw, ' ') : identity).replace(/[,;|()]+/g, ' ').replace(/\s+/g, ' ').trim();
  return dedupe([
    person('claimant', ref, idRaw, nameRaw, 'claimant_identity', 'claimant_identity'),
    person('beneficiary', ref, '', String(fields.beneficiary ?? '').trim(), '', 'beneficiary'),
    bank(String(fields.bank_details ?? ''), '', 'bank_details'),
  ]);
}

function dedupe(list: (PartyDraft | null)[]): PartyDraft[] {
  const seen = new Set<string>();
  const out: PartyDraft[] = [];
  for (const p of list) {
    if (!p) continue;
    const k = `${p.role}\u001f${p.kind}\u001f${p.match_key}`;
    if (seen.has(k)) continue;
    seen.add(k); out.push(p);
  }
  return out;
}

// ---------------- Shared parties ----------------

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const PROVIDER_KINDS = new Set(['funeral_parlour', 'doctor', 'agent', 'lawyer']);
const CONTACT_WORDS: Record<string, string> = { phone: 'a phone', email: 'an e-mail address', address: 'an address', bank_account: 'a bank account' };

export type SharedNote = { other_claims: number; same_household: boolean; text: string | null };

/**
 * Plain wording for a party seen on other claims. Not a flag: the count is
 * shown so a person can look, and a household link is named as the likely
 * innocent reason.
 */
export function sharedNote(kind: string, otherClaims: number, otherClaimsInSameHousehold: number): SharedNote {
  if (otherClaims <= 0) return { other_claims: 0, same_household: false, text: null };
  const same = otherClaimsInSameHousehold === otherClaims;
  const n = otherClaims === 1 ? '1 other claim' : `${otherClaims} other claims`;
  if (kind === 'household') return { other_claims: otherClaims, same_household: true, text: `Household on ${n}.` };
  // Providers serve many families; being on several claims is normal. Phase 2 compares their rate with peers.
  if (PROVIDER_KINDS.has(kind)) return { other_claims: otherClaims, same_household: same, text: `Used on ${n}.` };
  if (same && kind === 'person') return { other_claims: otherClaims, same_household: true, text: `${cap(n)}, same household. One relative often claims for several family members.` };
  if (same && CONTACT_WORDS[kind]) return { other_claims: otherClaims, same_household: true, text: `${cap(n)}, same household. Families often share ${CONTACT_WORDS[kind]}.` };
  return { other_claims: otherClaims, same_household: same, text: `Also on ${n}.` };
}

export const CHECK_STATUSES = ['verified', 'unverified', 'failed'] as const;
export type CheckStatus = (typeof CHECK_STATUSES)[number];

/** One line of a party card, as the API returns it. */
export type PartyCardEntry = {
  party_id: string;
  kind: string;
  role: string;
  role_label: string;
  label: string;
  /** The value as given, for claim handlers only. Never set for bank accounts. */
  value: string | null;
  name: string | null;
  value_state: 'shown' | 'masked' | 'erased';
  source: string;
  notes: string;
  captured_at: string;
  other_claims: number;
  other_claim_refs: string[];
  same_household: boolean;
  shared_text: string | null;
  latest_check: { check_name: string; status: CheckStatus; source: string; answer_received: string; checked_at: string; checked_by: string; cost_zar: number | null } | null;
};
export type PartyCard = { claim_ref: string; parties: PartyCardEntry[]; can_see_personal: boolean; can_record_check: boolean };

export type CheckInput = { check_name: string; status: CheckStatus; source: string; answer_received: string; checked_at: string; cost_cents: number | null; claim_ref: string | null };

/** Validates a recorded check on a party. Dates in the future and empty answers are refused. */
export function validateCheck(body: unknown, now: Date): { ok: true; value: CheckInput } | { ok: false; error: string } {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const str = (k: string) => (typeof b[k] === 'string' ? (b[k] as string).trim() : '');
  const check_name = str('check_name');
  const status = str('status') as CheckStatus;
  const source = str('source');
  const answer_received = str('answer_received');
  const checkedRaw = str('checked_at');
  if (check_name.length < 2 || check_name.length > 120) return { ok: false, error: 'Say what was checked (2 to 120 characters).' };
  if (!CHECK_STATUSES.includes(status)) return { ok: false, error: 'Choose verified, unverified or failed.' };
  if (source.length < 2 || source.length > 200) return { ok: false, error: 'Say where it was checked (2 to 200 characters).' };
  if (answer_received.length < 2 || answer_received.length > 1000) return { ok: false, error: 'Write the answer you received (2 to 1000 characters).' };
  if (/\d{9,}/.test(answer_received.replace(/[\s-]/g, ''))) return { ok: false, error: 'Leave long numbers (ID or account numbers) out of the answer.' };
  const at = checkedRaw ? new Date(checkedRaw) : now;
  if (Number.isNaN(at.getTime())) return { ok: false, error: 'The check date is not a date.' };
  if (at.getTime() > now.getTime() + 5 * 60_000) return { ok: false, error: 'The check date is in the future.' };
  let cost_cents: number | null = null;
  if (b.cost_zar !== undefined && b.cost_zar !== null && b.cost_zar !== '') {
    const c = Number(b.cost_zar);
    if (!Number.isFinite(c) || c < 0 || c > 1_000_000) return { ok: false, error: 'The cost must be a rand amount from 0 to 1,000,000.' };
    cost_cents = Math.round(c * 100);
  }
  const claim_ref = str('claim_ref').slice(0, 120) || null;
  return { ok: true, value: { check_name, status, source, answer_received, checked_at: at.toISOString(), cost_cents, claim_ref } };
}
