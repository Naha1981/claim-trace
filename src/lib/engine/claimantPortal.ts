// Claimant portal (SAMPLE). What a family member sees when they claim, on the
// web or on WhatsApp: one step at a time, in plain words. Every document is
// sealed with a SHA-256 fingerprint the moment it arrives. Missing documents
// become a drafted message that a person sends. The selfie video is a
// challenge-response capture for a person to compare with the ID photo:
// ClaimTrace does not score liveness or face match itself until a certified
// vendor is contracted.

export type DeathPath = 'natural' | 'unnatural' | 'stillbirth';

export const PATH_LABEL: Record<DeathPath, string> = {
  natural: 'Natural death (illness or old age)',
  unnatural: 'Accident, violence or other unnatural death',
  stillbirth: 'Stillbirth',
};

export interface PortalDocument {
  id: string;
  label: string;
  hint: string;
  required: boolean;
}

const DOCS: Record<string, Omit<PortalDocument, 'required'>> = {
  death_certificate: { id: 'death_certificate', label: 'Death certificate', hint: 'From Home Affairs. A clear photo of the whole page.' },
  bi1663: { id: 'bi1663', label: 'Death notification (BI-1663)', hint: 'Filled in by the doctor, clinic or hospital.' },
  bi1663_stillbirth: { id: 'bi1663_stillbirth', label: 'Stillbirth notification (BI-1663)', hint: 'The stillbirth part, filled in by the doctor, nurse or midwife.' },
  dha1680: { id: 'dha1680', label: 'DHA-1680 form', hint: 'When no medical practitioner certified the death (for example a home death); only if one was issued.' },
  deceased_id: { id: 'deceased_id', label: 'ID of the person who died', hint: 'Green ID book or smart ID card, both sides.' },
  mother_id: { id: 'mother_id', label: 'Mother’s ID', hint: 'Green ID book or smart ID card, both sides.' },
  claimant_id: { id: 'claimant_id', label: 'Your ID', hint: 'Green ID book or smart ID card, both sides.' },
  bank_letter: { id: 'bank_letter', label: 'Bank confirmation letter', hint: 'Or a stamped statement from the last 3 months, in your name.' },
  saps_report: { id: 'saps_report', label: 'Police case number and report', hint: 'The SAPS case number (CAS) and the station.' },
  burial_order: { id: 'burial_order', label: 'Burial order', hint: 'Only if one was issued.' },
};

const PATH_DOCS: Record<DeathPath, Array<[keyof typeof DOCS, boolean]>> = {
  natural: [['death_certificate', true], ['bi1663', true], ['deceased_id', true], ['claimant_id', true], ['bank_letter', true], ['dha1680', false]],
  unnatural: [['death_certificate', true], ['bi1663', true], ['saps_report', true], ['deceased_id', true], ['claimant_id', true], ['bank_letter', true], ['dha1680', false]],
  stillbirth: [['bi1663_stillbirth', true], ['mother_id', true], ['claimant_id', true], ['bank_letter', true], ['burial_order', false]],
};

export function requiredDocuments(path: DeathPath): PortalDocument[] {
  return PATH_DOCS[path].map(([id, required]) => ({ ...DOCS[id], required }));
}

export interface CapturedDocument {
  id: string;
  file_name: string;
  bytes: number;
  sha256: string;
  captured_at: string;
}

export interface PackProgress {
  documents: Array<PortalDocument & { captured?: CapturedDocument }>;
  required_total: number;
  required_done: number;
  missing: PortalDocument[];
  complete: boolean;
}

export function packProgress(path: DeathPath, captured: Record<string, CapturedDocument | undefined>): PackProgress {
  const documents = requiredDocuments(path).map((d) => ({ ...d, captured: captured[d.id] }));
  const required = documents.filter((d) => d.required);
  const missing = required.filter((d) => !d.captured);
  return { documents, required_total: required.length, required_done: required.length - missing.length, missing, complete: missing.length === 0 };
}

/** A draft to the claimant listing what is still needed. A person sends it. */
export function missingDocumentsDraft(input: { first_name: string; claim_ref: string; missing: PortalDocument[]; liveness_done: boolean }): string {
  const items = input.missing.map((d) => d.label);
  if (!input.liveness_done) items.push('A short selfie video (we will tell you what to do in it)');
  const name = input.first_name.trim() || 'there';
  if (!items.length) return `Hello ${name}. We have everything we need for claim ${input.claim_ref}. We will let you know as soon as it is decided.`;
  return [
    `Hello ${name}. Thank you for your claim ${input.claim_ref}. To finish it we still need:`,
    ...items.map((t, i) => `${i + 1}. ${t}`),
    'You can send clear photos here. If something is hard to get, reply HELP and a person will call you.',
  ].join('\n');
}

