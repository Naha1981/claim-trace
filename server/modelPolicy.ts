export type ModelMode = 'rules_only' | 'local_sdk';
/** Safe default: no inference. Legacy cloud modes are deliberately retired:
 * keys, free-tier acknowledgments and old endpoint approvals cannot override
 * the owner's stricter local-only SDK profile. */
export function modelMode(env: NodeJS.ProcessEnv = process.env): ModelMode {
  const mode = env.CLAIMTRACE_MODEL_MODE || 'rules_only';
  if (!['rules_only', 'local_sdk'].includes(mode)) throw Error('MODEL_POLICY_BLOCKED_LEGACY_OR_INVALID_MODE');
  return mode as ModelMode;
}
/** Compatibility exports for callers outside the app: never emit a request. */
export function assertSyntheticExternalAllowed(_prompt: string, _env: NodeJS.ProcessEnv = process.env): never { throw Error('MODEL_EGRESS_BLOCKED_LEGACY_CLOUD_DISABLED'); }
export async function approvedEndpointReply(_prompt: string, _fetcher: typeof fetch = fetch, _env: NodeJS.ProcessEnv = process.env): Promise<never> { throw Error('MODEL_EGRESS_BLOCKED_LEGACY_CLOUD_DISABLED'); }
