// Screen settings the hosting owner can change without a code change.
//
// CLAIMTRACE_AI_AGENTS_MENU = on | off
//   Shows or hides the AI agents group (AI agents, Agent operations hub, Scheduled checks,
//   Agent connections) in the menu, search and mobile tabs. Nothing is deleted: with the
//   switch on, every screen is back exactly as before.
//   When the setting is not given, the hosted synthetic demo (production build with
//   CLAIMTRACE_DATA_MODE=synthetic) hides the group; every other copy shows it.
import type express from 'express';
import { insurerData } from './dataMode';

export type UiSettings = { ai_agents_menu: 'on' | 'off'; switch: 'CLAIMTRACE_AI_AGENTS_MENU'; data_mode: 'synthetic' | 'insurer' };

export function aiAgentsMenuOn(env: NodeJS.ProcessEnv = process.env): boolean {
  const v = String(env.CLAIMTRACE_AI_AGENTS_MENU ?? '').trim().toLowerCase();
  if (['on', 'true', '1', 'yes'].includes(v)) return true;
  if (['off', 'false', '0', 'no'].includes(v)) return false;
  const hostedDemo = env.NODE_ENV === 'production' && String(env.CLAIMTRACE_DATA_MODE ?? '').trim().toLowerCase() === 'synthetic';
  return !hostedDemo;
}

export function uiSettings(env: NodeJS.ProcessEnv = process.env): UiSettings {
  // Which data the screens are showing, so sample-data labels never appear on an insurer's own claims.
  return { ai_agents_menu: aiAgentsMenuOn(env) ? 'on' : 'off', switch: 'CLAIMTRACE_AI_AGENTS_MENU', data_mode: insurerData(env) ? 'insurer' : 'synthetic' };
}

/** Public, read-only: it only says which menu groups to show and which data mode labels to use. */
export function mountUiSettings(app: express.Express, env: NodeJS.ProcessEnv = process.env): void {
  const settings = uiSettings(env);
  app.get('/api/ui-settings', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(settings);
  });
}
