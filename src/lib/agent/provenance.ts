/**
 * Where a chat reply came from. Every reply in the app is labelled as one of:
 *  - ai:     a real language model answered (provider and model named)
 *  - rules:  ClaimTrace's deterministic rules engine, no AI model
 *  - sample: a fixed local or stub reply, no model run
 * A reply is never shown as AI unless a model actually produced it.
 */
export type ReplyKind = 'ai' | 'rules' | 'sample';
export interface ReplyProvenance { kind: ReplyKind; label: string }

export function replyProvenance(p: { provider?: string | null; model?: string | null; source?: string | null }): ReplyProvenance {
  const provider = String(p.provider ?? '').trim();
  const model = String(p.model ?? '').trim();
  if (p.source === 'sample' || model === 'deterministic-sample' || /sample stub|no live model/i.test(provider) || (!provider && !model)) {
    return { kind: 'sample', label: 'Sample reply · no model run' };
  }
  if (p.source === 'rules' || /rules|deterministic/i.test(model) || /rules|deterministic/i.test(provider)) {
    return { kind: 'rules', label: `Rules engine${model ? ' · ' + model : ''} · no AI model` };
  }
  return { kind: 'ai', label: `AI model · ${provider || 'unnamed provider'}${model && model !== provider ? ' · ' + model : ''} · draft for review` };
}
