/**
 * Group room: the manager posts one fictional question and the picked
 * specialists answer in turns. Replies are AI drafts for human review. On the
 * live app the room asks the same team API as the 1:1 chat; where that API is
 * unreachable (the static preview) each turn is an honest local sample reply
 * labelled "no model run". No agent decides a claim.
 */

import { teamJob } from './team';

export interface RoomMessage {
  author: 'manager' | 'agent';
  agentName?: string;
  text: string;
  at: string;
  /** error: the AI call failed; the text says why, and it is never shown as a reply.
   *  writing: an AI draft still arriving (shown as it is written; left out of the history sent to other bots).
   *  rules: ClaimTrace's built-in rules answered (no AI model), e.g. when the claims-agents bridge did not. */
  source: 'manager' | 'api' | 'sample' | 'rules' | 'error' | 'writing';
  /** Stable key for a turn while it is being written. */
  turnKey?: string;
  /** For a turn being written: the server's test stub (labelled sample) rather than a model. */
  stub?: boolean;
  provider?: string;
  model?: string;
}

/** Pure: deterministic local reply for one specialist turn. */
export function localSampleReply(agentName: string, question: string): string {
  const job = teamJob(agentName);
  const q = question.trim().replace(/\s+/g, ' ').slice(0, 90);
  return (
    `Speaking for my lane: ${job}\n\n` +
    `On your fictional question "${q}${question.trim().length > 90 ? '...' : ''}", a human reviewer would start by naming the source documents needed, ` +
    `then checking each figure against them before anything is sealed as evidence.\n\n` +
    `Sample reply, no model run. AI draft for human review only; this room cannot decide, pay or message anyone.`
  );
}

/** Pure: the ordered turns for one room round. */
export function buildRoomTurns(agentNames: string[], question: string): Array<{ agentName: string; question: string }> {
  if (!agentNames.length) throw Error('PICK_AT_LEAST_ONE_AGENT');
  if (agentNames.length > 12) throw Error('TOO_MANY_AGENTS');
  if (question.trim().length < 3) throw Error('QUESTION_TOO_SHORT');
  return agentNames.map((agentName) => ({ agentName, question }));
}

/**
 * Pure: the recent room transcript sent with each turn so specialists see the
 * conversation, including colleagues' answers earlier in the same round.
 * Sample replies are left out: they are not model output and must not be
 * presented to a model as if a colleague had said them.
 */
export function roomHistory(messages: RoomMessage[], limit = 6): Array<{ role: 'user' | 'assistant'; text: string }> {
  return messages
    .filter((m) => m.source === 'manager' || m.source === 'api')
    .slice(-limit)
    .map((m) => (m.author === 'manager'
      ? { role: 'user' as const, text: m.text.slice(0, 2000) }
      : { role: 'assistant' as const, text: `[${m.agentName ?? 'Specialist'}] ${m.text}`.slice(0, 2000) }));
}
