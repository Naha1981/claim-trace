// UX v2: pure helpers that turn the server's answers into what the new screens show.
// Nothing here decides a route, a count or a rand total: those come from the server. These
// functions only group, label and order what the server already said. No React, no CSS, so
// node tests can import them.

import type { CheckResult, RouteLight } from '../../lib/engine/routing/types';

/** The one set of honest states every v2 screen uses. A colour is never the only signal. */
export type HonestState = 'pass' | 'mismatch' | 'review' | 'missing' | 'not_checked' | 'unavailable' | 'not_connected' | 'na';

export const HONEST_LABEL: Record<HonestState, string> = {
  pass: 'PASS', mismatch: 'MISMATCH', review: 'REVIEW', missing: 'MISSING',
  not_checked: 'NOT CHECKED', unavailable: 'UNAVAILABLE', not_connected: 'NOT CONNECTED', na: 'N/A',
};

/** Worst first. A section shows the worst state among its checks. */
const SEVERITY: HonestState[] = ['mismatch', 'review', 'missing', 'unavailable', 'not_connected', 'not_checked', 'pass', 'na'];
export const worst = (states: HonestState[]): HonestState =>
  states.length ? states.reduce((a, b) => (SEVERITY.indexOf(a) <= SEVERITY.indexOf(b) ? a : b)) : 'na';

/**
 * One check's honest state. A simulated result is never PASS: it reads UNAVAILABLE, because
 * nothing real was checked. A flag on a hard rule that counts is MISMATCH; any other flag is REVIEW.
 */
export function stateOfCheck(c: Pick<CheckResult, 'status' | 'kind' | 'counted' | 'simulated'>): HonestState {
  switch (c.status) {
    case 'done_flag': return c.kind === 'hard' && c.counted ? 'mismatch' : 'review';
    case 'done_no_flag': return c.simulated ? 'unavailable' : 'pass';
    case 'info_missing': case 'incomplete': return 'missing';
    case 'source_unavailable': return 'unavailable';
    case 'not_performed': return 'not_checked';
    default: return 'not_checked';
  }
}

export type SectionId =
  | 'overview' | 'documents' | 'identity' | 'banking' | 'phone' | 'address' | 'medical' | 'parlour'
  | 'policy' | 'legal' | 'network' | 'forensics' | 'staff' | 'external' | 'notes' | 'history';

/** The 16 workspace sections, in the insurers' order. `empty` is said when no check feeds the section. */
export const SECTIONS: { id: SectionId; title: string; empty: { state: HonestState; reason: string } }[] = [
  { id: 'overview', title: 'Overview', empty: { state: 'na', reason: '' } },
  { id: 'documents', title: 'Documents and death', empty: { state: 'not_checked', reason: 'No death-report or registration check ran on this claim.' } },
  { id: 'identity', title: 'Identity and relations', empty: { state: 'not_checked', reason: 'No identity check ran on this claim.' } },
  { id: 'banking', title: 'Banking and payment', empty: { state: 'not_checked', reason: 'No banking check ran on this claim.' } },
  { id: 'phone', title: 'Phone, SIM and RICA', empty: { state: 'not_connected', reason: 'No SIM-swap or RICA source is connected. Nothing was checked.' } },
  { id: 'address', title: 'Address and location', empty: { state: 'not_checked', reason: 'No address check has been recorded for this claim.' } },
  { id: 'medical', title: 'Medical and mortuary', empty: { state: 'not_checked', reason: 'No doctor or mortuary check ran on this claim.' } },
  { id: 'parlour', title: 'Parlour and providers', empty: { state: 'not_checked', reason: 'No parlour, agent or provider check ran on this claim.' } },
  { id: 'policy', title: 'Policy and waiting', empty: { state: 'not_checked', reason: 'No waiting-period check ran on this claim.' } },
  { id: 'legal', title: 'Legal and estate', empty: { state: 'na', reason: 'No legal or estate rule is in the current rule catalogue.' } },
  { id: 'network', title: 'Network links', empty: { state: 'not_checked', reason: 'No network-link check ran on this claim.' } },
  { id: 'forensics', title: 'Document forensics', empty: { state: 'not_checked', reason: 'No document-consistency check ran on this claim.' } },
  { id: 'staff', title: 'Staff audit', empty: { state: 'not_checked', reason: 'No staff audit has run on this claim.' } },
  { id: 'external', title: 'External checks', empty: { state: 'not_connected', reason: 'Home Affairs, bank (AVS), SIM, HPCSA, CIPC, court and sanctions (AML) sources are not connected. Only a logged manual verification can show one as confirmed.' } },
  { id: 'notes', title: 'Notes and decision', empty: { state: 'na', reason: 'No person has recorded a decision on this claim yet.' } },
  { id: 'history', title: 'Evidence history', empty: { state: 'na', reason: 'No assessment history is on record.' } },
];

