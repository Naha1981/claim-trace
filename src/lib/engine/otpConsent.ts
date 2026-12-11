// Consent by one-time code (OTP). Before ClaimTrace checks anything with Home
// Affairs, a bank, a doctor or SAPS, the claimant agrees by typing a 6-digit
// code sent to their phone. Only a salted hash of the code is kept, the code
// expires after 5 minutes and is locked after 3 wrong tries. A correct code
// produces a sealed consent receipt: what was agreed, when, for which claim,
// and until when. The claimant can withdraw it; withdrawal is sealed too.
// SAMPLE: no SMS or WhatsApp message is sent until a messaging contract exists.
import { sha256Hex } from './vault';

export const CONSENT_SCOPES = {
  home_affairs: 'Check the ID numbers with Home Affairs',
  bank: 'Confirm the bank account is open and in the payee’s name',
  doctor: 'Confirm the death notification with the doctor or clinic',
  police: 'Confirm the SAPS case number with the police',
} as const;
export type ConsentScope = keyof typeof CONSENT_SCOPES;

export const OTP_TTL_MS = 5 * 60_000;
export const OTP_MAX_ATTEMPTS = 3;
export const CONSENT_VALID_DAYS = 90;

export interface OtpChallenge {
  claim_ref: string;
  phone_masked: string;
  scopes: ConsentScope[];
  salt: string;
  code_hash: string;
  issued_at: string;
  expires_at: string;
  attempts: number;
}

export interface ConsentReceipt {
  claim_ref: string;
  phone_masked: string;
  scopes: ConsentScope[];
  method: 'otp';
  granted_at: string;
  valid_until: string;
  receipt_hash: string;
  withdrawn_at?: string;
  withdrawal_hash?: string;
}

export type VerifyResult =
  | { ok: true; receipt: ConsentReceipt }
  | { ok: false; reason: 'wrong' | 'expired' | 'locked' | 'format'; attempts_left: number; challenge: OtpChallenge; message: string };

type RandomBytes = (n: number) => Uint8Array;
const defaultRandom: RandomBytes = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n));

export function maskPhone(phone: string): string {
  const d = phone.replace(/\D/g, '');
  if (d.length < 4) return '••••';
  return `••• ••• ${d.slice(-4)}`;
}

/** Six random digits, without modulo bias. */
export function randomCode(random: RandomBytes = defaultRandom): string {
  let out = '';
  while (out.length < 6) {
    for (const b of random(8)) {
      if (b < 250 && out.length < 6) out += String(b % 10);
    }
  }
  return out;
}

const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
const codeHash = (salt: string, code: string) => sha256Hex(`claimtrace-otp:${salt}:${code}`);

export function issueOtp(input: { claim_ref: string; phone: string; scopes: ConsentScope[]; now: Date; random?: RandomBytes }): { challenge: OtpChallenge; code: string } {
  const scopes = [...new Set(input.scopes)].filter((s): s is ConsentScope => s in CONSENT_SCOPES);
  if (!scopes.length) throw new Error('Choose at least one check to agree to.');
  if (input.phone.replace(/\D/g, '').length < 9) throw new Error('Enter a phone number that can receive the code.');
  const random = input.random ?? defaultRandom;
  const code = randomCode(random);
  const salt = hex(random(16));
  return {
    code,
    challenge: {
      claim_ref: input.claim_ref.trim(),
      phone_masked: maskPhone(input.phone),
      scopes,
      salt,
      code_hash: codeHash(salt, code),
      issued_at: input.now.toISOString(),
      expires_at: new Date(input.now.getTime() + OTP_TTL_MS).toISOString(),
      attempts: 0,
    },
  };
}

function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export function receiptHash(r: Omit<ConsentReceipt, 'receipt_hash' | 'withdrawn_at' | 'withdrawal_hash'>): string {
  return sha256Hex(JSON.stringify([r.claim_ref, r.phone_masked, [...r.scopes].sort(), r.method, r.granted_at, r.valid_until]));
}

export function verifyOtp(challenge: OtpChallenge, typed: string, now: Date): VerifyResult {
  const left = (c: OtpChallenge) => Math.max(0, OTP_MAX_ATTEMPTS - c.attempts);
  if (challenge.attempts >= OTP_MAX_ATTEMPTS) {
    return { ok: false, reason: 'locked', attempts_left: 0, challenge, message: 'Too many wrong codes. Ask for a new code.' };
  }
  if (now.getTime() > Date.parse(challenge.expires_at)) {
    return { ok: false, reason: 'expired', attempts_left: left(challenge), challenge, message: 'This code has expired. Ask for a new code.' };
  }
  const code = typed.replace(/\s/g, '');
  if (!/^\d{6}$/.test(code)) {
    return { ok: false, reason: 'format', attempts_left: left(challenge), challenge, message: 'The code has 6 digits.' };
  }
  if (!sameText(codeHash(challenge.salt, code), challenge.code_hash)) {
    const next = { ...challenge, attempts: challenge.attempts + 1 };
    const n = left(next);
    return n === 0
      ? { ok: false, reason: 'locked', attempts_left: 0, challenge: next, message: 'Too many wrong codes. Ask for a new code.' }
      : { ok: false, reason: 'wrong', attempts_left: n, challenge: next, message: `That code is not right. ${n === 1 ? '1 try' : `${n} tries`} left.` };
  }
  const base = {
    claim_ref: challenge.claim_ref,
    phone_masked: challenge.phone_masked,
    scopes: challenge.scopes,
    method: 'otp' as const,
    granted_at: now.toISOString(),
    valid_until: new Date(now.getTime() + CONSENT_VALID_DAYS * 86_400_000).toISOString(),
  };
  return { ok: true, receipt: { ...base, receipt_hash: receiptHash(base) } };
}

/** True when the receipt still allows this check at this moment. */
export function consentAllows(receipt: ConsentReceipt | null | undefined, scope: ConsentScope, now: Date): boolean {
  if (!receipt || receipt.withdrawn_at) return false;
  if (now.getTime() > Date.parse(receipt.valid_until)) return false;
  if (receipt.receipt_hash !== receiptHash(receipt)) return false;
  return receipt.scopes.includes(scope);
}

export function withdrawConsent(receipt: ConsentReceipt, now: Date): ConsentReceipt {
  if (receipt.withdrawn_at) return receipt;
  const withdrawn_at = now.toISOString();
  return { ...receipt, withdrawn_at, withdrawal_hash: sha256Hex(`${receipt.receipt_hash}:withdrawn:${withdrawn_at}`) };
}
