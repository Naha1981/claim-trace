// Does the claim pack agree with itself?
//
// ClaimTrace cannot tell a good forgery from the file alone, and never claims
// to. What it can do is check that the documents agree with each other and
// with the claim: the statement adds up, its dates fit the claim, the account
// holder is the payee, the ID number fits the person, the certificate fits the
// claim. Anything that cannot be checked is flagged, not approved, and goes to
// the issuer (bank, Home Affairs) to confirm.

import { normaliseGender, parseSaId } from './claimDataChecks';

export type ConsistencyResult = 'consistent' | 'inconsistent' | 'cannot_verify';
export type ConsistencyCheck = { id: string; group: 'Bank statement' | 'ID document' | 'Death certificate'; label: string; result: ConsistencyResult; detail: string; next_step: string };
export type StatementLine = { date: string; description: string; amount: number; balance: number | null };

export type PackFacts = {
  claim: {
    insured_name?: string; date_of_death?: string; submitted_at?: string;
    payee_name?: string; payee_id?: string; payee_gender?: string; payee_birth_date?: string; bank_account?: string;
  };
  statement?: { account_holder?: string; account_number?: string; period_start?: string; period_end?: string; opening_balance?: number | null; closing_balance?: number | null; lines: StatementLine[] };
  id_document?: { id_number?: string; name?: string; gender?: string; birth_date?: string };
  death_certificate?: { name?: string; date_of_death?: string; issued?: string };
  /** False only when the facts came from extracted documents with no claim
   * form among them. The death-certificate comparisons then have no second
   * document to compare against and must say so, never "agree" with
   * themselves. Absent (typed claim records) keeps the generic wording. */
  has_claim_form?: boolean;
};

export type PackVerdict = { verdict: 'inconsistent' | 'not_verified' | 'consistent'; text: string; checks: ConsistencyCheck[]; counts: Record<ConsistencyResult, number> };

