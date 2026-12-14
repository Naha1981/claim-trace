// The team room and the agent chat must send the signed-in token, and a failed draft must never
// turn into sample text. Fictional data only; no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// A signed-in browser: the stored session the real authHeader() reads.
const mem = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); }, removeItem: (k: string) => { mem.delete(k); } };
mem.set('nahashield-auth-session', JSON.stringify({ token: 'synthetic-session-token', userId: 'usr_1', email: 'admin@qa.test', name: 'QA', role: 'insurer_admin', expiresAt: Date.now() + 3_600_000 }));

const { postTeamChat, fetchTeamIds, failedTurnText, CLIENT_TIMEOUT_MS, TeamChatError } = await import('../../src/lib/agent/teamChatApi');
const { localSampleReply } = await import('../../src/lib/agent/groupRoom');

type Seen = { url: string; headers: Record<string, string> };
function fake(status: number, body: unknown, seen: Seen[] = []) {
  return (async (url: string, init?: RequestInit) => {
    seen.push({ url, headers: { ...(init?.headers as Record<string, string>) } });
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  }) as unknown as typeof fetch;
}
const BODY = { agent_id: 'a1', text: 'SYN-CASE-01: what should a person check?', synthetic_only: true };

test('the room chat call sends the signed-in token (default headers, no override)', async () => {
  const seen: Seen[] = [];
  const r = await postTeamChat(BODY, { fetcher: fake(200, { text: 'Draft for review.', provider: 'Your AI provider (generativelanguage.googleapis.com) · draft', model: 'gemini-x' }, seen) });
  assert.equal(r.text, 'Draft for review.');
  assert.equal(seen[0].url, '/api/insurance-team/chat');
  assert.equal(seen[0].headers.authorization, 'Bearer synthetic-session-token');
  assert.equal(seen[0].headers['content-type'], 'application/json');
});

test('the team list call sends the signed-in token too', async () => {
  const seen: Seen[] = [];
  const ids = await fetchTeamIds({ fetcher: fake(200, { agents: [{ id: 'a1', name: 'ClaimTrace assistant' }] }, seen) });
  assert.deepEqual(ids, { 'ClaimTrace assistant': 'a1' });
  assert.equal(seen[0].headers.authorization, 'Bearer synthetic-session-token');
});

test('both room components use the shared calls and no bare fetch to the team API', () => {
  for (const f of ['src/components/BotGroupChat.tsx', 'src/components/InsuranceTeamChat.tsx']) {
    const src = fs.readFileSync(f, 'utf8');
    assert.doesNotMatch(src, /fetch\(\s*['"`]\/api\/insurance-team/, `${f} must not call the team API without the shared, signed-in helper`);
    // The room streams through the shared helper (streamTeamChat); the 1:1 chat uses postTeamChat. Both send the sign-in.
    if (f.endsWith('BotGroupChat.tsx')) assert.match(src, /streamTeamChat\(/, `${f} uses streamTeamChat`);
    else assert.match(src, /postTeamChat\(/, `${f} uses postTeamChat`);
    assert.doesNotMatch(src, /localSampleReply/, `${f} must never substitute sample text for a failed draft`);
  }
});

test('a 401 says signed out, and the failed turn is never sample text', async () => {
  const err = await postTeamChat(BODY, { fetcher: fake(401, { error: 'Sign-in is required for this action.', login_on: true }) }).catch((e) => e);
  assert.ok(err instanceof TeamChatError);
  assert.equal(err.status, 401);
  assert.match(err.message, /signed out/i);
  const text = failedTurnText(err);
  assert.match(text, /^No AI draft from me this time\. You are signed out/);
  assert.doesNotMatch(text, /Sample reply|no model run/i);
  assert.notEqual(text, localSampleReply('ClaimTrace assistant', BODY.text));
});

test('a provider error shows the server reason with its code', async () => {
  const err = await postTeamChat(BODY, { fetcher: fake(503, { error: 'The AI provider does not know this model name. No answer or action is claimed. (code CLOUD_MODEL_HTTP_404)', code: 'CLOUD_MODEL_HTTP_404' }) }).catch((e) => e);
  assert.equal(err.code, 'CLOUD_MODEL_HTTP_404');
  assert.match(failedTurnText(err), /does not know this model name.*CLOUD_MODEL_HTTP_404/);
  const bare = await postTeamChat(BODY, { fetcher: fake(503, { error: 'Busy.', code: 'CLOUD_MODEL_HTTP_429' }) }).catch((e) => e);
  assert.match(bare.message, /Busy\. \(code CLOUD_MODEL_HTTP_429\)/, 'a code missing from the sentence is added');
});

test('timeout: the browser waits longer than the server, and a timeout says so', async () => {
  assert.ok(CLIENT_TIMEOUT_MS > 25_000, 'the server gives the model 25 seconds; the browser must wait longer');
  const hang = ((_u: string, init?: RequestInit) => new Promise((_r, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))))) as unknown as typeof fetch;
  const err = await postTeamChat(BODY, { fetcher: hang, timeoutMs: 20 }).catch((e) => e);
  assert.equal(err.code, 'CLIENT_TIMEOUT');
  assert.match(failedTurnText(err), /took longer than/);
});

test('the case list loads with the sign-in, and the room only sends a case this organisation has', async () => {
  const src = fs.readFileSync('src/components/CasePicker.tsx', 'utf8');
  assert.match(src, /fetch\('\/api\/state', \{ headers: authHeader\(\) \}\)/, 'the case list must be the signed-in organisation\'s, not the visitor sample');
  const { effectiveCaseRef } = await import('../../src/components/CasePicker');
  const own = [{ claim_id: 'QA-CLM-001', policy_ref: 'P1', deceased_alias: 'A', status: 'open' }];
  assert.equal(effectiveCaseRef('SYN-CLM-001', own), 'QA-CLM-001', 'a sample case the organisation does not have is never sent');
  assert.equal(effectiveCaseRef('QA-CLM-001', own), 'QA-CLM-001');
  assert.equal(effectiveCaseRef('SYN-CLM-001', []), undefined, 'no claims yet: send no case, the server uses its built-in fictional case');
  assert.equal(effectiveCaseRef('SYN-CLM-001', null), 'SYN-CLM-001', 'list unavailable: keep the choice');
});
