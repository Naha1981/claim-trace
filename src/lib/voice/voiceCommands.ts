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

// Extra navigation phrases. They only open a page; the person reads and decides there.
export const EXTRA_VOICE_COMMANDS: (VoiceCommand & { match: RegExp })[] = [
  { command_id: 'x_due', name: 'Claims due soon', kind: 'navigate', example: 'claims due tomorrow', href: '/claims', description: 'Opens the claims list with the two-business-day clock.', match: /due (tomorrow|soon|today)|clock/ },
  { command_id: 'x_high', name: 'High-risk claims', kind: 'navigate', example: 'show high risk claims', href: '/manager', description: 'Opens Claims Intelligence, sorted by tier.', match: /high.?risk/ },
  { command_id: 'x_dup', name: 'Duplicate cover flags', kind: 'navigate', example: 'show duplicate cover flags', href: '/risk-radar', description: 'Opens the risk radar signals.', match: /duplicate/ },
  { command_id: 'x_scores', name: 'Risk scores and leaderboards', kind: 'navigate', example: 'agent risk and provider risk leaderboard', href: '/checks', description: 'Opens the planted claim, agent and provider scores.', match: /leaderboard|agent risk|provider risk|risk score/ },
  { command_id: 'x_value', name: 'Executive value summary', kind: 'navigate', example: 'executive value summary', href: '/', description: 'Opens the executive value board.', match: /executive|value summary/ },
  { command_id: 'x_roi', name: 'Monthly ROI report', kind: 'navigate', example: 'open monthly ROI report', href: '/reports', description: 'Opens the board ROI reports. Exporting stays a person\'s click.', match: /roi|monthly report/ },
  { command_id: 'x_sim', name: 'SIM swap and RICA check', kind: 'navigate', example: 'open SIM swap check', href: '/sim-rica', description: 'Opens the sample SIM swap and RICA check.', match: /sim|rica|swap/ },
  { command_id: 'x_map', name: 'Map and building check', kind: 'navigate', example: 'check building footprints', href: '/map-check', description: 'Opens the OpenStreetMap address and building check.', match: /footprint|building|map|address|stand \d+/ },
  { command_id: 'x_chat', name: 'AI team chat', kind: 'navigate', example: 'open the AI group chat', href: '/ai-chat', description: 'Opens the group chat with the named specialists.', match: /group chat|chat|specialist/ },
  { command_id: 'x_browser', name: 'Browser check (CIPC)', kind: 'navigate', example: 'check Eternal Rest Funeral Parlours on CIPC', href: '/browser-agent', description: 'Opens the AI team tools. The browser task stops before any submit.', match: /cipc|hpcsa|browser/ },
  { command_id: 'x_forms', name: 'Neutral document request', kind: 'navigate', example: 'neutral document request', href: '/inquiries', description: 'Opens draft requests. Nothing is sent without a person.', match: /document request|neutral/ },
  { command_id: 'x_check', name: 'Risk scores', kind: 'navigate', example: 'check CLM-2026-00887', href: '/checks', description: 'Opens the risk score for the claim.', match: /^check\b.*\d{5}/ },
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
  const extra = EXTRA_VOICE_COMMANDS.find((c) => c.match.test(q));
  if (extra) return { command: extra, claim_ref: ref, preview: `${extra.description} Nothing runs until you press Open.`, href: extra.href };
  if (/^(open|show|go to)\b/.test(q)) {
    if (has('document')) return { command: nav('open_documents'), preview: 'Open the documents and evidence tools.', href: nav('open_documents').href };
    if (has('vault')) return { command: nav('open_vault'), preview: 'Open the evidence vault.', href: nav('open_vault').href };
    if (has('claim')) return { command: nav('open_claims'), preview: 'Open the claims list.', href: nav('open_claims').href };
    if (has('consent')) return { command: nav('open_consent'), preview: 'Open consent records.', href: nav('open_consent').href };
    if (has('recovery')) return { command: nav('open_recovery'), preview: 'Open recovery cases.', href: nav('open_recovery').href };
    if (has('agent', 'ai team', 'team')) return { command: nav('open_agents'), preview: 'Open the AI team chat.', href: nav('open_agents').href };
  }
  if (has('status') && ref) return { command: nav('claim_status'), claim_ref: ref, preview: `Read the status, clock and next step for ${ref}. Read-only.` };
  if (has('summar') && ref) return { command: nav('claim_summary'), claim_ref: ref, preview: `Summarise the claim file for ${ref}. Read-only.` };
  if (has('audit') && ref) return { command: nav('claim_audit'), claim_ref: ref, preview: `Read the audit trail for ${ref}. Read-only.` };
  if (has('my tasks', 'my task', 'to do', 'todo')) return { command: nav('my_tasks'), preview: 'List your open work. Read-only.' };
  if (has('callback') && ref) return { command: nav('callback_draft'), claim_ref: ref, preview: `Prepare a callback request draft for ${ref}. You review it; sending stays disabled.` };
  if (has('investigation brief', 'investigate', 'brief') && ref) return { command: nav('investigation_brief'), claim_ref: ref, preview: `Start an investigation brief draft for ${ref}.` };
  return null;
}

// ---- Page commands: every menu page can be opened by name ("open claims", "go to bank reconciliation").
export interface VoicePage { route: string; label: string }
// A page whose label is shared with another page gets its own spoken name.
const SPOKEN_NAME: Record<string, string> = { '/tools': 'Connected accounts' };
export function spokenName(p: VoicePage): string { return SPOKEN_NAME[p.route] || p.label; }
const norm = (s: string) => s.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').replace(/\b(the|a|page|screen|please)\b/g, ' ').replace(/\s+/g, ' ').trim();
const stripVerb = (s: string) => norm(s).replace(/^(open|show me|show|go to|take me to|take me|navigate to|switch to)\s+/, '').trim();

export function resolvePageExact(input: string, pages: VoicePage[]): VoicePage | null {
  const q = stripVerb(input.replace(/[.!?]/g, ''));
  if (!q || BLOCKED.test(input.toLowerCase())) return null;
  return pages.find((p) => norm(spokenName(p)) === q) || null;
}
export function resolvePageLoose(input: string, pages: VoicePage[]): VoicePage | null {
  const raw = input.toLowerCase();
  if (BLOCKED.test(raw) || !/^(open|show|go to|take me|navigate|switch)\b/.test(raw.trim())) return null;
  const q = stripVerb(input.replace(/[.!?]/g, ''));
  if (q.length < 3) return null;
  const hit = pages.filter((p) => { const n = norm(spokenName(p)); return n.includes(q) || q.includes(n); });
  hit.sort((a, b) => norm(spokenName(a)).length - norm(spokenName(b)).length);
  return hit[0] || null;
}
/** One resolver for the top-bar mic: exact page name, then the existing commands, then a close page match. */
export function resolveSpoken(input: string, pages: VoicePage[]): { href?: string; label: string; note?: string } | null {
  const exact = resolvePageExact(input, pages);
  if (exact) return { href: exact.route, label: spokenName(exact) };
  const r = resolveVoiceCommand(input);
  if (r && r.href) return { href: r.href, label: r.command.name };
  if (r) return { label: r.command.name, note: r.preview };
  const loose = resolvePageLoose(input, pages);
  if (loose) return { href: loose.route, label: spokenName(loose) };
  return null;
}
