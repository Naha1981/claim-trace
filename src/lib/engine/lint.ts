import type { TippingOffLintResult } from './types';

export const BANNED_TIPPING_OFF_TERMS: Array<{
  pattern: RegExp;
  label: string;
}> = [
  { pattern: /\bSTR\b/i, label: 'STR' },
  {
    pattern: /\bsuspicious\s+transaction\s+report\b/i,
    label: 'suspicious transaction report',
  },
  { pattern: /\bFIC\b/i, label: 'FIC' },
  { pattern: /\bmoney\s+laundering\b/i, label: 'money laundering' },
  { pattern: /\bmurder\s+suspect\b/i, label: 'murder suspect' },
  { pattern: /\bpolice\s+investigation\b/i, label: 'police investigation' },
  { pattern: /\btipping[\s-]+off\b/i, label: 'tipping off' },
];

/**
 * FIC Act s29(4) / s53 Tipping-Off Linter.
 * Blocks any outbound claimant or consent message that discloses an STR,
 * FIC investigation, criminal suspicion, or coercive investigation.
 */
export function lintOutboundMessage(message: string): TippingOffLintResult {
  const violations: string[] = [];

  for (const rule of BANNED_TIPPING_OFF_TERMS) {
    if (rule.pattern.test(message)) {
      violations.push(rule.label);
    }
  }

  return {
    ok: violations.length === 0,
    violations,
  };
}

/**
 * P0-8: accusatory wording gate (hard rule 2). Leads, never verdicts. These
 * terms may never describe a person or a finding in UI copy, API responses
 * or outbound drafts. Negated policy text is allowed ("never call anyone a
 * fraudster") because forbidding the policy wording itself would make the
 * rule unwritable.
 */
export const BANNED_ACCUSATION_TERMS: Array<{ pattern: RegExp; label: string }> = [
  { pattern: /\bfraudster\b/i, label: 'fraudster' },
  { pattern: /\bscammer\b/i, label: 'scammer' },
  { pattern: /\bcriminal\b/i, label: 'criminal' },
  { pattern: /\bguilty\b/i, label: 'guilty' },
  { pattern: /\bfake\b/i, label: 'fake' },
  { pattern: /\bforged\b/i, label: 'forged' },
  { pattern: /\bforgery\b/i, label: 'forgery' },
  { pattern: /\bliar\b/i, label: 'liar' },
  { pattern: /\bdeceiver\b/i, label: 'deceiver' },
];

const NEGATION_CONTEXT = /\b(never|not|no|avoid|instead|without|forbid(?:den)?|mustn't|don't|doesn't|won't)\b[^.\n]{0,80}$/i;

export function lintAccusatoryLanguage(text: string): TippingOffLintResult {
  const violations: string[] = [];
  for (const rule of BANNED_ACCUSATION_TERMS) {
    const global = new RegExp(rule.pattern.source, 'gi');
    let m: RegExpExecArray | null;
    while ((m = global.exec(text)) !== null) {
      const before = text.slice(Math.max(0, m.index - 100), m.index);
      if (NEGATION_CONTEXT.test(before)) continue; // policy wording, not an accusation
      violations.push(rule.label);
      break;
    }
  }
  return { ok: violations.length === 0, violations };
}
