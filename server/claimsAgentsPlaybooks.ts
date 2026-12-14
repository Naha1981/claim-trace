// The 11 claims-agents playbooks, read from the untouched package file of
// Naha1981/claims-agents (vendor/claims-agents/claims-package.json, commit caff40b).
//
// Nothing here copies playbook text: the file is read at start-up, its SHA-256
// must match the pinned hash below, and each playbook's standing instructions
// (soul), specialist procedure (skill) and the shared team brief are taken from
// it by key. If the file is edited or missing, the bridge refuses to answer and
// ClaimTrace's built-in rules answer instead, saying why.
//
// PLAYBOOK_MAP is the one mapping table between the 11 playbooks and the
// existing ClaimTrace agents (server/agentsApi.ts AGENTS) and the existing chat
// room specialists (server/insuranceTeam.json). It adds no agent and no roster.

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PACKAGE_FILE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'vendor', 'claims-agents', 'claims-package.json');
/** SHA-256 of vendor/claims-agents/claims-package.json as copied from runtime.tar.gz at caff40b. */
export const PACKAGE_SHA256 = 'e16bc753aaa0783bc50e3b87b25c0c251e1181ae66322992484195d02bbba035';
export const PACKAGE_SOURCE = { repository: 'Naha1981/claims-agents', commit: 'caff40b' } as const;

export type PlaybookKey =
  | 'investigator-evidence-lead' | 'claims-sla-coordinator' | 'document-evidence-analyst' | 'entity-geo-verifier'
  | 'network-timeline-payout-analyst' | 'tool-integration-auditor' | 'devsecops-privacy-assurance'
  | 'agent-remuneration-auditor' | 'authorised-public-source-research' | 'estate-benefit-authority-analyst'
  | 'consent-insurable-interest-analyst';

export interface PlaybookMapping {
  playbook: PlaybookKey;
  /** Existing agent in server/agentsApi.ts AGENTS. */
  agent_id: string;
  /** Existing specialist in the chat room (server/insuranceTeam.json id). */
  team_id: string;
  /** The playbook this agent runs when the request does not name one. */
  default_for_agent: boolean;
  why: string;
}

/** The one mapping table. Every playbook maps to exactly one existing agent. */
export const PLAYBOOK_MAP: readonly PlaybookMapping[] = Object.freeze([
  { playbook: 'investigator-evidence-lead', agent_id: 'investigator_lead', team_id: 'd50283cd-24ce-48d7-b436-19ac3e1f97c3', default_for_agent: true, why: 'Same job: one balanced case brief from the findings.' },
  { playbook: 'claims-sla-coordinator', agent_id: 'claims_sla_coordinator', team_id: '6874a011-ea60-4905-ad70-4d9c8ea84440', default_for_agent: true, why: 'Same job: document completeness and the regulated clock.' },
  { playbook: 'document-evidence-analyst', agent_id: 'document_evidence_analyst', team_id: '1616c155-c61f-4deb-8aa1-c59da05042f0', default_for_agent: true, why: 'Same job: missing documents and document inconsistencies.' },
  { playbook: 'entity-geo-verifier', agent_id: 'entity_geospatial_analyst', team_id: '8cd10a12-cead-4097-a8a3-56e0cc03d276', default_for_agent: true, why: 'Same job: places and shared details across claims.' },
  { playbook: 'network-timeline-payout-analyst', agent_id: 'network_payout_analyst', team_id: '50830a36-635e-4059-8dc6-4880576130c5', default_for_agent: true, why: 'Same job: links, timing and payout patterns.' },
  { playbook: 'tool-integration-auditor', agent_id: 'tool_integration_auditor', team_id: '763f23bb-8743-4096-95fc-65d416a4094a', default_for_agent: true, why: 'Same job: which checks are live, simulated or unavailable.' },
  { playbook: 'devsecops-privacy-assurance', agent_id: 'tool_integration_auditor', team_id: '0e5f1bab-bc1e-4233-baf6-d4a3e450f7aa', default_for_agent: false, why: 'No ClaimTrace agent covers platform security and privacy; the integration auditor is the nearest (platform assurance). Ask for it by name.' },
  { playbook: 'agent-remuneration-auditor', agent_id: 'retention_lapse_watch', team_id: '1459a373-1b95-45d1-b51a-8b87b048cc05', default_for_agent: true, why: 'Early claims, lapses and policy persistence.' },
  { playbook: 'authorised-public-source-research', agent_id: 'provider_network_liaison', team_id: '8accf538-289b-4bb7-b0ce-94aa2be77207', default_for_agent: true, why: 'Proposes register checks on approved public sources for a person to run.' },
  { playbook: 'estate-benefit-authority-analyst', agent_id: 'payout_operations', team_id: '857f1d50-8f48-429a-8101-11178fb93bc0', default_for_agent: true, why: 'Who may be paid, and whether the authority documents are complete.' },
  { playbook: 'consent-insurable-interest-analyst', agent_id: 'intake_fnol_triage', team_id: '3197c01d-4023-4444-9cd7-89db2c0a4d65', default_for_agent: true, why: 'Consent evidence is checked at intake.' },
]);

