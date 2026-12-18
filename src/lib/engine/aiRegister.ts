// AI governance register: every place ClaimTrace uses a model or automated
// scoring, what it sees, who decides, and how it is checked. Kept in step with
// docs/delivery/ai-call-inventory.json by a test: a new kind of AI call in the
// inventory fails CI until it is described here.
import { RULES_VERSION } from './rules';

export interface AiUse {
  id: string;
  /** Inventory kinds this entry covers (docs/delivery/ai-call-inventory.json). */
  kinds: string[];
  name: string;
  what: string;
  technique: string;
  where_it_runs: string;
  data: string;
  who_decides: string;
  checks: string;
  in_product: boolean;
}

export const AI_REGISTER: AiUse[] = [
  {
    id: 'claim-checks', kinds: ['rules_engine'], name: 'Claim checks and traffic lights', in_product: true,
    what: 'Flags claims that need a closer look and explains why.',
    technique: `Written rules with fixed weights (rules ${RULES_VERSION}). Not machine learning: the same file always gives the same result.`,
    where_it_runs: 'Inside ClaimTrace, on the insurer’s claim file.',
    data: 'Claim file fields: references, dates, amounts, ID numbers, phone, bank account, address.',
    who_decides: 'A claims handler or investigator. Red and amber are leads, never a decline.',
    checks: 'Planted test claims must land in red or amber with no honest controls in red; fairness by province and language and drift by month on every look-back; thresholds set per product.',
  },
  {
    id: 'ocr', kinds: ['local_ocr_inference'], name: 'Reading documents (OCR)', in_product: true,
    what: 'Reads text from scanned claim documents.',
    technique: 'Tesseract OCR, open source.',
    where_it_runs: 'On the ClaimTrace server. No outside service.',
    data: 'The uploaded document image.',
    who_decides: 'A person confirms what was read against the document itself.',
    checks: 'OCR text is treated as a draft reading, never as verified data.',
  },
  {
    id: 'drafts', kinds: ['local_sdk_text_transport'], name: 'Draft writing assistant', in_product: true,
    what: 'Drafts notes and messages for staff to edit.',
    technique: 'A language model reached through the pinned NahaLabs router.',
    where_it_runs: 'Off by default. When switched on, only a model on the same machine (loopback), with no cloud fallback.',
    data: 'The text of the case the person is working on.',
    who_decides: 'A person approves every draft before it is used or sent.',
    checks: 'Each draft and approval is written to the workspace audit trail.',
  },
  {
    id: 'drafts-own-key', kinds: ['operator_key_text_transport'], name: 'AI drafts with your own key', in_product: true,
    what: 'Writes plain-English drafts: agent answers from the rule findings, team chat and research summaries.',
    technique: 'A language model from the provider whose API key the operator sets (any OpenAI-compatible chat service).',
    where_it_runs: 'Off by default. On only when the operator sets CLAIMTRACE_MODEL_MODE=cloud_api with a key; the provider runs it outside ClaimTrace. Synthetic-data hosts only: on a host holding real insurer data it refuses by design.',
    data: 'The question and the rule findings, with ID numbers, phone numbers, email addresses and bank account numbers removed first. Names are not removed.',
    who_decides: 'A person. Every reply is labelled as a draft; it never decides, pays, holds or sends.',
    checks: 'Each request and reply is written to the workspace audit trail (fingerprints only, never the prompt or the key). If the provider fails, the rules still answer.',
  },
  {
    id: 'media', kinds: ['local_media_inference'], name: 'Photo and video check', in_product: true,
    what: 'Gives a lead when a claim photo or video may be machine-made or altered.',
    technique: 'An open deepfake-detection model (MIT licence) on CPU.',
    where_it_runs: 'On the ClaimTrace server. No outside service.',
    data: 'Frames from the uploaded photo or video.',
    who_decides: 'An investigator. A high score is a lead; it never blocks or rejects evidence.',
    checks: 'The model and threshold are named on every result.',
  },
  {
    id: 'retrieval', kinds: ['local_text_embedding'], name: 'Find similar notes (not switched on)', in_product: false,
    what: 'Finds notes and documents in the same workspace that say something similar, so a person can read them side by side. Similarity is not a risk score.',
    technique: 'An open sentence-embedding model (all-MiniLM-L6-v2, Apache-2.0) on CPU, pinned to one revision.',
    where_it_runs: 'On the ClaimTrace server. No outside service. Off unless CLAIMTRACE_RETRIEVAL_ENABLED is set; not yet on any screen.',
    data: 'Text already in the same workspace. Searches never cross organisations; the index is held in memory only.',
    who_decides: 'A person. It only lists text to read; it never flags, scores, changes or closes a claim.',
    checks: 'Every result names its source, its text fingerprint and the model revision. Tests prove organisations never see each other’s text.',
  },
  {
    id: 'voice', kinds: ['local_speech_inference', 'browser_speech_output'], name: 'Voice commands', in_product: true,
    what: 'Lets staff say where they want to go in the app.',
    technique: 'Vosk speech recognition in the browser; the browser’s own voice reads replies.',
    where_it_runs: 'Recognition runs in the browser. The reply voice is chosen by the browser and may not be local.',
    data: 'The spoken command only. No claim decisions.',
    who_decides: 'Not applicable: navigation only.',
    checks: 'Blocked words do nothing; every page opens by its spoken name in tests.',
  },
  {
    id: 'dev-qa', kinds: ['developer_agent_model'], name: 'Developer test agent', in_product: false,
    what: 'Helps the development team test the software.',
    technique: 'A cloud model (Gemini by default) driven by OpenHands.',
    where_it_runs: 'Development machines only. Not part of the product.',
    data: 'The code and test workspace. Never real claim data.',
    who_decides: 'Developers review every change.',
    checks: 'Kept out of the product build; listed so nothing is hidden.',
  },
];

