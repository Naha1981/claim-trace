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
  source: 'manager' | 'api' | 'sample';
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

export const CLAIMS_AGENTS_URL = 'https://claims-agents-production.up.railway.app/';