export interface Playbook { key: PlaybookKey; name: string; description: string; soul: string; procedure: string }
export interface LoadedPackage { id: string; release: string; sha256: string; leader: string; brief: string; playbooks: Map<string, Playbook> }

type Loaded = { ok: true; pkg: LoadedPackage } | { ok: false; code: 'PACKAGE_MISSING' | 'PACKAGE_INTEGRITY_FAILED' | 'PACKAGE_UNREADABLE' };
let cache: { file: string; result: Loaded } | null = null;

const text = (v: unknown, min = 1) => typeof v === 'string' && v.trim().length >= min;

/** Reads and checks the package file. The result is cached per file path. */
export function loadClaimsPackage(file = PACKAGE_FILE, expectedSha = PACKAGE_SHA256): Loaded {
  if (cache && cache.file === file && file === PACKAGE_FILE) return cache.result;
  let result: Loaded;
  try {
    if (!fs.existsSync(file)) result = { ok: false, code: 'PACKAGE_MISSING' };
    else {
      const bytes = fs.readFileSync(file);
      const sha256 = createHash('sha256').update(bytes).digest('hex');
      if (sha256 !== expectedSha) result = { ok: false, code: 'PACKAGE_INTEGRITY_FAILED' };
      else result = parsePackage(JSON.parse(bytes.toString('utf8')), sha256);
    }
  } catch { result = { ok: false, code: 'PACKAGE_UNREADABLE' }; }
  if (file === PACKAGE_FILE) cache = { file, result };
  return result;
}

function parsePackage(doc: unknown, sha256: string): Loaded {
  const d = doc as { format?: unknown; version?: unknown; package?: Record<string, unknown> };
  const p = d?.package;
  if (d?.format !== 'openmaus.package' || d?.version !== 2 || !p || typeof p !== 'object') return { ok: false, code: 'PACKAGE_UNREADABLE' };
  const team = p.team as { leader?: unknown; brief?: unknown } | undefined;
  const agents = Array.isArray(p.agents) ? p.agents as Record<string, unknown>[] : [];
  const skills = Array.isArray((p.skills as { entries?: unknown })?.entries) ? (p.skills as { entries: Record<string, unknown>[] }).entries : [];
  if (!text(p.id) || !text(team?.brief, 100) || !text(team?.leader)) return { ok: false, code: 'PACKAGE_UNREADABLE' };
  const playbooks = new Map<string, Playbook>();
  for (const a of agents) {
    const key = String(a.key ?? '');
    const skillName = Array.isArray(a.skills) ? String(a.skills[0] ?? '') : '';
    const skill = skills.find((s) => s.name === skillName);
    if (!text(key) || !text(a.name) || !text(a.soul, 200) || !text(skill?.instructions, 200)) return { ok: false, code: 'PACKAGE_UNREADABLE' };
    // Every bot in this package must stay on "ask": a person approves each step.
    if (a.approval !== 'ask') return { ok: false, code: 'PACKAGE_UNREADABLE' };
    playbooks.set(key, { key: key as PlaybookKey, name: String(a.name), description: String(a.description ?? '').trim(), soul: String(a.soul), procedure: String(skill!.instructions) });
  }
  return { ok: true, pkg: { id: String(p.id), release: typeof p.release === 'string' ? p.release : String((p.release as { version?: unknown } | undefined)?.version ?? ''), sha256, leader: String(team!.leader), brief: String(team!.brief), playbooks } };
}

/** Which playbook answers for an agent. A named playbook must be mapped to that agent. */
export function playbookFor(agentId: string, requested?: string | null): PlaybookMapping | null {
  if (requested) return PLAYBOOK_MAP.find((m) => m.playbook === requested && m.agent_id === agentId) ?? null;
  return PLAYBOOK_MAP.find((m) => m.agent_id === agentId && m.default_for_agent) ?? null;
}

export const playbookForTeamMember = (teamId: string): PlaybookMapping | null => PLAYBOOK_MAP.find((m) => m.team_id === teamId) ?? null;