/** Which section a check belongs to. Read from the rule's family (and kind for shared details). */
export function sectionOfCheck(c: Pick<CheckResult, 'family' | 'kind' | 'rule_id'>): SectionId {
  switch (c.family) {
    case 'death_report': case 'registration': return 'documents';
    case 'identity': return 'identity';
    case 'bank_verification': return 'banking';
    case 'shared_details': return c.kind === 'hard' ? 'banking' : 'network';
    case 'providers': return 'medical';
    case 'agent': return 'parlour';
    case 'waiting_period': return 'policy';
    case 'documents': return 'forensics';
    case 'combination': return 'network';
    default: return 'network';
  }
}

export interface ManualVerificationRecord {
  kind: 'verification'; record_id: string; check: string; outcome: 'confirmed' | 'not_confirmed' | 'inconclusive';
  reference: string; verifier_name: string; verified_on: string; proof_name: string; proof_sha256: string; note: string | null; rule_id: string | null; recorded_at: string;
}
export interface CorrectionRecord { kind: 'correction'; record_id: string; field: string; read_value: string; corrected_value: string; reason: string; recorded_at: string }
export type ManualRecordView = ManualVerificationRecord | CorrectionRecord;

export const MANUAL_CHECK_LABEL: Record<string, string> = {
  dha: 'Home Affairs', avs: 'Bank account (AVS)', sim_rica: 'SIM and RICA', hpcsa: 'Doctor register (HPCSA)', cipc: 'Company register (CIPC)',
  court: 'Court or estate record', aml: 'Sanctions (AML)', mortuary: 'Mortuary', saps: 'SAPS case', other: 'Other source',
};

export interface SectionView { id: SectionId; n: number; title: string; state: HonestState; checks: CheckResult[]; reason: string }

/** Overview state follows the server's light; it is never worked out here. */
export const LIGHT_STATE: Record<RouteLight, HonestState> = { red: 'mismatch', amber: 'review', green: 'pass', not_assessed: 'missing' };

export function buildSections(input: {
  light: RouteLight; checks: CheckResult[]; manual: ManualRecordView[];
  reviewOpen: boolean; reviewActions: number; historyCount: number;
}): SectionView[] {
  const by = new Map<SectionId, CheckResult[]>();
  for (const c of input.checks) { const id = sectionOfCheck(c); by.set(id, [...(by.get(id) ?? []), c]); }
  const verifications = input.manual.filter((m): m is ManualVerificationRecord => m.kind === 'verification');
  return SECTIONS.map((s, i) => {
    const checks = by.get(s.id) ?? [];
    let state: HonestState; let reason = '';
    if (s.id === 'overview') { state = LIGHT_STATE[input.light]; }
    else if (s.id === 'external') {
      const confirmed = verifications.filter((v) => v.outcome === 'confirmed');
      const notConfirmed = verifications.filter((v) => v.outcome !== 'confirmed');
      state = notConfirmed.length ? 'review' : confirmed.length ? 'pass' : 'not_connected';
      reason = verifications.length
        ? `${verifications.length} manual verification${verifications.length === 1 ? '' : 's'} logged by a person. No external source is connected.`
        : s.empty.reason;
    }
    else if (s.id === 'notes') {
      state = input.reviewOpen ? 'review' : input.reviewActions > 0 ? 'pass' : 'na';
      reason = input.reviewOpen ? 'A person still needs to decide.' : input.reviewActions > 0 ? `${input.reviewActions} decision${input.reviewActions === 1 ? '' : 's'} recorded.` : s.empty.reason;
    }
    else if (s.id === 'history') {
      state = input.historyCount > 0 ? 'pass' : 'na';
      reason = input.historyCount > 0 ? `${input.historyCount} assessment${input.historyCount === 1 ? '' : 's'} on record, each with its inputs fingerprint.` : s.empty.reason;
    }
    else if (checks.length === 0) { state = s.empty.state; reason = s.empty.reason; }
    else { state = worst(checks.map(stateOfCheck)); }
    return { id: s.id, n: i + 1, title: s.title, state, checks, reason };
  });
}

/** The section a person should see first: the worst finding, else the overview. */
export function firstSection(sections: SectionView[]): SectionId {
  for (const want of ['mismatch', 'review', 'missing'] as HonestState[]) {
    const hit = sections.find((s) => s.id !== 'overview' && s.state === want && s.checks.length > 0);
    if (hit) return hit.id;
  }
  return 'overview';
}

/** The headline finding of a section: its worst check. */
export function leadCheck(checks: CheckResult[]): CheckResult | null {
  if (!checks.length) return null;
  return [...checks].sort((a, b) => SEVERITY.indexOf(stateOfCheck(a)) - SEVERITY.indexOf(stateOfCheck(b)))[0];
}

