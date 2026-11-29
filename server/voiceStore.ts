// P1-8: voice reply drafts store. Drafts only: a voice-memo reply is text
// plus its redacted transcript, send_disabled like every notification. Raw
// audio never reaches the server, so nothing here can store it.

export interface VoiceReplyDraft {
  reply_id: string;
  tenant_id: string;
  claim_id: string;
  redacted_transcript: string;
  pii_found: { type: string; placeholder: string }[];
  status: 'draft';
  send_disabled: true;
  created_by: string;
  created_at: string;
}

const replies = new Map<string, VoiceReplyDraft>();
let seq = 0;
const nid = () => `vrp_${(++seq).toString(36).padStart(8, '0')}`;

export function addVoiceReply(input: Omit<VoiceReplyDraft, 'reply_id' | 'status' | 'send_disabled' | 'created_at'>): VoiceReplyDraft {
  const r: VoiceReplyDraft = { ...input, reply_id: nid(), status: 'draft', send_disabled: true, created_at: new Date().toISOString() };
  replies.set(r.reply_id, r);
  return r;
}

export function voiceRepliesFor(tenantId: string, claimId: string): VoiceReplyDraft[] {
  return [...replies.values()].filter((r) => r.tenant_id === tenantId && r.claim_id === claimId);
}

export function resetVoiceStore() { replies.clear(); seq = 0; }
