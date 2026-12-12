// Pseudonyms for test runs (POPIA). Not a production feature.
//
// An insurer trying ClaimTrace on its own past claims can replace names, ID
// numbers and contact details before the file leaves the browser (or its own
// machine, with scripts/pseudonymise-claims.mts). The same value always gets
// the same pseudonym under one key, so one phone number on ten claims is still
// one phone number on ten claims, and the cross-claim checks still work.
//
// What stays usable on purpose:
//  - SA ID numbers keep their birth date, gender digits, citizenship digit and
//    whether the check digit passes, so the ID checks still run. The rest of
//    the number is replaced.
//  - A bank account number that cannot be valid is kept as it is: it cannot
//    point to anyone, and the check needs it.
//  - Claim and policy references stay, so a lead can be found again in the
//    insurer's own system. Parlours, offices, provinces and causes of death
//    stay: they are organisations or facts the rules need, not people.
//
// The key is random per run, held in memory only and never sent. Without it
// nobody, including ClaimTrace, can turn a pseudonym back into the value.

import { sha256Hex } from './vault';
import { bankAccountProblem, normaliseContact, parseSaId } from './claimDataChecks';
import type { ClaimRow } from './leakageEngine';

export const TEST_RUN_NOTICE = 'Test run: names, ID numbers and contact details are replaced with pseudonyms before the file is analysed. Links between claims are kept.';

export type PseudonymReport = {
  key_fingerprint: string;
  replaced: Record<string, number>;
  kept: string[];
  note: string;
};

const NAME_COLUMNS = ['insured_name', 'claimant_name', 'beneficiary_name', 'account_holder'] as const;
const PERSON_LABEL_COLUMNS = { doctor: 'Doctor', agent: 'Agent' } as const;
const SA_ID_COLUMNS = ['insured_id', 'claimant_id'] as const;
const TOKEN_COLUMNS = { policyholder_id: 'H', household: 'HH', document_hash: 'doc' } as const;

