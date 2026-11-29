// PII redaction for voice transcripts (pilot spec P1-8, pack Test 13).
// Runs BEFORE the editable preview: the person never sees raw SA ID numbers,
// phone numbers, bank account numbers or email addresses in the preview, and
// only the redacted text leaves the device. Sample data only.

export interface RedactionResult {
  redacted: string;
  pii_found: { type: 'sa_id' | 'phone' | 'bank_account' | 'email'; placeholder: string }[];
}

// SA ID: exactly 13 digits (with optional spaces), not part of a longer digit run.
const SA_ID = /(?<!\d)(\d{6}\s?\d{4}\s?\d{3})(?!\d)/g;
// Phone: +27 international or 0 local, 9-10 digits with optional spaces/dashes.
const PHONE = /(?<!\d)(?:\+27[\s-]?\d{2}[\s-]?\d{3}[\s-]?\d{4}|0\d{2}[\s-]?\d{3}[\s-]?\d{4})(?!\d)/g;
// Email.
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
// Bank account: 8-12 digit runs that are not part of an SA ID or phone.
const BANK = /(?<!\d)(\d{8,12})(?!\d)/g;

export function redactPii(input: string): RedactionResult {
  const found: RedactionResult['pii_found'] = [];
  let text = input;
  const mask = (re: RegExp, type: RedactionResult['pii_found'][number]['type'], placeholder: string) => {
    text = text.replace(re, () => {
      found.push({ type, placeholder });
      return placeholder;
    });
  };
  // Order matters: SA ID first (13 digits), then phone, then email, then bank
  // (bank would otherwise eat phone fragments; placeholders contain no digits).
  mask(EMAIL, 'email', '[email]');
  mask(SA_ID, 'sa_id', '[SA ID]');
  mask(PHONE, 'phone', '[phone]');
  mask(BANK, 'bank_account', '[bank account]');
  return { redacted: text, pii_found: found };
}
