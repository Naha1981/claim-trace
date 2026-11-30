/**
 * Marketplace templates for life and funeral insurance.
 * A template is a ready-made set of teaching notes for one of the existing
 * specialists, plus a sample question. "Add to my team" copies the notes into
 * that specialist's own memory in this browser (see botMemory.ts) and fills in
 * the sample question. Templates only change how a specialist works and what it
 * lists first. They add no tools, no powers and no outside connection, and they
 * are starting points to edit, not insurer rules or legal advice.
 */
import { addNote, loadNotes, type BotNote } from './botMemory';

type StoreLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export type TemplateProduct = 'life' | 'funeral';

export interface BotTemplate {
  id: string;
  product: TemplateProduct;
  name: string;
  summary: string;
  /** id of the existing specialist in server/insuranceTeam.json */
  botId: string;
  botName: string;
  notes: string[];
  sampleQuestion: string;
}

const CONSENT = '3197c01d-4023-4444-9cd7-89db2c0a4d65';
const DOCS = '1616c155-c61f-4deb-8aa1-c59da05042f0';
const ESTATE = '857f1d50-8f48-429a-8101-11178fb93bc0';
const NETWORK = '50830a36-635e-4059-8dc6-4880576130c5';
const SLA = '6874a011-ea60-4905-ad70-4d9c8ea84440';

