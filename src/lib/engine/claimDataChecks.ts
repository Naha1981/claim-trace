// Checks a claim file can settle by itself, before anyone phones Home Affairs
// or the bank. Pure functions; no network, no storage.
import { lead, clear, type CheckResult } from './checkResult';
//
// SA ID number layout (Identification Act 68 of 1997, as issued by Home Affairs):
//   YYMMDD SSSS C A Z
//   YYMMDD  date of birth
//   SSSS    0000-4999 female, 5000-9999 male
//   C       0 citizen, 1 permanent resident (2 is used for refugees)
//   A       historically a race digit, now usually 8; not used here
//   Z       Luhn check digit
// A wrong digit is a data contradiction, not proof of anything: capture slips
// are common. The check tells a person exactly which digit disagrees.

export type Gender = 'F' | 'M';

export type ParsedSaId = {
  id: string;
  checksum_ok: boolean;
  /** Birth date as YYYY-MM-DD, or null when the six digits are not a real date. */
  birth_date: string | null;
  gender: Gender;
  citizenship: 'citizen' | 'permanent_resident' | 'refugee' | 'unknown';
};

const digitsOnly = (s: string) => (s ?? '').replace(/[\s-]/g, '');

/** Luhn check over all 13 digits. */
export function saIdLuhnOk(id: string): boolean {
  if (!/^\d{13}$/.test(id)) return false;
  let sum = 0;
  for (let i = 0; i < 13; i++) {
    let d = Number(id[12 - i]);
    if (i % 2 === 1) { d *= 2; if (d > 9) d -= 9; }
    sum += d;
  }
  return sum % 10 === 0;
}

/**
 * Reads an SA ID number. Returns null when the value is not 13 digits, so
 * internal references such as SYN-INS-0001 are never judged as ID numbers.
 * `onOrBefore` picks the century: a person cannot be born after the claim.
 */
export function parseSaId(raw: string, onOrBefore?: string): ParsedSaId | null {
  const id = digitsOnly(raw);
  if (!/^\d{13}$/.test(id)) return null;
  const yy = Number(id.slice(0, 2));
  const mm = Number(id.slice(2, 4));
  const dd = Number(id.slice(4, 6));
  const limit = onOrBefore && /^\d{4}-\d{2}-\d{2}$/.test(onOrBefore) ? onOrBefore : new Date().toISOString().slice(0, 10);
  let birth: string | null = null;
  for (const century of [2000, 1900]) {
    const y = century + yy;
    const date = new Date(Date.UTC(y, mm - 1, dd));
    if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mm - 1 || date.getUTCDate() !== dd) break;
    const iso = date.toISOString().slice(0, 10);
    if (iso <= limit) { birth = iso; break; }
  }
  const c = id[10];
  return {
    id,
    checksum_ok: saIdLuhnOk(id),
    birth_date: birth,
    gender: Number(id.slice(6, 10)) < 5000 ? 'F' : 'M',
    citizenship: c === '0' ? 'citizen' : c === '1' ? 'permanent_resident' : c === '2' ? 'refugee' : 'unknown',
  };
}

/**
 * The file's own 13-digit ID number, judged only against the file's own
 * supplied fields: check digit (Luhn), embedded birth date and gender digit.
 * A mismatch is a capture lead with an innocent explanation — one mistyped
 * digit is common on paper forms. This never confirms identity and never
 * claims a live Home Affairs (DHA) lookup was made: none is made here.
 * Internal references such as SYN-INS-0001 are not ID numbers and are skipped.
 */
export function saIdConsistencyLeads(
  idNumber: string,
  suppliedGender: string | undefined,
  suppliedBirthDate: string | undefined,
  claimRef?: string,
): CheckResult[] {
  const parsed = parseSaId(idNumber);
  if (!parsed) return [];
  const where = claimRef ? `${claimRef}: ` : '';
  const base = {
    id: 'ID1',
    rule: 'SA ID number capture check (check digit, birth date, gender)',
    innocent: 'A capture slip is common on paper and keyed forms: one mistyped digit changes the check digit, the birth date or the gender digit, and the person entering it rarely notices.',
    next_step: 'Compare the number with the ID document in the claim file and correct the record. ClaimTrace never contacted Home Affairs for this check.',
    severity: 'review' as const,
  };
  const out: CheckResult[] = [];
  if (!parsed.checksum_ok) {
    out.push(lead(base, `${where}the 13-digit ID number fails its check digit, so at least one of the other digits was mistyped or transposed.`));
  }
  // Month 13 (or day 32, or 30 February) passes Luhn on a lucky day, but the
  // first six digits must be a date that exists. parseSaId reports null for
  // impossible dates; that is a lead, never a silent pass.
  if (!parsed.birth_date) {
    out.push(lead(base, `${where}the first six digits of the ID number (${parsed.id.slice(0, 6)}) are not a real date of birth, so at least one of those digits was mistyped.`));
  }
  const suppliedDob = (suppliedBirthDate ?? '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(suppliedDob) && parsed.birth_date && parsed.birth_date !== suppliedDob) {
    out.push(lead(base, `${where}the ID number encodes a birth date of ${parsed.birth_date}, but the file supplies ${suppliedDob}.`));
  }
  const suppliedSex = normaliseGender(suppliedGender);
  if (suppliedSex && suppliedSex !== parsed.gender) {
    out.push(lead(base, `${where}the ID number's gender digit reads ${GENDER_WORD[parsed.gender]}, but the file supplies ${GENDER_WORD[suppliedSex]}.`));
  }
  if (!out.length) {
    const compared = [parsed.birth_date ? 'birth date' : '', suppliedSex ? 'gender' : ''].filter(Boolean).join(' and ');
    out.push(clear(base, `${where}the check digit agrees${compared ? `, and the supplied ${compared} match` : ''} the ID number's own digits. Data on this file only — no live Home Affairs confirmation was made.`));
  }
  return out;
}