export function newPseudonymKey(): string {
  const bytes = new Uint8Array(32);
  globalThis.crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function pseudonymiseRows(rows: ClaimRow[], key: string): { rows: ClaimRow[]; report: PseudonymReport } {
  if (!/^[0-9a-f]{32,}$/i.test(key)) throw new Error('A pseudonym key of at least 32 hex characters is required.');
  const h = (kind: string, value: string, salt = 0) => sha256Hex(`${key}\u0000${kind}\u0000${salt}\u0000${value}`);
  const replaced: Record<string, number> = {};
  const count = (col: string) => { replaced[col] = (replaced[col] ?? 0) + 1; };

  // A pseudonym must never equal a real ID number, phone number or bank account in the same
  // file: an SA ID pseudonym keeps the birth date and gender digits, so it can otherwise land on
  // another person's real ID number.
  const originals = new Set<string>();
  for (const row of rows) {
    for (const col of SA_ID_COLUMNS) if (row[col]) originals.add(row[col].replace(/\D/g, ''));
    if (row.phone) { const v = normaliseContact('phone', row.phone); if (v) originals.add(v); originals.add(row.phone.replace(/\D/g, '')); }
    if (row.bank_account) originals.add(row.bank_account.replace(/\D/g, ''));
  }
  originals.delete('');

  // Same value, same pseudonym; two different values never share one.
  const memo = new Map<string, string>();
  const owner = new Map<string, string>();
  const unique = (kind: string, value: string, make: (salt: number) => string): string => {
    const memoKey = `${kind}\u0000${value}`;
    const hit = memo.get(memoKey);
    if (hit !== undefined) return hit;
    for (let salt = 0; salt < 50; salt++) {
      const token = make(salt);
      if (originals.has(token)) continue;
      const taken = owner.get(`${kind}\u0000${token}`);
      if (taken === undefined || taken === value) { owner.set(`${kind}\u0000${token}`, value); memo.set(memoKey, token); return token; }
    }
    throw new Error('Could not make a unique pseudonym.');
  };

  const name = (raw: string) => {
    const words = raw.replace(/\([^)]*\)/g, ' ').trim().toLowerCase().replace(/\s+/g, ' ').split(' ').filter(Boolean);
    if (!words.length) return '';
    const surname = words[words.length - 1];
    const given = words.slice(0, -1).join(' ');
    const fam = unique('surname', surname, (s) => 'Fam' + h('surname', surname, s).slice(0, 6));
    return given ? `${unique('given', given, (s) => 'Person' + h('given', given, s).slice(0, 6))} ${fam}` : fam;
  };

  const luhnDigit = (first12: string) => {
    for (let d = 0; d <= 9; d++) {
      const id = first12 + d;
      let sum = 0;
      for (let i = 0; i < 13; i++) { let x = Number(id[12 - i]); if (i % 2 === 1) { x *= 2; if (x > 9) x -= 9; } sum += x; }
      if (sum % 10 === 0) return d;
    }
    return 0;
  };
  const saId = (raw: string) => {
    const digits = raw.replace(/\D/g, '');
    const parsed = /^\d{13}$/.test(digits) ? parseSaId(digits) : null;
    if (!parsed) return unique('id', raw.trim().toLowerCase(), (s) => 'ID-' + h('id', raw.trim().toLowerCase(), s).slice(0, 10));
    return unique('said', digits, (s) => {
      const n = parseInt(h('said', digits, s).slice(0, 8), 16) % 5000;
      const serial = String(parsed.gender === 'F' ? n : 5000 + n).padStart(4, '0');
      const first12 = digits.slice(0, 6) + serial + digits[10] + digits[11];
      const good = luhnDigit(first12);
      // Keep a failing check digit failing, so the check still sees it.
      return first12 + (parsed.checksum_ok ? good : (good + 1 + (parseInt(digits[12], 10) % 8)) % 10);
    });
  };

  const phone = (raw: string) => {
    const v = normaliseContact('phone', raw);
    if (!v) return '';
    return unique('phone', v, (s) => '0' + String(parseInt(h('phone', v, s).slice(0, 12), 16) % 1_000_000_000).padStart(9, '0'));
  };
  const email = (raw: string) => {
    const v = normaliseContact('email', raw);
    return v ? unique('email', v, (s) => `p${h('email', v, s).slice(0, 10)}@pseudonym.invalid`) : '';
  };
  const address = (raw: string) => {
    const v = normaliseContact('address', raw);
    return v ? unique('address', v, (s) => `Address ${h('address', v, s).slice(0, 10)}`) : '';
  };
  const bank = (raw: string) => {
    const v = raw.trim();
    if (!v || bankAccountProblem(v)) return v;
    const digits = v.replace(/\D/g, '');
    if (!digits) return unique('bank', v.toLowerCase(), (s) => 'ACC-' + h('bank', v.toLowerCase(), s).slice(0, 10));
    return unique('bank', digits, (s) => {
      for (let t = 0; t < 20; t++) {
        const hex = h('bank', digits, s * 20 + t);
        let out = '';
        for (let i = 0; out.length < digits.length; i++) out += String(parseInt(hex.slice((i * 2) % 60, (i * 2) % 60 + 2), 16) % 10);
        if (out[0] === '0') out = '1' + out.slice(1);
        if (!bankAccountProblem(out)) return out;
      }
      return digits;
    });
  };
  const sapsCase = (raw: string) => {
    const v = raw.trim();
    const m = /^(?:cas\s*)?(\d{1,5})\s*\/\s*(\d{1,2})\s*\/\s*(\d{4})$/i.exec(v);
    if (!m) return unique('case', v.toLowerCase(), (s) => 'Case-' + h('case', v.toLowerCase(), s).slice(0, 8));
    return unique('case', v.toLowerCase(), (s) => `CAS ${1 + (parseInt(h('case', v.toLowerCase(), s).slice(0, 6), 16) % 9999)}/${m[2]}/${m[3]}`);
  };

  const out = rows.map((row) => {
    const r: ClaimRow = { ...row };
    for (const col of NAME_COLUMNS) if (r[col]) { r[col] = name(r[col]); count(col); }
    for (const [col, label] of Object.entries(PERSON_LABEL_COLUMNS)) if (r[col]) { const v = r[col].trim().toLowerCase(); r[col] = `${label} ${unique(col, v, (s) => h(col, v, s).slice(0, 6))}`; count(col); }
    for (const col of SA_ID_COLUMNS) if (r[col]) { r[col] = saId(r[col]); count(col); }
    for (const [col, prefix] of Object.entries(TOKEN_COLUMNS)) if (r[col]) { const v = r[col].trim().toLowerCase(); r[col] = `${prefix}-${unique(col, v, (s) => h(col, v, s).slice(0, 10))}`; count(col); }
    if (r.phone) { r.phone = phone(r.phone); count('phone'); }
    if (r.email) { r.email = email(r.email); count('email'); }
    if (r.address) { r.address = address(r.address); count('address'); }
    if (r.bank_account) { const before = r.bank_account; r.bank_account = bank(r.bank_account); if (r.bank_account !== before) count('bank_account'); }
    if (r.saps_case_number) { r.saps_case_number = sapsCase(r.saps_case_number); count('saps_case_number'); }
    return r;
  });

  const all = new Set(rows.flatMap((r) => Object.keys(r).filter((k) => r[k])));
  return {
    rows: out,
    report: {
      key_fingerprint: sha256Hex(key).slice(0, 8),
      replaced,
      kept: [...all].filter((c) => !(c in replaced) && c !== 'bank_account').sort(),
      note: 'SA ID pseudonyms keep the birth date, gender digits and check-digit result so the ID checks still run. Bank account numbers that cannot be valid are kept as they are. The key is not stored; without it a pseudonym cannot be turned back.',
    },
  };
}

/** Canonical rows back to CSV, for sending to the analysis route. */
export function rowsToCsv(rows: ClaimRow[]): string {
  const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const esc = (v: string) => (/[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v);
  return cols.join(',') + '\n' + rows.map((r) => cols.map((c) => esc(r[c] ?? '')).join(',')).join('\n') + '\n';
}
