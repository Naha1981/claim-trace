// Pure-TypeScript fuzzy cross-claim entity and South African address matching.
// Complements exact Cross-Claim Intelligence (Rules A-M) by catching typos,
// spelling variants, reordered tokens and township/erf/street abbreviations
// without adding external Python/C++ dependencies.
//
// Guardrails:
//   - Exact normalized matches are skipped (handled by exact collision rules).
//   - Addresses with conflicting street/stand numbers are NEVER paired.
//   - Person-name similarity NEVER merges identity without a 13-digit SA ID check.

import { normaliseContact, normaliseProviderName } from './claimDataChecks';

export type FuzzyEntityKind =
  | 'funeral_parlour'
  | 'doctor'
  | 'address'
  | 'person_name';

export interface ClaimEntityRecord {
  claim_ref: string;
  funeral_parlour?: string | null;
  doctor?: string | null;
  addresses?: string[];
  person_names?: Array<{ role: string; name: string; id_last4?: string | null }>;
}

export interface FuzzyCrossClaimLead {
  lead_id: string;
  entity_kind: FuzzyEntityKind;
  claim_refs: string[];
  value_a: string;
  value_b: string;
  similarity: number;
  edit_distance: number;
  match_method: 'jaro_winkler_token_sort' | 'damerau_levenshtein';
  why_flagged: string;
  innocent_explanation: string;
  next_human_step: string;
}

const PROVIDER_STOP_WORDS = new Set([
  'pty',
  'ltd',
  'cc',
  'inc',
  'funeral',
  'funerals',
  'parlour',
  'parlor',
  'services',
  'service',
  'undertakers',
  'undertaker',
  'memorial',
  'burial',
  'society',
  'dr',
  'doctor',
  'med',
  'medical',
  'practice',
  'clinic',
  'inc',
  'and',
  'the',
  'of',
]);

const ADDRESS_EXPANSIONS: Record<string, string> = {
  st: 'street',
  str: 'street',
  rd: 'road',
  ave: 'avenue',
  av: 'avenue',
  dr: 'drive',
  ln: 'lane',
  cres: 'crescent',
  cr: 'crescent',
  blvd: 'boulevard',
  ext: 'extension',
  zn: 'zone',
  sec: 'section',
  erf: 'stand',
  plot: 'stand',
  jhb: 'johannesburg',
  cpt: 'capetown',
  dbn: 'durban',
  pta: 'pretoria',
};

/** Bounded Damerau-Levenshtein (optimal string alignment) edit distance. */
export function damerauLevenshtein(a: string, b: string): number {
  if (a === b) return 0;
  const s = a.slice(0, 128);
  const t = b.slice(0, 128);
  const m = s.length;
  const n = t.length;
  if (m === 0) return n;
  if (n === 0) return m;

  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = s[i - 1] === t[j - 1] ? 0 : 1;
      let best = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost,
      );
      if (i > 1 && j > 1 && s[i - 1] === t[j - 2] && s[i - 2] === t[j - 1]) {
        best = Math.min(best, dp[i - 2][j - 2] + 1);
      }
      dp[i][j] = best;
    }
  }
  return dp[m][n];
}

/** Jaro-Winkler string similarity in [0, 1]. */
export function jaroWinkler(a: string, b: string): number {
  if (a === b) return a.length === 0 ? 0 : 1;
  const s1 = a.slice(0, 160);
  const s2 = b.slice(0, 160);
  const len1 = s1.length;
  const len2 = s2.length;
  if (len1 === 0 || len2 === 0) return 0;

  const matchDist = Math.max(0, Math.floor(Math.max(len1, len2) / 2) - 1);
  const s1Matches = new Array<boolean>(len1).fill(false);
  const s2Matches = new Array<boolean>(len2).fill(false);

  let matches = 0;
  for (let i = 0; i < len1; i++) {
    const start = Math.max(0, i - matchDist);
    const end = Math.min(i + matchDist + 1, len2);
    for (let j = start; j < end; j++) {
      if (s2Matches[j] || s1[i] !== s2[j]) continue;
      s1Matches[i] = true;
      s2Matches[j] = true;
      matches++;
      break;
    }
  }
  if (matches === 0) return 0;

  let transpositions = 0;
  let k = 0;
  for (let i = 0; i < len1; i++) {
    if (!s1Matches[i]) continue;
    while (!s2Matches[k]) k++;
    if (s1[i] !== s2[k]) transpositions++;
    k++;
  }

  const jaro =
    (matches / len1 + matches / len2 + (matches - transpositions / 2) / matches) / 3;

  let prefix = 0;
  const maxPrefix = Math.min(4, len1, len2);
  while (prefix < maxPrefix && s1[prefix] === s2[prefix]) prefix++;

  return Math.min(1, jaro + prefix * 0.1 * (1 - jaro));
}