// ---- Liveness: challenge-response capture, scored by a person (SAMPLE) ----
const ACTIONS = ['turn your head slowly to the left, then to the right', 'blink twice, then smile', 'look up, then look down', 'hold up three fingers next to your face'];

export interface LivenessChallenge { action: string; number: string; text: string; issued_at: string }

export function livenessChallenge(now: Date, random: (n: number) => Uint8Array = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n))): LivenessChallenge {
  const b = random(5);
  const action = ACTIONS[b[0] % ACTIONS.length];
  const number = [...b.slice(1)].map((x) => String(x % 10)).join('');
  return { action, number, issued_at: now.toISOString(), text: `Record a short selfie video. In it, ${action}, and say the number ${number.split('').join(' ')} out loud.` };
}

export type LivenessStatus = 'not_started' | 'captured_for_review';
export const LIVENESS_NOTE = 'A person compares this video with the ID photo and checks the action and the number. ClaimTrace does not score liveness or face match itself until a certified vendor is contracted.';

// ---- Status tracker ----
export type StepState = 'done' | 'current' | 'waiting';
export interface StatusStep { id: string; label: string; state: StepState; detail?: string }

export function statusSteps(input: { consent: boolean; pack_complete: boolean; liveness: LivenessStatus; documents_complete_at?: string; now: Date }): { steps: StatusStep[]; clock_text: string | null } {
  const docsDone = input.consent && input.pack_complete && input.liveness === 'captured_for_review';
  let clock: string | null = null;
  if (docsDone && input.documents_complete_at) {
    const left = 48 - (input.now.getTime() - Date.parse(input.documents_complete_at)) / 3_600_000;
    clock = left >= 0 ? `Decision due within ${Math.max(1, Math.ceil(left))} hours` : 'Past 48 hours: a manager has been alerted';
  }
  const order: Array<[string, string, boolean]> = [
    ['received', 'Claim received', true],
    ['consent', 'You agreed to the checks', input.consent],
    ['documents', 'Documents and selfie video in', docsDone],
    ['checks', 'Checks running', false],
    ['decision', 'Decision by a person', false],
    ['paid', 'Paid', false],
  ];
  let currentSet = false;
  const steps = order.map(([id, label, done]) => {
    if (done) return { id, label, state: 'done' as const };
    if (!currentSet) { currentSet = true; return { id, label, state: 'current' as const, detail: id === 'checks' ? clock ?? undefined : undefined }; }
    return { id, label, state: 'waiting' as const };
  });
  return { steps, clock_text: clock };
}

// ---- WhatsApp view of the same journey (SAMPLE transcript, nothing is sent) ----
export interface ChatMessage { from: 'insurer' | 'claimant'; text: string }

export function whatsappTranscript(input: {
  first_name: string; claim_ref: string; path: DeathPath; consent_scopes: string[]; consent: boolean;
  progress: PackProgress; liveness: LivenessStatus; challenge?: LivenessChallenge | null;
}): ChatMessage[] {
  const m: ChatMessage[] = [];
  const name = input.first_name.trim() || 'there';
  m.push({ from: 'claimant', text: 'Hi, I want to claim' });
  m.push({ from: 'insurer', text: `Hello ${name}, we are sorry for your loss. Your claim number is ${input.claim_ref}. We will go one step at a time.` });
  m.push({ from: 'insurer', text: `To pay quickly we need your OK to:\n${input.consent_scopes.map((s) => `• ${s}`).join('\n')}\nWe just sent you a 6-digit code. Reply with the code to agree.` });
  if (!input.consent) return m;
  m.push({ from: 'claimant', text: '••••••' });
  m.push({ from: 'insurer', text: 'Thank you, your consent is recorded. You can withdraw it at any time by replying STOP.' });
  m.push({ from: 'insurer', text: `Please send a clear photo of each of these:\n${input.progress.documents.map((d, i) => `${i + 1}. ${d.label}${d.required ? '' : ' (if you have it)'}`).join('\n')}` });
  for (const d of input.progress.documents) {
    if (!d.captured) continue;
    m.push({ from: 'claimant', text: `Photo: ${d.captured.file_name}` });
    m.push({ from: 'insurer', text: `Got your ${d.label.toLowerCase()}. Sealed (${d.captured.sha256.slice(0, 8)}).` });
  }
  if (!input.progress.complete) {
    m.push({ from: 'insurer', text: `Still needed: ${input.progress.missing.map((d) => d.label).join(', ')}.` });
    return m;
  }
  if (input.challenge) m.push({ from: 'insurer', text: input.challenge.text });
  if (input.liveness === 'captured_for_review') {
    m.push({ from: 'claimant', text: 'Video: selfie' });
    m.push({ from: 'insurer', text: 'Thank you. Everything is in. A person will decide your claim within 48 hours. Reply STATUS any time.' });
  }
  return m;
}
