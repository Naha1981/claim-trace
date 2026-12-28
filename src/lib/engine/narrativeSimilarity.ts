// Tenant-scoped cross-claim narrative similarity comparator.
// Provides fast, zero-RAM-overhead IDF content-word + character-shingle cosine
// similarity when neural MiniLM (`CLAIMTRACE_RETRIEVAL_ENABLED=true`) is off,
// and enriches neural hits with transparent shared-phrase explanations.
//
// Strictly non-accusatory: similarity shows two texts read alike; it is never
// a fraud, risk or truth score.

export const NARRATIVE_SIMILARITY_NOTE =
  'Similarity shows that two texts read alike. It is not a fraud, risk or truth score. A person checks the source.';

export interface ClaimNarrativeDoc {
  doc_id: string;
  claim_ref: string;
  source_kind: 'claim_narrative' | 'evidence_summary' | 'check_detail' | 'case_note';
  title: string;
  text: string;
  content_sha256?: string;
}

export interface SimilarNarrativeLead {
  lead_id: string;
  claim_ref: string;
  other_claim_ref: string;
  source_title: string;
  other_source_title: string;
  excerpt: string;
  other_excerpt: string;
  similarity: number;
  shared_phrases: string[];
  engine_mode: 'minilm_onnx' | 'deterministic_lexical_shingle';
  other_content_sha256?: string;
  note: typeof NARRATIVE_SIMILARITY_NOTE;
  innocent_explanation: string;
  next_human_step: string;
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'were', 'was', 'are', 'has', 'had', 'have',
  'been', 'will', 'into', 'upon', 'after', 'before', 'under', 'over', 'claim', 'claims', 'policy',
  'deceased', 'date', 'reported', 'submitted', 'file', 'document', 'documents', 'insured', 'member',
  'beneficiary', 'amount', 'rand', 'zar', 'south', 'africa', 'african', 'check', 'checked', 'review',
  'not', 'but', 'all', 'any', 'can', 'her', 'his', 'their', 'our', 'out', 'who', 'its', 'per', 'one',
]);

function contentWords(text: string): string[] {
  return text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\b\d+\b/g, ' ')
    .replace(/[^a-z\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !STOP_WORDS.has(w));
}

function buildSparseFeatures(words: string[], idf: Map<string, number>): Map<string, number> {
  const vec = new Map<string, number>();
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const weight = idf.get(w) ?? 1;
    vec.set(`w:${w}`, (vec.get(`w:${w}`) ?? 0) + weight);
    if (i + 1 < words.length) {
      const bg = `${w} ${words[i + 1]}`;
      vec.set(`b:${bg}`, (vec.get(`b:${bg}`) ?? 0) + weight * 1.35);
    }
    if (w.length >= 5) {
      const stem = w.slice(0, 5);
      vec.set(`s:${stem}`, (vec.get(`s:${stem}`) ?? 0) + weight * 0.55);
    }
  }
  let normSq = 0;
  for (const v of vec.values()) normSq += v * v;
  const norm = Math.sqrt(normSq);
  if (norm > 0) {
    for (const [k, v] of vec) vec.set(k, v / norm);
  }
  return vec;
}

function sparseCosine(a: Map<string, number>, b: Map<string, number>): number {
  if (a.size === 0 || b.size === 0) return 0;
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  let dot = 0;
  for (const [k, va] of small) {
    const vb = large.get(k);
    if (vb !== undefined) dot += va * vb;
  }
  return Math.max(0, Math.min(1, dot));
}

