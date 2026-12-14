import { modelMode } from './modelPolicy';
import { localSdkReply } from './localIntelligence';
import { cloudReply } from './cloudIntelligence';

export interface FreeModelChainReply { text: string; provider: string; model: string; attempts: string[] }
/** Compatibility name/shape retained. There is no longer a free-tier cloud
 * failover chain. Every enabled product text completion goes through the
 * pinned NahaLabs SDK's local-only ClaimTrace router. No paid/cloud fallback. */
export async function runFreeModelChain(
  prompt: string,
  fetcher: typeof fetch = fetch,
  _legacyGemini?: (p: string) => Promise<string>,
): Promise<FreeModelChainReply> {
  const mode = modelMode();
  if (mode === 'cloud_api') return cloudReply(prompt, fetcher);
  if (mode !== 'local_sdk') throw Error('MODEL_DISABLED_RULES_ONLY');
  return localSdkReply(prompt, fetcher);
}

/** Same gates as runFreeModelChain; the answer is passed to onDelta as it is written.
 * The local model has no stream, so its whole answer is passed on once. */
export async function runFreeModelChainStreaming(prompt: string, onDelta: (text: string) => void, fetcher: typeof fetch = fetch): Promise<FreeModelChainReply> {
  const mode = modelMode();
  if (mode === 'cloud_api') return cloudReply(prompt, fetcher, process.env, onDelta);
  if (mode !== 'local_sdk') throw Error('MODEL_DISABLED_RULES_ONLY');
  const reply = await localSdkReply(prompt, fetcher);
  onDelta(reply.text);
  return reply;
}

/** Claim-run narratives become persisted case facts. Until exact-result SDK
 * human review is wired, this route must retain its deterministic brief. */
export async function holdClaimAffectingModelReply(_prompt: string): Promise<FreeModelChainReply> {
  throw Error('EXACT_RESULT_REVIEW_REQUIRED');
}