const cents = (n: number) => Math.round(n * 100);
const zar = (n: number) => 'R ' + n.toLocaleString('en-ZA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const isDate = (d?: string) => Boolean(d && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d + 'T00:00:00Z')) && new Date(d + 'T00:00:00Z').toISOString().startsWith(d));
const TITLES = new Set(['mr', 'mrs', 'ms', 'miss', 'dr', 'prof', 'me', 'mnr', 'mev', 'the', 'estate', 'late', 'of']);
const nameWords = (s?: string) => new Set((s ?? '').toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/[^a-z\s'-]/g, ' ').split(/\s+/).filter((w) => w.length > 1 && !TITLES.has(w)));

/** Same person by name: the surname and at least one other word agree, or every word of the shorter name appears in the longer. */
export function namesAgree(a?: string, b?: string): boolean | null {
  const x = nameWords(a), y = nameWords(b);
  if (!x.size || !y.size) return null;
  const shared = [...x].filter((w) => y.has(w)).length;
  return shared >= Math.min(2, Math.min(x.size, y.size)) || shared === Math.min(x.size, y.size);
}

/** Lines pasted as "date, description, amount, balance" (balance optional). */
export function parseStatementLines(text: string): StatementLine[] {
  const out: StatementLine[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || /^date\b/i.test(line)) continue;
    const parts = line.split(/[,;\t]/).map((p) => p.trim());
    if (parts.length < 3) continue;
    const num = (s?: string) => { if (s == null || s === '') return null; const v = Number(s.replace(/[R\s]/g, '').replace(/,(?=\d{2}$)/, '.')); return Number.isFinite(v) ? v : null; };
    const amount = num(parts[2]);
    if (amount == null) continue;
    out.push({ date: parts[0], description: parts[1], amount, balance: num(parts[3]) });
  }
  return out;
}

export function checkPack(f: PackFacts): PackVerdict {
  const checks: ConsistencyCheck[] = [];
  const add = (c: ConsistencyCheck) => checks.push(c);
  const st = f.statement;

  if (st) {
    const sum = st.lines.reduce((t, l) => t + cents(l.amount), 0);
    if (!st.lines.length) {
      add({ id: 'statement_total', group: 'Bank statement', label: 'Opening plus transactions equals closing', result: 'cannot_verify', detail: 'No transaction lines were read, so the arithmetic cannot be checked.', next_step: 'Ask the bank for the full statement, or confirm the account directly with the bank.' });
    } else if (st.opening_balance == null || st.closing_balance == null) {
      add({ id: 'statement_total', group: 'Bank statement', label: 'Opening plus transactions equals closing', result: 'cannot_verify', detail: 'The opening or closing balance is missing.', next_step: 'Ask the bank for the full statement, or confirm the account directly with the bank.' });
    } else {
      const computed = cents(st.opening_balance) + sum;
      const ok = computed === cents(st.closing_balance);
      add({ id: 'statement_total', group: 'Bank statement', label: 'Opening plus transactions equals closing', result: ok ? 'consistent' : 'inconsistent', detail: ok ? `${zar(st.opening_balance)} plus ${st.lines.length} transactions gives ${zar(st.closing_balance)}.` : `Opening plus transactions gives ${zar(computed / 100)}, but the statement closes at ${zar(st.closing_balance)}: ${zar((cents(st.closing_balance) - computed) / 100)} unexplained.`, next_step: ok ? 'None.' : 'Ask the bank for the statement directly, with the customer\u2019s consent. A missed line or fees outside the list can explain a gap.' });
    }
    let running = st.opening_balance != null ? cents(st.opening_balance) : null;
    let broken: { i: number; expected: number; shown: number } | null = null;
    let withBalance = 0;
    st.lines.forEach((l, i) => {
      if (running != null) running += cents(l.amount);
      if (l.balance != null) {
        withBalance++;
        if (running != null && running !== cents(l.balance) && !broken) broken = { i, expected: running, shown: cents(l.balance) };
        running = cents(l.balance);
      }
    });
    if (withBalance) {
      const b = broken as { i: number; expected: number; shown: number } | null;
      add({ id: 'running_balance', group: 'Bank statement', label: 'Every line\u2019s running balance follows from the line before', result: b ? 'inconsistent' : 'consistent', detail: b ? `Line ${b.i + 1} (${st.lines[b.i].date}, ${st.lines[b.i].description}) shows ${zar(b.shown / 100)} but the line before plus this amount gives ${zar(b.expected / 100)}. An amount or a balance on this line was changed, or a line is missing.` : `All ${withBalance} running balances follow.`, next_step: b ? 'Compare this line with the bank\u2019s own copy of the statement.' : 'None.' });
    }
    const badDates = st.lines.filter((l) => !isDate(l.date));
    const outside = st.lines.filter((l) => isDate(l.date) && ((isDate(st.period_start) && l.date < st.period_start!) || (isDate(st.period_end) && l.date > st.period_end!)));
    const afterClaim = isDate(f.claim.submitted_at) ? st.lines.filter((l) => isDate(l.date) && l.date > f.claim.submitted_at!) : [];
    const dateProblems = [
      badDates.length ? `${badDates.length === 1 ? "1 line carries" : `${badDates.length} lines carry`} a date that does not exist (${badDates.slice(0, 2).map((l) => l.date).join(', ')})` : '',
      outside.length ? `${outside.length === 1 ? "1 line falls" : `${outside.length} lines fall`} outside the statement period` : '',
      afterClaim.length ? `${afterClaim.length === 1 ? "1 line is" : `${afterClaim.length} lines are`} dated after the claim was submitted on ${f.claim.submitted_at}` : '',
    ].filter(Boolean);
    add({ id: 'statement_dates', group: 'Bank statement', label: 'Dates are real, inside the period and before the claim', result: !st.lines.length ? 'cannot_verify' : dateProblems.length ? 'inconsistent' : 'consistent', detail: !st.lines.length ? 'No transaction lines to check.' : dateProblems.length ? dateProblems.join('; ') + '.' : 'Every date is real and fits.', next_step: dateProblems.length ? 'Ask the bank for the statement directly.' : 'None.' });

    const holder = namesAgree(st.account_holder, f.claim.payee_name);
    add({ id: 'account_holder', group: 'Bank statement', label: 'Account holder is the payee on the claim', result: holder == null ? 'cannot_verify' : holder ? 'consistent' : 'inconsistent', detail: holder == null ? 'The account holder or the payee name is missing.' : holder ? 'The names agree.' : 'The statement is in another person\u2019s name than the payee on the claim.', next_step: holder ? 'None.' : 'Confirm the account holder with the bank (account verification) before any payment.' });

    const acc = (st.account_number ?? '').replace(/\D/g, ''), claimAcc = (f.claim.bank_account ?? '').replace(/\D/g, '');
    add({ id: 'account_number', group: 'Bank statement', label: 'Account number matches the claim', result: !acc || !claimAcc ? 'cannot_verify' : acc === claimAcc ? 'consistent' : 'inconsistent', detail: !acc || !claimAcc ? 'One of the account numbers is missing.' : acc === claimAcc ? 'The numbers match.' : `The statement is for an account ending ${acc.slice(-4)}; the claim pays an account ending ${claimAcc.slice(-4)}.`, next_step: acc && claimAcc && acc !== claimAcc ? 'Ask which account is right, then confirm it with the bank.' : 'None.' });
  }

  const idDoc = f.id_document;
  if (idDoc) {
    const id = (idDoc.id_number ?? f.claim.payee_id ?? '').replace(/\D/g, '');
    const parsed = id.length === 13 ? parseSaId(id) : null;
    add({ id: 'id_check_digit', group: 'ID document', label: 'ID number passes its check digit', result: !id ? 'cannot_verify' : parsed?.checksum_ok ? 'consistent' : 'inconsistent', detail: !id ? 'No ID number.' : parsed?.checksum_ok ? 'The check digit is right.' : 'The number fails its check digit: a typing slip, or a changed digit.', next_step: parsed?.checksum_ok ? 'Confirm with Home Affairs for high-value claims.' : 'Compare with the certified copy and confirm with Home Affairs.' });
    if (parsed) {
      const g = normaliseGender(idDoc.gender || f.claim.payee_gender);
      add({ id: 'id_gender', group: 'ID document', label: 'Gender digits match the person', result: !g ? 'cannot_verify' : g === parsed.gender ? 'consistent' : 'inconsistent', detail: !g ? 'No gender recorded to compare.' : g === parsed.gender ? 'Digits 7 to 10 match.' : `Digits 7 to 10 (${id.slice(6, 10)}) mean ${parsed.gender === 'F' ? 'female' : 'male'}, but the person is recorded as ${g === 'F' ? 'female' : 'male'}.`, next_step: g && g !== parsed.gender ? 'Confirm the ID with Home Affairs before payment.' : 'None.' });
      const birth = idDoc.birth_date || f.claim.payee_birth_date;
      // An impossible embedded date (month 13) is inconsistent on its own —
      // it is not "cannot verify": the number as written cannot be a genuine
      // SA ID, whatever check digit it carries.
      add({ id: 'id_birth', group: 'ID document', label: 'Birth date matches the ID number', result: !parsed.birth_date ? 'inconsistent' : !isDate(birth) ? 'cannot_verify' : birth === parsed.birth_date ? 'consistent' : 'inconsistent', detail: !parsed.birth_date ? `The first six digits (${id.slice(0, 6)}) are not a real date of birth.` : !isDate(birth) ? 'No birth date to compare.' : birth === parsed.birth_date ? 'The first six digits match the birth date.' : `The ID number gives ${parsed.birth_date}; the document says ${birth}.`, next_step: !parsed.birth_date || (birth && parsed.birth_date && birth !== parsed.birth_date) ? 'Compare with the certified copy and confirm with Home Affairs.' : 'None.' });
    }
    const nm = namesAgree(idDoc.name, f.claim.payee_name);
    add({ id: 'id_name', group: 'ID document', label: 'Name on the ID is the payee', result: nm == null ? 'cannot_verify' : nm ? 'consistent' : 'inconsistent', detail: nm == null ? 'A name is missing.' : nm ? 'The names agree.' : 'The ID is for someone other than the payee.', next_step: nm === false ? 'Ask why the payee\u2019s ID is not in the pack.' : 'None.' });
  }

  const dc = f.death_certificate;
  if (dc) {
    add({ id: 'dc_date', group: 'Death certificate', label: 'Date of death matches the claim', result: !isDate(dc.date_of_death) || !isDate(f.claim.date_of_death) ? 'cannot_verify' : dc.date_of_death === f.claim.date_of_death ? 'consistent' : 'inconsistent', detail: !isDate(dc.date_of_death) || !isDate(f.claim.date_of_death) ? (f.has_claim_form === false ? 'Cannot check: no claim form in the pack.' : 'A date is missing.') : dc.date_of_death === f.claim.date_of_death ? 'The dates match.' : `The certificate says ${dc.date_of_death}; the claim says ${f.claim.date_of_death}.`, next_step: dc.date_of_death !== f.claim.date_of_death ? 'Confirm the date with Home Affairs.' : 'None.' });
    if (isDate(dc.issued) && isDate(dc.date_of_death)) add({ id: 'dc_issued', group: 'Death certificate', label: 'Issued on or after the date of death', result: dc.issued! >= dc.date_of_death! ? 'consistent' : 'inconsistent', detail: dc.issued! >= dc.date_of_death! ? 'The issue date fits.' : `Issued ${dc.issued}, before the death on ${dc.date_of_death}.`, next_step: dc.issued! < dc.date_of_death! ? 'Confirm with Home Affairs.' : 'None.' });
    const nm = namesAgree(dc.name, f.claim.insured_name);
    add({ id: 'dc_name', group: 'Death certificate', label: 'Name matches the insured person', result: nm == null ? 'cannot_verify' : nm ? 'consistent' : 'inconsistent', detail: nm == null ? (f.has_claim_form === false ? 'Cannot check: no claim form in the pack.' : 'A name is missing.') : nm ? 'The names agree.' : 'The certificate is for someone other than the insured person.', next_step: nm === false ? 'Confirm the death with Home Affairs.' : 'None.' });
  }

  const counts = { consistent: 0, inconsistent: 0, cannot_verify: 0 };
  for (const c of checks) counts[c.result]++;
  const verdict = counts.inconsistent ? 'inconsistent' : counts.cannot_verify || !checks.length ? 'not_verified' : 'consistent';
  const text = verdict === 'inconsistent'
    ? `${counts.inconsistent === 1 ? '1 thing in this pack does' : `${counts.inconsistent} things in this pack do`} not agree. A person checks before any payment.`
    : verdict === 'not_verified'
      ? 'Not verified: flagged, not approved. Some things could not be checked from the pack; ask the issuer.'
      : 'The pack agrees with itself. That does not prove the documents are genuine: confirm with the issuer for high-value claims.';
  return { verdict, text, checks, counts };
}

// ---------- File markers ----------

export type FileMarkers = { fonts: string[]; fonts_added_in_edit: string[]; ai_markers: string[]; notes: string[] };

const AI_PATTERNS: Array<[RegExp, string]> = [
  [/(?<!with)trainedAlgorithmicMedia/i, 'IPTC digital source type: made by AI'],
  [/compositeWithTrainedAlgorithmicMedia/i, 'IPTC digital source type: edited with AI'],
  [/c2pa|jumbf/i, 'Content Credentials (C2PA) manifest present: read it for the edit history'],
  [/Adobe Firefly|Generative Fill/i, 'Adobe generative AI tool named in the metadata'],
  [/DALL[\u00b7·.-]?E|OpenAI/i, 'OpenAI image tool named in the metadata'],
  [/Midjourney/i, 'Midjourney named in the metadata'],
  [/Stable Diffusion|stability\.ai/i, 'Stable Diffusion named in the metadata'],
  [/Made with AI|AI[- ]generated/i, '"AI-generated" written in the metadata'],
];

/** Fonts used in a PDF (and those added only in a later edit) and any AI-made markers in a PDF or image file. */
export function scanFileMarkers(bytes: Uint8Array): FileMarkers {
  const text = new TextDecoder('latin1').decode(bytes);
  const fontsIn = (s: string) => [...new Set([...s.matchAll(/\/BaseFont\s*\/([A-Za-z0-9+_.-]+)/g)].map((m) => m[1].replace(/^[A-Z]{6}\+/, '')))];
  const fonts = fontsIn(text);
  const firstEof = text.indexOf('%%EOF');
  const original = firstEof >= 0 ? fontsIn(text.slice(0, firstEof)) : fonts;
  const added = firstEof >= 0 && firstEof < text.length - 6 ? fontsIn(text.slice(firstEof)).filter((f) => !original.includes(f)) : [];
  const ai = [...new Set(AI_PATTERNS.filter(([re]) => re.test(text)).map(([, label]) => label))];
  const notes: string[] = [];
  if (added.length) notes.push(`A later edit added ${added.length === 1 ? 'a font' : `${added.length} fonts`} the original did not use (${added.join(', ')}). Text typed into a document afterwards often shows up like this.`);
  if (fonts.length > 4) notes.push(`${fonts.length} fonts in one document. Bank statements usually use one or two.`);
  notes.push(ai.length ? 'The file says it was made or edited with AI. Ask for the original from the issuer.' : 'No AI marker found. Most tools do not add one, so this proves nothing either way.');
  return { fonts, fonts_added_in_edit: added, ai_markers: ai, notes };
}