export function extractSharedPhrases(textA: string, textB: string, maxPhrases = 5): string[] {
  const wordsA = contentWords(textA);
  const wordsB = contentWords(textB);
  const setB = new Set(wordsB);
  const bigramsB = new Set<string>();
  for (let i = 0; i + 1 < wordsB.length; i++) {
    bigramsB.add(`${wordsA.length >= 0 ? wordsB[i] : ''} ${wordsB[i + 1]}`.trim());
  }

  const sharedBigrams: string[] = [];
  const usedWords = new Set<string>();
  for (let i = 0; i + 1 < wordsA.length; i++) {
    const bg = `${wordsA[i]} ${wordsA[i + 1]}`;
    if (bigramsB.has(bg) && !sharedBigrams.includes(bg)) {
      sharedBigrams.push(bg);
      usedWords.add(wordsA[i]);
      usedWords.add(wordsA[i + 1]);
      if (sharedBigrams.length >= maxPhrases) return sharedBigrams;
    }
  }

  const sharedWords: string[] = [];
  for (const w of wordsA) {
    if (setB.has(w) && !usedWords.has(w) && !sharedWords.includes(w)) {
      sharedWords.push(w);
      if (sharedBigrams.length + sharedWords.length >= maxPhrases) break;
    }
  }
  return [...sharedBigrams, ...sharedWords].slice(0, maxPhrases);
}

export function findSimilarNarrativesLexical(
  docs: ClaimNarrativeDoc[],
  opts: {
    targetClaimRef: string;
    minSimilarity?: number;
    maxResults?: number;
  },
): SimilarNarrativeLead[] {
  const minSim = opts.minSimilarity ?? 0.34;
  const maxResults = opts.maxResults ?? 6;
  const validDocs = docs.filter((d) => contentWords(d.text).length >= 5);
  const targetDocs = validDocs.filter((d) => d.claim_ref === opts.targetClaimRef);
  const otherDocs = validDocs.filter((d) => d.claim_ref !== opts.targetClaimRef);
  if (targetDocs.length === 0 || otherDocs.length === 0) return [];

  // Compute corpus IDF within this single tenant's claim set only.
  const df = new Map<string, number>();
  const tokenized = new Map<string, string[]>();
  for (const d of validDocs) {
    const words = contentWords(d.text);
    tokenized.set(d.doc_id, words);
    for (const uniq of new Set(words)) {
      df.set(uniq, (df.get(uniq) ?? 0) + 1);
    }
  }
  const totalDocs = validDocs.length;
  const idf = new Map<string, number>();
  for (const [w, count] of df) {
    idf.set(w, Math.log(1 + (totalDocs + 1) / (count + 1)));
  }

  const vectors = new Map<string, Map<string, number>>();
  for (const d of validDocs) {
    vectors.set(d.doc_id, buildSparseFeatures(tokenized.get(d.doc_id) ?? [], idf));
  }

  const bestByOtherClaim = new Map<string, SimilarNarrativeLead>();
  let seq = 0;

  for (const td of targetDocs) {
    const tv = vectors.get(td.doc_id)!;
    for (const od of otherDocs) {
      const ov = vectors.get(od.doc_id)!;
      const sim = sparseCosine(tv, ov);
      if (sim < minSim) continue;
      const phrases = extractSharedPhrases(td.text, od.text);
      if (phrases.length === 0) continue;

      const prev = bestByOtherClaim.get(od.claim_ref);
      if (prev && prev.similarity >= sim) continue;

      bestByOtherClaim.set(od.claim_ref, {
        lead_id: `sim_${(++seq).toString(36).padStart(3, '0')}`,
        claim_ref: td.claim_ref,
        other_claim_ref: od.claim_ref,
        source_title: td.title,
        other_source_title: od.title,
        excerpt: td.text.slice(0, 220),
        other_excerpt: od.text.slice(0, 220),
        similarity: Number(sim.toFixed(3)),
        shared_phrases: phrases,
        engine_mode: 'deterministic_lexical_shingle',
        other_content_sha256: od.content_sha256,
        note: NARRATIVE_SIMILARITY_NOTE,
        innocent_explanation:
          'Standard funeral-parlour, broker or hospital intake templates often produce closely worded descriptions across unrelated legitimate claims.',
        next_human_step:
          'Open both claim files and compare primary source documents, dates and attending practitioners rather than relying on narrative wording alone.',
      });
    }
  }

  return [...bestByOtherClaim.values()]
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, maxResults);
}