/** What a not-fully-assessed claim still needs, from the checks that could not finish. Never guessed. */
export interface MissingItem { item: string; state: 'MISSING' | 'UNAVAILABLE'; why: string; rule_id: string; /** A simulated source: your team's check, never something to ask the claimant for. */ insurer_side: boolean }
export function missingItems(checks: CheckResult[]): MissingItem[] {
  const out: MissingItem[] = [];
  const seen = new Set<string>();
  for (const c of checks) {
    if (c.status !== 'info_missing' && c.status !== 'incomplete' && c.status !== 'source_unavailable') continue;
    const items = c.missing.length ? c.missing : [c.rule_name];
    for (const m of items) {
      const key = `${m}`.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const item = m.charAt(0).toUpperCase() + m.slice(1).replace(/_/g, ' ');
      out.push({ item, state: c.status === 'source_unavailable' ? 'UNAVAILABLE' : 'MISSING', why: `${c.rule_name}: ${c.detail}`, rule_id: c.rule_id, insurer_side: c.simulated });
    }
  }
  return out;
}

/** A plain draft to the claimant. A template, not AI. Nothing is sent: a person copies it. */
export function draftRequest(claimRef: string, items: string[]): string {
  const list = items.map((x, i) => `${i + 1}. ${x}`).join('\n');
  return `Good day,\n\nWe are sorry for your loss. To continue with claim ${claimRef}, please send us:\n\n${list}\n\nKind regards,\nClaims team`;
}

/** Plain words for a fact's source, so a simulated value is never read as verified. */
export const SOURCE_WORD: Record<string, string> = {
  insurer_record: 'Insurer record', live_verification: 'Live verification', simulated: 'Simulated, not verified', unavailable: 'Not on record',
};

/** "R 1 248 000": rand, no cents, thin groups as in the designs. */
export function rand(cents: number): string {
  const r = Math.round(cents / 100);
  const s = Math.abs(r).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${r < 0 ? '−' : ''}R ${s}`;
}

/** Time left on a review deadline, in the designs' words. */
export function timeLeft(deadlineIso: string | null, nowMs: number): string {
  if (!deadlineIso) return '';
  const ms = Date.parse(deadlineIso) - nowMs;
  if (!Number.isFinite(ms)) return '';
  if (ms <= 0) return 'Overdue';
  const h = Math.floor(ms / 3_600_000); const m = Math.floor((ms % 3_600_000) / 60_000);
  return h >= 1 ? `${h}h ${m}m left` : `${m}m left`;
}

/**
 * The figures and references in the insurers' mockups belong to the demo book only. A real
 * organisation's screen must never show them (a test renders the screens and fails if it does).
 */
// P2-4: the Class A/B/C attribution totals and the illustrative pilot fee from the demo
// walkthrough are locked here the same way, in the form the screens print them.
export const DEMO_ONLY_LITERALS = ['R 518 375', 'R 572 000', 'R 290 000', 'R 612 000', 'R 320 000', 'CLM-SYN-', 'R 689 000', 'R 100 750', 'R 185 000', 'R 118 463'] as const;
export function demoLiteralsIn(text: string): string[] {
  const t = text.replace(/\u00a0/g, ' ');
  return DEMO_ONLY_LITERALS.filter((x) => t.includes(x));
}

/**
 * The honesty badge for this build (pilot scope, Dec 2026): every check that
 * ran on this claim ran inside ClaimTrace on the claim's own records. No
 * external bureau (DHA, AVS-R, SIM/RICA, HPCSA, court, AML) is connected, so
 * nothing here is an externally verified result. Shown beside the light so a
 * missing-data claim can never read as a clear one.
 */
export const INTERNAL_CHECKS_ONLY = 'Internal checks only — external bureaus not connected';

export const ROUTE_WORDS: Record<RouteLight, { word: string; action: string; banner: string; why: string }> = {
  red: { word: 'RED', action: 'Hold for human review', banner: 'Red: hold for human review', why: 'Why it is red' },
  amber: { word: 'AMBER', action: 'Pay, review after', banner: 'Amber: pay, review after', why: 'Why it is amber' },
  green: { word: 'GREEN', action: 'Normal processing', banner: 'Green: normal processing', why: 'Why it is green' },
  not_assessed: { word: 'NOT ASSESSED', action: 'Get missing info', banner: 'Not fully assessed: get missing info', why: 'What is missing' },
};
export const ROUTE_ORDER: RouteLight[] = ['red', 'amber', 'green', 'not_assessed'];

/** Rules the server can show a full evidence answer for (server/findingEvidence.ts; a test keeps the two equal). */
export const EVIDENCE_RULES: readonly string[] = ['H-01'];

/**
 * What the workspace button on a finding may promise (Step 2 labelling): only H-01 opens the
 * server-built supporting-evidence pack. Every other rule opens the check itself — its detail
 * and cited evidence — so the button says "View finding details" and never promises the pack.
 */
export function evidenceButtonLabel(ruleId: string): string {
  return EVIDENCE_RULES.includes(ruleId) ? 'Open supporting evidence' : 'View finding details';
}