function cleanTokens(raw: string): string[] {
  return raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

export function normaliseProviderStem(raw: string): { exact: string; stemSorted: string } {
  const exact = normaliseProviderName(raw);
  const tokens = cleanTokens(raw);
  const stem = tokens.filter((t) => !PROVIDER_STOP_WORDS.has(t));
  const chosen = stem.length > 0 ? stem : tokens;
  return { exact, stemSorted: [...chosen].sort().join(' ') };
}

export function normaliseAddressForFuzzy(raw: string): {
  exact: string;
  sorted: string;
  numbers: string[];
} {
  const exact = normaliseContact('address', raw);
  const tokens = cleanTokens(raw).map((t) => ADDRESS_EXPANSIONS[t] ?? t);
  const numbers = tokens.filter((t) => /^\d+[a-z]?$/.test(t));
  const words = tokens.filter((t) => !/^\d+[a-z]?$/.test(t));
  return {
    exact,
    sorted: [...numbers, ...words.sort()].join(' '),
    numbers,
  };
}

export function normalisePersonTokens(raw: string): { exact: string; sorted: string; tokenCount: number } {
  const tokens = cleanTokens(raw).filter((t) => !['mr', 'mrs', 'ms', 'miss', 'dr', 'rev', 'late'].includes(t));
  return {
    exact: tokens.join(' '),
    sorted: [...tokens].sort().join(' '),
    tokenCount: tokens.length,
  };
}

export function findFuzzyCrossClaimLeads(
  records: ClaimEntityRecord[],
  opts?: {
    targetClaimRef?: string;
    minProviderSimilarity?: number;
    minAddressSimilarity?: number;
    minPersonSimilarity?: number;
    maxLeads?: number;
  },
): FuzzyCrossClaimLead[] {
  const minProv = opts?.minProviderSimilarity ?? 0.86;
  const minAddr = opts?.minAddressSimilarity ?? 0.86;
  const minPerson = opts?.minPersonSimilarity ?? 0.91;
  const maxLeads = opts?.maxLeads ?? 25;
  const target = opts?.targetClaimRef ?? null;

  const leads: FuzzyCrossClaimLead[] = [];
  const seenKey = new Set<string>();
  let seq = 0;

  const involvesTarget = (c1: string, c2: string) => !target || c1 === target || c2 === target;

  // 1. Providers (funeral parlours and doctors)
  for (const kind of ['funeral_parlour', 'doctor'] as const) {
    const items = records
      .map((r) => {
        const val = (kind === 'funeral_parlour' ? r.funeral_parlour : r.doctor)?.trim() ?? '';
        if (val.length < 4) return null;
        const norm = normaliseProviderStem(val);
        return norm.stemSorted.length >= 4 ? { claim_ref: r.claim_ref, raw: val, ...norm } : null;
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    for (let i = 0; i < items.length; i++) {
      for (let j = i + 1; j < items.length; j++) {
        const a = items[i];
        const b = items[j];
        if (a.claim_ref === b.claim_ref || !involvesTarget(a.claim_ref, b.claim_ref)) continue;
        if (a.exact === b.exact) continue; // Exact match already covered by collision rules

        const sim = jaroWinkler(a.stemSorted, b.stemSorted);
        const dist = damerauLevenshtein(a.stemSorted, b.stemSorted);
        if (sim < minProv && dist > 2) continue;

        const dedupe = `${kind}:${[a.exact, b.exact].sort().join('||')}`;
        if (seenKey.has(dedupe)) continue;
        seenKey.add(dedupe);

        const label = kind === 'funeral_parlour' ? 'Funeral parlour' : 'Attending practitioner';
        leads.push({
          lead_id: `fzl_${(++seq).toString(36).padStart(3, '0')}`,
          entity_kind: kind,
          claim_refs: [a.claim_ref, b.claim_ref],
          value_a: a.raw,
          value_b: b.raw,
          similarity: Number(sim.toFixed(3)),
          edit_distance: dist,
          match_method: dist <= 2 ? 'damerau_levenshtein' : 'jaro_winkler_token_sort',
          why_flagged: `${label} names "${a.raw}" (${a.claim_ref}) and "${b.raw}" (${b.claim_ref}) are ${Math.round(sim * 100)}% similar (${dist} character edit${dist === 1 ? '' : 's'}) and may refer to the same provider captured with a spelling variant.`,
          innocent_explanation:
            'Manual capture typos, trading-name suffixes (CC / Pty Ltd), or two distinct practices with similar surnames.',
          next_human_step:
            kind === 'funeral_parlour'
              ? 'Compare the parlour registration / Designation Number and contact phone on both claim files before grouping volume.'
              : 'Compare the practitioner registration number on both death notification / medical certificates.',
        });
      }
    }
  }

  // 2. South African street / stand / township addresses
  const addrItems: Array<{
    claim_ref: string;
    raw: string;
    exact: string;
    sorted: string;
    numbers: string[];
  }> = [];
  for (const r of records) {
    for (const raw of r.addresses ?? []) {
      const trimmed = raw?.trim() ?? '';
      if (trimmed.length < 8) continue;
      const norm = normaliseAddressForFuzzy(trimmed);
      if (norm.sorted.length >= 8) {
        addrItems.push({ claim_ref: r.claim_ref, raw: trimmed, ...norm });
      }
    }
  }

  for (let i = 0; i < addrItems.length; i++) {
    for (let j = i + 1; j < addrItems.length; j++) {
      const a = addrItems[i];
      const b = addrItems[j];
      if (a.claim_ref === b.claim_ref || !involvesTarget(a.claim_ref, b.claim_ref)) continue;
      if (a.exact === b.exact) continue;
      // Never match two different street/stand numbers on the same street (e.g. 12 Main St vs 14 Main St).
      if (a.numbers.length > 0 && b.numbers.length > 0 && a.numbers[0] !== b.numbers[0]) continue;

      const sim = jaroWinkler(a.sorted, b.sorted);
      const dist = damerauLevenshtein(a.sorted, b.sorted);
      if (sim < minAddr) continue;

      const dedupe = `address:${[a.exact, b.exact].sort().join('||')}`;
      if (seenKey.has(dedupe)) continue;
      seenKey.add(dedupe);

      leads.push({
        lead_id: `fzl_${(++seq).toString(36).padStart(3, '0')}`,
        entity_kind: 'address',
        claim_refs: [a.claim_ref, b.claim_ref],
        value_a: a.raw,
        value_b: b.raw,
        similarity: Number(sim.toFixed(3)),
        edit_distance: dist,
        match_method: 'jaro_winkler_token_sort',
        why_flagged: `Addresses "${a.raw}" (${a.claim_ref}) and "${b.raw}" (${b.claim_ref}) are ${Math.round(sim * 100)}% similar after SA street/stand normalisation.`,
        innocent_explanation:
          'Shared multi-household yard, township stand/zone abbreviation differences, or extended family living at the same property.',
        next_human_step:
          'Check utility/municipal proof of address and relationship between the parties before treating the shared address as unusual.',
      });
    }
  }

  // 3. Multi-token person names (strictly flagged as spelling lead, NEVER identity merge)
  const personItems: Array<{
    claim_ref: string;
    role: string;
    raw: string;
    id_last4?: string | null;
    exact: string;
    sorted: string;
    tokenCount: number;
  }> = [];
  for (const r of records) {
    for (const p of r.person_names ?? []) {
      const trimmed = p.name?.trim() ?? '';
      if (trimmed.length < 6) continue;
      const norm = normalisePersonTokens(trimmed);
      if (norm.tokenCount >= 2) {
        personItems.push({
          claim_ref: r.claim_ref,
          role: p.role,
          raw: trimmed,
          id_last4: p.id_last4,
          ...norm,
        });
      }
    }
  }

  for (let i = 0; i < personItems.length; i++) {
    for (let j = i + 1; j < personItems.length; j++) {
      const a = personItems[i];
      const b = personItems[j];
      if (a.claim_ref === b.claim_ref || !involvesTarget(a.claim_ref, b.claim_ref)) continue;
      if (a.exact === b.exact) continue;

      const sim = jaroWinkler(a.sorted, b.sorted);
      const dist = damerauLevenshtein(a.sorted, b.sorted);
      if (sim < minPerson || dist > 2) continue;

      const dedupe = `person:${[a.exact, b.exact].sort().join('||')}`;
      if (seenKey.has(dedupe)) continue;
      seenKey.add(dedupe);

      leads.push({
        lead_id: `fzl_${(++seq).toString(36).padStart(3, '0')}`,
        entity_kind: 'person_name',
        claim_refs: [a.claim_ref, b.claim_ref],
        value_a: `${a.raw} (${a.role})`,
        value_b: `${b.raw} (${b.role})`,
        similarity: Number(sim.toFixed(3)),
        edit_distance: dist,
        match_method: 'damerau_levenshtein',
        why_flagged: `Party names "${a.raw}" (${a.claim_ref}) and "${b.raw}" (${b.claim_ref}) differ by ${dist} character edit${dist === 1 ? '' : 's'} (${Math.round(sim * 100)}% similarity). Name spelling similarity alone never merges two people.`,
        innocent_explanation:
          'Common South African given-name/surname pairs or phonetic spelling differences across unrelated families.',
        next_human_step:
          'Compare full 13-digit SA ID numbers or dates of birth on the source identity documents; never treat similar names as the same person without ID corroboration.',
      });
    }
  }

  return leads
    .sort((x, y) => y.similarity - x.similarity || x.edit_distance - y.edit_distance)
    .slice(0, maxLeads);
}
