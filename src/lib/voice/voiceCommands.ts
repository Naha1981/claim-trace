// Voice command registry (pilot spec P1-8, pack Test 13). Sample data only.
// Twelve commands. Navigation commands open a page; claim commands prepare a
// read or a draft for a person to confirm. Voice can never approve, reject,
// pay, send, hold or delete: those words resolve to nothing. Every command
// requires human confirmation before anything happens.
//
// NOTE (recorded for the final report): the pilot task says "all 12 commands
// in PRD §11.2", but the PRD document is not in the repo, memory or the
// shared messages. These 12 are built from the app's existing six navigation
// commands plus the claims command catalogue the owner sent on 2026-11-27.
// If the PRD list differs, the registry is the single place to change.

export type VoiceCommandKind = 'navigate' | 'read' | 'draft';

export interface VoiceCommand {
  command_id: string;
  name: string;
  kind: VoiceCommandKind;
  example: string;
  href?: string; // for navigate
  description: string;
}

export const VOICE_COMMANDS: VoiceCommand[] = [
  { command_id: 'open_documents', name: 'Open documents', kind: 'navigate', example: 'open documents', href: '/workforce#workforce-tools', description: 'Opens the documents and evidence tools.' },
  { command_id: 'open_vault', name: 'Open vault', kind: 'navigate', example: 'open vault', href: '/vault', description: 'Opens the evidence vault.' },
  { command_id: 'open_claims', name: 'Open claims', kind: 'navigate', example: 'open claims', href: '/claims', description: 'Opens the claims list.' },
  { command_id: 'open_consent', name: 'Open consent', kind: 'navigate', example: 'open consent', href: '/consent', description: 'Opens consent records.' },
  { command_id: 'open_recovery', name: 'Open recovery', kind: 'navigate', example: 'open recovery', href: '/recovery', description: 'Opens recovery cases.' },
  { command_id: 'open_agents', name: 'Open AI team', kind: 'navigate', example: 'open agents', href: '/workforce#agent-chat', description: 'Opens the AI team chat.' },
  { command_id: 'claim_status', name: 'Check claim status', kind: 'read', example: 'check claim status CLM-2026-00421', description: 'Reads back the status, clock and next step for a claim. Read-only.' },
  { command_id: 'claim_summary', name: 'Summarise a claim', kind: 'read', example: 'summarise claim CLM-2026-00421', description: 'Summarises a claim file for a person. Read-only.' },
  { command_id: 'claim_audit', name: 'Read the audit trail', kind: 'read', example: 'read audit for CLM-2026-00421', description: 'Reads the audit events for a claim. Read-only.' },
  { command_id: 'my_tasks', name: 'List my tasks', kind: 'read', example: 'list my tasks', description: 'Lists the signed-in person\'s open work. Read-only.' },
  { command_id: 'callback_draft', name: 'Draft a callback request', kind: 'draft', example: 'draft a callback request for CLM-2026-00421', description: 'Prepares a callback request draft. A person reviews it; sending stays disabled.' },
  { command_id: 'investigation_brief', name: 'Start an investigation brief', kind: 'draft', example: 'start an investigation brief for CLM-2026-00421', description: 'Starts a balanced brief draft: evidence, unknowns, next human step.' },
];

// Words a voice command can never trigger. If any appears, nothing resolves.
const BLOCKED = /\b(approve|reject|pay|send|delete|hold|transfer|decline|reverse|freeze)\b/;
const CLAIM_REF = /\b(CLM-\d{4}-\d{5}|clm_[a-z0-9]+)\b/i;

export interface ResolvedVoiceCommand {
  command: VoiceCommand;
  claim_ref?: string;
  // What will happen once a person confirms. Nothing has happened yet.
  preview: string;
  href?: string;
}

export function resolveVoiceCommand(input: string): ResolvedVoiceCommand | null {
  const q = input.toLowerCase().trim().replace(/[.!?]/g, '');
  if (!q || BLOCKED.test(q)) return null;
  const rawRef = q.match(CLAIM_REF)?.[1];
  const ref = rawRef ? (rawRef.startsWith('clm_') ? rawRef : rawRef.toUpperCase()) : undefined;
  const has = (...words: string[]) => words.some((w) => q.includes(w));

  const nav = (id: string) => VOICE_COMMANDS.find((c) => c.command_id === id)!;
  if (/^(open|show|go to)\b/.test(q)) {
    if (has('document')) return { command: nav('open_documents'), preview: 'Open the documents and evidence tools.', href: nav('open_documents').href };
    if (has('vault')) return { command: nav('open_vault'), preview: 'Open the evidence vault.', href: nav('open_vault').href };
    if (has('claim')) return { command: nav('open_claims'), preview: 'Open the claims list.', href: nav('open_claims').href };
    if (has('consent')) return { command: nav('open_consent'), preview: 'Open consent records.', href: nav('open_consent').href };
    if (has('recovery')) return { command: nav('open_recovery'), preview: 'Open recovery cases.', href: nav('open_recovery').href };
    if (has('agent', 'ai team', 'team')) return { command: nav('open_agents'), preview: 'Open the AI team chat.', href: nav('open_agents').href };
    return null;
  }
  if (has('status') && ref) return { command: nav('claim_status'), claim_ref: ref, preview: `Read the status, clock and next step for ${ref}. Read-only.` };
  if (has('summar') && ref) return { command: nav('claim_summary'), claim_ref: ref, preview: `Summarise the claim file for ${ref}. Read-only.` };
  if (has('audit') && ref) return { command: nav('claim_audit'), claim_ref: ref, preview: `Read the audit trail for ${ref}. Read-only.` };
  if (has('my tasks', 'my task', 'to do', 'todo')) return { command: nav('my_tasks'), preview: 'List your open work. Read-only.' };
  if (has('callback') && ref) return { command: nav('callback_draft'), claim_ref: ref, preview: `Prepare a callback request draft for ${ref}. You review it; sending stays disabled.` };
  if (has('investigation brief', 'investigate', 'brief') && ref) return { command: nav('investigation_brief'), claim_ref: ref, preview: `Start an investigation brief draft for ${ref}.` };
  return null;
}