export const AI_CONTROLS: Array<{ title: string; text: string }> = [
  { title: 'No automatic decisions', text: 'ClaimTrace never declines, delays or pays a claim on its own. A named person decides, and the reason is shown to them.' },
  { title: 'Two people for money and outside searches', text: 'Savings figures need Finance sign-off, and public-record searches need a second approver.' },
  { title: 'Tamper-evident record', text: 'Evidence and decisions are sealed in an append-only chain, so a later change shows.' },
  { title: 'Consent before checks', text: 'Claimants agree by one-time code to each check; the receipt is sealed and can be withdrawn.' },
  { title: 'Fairness and drift watched', text: 'Every look-back shows flag rates by province and language and by month, with a watch list when a gap or jump appears.' },
  { title: 'Test runs without names', text: 'Trials can replace names, ID numbers and contact details with pseudonyms in the browser before analysis.' },
];

export const AI_TRAINING: Array<{ id: string; title: string; text: string }> = [
  { id: 'leads', title: 'A flag is a lead, not a verdict', text: 'Read the reason, check the source, then decide. Never tell a claimant they are suspected.' },
  { id: 'reasons', title: 'Reading a reason', text: 'Each light lists the rule, the claims it links and what would explain it innocently.' },
  { id: 'override', title: 'When to overrule ClaimTrace', text: 'Whenever the evidence says so. Record why; overrides are how the rules improve.' },
  { id: 'popia', title: 'Personal information', text: 'Only check what the claimant agreed to. Do not copy claim data into outside AI tools.' },
  { id: 'report', title: 'Reporting a wrong flag', text: 'Note it on the claim and tell your team lead, so the rule can be reviewed.' },
];

/** Plain open items, from the AI call inventory flags. */
export function openItems(inv: Record<string, unknown>): string[] {
  const out: string[] = [];
  if (inv.personal_data_local_only_proven === false) out.push('Not yet proven end to end that personal data never leaves the machine when the optional models are switched on.');
  if (inv.offline_field_capture_complete === false) out.push('Offline field capture is not finished.');
  if (inv.sdk_human_approval_integrated === false) out.push('Human approval is wired into the draft assistant, but not yet into every model narrative.');
  out.push('Model files, hardware and network limits must be accepted on the insurer’s own servers before go-live.');
  out.push('Liveness and face match are captured for a person to review; no certified vendor scores them yet.');
  return out;
}
