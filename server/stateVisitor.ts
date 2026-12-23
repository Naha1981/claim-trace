// Step 1 of the corrections plan: what a signed-out request may see, and what
// the sample cookie may open.
//
//   - A signed-out request with no valid sample opt-in gets an empty shell:
//     no organisation, workspace, user or workflow data (F1).
//   - ct_sample=1 opens the synthetic sample book only on a synthetic-data
//     host. On a host that may hold an insurer's own records the cookie is
//     ignored, so a hand-added cookie never reaches real organisation records
//     or intake logs (F22).
import { syntheticData } from './dataMode';

export type StateActorContext = { role: string; userId: string; displayName: string };

/** True when this browser opted into the sample walkthrough (ct_sample=1). */
export function sampleCookieOptedIn(headers: { cookie?: unknown }): boolean {
  return /(?:^|;\s*)ct_sample=1(?:;|$)/.test(String(headers.cookie || ''));
}

/**
 * The sample cookie may open sample data only where sample data is all there
 * is: a synthetic-data host (CLAIMTRACE_DATA_MODE=synthetic). Any other mode,
 * including an invalid one, never honours the cookie.
 */
export function sampleVisitorAllowed(
  headers: { cookie?: unknown },
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return syntheticData(env) && sampleCookieOptedIn(headers);
}

/**
 * The whole signed-out reply without a valid sample opt-in: the empty arrays
 * the client renders from, the desk actor for the audit trail, and nothing
 * about any workspace, organisation, user or workflow.
 */
export function signedOutStatePayload(actor: StateActorContext) {
  return {
    signed_out: true as const,
    claims_preview: [],
    ledger_entries: [],
    recovery_cases: [],
    decisions: [],
    evidence_items: [],
    audit_log: [],
    agent_proposals: [],
    agent_runs: [],
    consent_policies: [],
    vault_verification: { valid: false },
    active_actor: actor,
  };
}
