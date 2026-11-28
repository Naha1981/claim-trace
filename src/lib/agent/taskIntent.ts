/**
 * Chat-driven browser tasks: when the manager asks a bot in chat to fetch
 * portal data, the bot proposes the matching approved run. Nothing starts
 * until the manager taps Approve in the chat; the run itself is the same
 * approval-gated portal fetch with screenshot proof.
 */

export interface BrowserTaskIntent {
  portalId: string;
  scopeIds: string[];
  summary: string;
}

const SCOPE_WORDS: Array<{ scope: string; words: string[] }> = [
  { scope: 'claims', words: ['claims register', 'claims list', 'claim list', 'claims'] },
  { scope: 'payments', words: ['payment history', 'payments', 'payment register', 'payouts'] },
];

/** Pure: map a chat message to a portal fetch proposal, or null. */
export function detectBrowserTask(text: string): BrowserTaskIntent | null {
  const t = text.toLowerCase();
  const asksFetch = /\b(fetch|get|pull|download|collect|grab|retrieve|go to|log ?in|sign ?in|check the portal|open the portal)\b/.test(t);
  const mentionsPortal = /\b(portal|valley mutual|practice)\b/.test(t);
  if (!asksFetch && !mentionsPortal) return null;
  const scopes = SCOPE_WORDS.filter((s) => s.words.some((w) => t.includes(w))).map((s) => s.scope);
  const unique = Array.from(new Set(scopes));
  if (!unique.length) {
    if (!mentionsPortal) return null;
    unique.push('claims');
  }
  const labels = unique.map((s) => (s === 'claims' ? 'Claims register' : 'Payment history'));
  return {
    portalId: 'practice-valley-mutual',
    scopeIds: unique,
    summary: 'Fetch ' + labels.join(' + ') + ' from the Valley Mutual practice portal',
  };
}
