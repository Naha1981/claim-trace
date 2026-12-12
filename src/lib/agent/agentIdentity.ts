// One round, coloured icon per agent, used on every screen (rooms, hub, task
// cards, claims, evidence). Pure data so the server and tests can read it too.
// Colours keep a white glyph at 3:1 or better (WCAG non-text contrast); the
// tint is the light bubble colour behind that agent's messages, read with
// dark text at 4.5:1 or better.

export type AgentIconKey =
  | 'search' | 'folder' | 'crown' | 'robot' | 'person' | 'pin' | 'scales' | 'globe' | 'mail' | 'file' | 'shield' | 'bars' | 'phone' | 'rand';

export interface AgentIdentity {
  id: string;
  name: string; // full name, e.g. "Fraud Intelligence Bot"
  short: string; // one word for strips and tags
  job: string; // what it does, in short words
  color: string; // icon circle
  tint: string; // message bubble background
  ink: string; // tag text on the tint
  icon: AgentIconKey;
}

export const AGENTS: AgentIdentity[] = [
  { id: 'investigator', name: 'Claims Investigator Bot', short: 'Investigator', job: 'Reads the claim, builds the timeline', color: '#2F6FE4', tint: '#EAF1FD', ink: '#1F4FA8', icon: 'search' },
  { id: 'policy', name: 'Policy Bot', short: 'Policy', job: 'Policy terms and waiting periods', color: '#1E8A55', tint: '#E6F5EC', ink: '#17663F', icon: 'shield' },
  { id: 'identity', name: 'Identity Bot', short: 'Identity', job: 'ID, SIM and RICA signals', color: '#8B5CF6', tint: '#F1EBFE', ink: '#6236C9', icon: 'person' },
  { id: 'fraud', name: 'Fraud Intelligence Bot', short: 'Fraud', job: 'Patterns across claims', color: '#7C3AED', tint: '#EFE8FD', ink: '#5B21B6', icon: 'robot' },
  { id: 'document', name: 'Document Bot', short: 'Document', job: 'Reads forms and certificates', color: '#0E9AAE', tint: '#E3F6F8', ink: '#0B6B79', icon: 'file' },
  { id: 'financial', name: 'Financial Bot', short: 'Financial', job: 'Payments and bank details', color: '#1C9A4A', tint: '#E4F6EA', ink: '#136B33', icon: 'bars' },
  { id: 'evidence', name: 'Evidence Bot', short: 'Evidence', job: 'Keeps the evidence chain', color: '#EA6A0C', tint: '#FDEEE2', ink: '#A9480A', icon: 'folder' },
  { id: 'critic', name: 'Critic Bot', short: 'Critic', job: 'Challenges every finding', color: '#D9870B', tint: '#FDF3E1', ink: '#8E5605', icon: 'scales' },
  { id: 'chief', name: 'Chief Investigator Bot', short: 'Chief', job: 'Sums up and recommends', color: '#1E2A5A', tint: '#1E2A5A', ink: '#FFFFFF', icon: 'crown' },
  { id: 'address', name: 'Address Bot', short: 'Address', job: 'Address and street photo check', color: '#DB2777', tint: '#FCE8F1', ink: '#A3195A', icon: 'pin' },
  { id: 'sim', name: 'SIM and RICA Bot', short: 'SIM and RICA', job: 'SIM swap signals, no labels', color: '#0B86A3', tint: '#E2F3F7', ink: '#08627A', icon: 'phone' },
  { id: 'recovery', name: 'Recovery Bot', short: 'Recovery', job: 'Recovery and legal steps', color: '#A8521A', tint: '#F8ECE3', ink: '#7C3A10', icon: 'rand' },
  { id: 'browser', name: 'Browser Agent', short: 'Browser', job: 'Signs in, fetches, takes screenshots', color: '#1565D8', tint: '#E6EFFC', ink: '#0F4CA6', icon: 'globe' },
  { id: 'messages', name: 'Messages Bot', short: 'Messages', job: 'Drafts replies for review', color: '#D63F7E', tint: '#FBE9F1', ink: '#9C2459', icon: 'mail' },
];

const BY_ID = new Map(AGENTS.map((a) => [a.id, a]));

// Words in an existing agent or task name that point at one identity.
const HINTS: Array<[RegExp, string]> = [
  [/chief|orchestrat|lead investigator/i, 'chief'],
  [/critic|criminal|challenge|devil/i, 'critic'],
  [/fraud|pattern|anomal|ring|syndicate|certifier/i, 'fraud'],
  [/sim|rica|telecom|phone/i, 'sim'],
  [/address|map|street|geo/i, 'address'],
  [/identity|kyc|home affairs|\bid\b|consent/i, 'identity'],
  [/browser|portal|computer use|web/i, 'browser'],
  [/message|inbox|whatsapp|email|broker|communicat/i, 'messages'],
  [/recover|legal|debt|collection/i, 'recovery'],
  [/financ|bank|payment|money|ledger|savings|invoice/i, 'financial'],
  [/evidence|vault|seal|hash/i, 'evidence'],
  [/document|ocr|certificate|file|forensic|pdf/i, 'document'],
  [/policy|waiting|terms|underwrit|insurable/i, 'policy'],
  [/investigat|claim|research|search|triage/i, 'investigator'],
];

export function agentById(id: string): AgentIdentity | undefined {
  return BY_ID.get(id);
}

/** Best identity for any agent, bot or task name. Falls back to the Investigator. */
export function agentFor(nameOrId: string): AgentIdentity {
  const direct = BY_ID.get(nameOrId);
  if (direct) return direct;
  for (const [re, id] of HINTS) if (re.test(nameOrId)) return BY_ID.get(id)!;
  return BY_ID.get('investigator')!;
}

/** Initials for a person: "Sipho M." -> "SM". */
export function initialsOf(name: string): string {
  const parts = name.replace(/[^\p{L}\s.'-]/gu, ' ').split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return ((parts[0][0] ?? '') + (parts.length > 1 ? parts[parts.length - 1][0] ?? '' : parts[0][1] ?? '')).toUpperCase();
}
