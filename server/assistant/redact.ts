// Redaction before anything leaves for a model (workbench safeguard 2).
//
// The deterministic Assistant copy runs inside the insurer's own plane and
// gets the full case context. A MODEL is different: only claim structure
// may leave — amounts, dates, statuses, evidence summaries — never people.
// This module walks the case context and withholds person-bearing fields
// (names, contact details, addresses, ID/passport numbers, bank account
// details) whatever they are called, then hands the collected name values
// to the shared text redactor (src/lib/voice/piiRedact) so the same names
// are also masked where they appear in free text (titles, summaries, the
// question itself). The model path redacts again downstream
// (cloudIntelligence); this is the first, structural pass.

const WITHHELD = '[withheld]';

/** JSON keys (or key fragments) whose string values identify a person or their contact/banking details. */
const SENSITIVE_KEY = /(^|_)(name|names|alias|email|e_mail|phone|mobile|telephone|contact|address|addresses|street|postal|id_number|identity_number|passport|bank_account|account_number|account_holder|next_of_kin)($|_)/i;

export interface CaseContextRedaction {
  /** Total structured fields withheld. */
  fields_withheld: number;
  /** Per-category withheld counts (names, identifiers, contact_details, bank_details, addresses). */
  by_category: Record<string, number>;
  /** Name values collected from withheld fields, to mask free-text occurrences. */
  names: string[];
}

function categoryOf(key: string): string {
  const k = key.toLowerCase();
  if (/(id_number|identity|passport)/.test(k)) return 'identifiers';
  if (/(bank|account)/.test(k)) return 'bank_details';
  if (/(address|street|postal)/.test(k)) return 'addresses';
  if (/(email|phone|mobile|telephone|contact)/.test(k)) return 'contact_details';
  return 'names';
}

function walk(value: unknown, summary: Record<string, number>, names: string[]): unknown {
  if (Array.isArray(value)) return value.map((v) => walk(v, summary, names));
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
      if (typeof v === 'string' && v.trim() && SENSITIVE_KEY.test(key)) {
        const cat = categoryOf(key);
        summary[cat] = (summary[cat] ?? 0) + 1;
        if (cat === 'names') names.push(v);
        out[key] = WITHHELD;
      } else {
        out[key] = walk(v, summary, names);
      }
    }
    return out;
  }
  return value;
}

/**
 * Deep-redact a case context for model consumption. Returns a fresh object
 * (the caller's context is never mutated) plus an audit-ready summary:
 * how many fields of each category were withheld. Non-string values
 * (amounts, counts, booleans) and structural strings (ids, statuses,
 * dates, tags) pass through untouched.
 */
export function redactCaseContext(ctx: unknown): { context: unknown; redaction: CaseContextRedaction } {
  const fields_withheld: Record<string, number> = {};
  const names: string[] = [];
  const context = walk(ctx, fields_withheld, names);
  return {
    context,
    redaction: {
      fields_withheld: Object.values(fields_withheld).reduce((a, b) => a + b, 0),
      by_category: fields_withheld,
      names: [...new Set(names)],
    },
  };
}
