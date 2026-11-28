/**
 * General agent task: the manager types any online task in the room and the
 * agent decomposes it into an ordered, visible step plan across the three
 * things the in-browser agent can do: read public pages, fetch practice
 * portal data, and fill same-origin practice forms. Every step is declared
 * before anything runs. Read-only steps run after one plan approval; a
 * form-fill step pauses for its own approval; submit is always a separate
 * approval and refused for payment, login, banking and card forms. Free,
 * no credentials, no spend, sample data only.
 */

import { detectBrowserTask, type BrowserTaskIntent } from './taskIntent';
import { planWebTask, type WebTaskPlan } from './webTask';
import { planFormFill, type FormFillPlan } from './formTask';

export type AgentStepKind = 'read' | 'fetch' | 'fill';

export interface AgentStep {
  id: string;
  kind: AgentStepKind;
  summary: string;
  needsOwnApproval: boolean;
  web?: WebTaskPlan;
  fetch?: BrowserTaskIntent;
  form?: FormFillPlan;
}

export interface AgentTaskPlan {
  goal: string;
  steps: AgentStep[];
  limits: string[];
}

export const AGENT_LIMITS = [
  'Reads public pages that allow a browser read; other pages get an honest labelled sample, never a fake result.',
  'Fills only same-origin practice forms; external sites stay read-only.',
  'Never logs in with real credentials, never pays, never submits payment, login, banking or card forms.',
  'Every submit is a separate explicit approval.',
  'Sample and fictional data only; nothing is really sent anywhere.',
];

/**
 * Pure: decompose a typed task into ordered steps, or null when the ask has
 * no agent-executable part. Throws when the ask is refused outright.
 */
export function planAgentTask(text: string): AgentTaskPlan | null {
  const t = text.trim();
  if (t.length < 8) return null;

  const steps: AgentStep[] = [];
  let n = 0;
  const id = () => 'step-' + (++n);

  // Fill intent (refusals throw with the reason).
  let form: FormFillPlan | null = null;
  try {
    form = planFormFill(t);
  } catch (e) {
    throw e;
  }

  // Fetch intent.
  const fetchIntent = detectBrowserTask(t);

  // Read intent: a URL ask that is not a form fill.
  let web: WebTaskPlan | null = null;
  if (!form) web = planWebTask(t);

  if (fetchIntent) {
    steps.push({
      id: id(),
      kind: 'fetch',
      summary: fetchIntent.summary + ' (sample sign-in, screenshots sealed with SHA-256)',
      needsOwnApproval: false,
      fetch: fetchIntent,
    });
  }
  if (web) {
    for (const ws of web.steps) {
      steps.push({
        id: id(),
        kind: 'read',
        summary: ws.detail,
        needsOwnApproval: false,
        web: steps.length === 0 || steps[steps.length - 1].web !== web ? web : web,
      });
    }
  }
  if (form) {
    steps.push({
      id: id(),
      kind: 'fill',
      summary: 'Fill "' + form.formName + '" with the approved sample values, then STOP before Submit',
      needsOwnApproval: true,
      form,
    });
  }

  if (!steps.length) return null;
  const goal = t.length > 140 ? t.slice(0, 137) + '...' : t;
  return { goal, steps, limits: AGENT_LIMITS };
}
