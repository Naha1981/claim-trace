import test from 'node:test';
import assert from 'node:assert/strict';
import { issueOtp, verifyOtp, consentAllows, withdrawConsent, randomCode, maskPhone, OTP_TTL_MS, type OtpChallenge } from './otpConsent';
import { requiredDocuments, packProgress, missingDocumentsDraft, livenessChallenge, statusSteps, whatsappTranscript, type CapturedDocument } from './claimantPortal';

const now = new Date('2026-12-11T08:00:00Z');
let seed = 7;
const rnd = (n: number) => Uint8Array.from({ length: n }, () => { seed = (seed * 1103515245 + 12345) % 2147483648; return (seed >>> 16) & 255; });

test('OTP: code is never stored, right code gives a sealed receipt for the chosen checks only', () => {
  const { challenge, code } = issueOtp({ claim_ref: 'SYN-CL-1', phone: '082 000 1234', scopes: ['home_affairs', 'bank'], now, random: rnd });
  assert.match(code, /^\d{6}$/);
  assert.ok(!JSON.stringify(challenge).includes(code), 'the code itself is not in the stored challenge');
  assert.equal(challenge.phone_masked, '••• ••• 1234');
  const r = verifyOtp(challenge, code, new Date(now.getTime() + 60_000));
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.equal(r.receipt.receipt_hash.length, 64);
  assert.ok(consentAllows(r.receipt, 'bank', now));
  assert.ok(!consentAllows(r.receipt, 'doctor', now), 'a check not agreed to is not allowed');
  const tampered = { ...r.receipt, scopes: [...r.receipt.scopes, 'doctor' as const] };
  assert.ok(!consentAllows(tampered, 'doctor', now), 'adding a scope breaks the seal');
  const w = withdrawConsent(r.receipt, new Date(now.getTime() + 3_600_000));
  assert.ok(!consentAllows(w, 'bank', now), 'withdrawn consent allows nothing');
  assert.equal(w.withdrawal_hash?.length, 64);
  assert.ok(!consentAllows(r.receipt, 'bank', new Date(now.getTime() + 91 * 86_400_000)), 'consent ends after 90 days');
});

test('OTP: wrong codes lock after three tries, and codes expire', () => {
  const { challenge, code } = issueOtp({ claim_ref: 'SYN-CL-2', phone: '0820001234', scopes: ['bank'], now, random: rnd });
  const wrong = code === '000000' ? '111111' : '000000';
  let c: OtpChallenge = challenge;
  const r1 = verifyOtp(c, wrong, now); assert.ok(!r1.ok && r1.reason === 'wrong' && r1.attempts_left === 2); if (!r1.ok) c = r1.challenge;
  const r2 = verifyOtp(c, wrong, now); assert.ok(!r2.ok && r2.attempts_left === 1); if (!r2.ok) c = r2.challenge;
  assert.match(!r2.ok ? r2.message : '', /1 try left/);
  const r3 = verifyOtp(c, wrong, now); assert.ok(!r3.ok && r3.reason === 'locked'); if (!r3.ok) c = r3.challenge;
  const r4 = verifyOtp(c, code, now); assert.ok(!r4.ok && r4.reason === 'locked', 'even the right code fails once locked');
  const late = verifyOtp(challenge, code, new Date(now.getTime() + OTP_TTL_MS + 1));
  assert.ok(!late.ok && late.reason === 'expired');
  assert.ok(!verifyOtp(challenge, '12a', now).ok);
  assert.throws(() => issueOtp({ claim_ref: 'x', phone: '082', scopes: ['bank'], now }));
  assert.throws(() => issueOtp({ claim_ref: 'x', phone: '0820001234', scopes: [], now }));
  for (let i = 0; i < 50; i++) assert.match(randomCode(rnd), /^\d{6}$/);
  assert.equal(maskPhone('12'), '••••');
});

const cap = (id: string): CapturedDocument => ({ id, file_name: `${id}.jpg`, bytes: 1000, sha256: 'ab'.repeat(32), captured_at: now.toISOString() });

