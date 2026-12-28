// PII redaction for voice transcripts (pilot spec P1-8, pack Test 13).
// Runs BEFORE the editable preview: the person never sees raw SA ID numbers,
// phone numbers, bank account numbers or email addresses in the preview, and
// only the redacted text leaves the device. Sample data only.
//
// The same redactor guards every prompt that leaves for a model
// (server/cloudIntelligence.ts, agents, bridges). Numbers and emails are
// pattern-redacted. Names are redacted in the two ways that are reliable:
//   1. supplied names (opts.names) - the exact person/provider names the
//      caller holds for this claim, matched case-insensitively; and
//   2. name-bearing JSON fields (NAME_FIELDS) - structured serialisations
//      of claim records, whatever produced them.
// A name typed freely into chat text ("ask Sipho about...") cannot be
// detected reliably by pattern; that residual is a documented known
// limitation (docs/LIMITATIONS.md) with mitigations, not a silent gap.

export interface RedactionResult {
  redacted: string;
  pii_found: { type: 'sa_id' | 'phone' | 'bank_account' | 'email' | 'name'; placeholder: string }[];
}

/** JSON keys whose string values are person/provider names. */
export const NAME_FIELDS = [
  'deceased_alias', 'beneficiary_name', 'claimant_name', 'insured_name',
  'policyholder_name', 'owner_name', 'executor_name', 'parlour_name',
  'doctor_name', 'agent_name', 'provider_name', 'display_name',
] as const;

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// SA ID: exactly 13 digits (with optional spaces), not part of a longer digit run.
const SA_ID = /(?<!\d)(\d{6}\s?\d{4}\s?\d{3})(?!\d)/g;
// Phone: +27 international or 0 local, 9-10 digits with optional spaces/dashes.
const PHONE = /(?<!\d)(?:\+27[\s-]?\d{2}[\s-]?\d{3}[\s-]?\d{4}|0\d{2}[\s-]?\d{3}[\s-]?\d{4})(?!\d)/g;
// Email.
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
// Bank account: 8-12 digit runs that are not part of an SA ID or phone.
const BANK = /(?<!\d)(\d{8,12})(?!\d)/g;

export function redactPii(input: string, opts?: { names?: readonly string[] }): RedactionResult {
  const found: RedactionResult['pii_found'] = [];
  let text = input;
  const mask = (re: RegExp, type: RedactionResult['pii_found'][number]['type'], placeholder: string) => {
    text = text.replace(re, () => {
      found.push({ type, placeholder });
      return placeholder;
    });
  };
  // Names first (longest supplied name first so "Sipho Dlamini" wins over
  // "Sipho"), then name-bearing JSON fields, then the number patterns below.
  // Supplied names shorter than 2 trimmed characters are ignored: they would
  // mangle ordinary words and almost never identify anyone on their own.
  const supplied = [...new Set((opts?.names ?? []).map((n) => String(n ?? '').trim()).filter((n) => n.length >= 2))]
    .sort((a, b) => b.length - a.length);
  for (const name of supplied) {
    const re = new RegExp(escapeRe(name), 'gi');
    if (re.test(text)) { found.push({ type: 'name', placeholder: '[name]' }); text = text.replace(re, '[name]'); }
  }
  const fieldRe = new RegExp(`("(?:${NAME_FIELDS.join('|')})"\\s*:\\s*")([^"]*)(")`, 'gi');
  text = text.replace(fieldRe, (_m, pre: string, value: string, post: string) => {
    if (!value.trim()) return `${pre}${value}${post}`;
    found.push({ type: 'name', placeholder: '[name]' });
    return `${pre}[name]${post}`;
  });
  // Order matters: SA ID first (13 digits), then phone, then email, then bank
  // (bank would otherwise eat phone fragments; placeholders contain no digits).
  mask(EMAIL, 'email', '[email]');
  mask(SA_ID, 'sa_id', '[SA ID]');
  mask(PHONE, 'phone', '[phone]');
  mask(BANK, 'bank_account', '[bank account]');
  return { redacted: text, pii_found: found };
}
