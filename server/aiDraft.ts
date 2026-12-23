// One door for "AI draft for human review" across the Assistant, Ask the team and team rooms,
// plus the admin "Test connection". Every draft goes through the existing gated path
// (runFreeModelChain → cloudReply / localSdkReply): signed-in only, on sample data or the insurer's own data,
// ID numbers, phone numbers, email addresses and bank account numbers removed first (names are not),
// one audit entry without the prompt or the key. The key never leaves the server.
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { authUserOf } from './auth';
import { modelMode } from './modelPolicy';
import { cloudConnectionTest, cloudModelConfig, cloudModelStatus, lastCloudOutcome, plainModelError, sameModel } from './cloudIntelligence';
import { localModelConfig } from './localIntelligence';
import { runFreeModelChain } from './freeModelChain';
import { insurerData, syntheticData } from './dataMode';
import { assertEvaluationRelease } from './releasePolicy';
import { personKey } from './userRateLimit';

export const AI_DRAFT_LABEL = 'AI draft for human review';
export type DraftReply = { text: string; provider: string; model: string };
export type ModelReply = (prompt: string) => Promise<DraftReply>;

/** Is an AI draft possible on this server right now? Never reveals the key. */
export function aiDraftReady(env: NodeJS.ProcessEnv = process.env): { ready: boolean; reason: 'no_connection' | 'not_synthetic' | null } {
  // Sample data, or the insurer's own data on a server with its security settings in place.
  // Redaction always runs first (cloudIntelligence).
  try { assertEvaluationRelease(env); } catch { return { ready: false, reason: 'not_synthetic' }; }
  let mode: string;
  try { mode = modelMode(env); } catch { return { ready: false, reason: 'no_connection' }; }
  // A real insurer workspace may use only a locally hosted, insurer-approved model.
  // Redaction is useful defence in depth, but it is not proof of provider approval or residency.
  if (insurerData(env) && mode !== 'local_sdk') return { ready: false, reason: 'not_synthetic' };
  try {
    if (mode === 'cloud_api') { cloudModelConfig(env); return { ready: true, reason: null };
    if (mode === 'local_sdk') { localModelConfig(env); return { ready: true, reason: null }; }
  } catch { /* incomplete settings */ }
  return { ready: false, reason: 'no_connection' };
}

/** One draft for a signed-in person. Throws a plain sentence (never a code, key or provider text). */
export async function draftForSignedIn(req: express.Request, prompt: string, model: ModelReply = runFreeModelChain, env: NodeJS.ProcessEnv = process.env): Promise<DraftReply> {
  // A person's own sign-in token only: a shared access code is not a person and names no organisation.
  if (authUserOf(req)?.via !== 'token') throw new Error(plainModelError('CLOUD_MODEL_SIGN_IN_REQUIRED'));
  const ready = aiDraftReady(env);
  if (!ready.ready) throw new Error(plainModelError(ready.reason === 'not_synthetic' ? (insurerData(env) ? 'INSURER_MODE_NOT_SAFE' : 'LIVE_DATA_RELEASE_BLOCKED') : 'CLOUD_MODEL_CONFIG_REQUIRED'));
  try { return await model(prompt); }
  catch (e) { throw new Error(plainModelError(String((e as Error).message ?? ''))); }
}

const ADMIN_ROLES = new Set(['insurer_admin']);
/** Settings are read from the environment, which only changes when the server restarts (Render restarts on save). */
const SERVER_STARTED_AT = new Date().toISOString();

/** What admin settings shows: the model set on this server (read from the one place, cloudModelConfig),
 * and the model the provider said answered last. Never the key or a prompt. */
export function aiStatus(env: NodeJS.ProcessEnv = process.env) {
  let mode: string; try { mode = modelMode(env); } catch { mode = 'invalid'; }
  const base = mode === 'cloud_api' ? cloudModelStatus(env) : { mode, configured: mode === 'local_sdk', provider_host: null, model: null };
  const last = lastCloudOutcome();
  const current = !!last && !!base.model && last.requested_model === base.model;
  return {
    ...base,
    setting_read_at: SERVER_STARTED_AT,
    drafts_ready: aiDraftReady(env).ready,
    synthetic_only: syntheticData(env),
    data_mode: insurerData(env) ? 'insurer' : 'synthetic',
    redaction: 'ID numbers, phone numbers, email addresses and bank account numbers are removed before any prompt leaves the server',
    last_call: last ? {
      ok: last.ok, at: last.at, code: last.code ?? null,
      requested_model: last.requested_model ?? null,
      answered_model: last.answered_model ?? null,
      model_matches: last.answered_model ? sameModel(last.requested_model, last.answered_model) : null,
      // false when the setting changed since that call (the call used an older setting).
      uses_current_setting: current,
    } : null,
  };
}

/** /api/ai/test: one real call from an administrator's signed-in tab. */
export function aiConnectionRoutes(opts: { fetcher?: typeof fetch; env?: NodeJS.ProcessEnv } = {}): express.Router {
  const r = express.Router();
  // Limited on this door only: other /api/ai routes keep their own rules.
  const limiter = rateLimit({ windowMs: 60_000, limit: 6, standardHeaders: 'draft-8', legacyHeaders: false, keyGenerator: personKey, message: { error: 'Test connection was pressed many times. Wait a minute and try again.', code: 'RATE_LIMITED' } });
  // Behind the same /api sign-in gate as every other route; never the key.
  r.get('/status', (_req, res) => { res.setHeader('Cache-Control', 'no-store'); res.json(aiStatus(opts.env ?? process.env)); });
  r.post('/test', limiter, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const signedIn = authUserOf(req);
    const user = signedIn?.via === 'token' ? signedIn.user : null;
    if (!user) return res.status(401).json({ error: 'Sign in as an administrator to test the AI connection.', code: 'SIGN_IN_REQUIRED' });
    if (!ADMIN_ROLES.has(String(user.role))) return res.status(403).json({ error: 'Only an administrator can test the AI connection.', code: 'ROLE_NOT_ALLOWED' });
    const env = opts.env ?? process.env;
    let mode = 'rules_only';
    try { mode = modelMode(env); } catch { mode = 'invalid'; }
    if (insurerData(env) && mode === 'cloud_api') return res.json({ ok: false, provider_host: null, model: null, model_check: 'blocked', provider_status: null, latency_ms: null, tested_at: new Date().toISOString(), message: 'Cloud AI connection tests are disabled for real insurer workspaces. Configure a locally hosted, insurer-approved model.' });
    if (mode !== 'cloud_api') return res.json({ ok: false, provider_host: null, model: null, model_check: 'unknown', provider_status: null, latency_ms: null, tested_at: new Date().toISOString(), message: mode === 'local_sdk' ? 'This server uses the local model. Test connection checks a cloud API key only.' : 'No AI connection is set up. On Render, add CLAIMTRACE_MODEL_MODE=cloud_api, CLAIMTRACE_AI_API_URL, CLAIMTRACE_AI_API_KEY and CLAIMTRACE_AI_MODEL, then redeploy.' });
    try { res.json(await cloudConnectionTest(opts.fetcher ?? fetch, env)); }
    catch (e) { res.status(409).json({ error: plainModelError(String((e as Error).message ?? '')), code: 'NOT_ALLOWED_HERE' }); }
  });
  return r;
}