test('documents by path: SAPS report only for unnatural deaths; stillbirth needs the mother’s ID, not a death certificate', () => {
  const ids = (p: Parameters<typeof requiredDocuments>[0]) => requiredDocuments(p).filter((d) => d.required).map((d) => d.id);
  assert.ok(ids('unnatural').includes('saps_report'));
  assert.ok(!ids('natural').includes('saps_report'));
  assert.ok(ids('stillbirth').includes('mother_id'));
  assert.ok(!ids('stillbirth').includes('death_certificate'));
  assert.ok(!ids('stillbirth').includes('deceased_id'));
  const p = packProgress('natural', { death_certificate: cap('death_certificate'), claimant_id: cap('claimant_id') });
  assert.equal(p.required_total, 5);
  assert.equal(p.required_done, 2);
  assert.ok(!p.complete);
  const draft = missingDocumentsDraft({ first_name: 'Thandi', claim_ref: 'SYN-CL-1', missing: p.missing, liveness_done: false });
  assert.match(draft, /1\. Death notification \(BI-1663\)/);
  assert.match(draft, /selfie video/);
  assert.doesNotMatch(draft, /DHA-1680/, 'optional documents are not chased');
  const all = Object.fromEntries(requiredDocuments('natural').filter((d) => d.required).map((d) => [d.id, cap(d.id)]));
  assert.ok(packProgress('natural', all).complete);
  assert.match(missingDocumentsDraft({ first_name: '', claim_ref: 'R', missing: [], liveness_done: true }), /everything we need/);
});

test('Reg 21: death notification (BI-1663/DHA-1663) required for doctor-certified natural AND unnatural deaths; DHA-1680 carried for deaths no practitioner certified', () => {
  const ids = (p: Parameters<typeof requiredDocuments>[0]) => requiredDocuments(p).filter((d) => d.required).map((d) => d.id);
  const all = (p: Parameters<typeof requiredDocuments>[0]) => requiredDocuments(p).map((d) => d.id);
  // The certificate of the cause of death is chased on both certified paths.
  assert.ok(ids('natural').includes('bi1663'), 'natural death requires the BI-1663/DHA-1663 notification');
  assert.ok(ids('unnatural').includes('bi1663'), 'unnatural death requires the BI-1663/DHA-1663 notification');
  // DHA-1680 is carried on both paths as an optional document, never mandatory,
  // with a hint that says when it applies (no medical practitioner certified).
  assert.ok(all('natural').includes('dha1680'));
  assert.ok(all('unnatural').includes('dha1680'));
  assert.ok(!ids('natural').includes('dha1680'));
  assert.ok(!ids('unnatural').includes('dha1680'));
  const doc = requiredDocuments('natural').find((d) => d.id === 'dha1680')!;
  assert.match(doc.hint, /no medical practitioner certified/i);
  // SAPS report stays unnatural-only; stillbirth keeps its own set.
  assert.ok(ids('unnatural').includes('saps_report'));
  assert.ok(!ids('natural').includes('saps_report'));
  assert.ok(!ids('stillbirth').includes('bi1663'));
  assert.ok(ids('stillbirth').includes('bi1663_stillbirth'));
});

test('liveness challenge is random per claim and never claims a score; status and WhatsApp follow the same state', () => {
  const a = livenessChallenge(now, rnd), b = livenessChallenge(now, rnd);
  assert.match(a.number, /^\d{4}$/);
  assert.ok(a.text !== b.text || a.number !== b.number);
  const empty = statusSteps({ consent: false, pack_complete: false, liveness: 'not_started', now });
  assert.equal(empty.steps.find((s) => s.state === 'current')?.id, 'consent');
  const done = statusSteps({ consent: true, pack_complete: true, liveness: 'captured_for_review', documents_complete_at: now.toISOString(), now: new Date(now.getTime() + 10 * 3_600_000) });
  assert.equal(done.steps.find((s) => s.state === 'current')?.id, 'checks');
  assert.equal(done.clock_text, 'Decision due within 38 hours');
  assert.ok(!done.steps.some((s) => s.id === 'decision' && s.state === 'done'), 'the portal never shows a decision it did not get from a person');
  const p = packProgress('natural', {});
  const chat = whatsappTranscript({ first_name: 'Thandi', claim_ref: 'SYN-CL-1', path: 'natural', consent_scopes: ['Check the ID numbers with Home Affairs'], consent: false, progress: p, liveness: 'not_started' });
  assert.match(chat.at(-1)!.text, /6-digit code/);
  const chat2 = whatsappTranscript({ first_name: 'Thandi', claim_ref: 'SYN-CL-1', path: 'natural', consent_scopes: [], consent: true, progress: p, liveness: 'not_started' });
  assert.match(chat2.at(-1)!.text, /^Still needed:/);
});