export const TEMPLATES: BotTemplate[] = [
  {
    id: 'life-early-claim', product: 'life', name: 'Life: claim soon after the policy started',
    summary: 'Puts the dates side by side and asks what the policy says about early claims.',
    botId: DOCS, botName: 'Document Evidence Analyst',
    notes: [
      'For a life claim, list the policy start date, the date of death and the claim date first, then say how many days lie between them.',
      'State what the policy wording says about a waiting or contestability period only if the wording is in the record. If it is not, say it was not checked.',
      'A claim soon after the start is an indicator for a person to review. Never call it fraud.',
    ],
    sampleQuestion: 'SYN-CASE-01 is a fictional life claim made 40 days after the policy started. What should a human reviewer check first?',
  },
  {
    id: 'life-insurable-interest', product: 'life', name: 'Life: insurable interest and consent',
    summary: 'Checks who the cover is on, who applied, who pays and who benefits.',
    botId: CONSENT, botName: 'Consent & Insurable-Interest Analyst',
    notes: [
      'For a life policy, list who is the life insured, who applied, who pays the premium and who is the beneficiary. Mark each as Verified, Unverified or Unavailable.',
      'Flag when the person paying or benefiting is not the life insured and no consent record is shown. Word it as needing verification, not as wrongdoing.',
      'Ask for the consent or signature record before anything else when it is missing.',
    ],
    sampleQuestion: 'SYN-CASE-02 is a fictional life policy where the beneficiary also paid every premium and no consent form is on file. What should be checked?',
  },
  {
    id: 'life-cause-of-death', product: 'life', name: 'Life: death documents and cause of death',
    summary: 'Lists the death documents, matches names and dates, notes what is missing.',
    botId: DOCS, botName: 'Document Evidence Analyst',
    notes: [
      'List the death documents received and match the name, ID label and date of death across them. Show every mismatch in a table.',
      'Say which documents are copies and which are not stated. Do not assume a copy is genuine or fake.',
      'End with a short list of what to ask the claimant for and what a person should confirm with the issuing body.',
    ],
    sampleQuestion: 'SYN-CASE-03 is a fictional life claim where the death notice and the claim form show different dates of death. What should be checked?',
  },
  {
    id: 'life-beneficiary-change', product: 'life', name: 'Life: late beneficiary change',
    summary: 'Looks at when the beneficiary changed and whether the change is documented.',
    botId: ESTATE, botName: 'Estate & Benefit Authority Analyst',
    notes: [
      'For a life claim, show the beneficiary history with dates. Flag a change shortly before the death or the claim as an indicator needing review.',
      'Ask for the signed change form and say whether the signature record was checked. If not, say it was not checked.',
      'Separate the beneficiary named on the policy from the estate. Never say who should be paid. That is a human decision.',
    ],
    sampleQuestion: 'SYN-CASE-04 is a fictional life policy where the beneficiary changed 12 days before the death. What should a reviewer check?',
  },
  {
    id: 'funeral-parlour-pattern', product: 'funeral', name: 'Funeral: parlour and payout patterns',
    summary: 'Counts claims per parlour, bank account and certifier across a fictional batch.',
    botId: NETWORK, botName: 'Network, Timeline & Payout Pattern Analyst',
    notes: [
      'For funeral claims, count claims per funeral parlour, per bank account and per certifying person, and show the counts in a table with the claim labels.',
      'A high count is a lead for review, not a finding. Name the possible innocent reasons, such as a large parlour or a family sharing an account.',
      'List what data would settle each lead and say it was not checked if it is not in the record.',
    ],
    sampleQuestion: 'In a fictional batch, SYN-PARLOUR-A appears on 9 of 20 funeral claims. What should be checked and what could explain it?',
  },
  {
    id: 'funeral-waiting-period', product: 'funeral', name: 'Funeral: waiting period and family eligibility',
    summary: 'Checks the waiting period, the covered family members and the cause of death clause.',
    botId: ESTATE, botName: 'Estate & Benefit Authority Analyst',
    notes: [
      'For a funeral claim, list the policy start date, the date of death and the waiting period in the wording. Say if the wording is not in the record. Do not guess the length.',
      'List who is covered on the policy and how the deceased is related to the main member. Mark each as Verified, Unverified or Unavailable.',
      'Show any cause of death exclusion in the wording and say whether the death documents were checked against it.',
    ],
    sampleQuestion: 'SYN-CASE-05 is a fictional funeral claim for a spouse added 2 months before the death. What should a reviewer check?',
  },
  {
    id: 'funeral-documents-clock', product: 'funeral', name: 'Funeral: documents and the claim clock',
    summary: 'Makes a complete-documents checklist and tracks the time the claim has been open.',
    botId: SLA, botName: 'Claims SLA & Completeness Coordinator',
    notes: [
      'For a funeral claim, make a checklist of the documents received and missing, with the date each was received. Put missing items first.',
      'Use the claim clock figures the app supplies. Do not state legal deadlines yourself. If no clock figure is given, say so.',
      'Keep the claimant message short and plain, and draft it for a person to send. Never send or decide anything.',
    ],
    sampleQuestion: 'SYN-CASE-06 is a fictional funeral claim open for 18 days with the death certificate still missing. What should happen next?',
  },
  {
    id: 'funeral-right-payee', product: 'funeral', name: 'Funeral: who should receive the payout',
    summary: 'Compares the named payee, the family and any parlour cession before a human decides.',
    botId: ESTATE, botName: 'Estate & Benefit Authority Analyst',
    notes: [
      'For a funeral claim, show the named payee, any cession to a parlour, and the person who arranged the funeral. Mark whether each is documented.',
      'Flag when the bank account holder is not the payee or the parlour and nothing explains why. It needs verification, not an accusation.',
      'Never say who should be paid. List what a person should confirm and with whom.',
    ],
    sampleQuestion: 'SYN-CASE-07 is a fictional funeral claim where the bank account belongs to a third person. What should be checked?',
  },
];

export function templatesFor(product: TemplateProduct | 'all'): BotTemplate[] {
  return product === 'all' ? TEMPLATES : TEMPLATES.filter((t) => t.product === product);
}

export interface AddResult { botId: string; botName: string; added: number; alreadyThere: number; sampleQuestion: string; notes: BotNote[] }

/** Copy the template's notes into the bot's own memory. Safe to run twice: duplicates are not added. */
export function addTemplateToTeam(templateId: string, storage?: StoreLike): AddResult {
  const t = TEMPLATES.find((x) => x.id === templateId);
  if (!t) throw Error('UNKNOWN_TEMPLATE');
  const before = loadNotes(t.botId, storage).length;
  for (const n of t.notes) addNote(t.botId, n, storage);
  const notes = loadNotes(t.botId, storage);
  const added = notes.length - before;
  return { botId: t.botId, botName: t.botName, added, alreadyThere: t.notes.length - added, sampleQuestion: t.sampleQuestion, notes };
}
