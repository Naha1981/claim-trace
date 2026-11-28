/**
 * Approved form-fill from chat: the agent proposes exact field values, the
 * manager approves, the agent fills the form in the practice frame and shows
 * a screenshot of the filled form. The run ALWAYS stops before Submit.
 * Submit is a separate explicit approval and is refused for payment,
 * login/password, banking and any form with card fields. Fictional values
 * only; nothing is ever really sent.
 */

import { captureDocument, sha256Hex } from './portalAgent';

export interface FormFieldProposal {
  selector: string;
  label: string;
  value: string;
}

export interface FormFillPlan {
  url: string; // path relative to the app base, same-origin only
  formName: string;
  fields: FormFieldProposal[];
  submitForbidden: true; // this run never submits
}

export interface FormFillResult {
  filled: number;
  pngDataUrl: string;
  sha256: string;
  stoppedBeforeSubmit: true;
}

// Field types where even proposing values is refused.
const FORBIDDEN_FIELD = /password|card|cvv|cvc|expiry|expir|account|bank|otp|pin/i;
// Page/ask signals that make the whole task refused.
const FORBIDDEN_TASK = /payment|pay\b|bank|card|login|log ?in|sign ?in|password/i;

export const CALLBACK_FORM = {
  path: 'practice-portal/callback.html',
  formName: 'Request a call-back (sample form)',
  fields: [
    { selector: '[data-agent="cb-name"]', label: 'Your name' },
    { selector: '[data-agent="cb-phone"]', label: 'Phone number' },
    { selector: '[data-agent="cb-topic"]', label: 'What should we call about?' },
  ],
} as const;

/** Pure: map a chat ask to a form-fill plan, or null. Throws on forbidden asks. */
export function planFormFill(text: string): FormFillPlan | null {
  const t = text.toLowerCase();
  const asksFill = /\b(fill|complete|submit|type|enter)\b/.test(t) && /\bform\b/.test(t);
  if (!asksFill) return null;
  if (FORBIDDEN_TASK.test(t)) {
    throw Error('FORM_FILL_REFUSED: payment, login, password, banking and card forms are never filled or submitted by the agent.');
  }
  const mentionsCallback = /call ?back|callback|practice|portal/.test(t);
  const mentionsUrl = /https?:\/\//.test(t);
  if (!mentionsCallback && !mentionsUrl) return null;
  if (mentionsUrl) {
    // Only same-origin practice pages are fillable by the in-browser agent.
    throw Error('FORM_FILL_REFUSED: the agent fills only the same-origin practice forms in this build; external sites stay read-only.');
  }
  return {
    url: CALLBACK_FORM.path,
    formName: CALLBACK_FORM.formName,
    fields: CALLBACK_FORM.fields.map((f) => ({
      selector: f.selector,
      label: f.label,
      value: sampleValueFor(f.label),
    })),
    submitForbidden: true,
  };
}

function sampleValueFor(label: string): string {
  if (/name/i.test(label)) return 'Fictional Person (sample)';
  if (/phone/i.test(label)) return '000 000 0000 (sample)';
  return 'Sample question about a fictional claim - SYNTHETIC / FICTIONAL TEST DATA.';
}

/** Scan a live form: refuse if any forbidden field type is present. */
export function assertFormSafe(doc: Document): void {
  const inputs = Array.from(doc.querySelectorAll('input,textarea,select'));
  for (const el of inputs) {
    const sig = [el.getAttribute('type'), el.getAttribute('name'), el.getAttribute('id'), el.getAttribute('autocomplete')]
      .filter(Boolean).join(' ');
    if (FORBIDDEN_FIELD.test(sig)) throw Error('FORM_FILL_REFUSED: this form has password, card or banking fields.');
  }
}

async function waitFor(fn: () => boolean, timeoutMs: number, what: string): Promise<void> {
  const start = Date.now();
  for (;;) {
    if (fn()) return;
    if (Date.now() - start > timeoutMs) throw Error('TIMEOUT_WAITING_FOR_' + what.toUpperCase().replace(/\s+/g, '_'));
    await new Promise((r) => setTimeout(r, 100));
  }
}

/**
 * Fill the approved form in the given iframe and capture a screenshot of the
 * filled state. NEVER clicks or triggers submit.
 */
export async function runFormFill(opts: {
  plan: FormFillPlan;
  iframe: HTMLIFrameElement;
  width?: number;
  onStep?: (s: string) => void;
}): Promise<FormFillResult> {
  const step = (s: string) => opts.onStep?.(s);
  const frame = opts.iframe;
  const basePath = (import.meta.env?.BASE_URL as string | undefined) || '/';
  const url = window.location.origin + basePath.replace(/\/?$/, '/') + opts.plan.url;

  await new Promise<void>((resolve) => {
    frame.addEventListener('load', () => resolve(), { once: true });
    frame.src = url;
  });
  const doc = () => frame.contentDocument;
  if (!doc()) throw Error('FORM_FRAME_BLOCKED');
  await waitFor(() => Boolean(doc()?.querySelector(opts.plan.fields[0]?.selector || 'form')), 8000, 'form');
  const d = doc()!;
  assertFormSafe(d);
  step('Form open and checked: no password, card or banking fields.');

  let filled = 0;
  for (const f of opts.plan.fields) {
    const el = d.querySelector(f.selector) as HTMLInputElement | HTMLTextAreaElement | null;
    if (!el) throw Error('FIELD_NOT_FOUND:' + f.label);
    el.value = f.value;
    el.dispatchEvent(new d.defaultView!.Event('input', { bubbles: true }));
    filled++;
    step('Filled "' + f.label + '" with the approved sample value.');
  }

  const cap = await captureDocument(d, opts.width || 760);
  const sha = await sha256Hex(cap.bytes);
  step('Screenshot of the filled form sealed with SHA-256 ' + sha.slice(0, 12) + '... Stopped before Submit.');
  return { filled, pngDataUrl: cap.pngDataUrl, sha256: sha, stoppedBeforeSubmit: true };
}
