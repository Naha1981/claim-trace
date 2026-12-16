// Builds the API route inventory straight from the server source (router file + mount prefix).
import fs from 'node:fs';
import path from 'node:path';
import { HERE } from './lib.mjs';

const ROOT = path.resolve(HERE, '..', '..');
export const MOUNTS = {
  agentOps: ['/api/v1/agent-ops'], agentsApi: ['/api/v1'], claimRouting: ['/api/v1/claim-routing'], collisionRules: ['/api/network'],
  enterpriseOperations: ['/api/enterprise'], evidenceOriginals: ['/api/vault'], forensicDesk: ['/api/forensic-desk'], googleAddressCheck: ['/api/v1'],
  historicalAuditJobs: ['/api/historical-audits'], hostedExecutor: ['/api/workforce/hosted'], identity: ['/api/v1/auth'], incidentControl: ['/api/ops'],
  insurerIntake: ['/api/intake'], lookbackLab: ['/api/lookback'], mapsApi: ['/api/v1'], observabilityApi: ['/api/v1'], partyCards: ['/api/parties'],
  popiaApi: ['/api/v1'], providerHub: ['/api/providers'], reconciliation: ['/api/reconciliation'], recoveryApi: ['/api/v1/recovery-cases'],
  scheduler: ['/api/v1'], synthChat: ['/api/workforce/chat'], teamRooms: ['/api/rooms'], telcoApi: ['/api/v1'], verificationCosts: ['/api/verification-costs'],
  videoSummary: ['/api/claims'], workedExample: ['/api/v1'], workforce: ['/api/workforce'], workspaceApi: ['/api/v1'],
  // Added after the first sweep (they were missing from the inventory):
  'assistant/gateway': ['/api/assistant'], uploadStore: ['/api/intake'], claimIntelligence: ['/api/claim-intelligence'], ownerAdmin: ['/api/admin/owner'],
  insuranceTeam: ['/api/insurance-team'], slackRelay: ['/api/slack-relay'], activityAnalytics: ['/api/v1/analytics'], toolsConnect: ['/api/tools'],
  syntheticGraph: ['/api/synthetic-graph'], retrospectiveLeakage: ['/api/leakage'], claimsAgentsBridge: ['/api/claims-agents-bridge'],
};

export function inventory() {
  const out = [];
  const re = /\.(get|post|put|patch|delete)\(\s*['"]([^'"]*)['"]/g;
  for (const [file, prefixes] of Object.entries(MOUNTS)) {
    const src = fs.readFileSync(path.join(ROOT, 'server', `${file}.ts`), 'utf8');
    for (const m of src.matchAll(re)) {
      let p = m[2]; if (!p.startsWith('/')) p = '/' + p;
      // Mock insurer router lines in insurerIntake mount elsewhere.
      const prefix = file === 'insurerIntake' && /profileId\/claims/.test(p) ? '/api/mock-insurer' : prefixes[0];
      out.push({ file, method: m[1].toUpperCase(), path: (prefix + p).replace(/\/+$/, '') || '/', line: src.slice(0, m.index).split('\n').length });
    }
  }
  const s = fs.readFileSync(path.join(ROOT, 'server.ts'), 'utf8');
  for (const m of s.matchAll(/app\.(get|post|put|patch|delete)\(\s*['"](\/api[^'"]*)['"]/g)) out.push({ file: 'server', method: m[1].toUpperCase(), path: m[2], line: s.slice(0, m.index).split('\n').length });
  const seen = new Set();
  return out.filter((r) => { const k = r.method + ' ' + r.path; if (seen.has(k)) return false; seen.add(k); return true; });
}
