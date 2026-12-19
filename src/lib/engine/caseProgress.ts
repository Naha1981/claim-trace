/**
 * Where a handler is in a claim, and what is still unopened.
 *
 * The case workspace tabs run in the order a claim is worked: identity and death check,
 * relationships, physical address, SIM, RICA and bank statement, documents and forensics,
 * AI findings, the human decision and the audit trail. Case overview and timeline are context,
 * not steps. "Opened" means the handler looked at the tab in this visit; it never means the
 * check passed. Only a person's recorded decision does that.
 */
export interface CaseStep { id: string; label: string }

export interface CaseProgress {
  /** 1-based position of the open tab among the steps, or 0 when a context tab is open. */
  position: number;
  total: number;
  opened: number;
  outstanding: string[];
  /** One plain sentence for the progress line. */
  line: string;
}

export function caseProgress(steps: readonly CaseStep[], current: string, opened: ReadonlySet<string>): CaseProgress {
  const total = steps.length;
  const index = steps.findIndex((s) => s.id === current);
  const seen = steps.filter((s) => opened.has(s.id) || s.id === current);
  const outstanding = steps.filter((s) => !(opened.has(s.id) || s.id === current)).map((s) => s.label);
  const where = index >= 0 ? `Step ${index + 1} of ${total}: ${steps[index].label}.` : `Context, not a step. The checks start at ${steps[0]?.label ?? 'the first tab'}.`;
  const rest = outstanding.length ? `Not opened yet: ${outstanding.join(', ')}.` : 'Every step opened. Opening a tab is not the same as clearing it.';
  return { position: index + 1, total, opened: seen.length, outstanding, line: `${where} ${seen.length} of ${total} opened. ${rest}` };
}
