// Step 10 (D8) AI workforce landing wrapper. Decides which of the three honest states the
// landing shows (see AiWorkforceLead in v2/SectionScreens for the rendering):
// - Demo Preview (signed out, sample book): demo cards. NO assistant API calls are made
//   signed-out, so the preview can never show a sign-in error banner.
// - Signed in: ask /api/assistant/status once. available=false (no AI host configured for this
//   organisation) → the single calm not-connected card; a fetch failure → a neutral card.
// - Signed out without the sample book: the sign-in prompt card, again with no API call.
import React from 'react';
import { authHeader, storedAuth } from '../../lib/auth/clientAuth';
import type { ClaimAgentProposalRecord, ClaimAgentRunRecord, ClaimPreviewRecord } from '../../lib/engine/types';
import { AiWorkforceLead, type AiConnectionState } from '../v2/SectionScreens';

/** Fallback second line for the not-connected card, used when the server sends no hint or a hint
 *  this screen must not show (see safeAiSetupHint). It points only at controlled setup paths. */
export const AI_SAFE_SETUP_HINT = 'An administrator can connect AI assistants for this organisation in Admin → AI connection, or set up this organisation’s own Assistant copy.';

const RISKY_SETUP_HINT = /cloud|overseas|foreign|united states|u\.s\.|api[_ -]?key|external (ai|model|provider|service)|third[- ]party/i;

/** The server's one-line setup hint, shown only when it does not push claimant data towards
 *  unapproved external or US cloud AI services (Step 10 owner condition). Anything risky — or a
 *  missing/non-string hint — falls back to AI_SAFE_SETUP_HINT. */
export function safeAiSetupHint(hint: unknown): string {
  const text = typeof hint === 'string' ? hint.trim() : '';
  if (!text || RISKY_SETUP_HINT.test(text)) return AI_SAFE_SETUP_HINT;
  return text;
}

interface AssistantStatusProbe {
  available?: boolean;
  setup_hint?: unknown;
}

export function AiWorkforceLanding({ claims, runs, proposals, onNavigate }: {
  claims: ClaimPreviewRecord[];
  runs: ClaimAgentRunRecord[];
  proposals: ClaimAgentProposalRecord[];
  onNavigate: (path: string) => void;
}) {
  const signedIn = Boolean(storedAuth());
  // Demo Preview test: signed out on a sample book. Both sample id shapes count — the hosted
  // preview book (CLM-SYN-…) and the seeded sample book (SYN-CLM-…). A signed-out insurer
  // workspace serves no claims to this screen, and a signed-in person is never demo.
  const demo = !signedIn && claims.some((c) => c.claim_id.startsWith('CLM-SYN-') || c.claim_id.startsWith('SYN-CLM-'));
  const [connection, setConnection] = React.useState<AiConnectionState>('checking');
  const [setupHint, setSetupHint] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (demo) return; // Demo Preview: the cards read the sample book already loaded. No calls.
    if (!signedIn) { setConnection('signed_out'); return; } // No assistant API calls signed-out.
    let live = true;
    fetch('/api/assistant/status', { headers: { ...authHeader() } })
      .then(async (r) => {
        const j = await r.json().catch(() => ({})) as AssistantStatusProbe;
        if (!r.ok) throw new Error(`assistant status answered ${r.status}`);
        return j;
      })
      .then((j) => {
        if (!live) return;
        if (j.available) setConnection('connected');
        else { setConnection('not_connected'); setSetupHint(safeAiSetupHint(j.setup_hint)); }
      })
      .catch(() => { if (live) setConnection('error'); });
    return () => { live = false; };
  }, [demo, signedIn]);

  return <AiWorkforceLead runs={runs} proposals={proposals} demo={demo} connection={connection} setupHint={setupHint} onNavigate={onNavigate} />;
}