/** F, M or '' from the many ways files write gender. */
export function normaliseGender(v: string | undefined): Gender | '' {
  const s = (v ?? '').trim().toLowerCase();
  if (/^(f|female|woman|vroulik|mrs|ms|miss)$/.test(s)) return 'F';
  if (/^(m|male|man|manlik|mr)$/.test(s)) return 'M';
  return '';
}

export const GENDER_WORD: Record<Gender, string> = { F: 'female', M: 'male' };

/**
 * Bank account numbers that cannot belong to a real SA account, from the file
 * alone. Only all-digit values are judged; internal tokens are skipped.
 * Existence is never decided here: that needs the bank (AVS).
 */
export function bankAccountProblem(raw: string | undefined): string | null {
  const v = (raw ?? '').trim();
  if (!v || !/^[\d\s-]+$/.test(v)) return null;
  const d = digitsOnly(v);
  if (d.length < 6) return `has only ${d.length} digits; SA bank account numbers are longer`;
  if (d.length > 13) return `has ${d.length} digits; SA bank account numbers are shorter`;
  if (/^(\d)\1+$/.test(d)) return 'is one digit repeated, which is a placeholder, not an account';
  if ('01234567890123'.includes(d) || '98765432109876'.includes(d)) return 'is a run of consecutive digits, which is a placeholder, not an account';
  return null;
}

/**
 * Universal branch codes of the larger SA banks, for display next to a bank
 * check. A missing code is not a problem: many files carry the branch code of
 * a specific branch.
 */
export const UNIVERSAL_BRANCH_CODES: Record<string, string> = {
  '632005': 'Absa',
  '470010': 'Capitec',
  '250655': 'FNB',
  '198765': 'Nedbank',
  '051001': 'Standard Bank',
  '430000': 'African Bank',
  '580105': 'Investec',
  '678910': 'TymeBank',
  '679000': 'Discovery Bank',
  '462005': 'Bidvest Bank',
};

/**
 * One key for one provider however the file spells it: "Ubuntu Funerals",
 * "UBUNTU FUNERAL SERVICES (PTY) LTD" and "Ubuntu Funeral Services" become
 * "ubuntu". Words that describe the trade or company type are dropped; the
 * name is kept when nothing else is left.
 */
const PROVIDER_NOISE = new Set([
  'pty', 'ltd', 'limited', 'cc', 'inc', 'npc', 'the', 'and', 'en',
  'funeral', 'funerals', 'parlour', 'parlours', 'parlor', 'parlors', 'services', 'service', 'home', 'homes',
  'undertaker', 'undertakers', 'directors', 'director', 'group', 'holdings', 'enterprise', 'enterprises', 'trading', 'as', 'ta',
  'dr', 'doctor', 'drs', 'practice', 'medical', 'clinic', 'surgery',
]);
export function normaliseProviderName(name: string | undefined): string {
  const words = (name ?? '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim().split(/\s+/).filter(Boolean);
  const kept = words.filter((w) => !PROVIDER_NOISE.has(w));
  return (kept.length ? kept : words).join(' ');
}

/** Lower-case, trimmed, single-spaced; e-mail and address comparison. */export function normaliseContact(kind: 'phone' | 'email' | 'address', raw: string | undefined): string {
  const v = (raw ?? '').trim().toLowerCase();
  if (!v) return '';
  if (kind === 'email') return /@/.test(v) ? v.replace(/\s+/g, '') : '';
  if (kind === 'phone') {
    const d = v.replace(/[^\d+]/g, '');
    if (/^\+27\d{9}$/.test(d)) return '0' + d.slice(3);
    if (/^27\d{9}$/.test(d)) return '0' + d.slice(2);
    return d.length >= 7 ? d : v; // tokens such as SYN-PH-001 stay as they are
  }
  return v.replace(/[^a-z0-9]+/g, ' ').replace(/\b(street|str|st)\b/g, 'st').replace(/\b(avenue|ave)\b/g, 'ave').replace(/\b(road|rd)\b/g, 'rd').trim();
}

/** Whole rands from a cell; null when blank or unreadable (blank is not zero). */
export function moneyOrNull(raw: string | undefined): number | null {
  const v = (raw ?? '').trim();
  if (!v) return null;
  let t = v.replace(/[Rr\s]/g, '');
  if (t.includes(',') && t.includes('.')) t = t.replace(/,/g, '');
  else if (t.includes(',')) { const p = t.split(','); t = p.length === 2 && p[1].length === 2 ? p[0] + '.' + p[1] : t.replace(/,/g, ''); }
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/** yes / no / '' from the ways files write a flag. */
export function yesNo(raw: string | undefined): 'yes' | 'no' | '' {
  const s = (raw ?? '').trim().toLowerCase();
  if (/^(y|yes|true|1|ja)$/.test(s)) return 'yes';
  if (/^(n|no|false|0|nee)$/.test(s)) return 'no';
  return '';
}
