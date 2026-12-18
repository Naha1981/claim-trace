// Tenant-scoped semantic retrieval over text the workspace already holds (evidence text, document
// text, notes), using the pinned all-MiniLM-L6-v2 embedder.
//
// Rules this module keeps:
// - Every index and every search belongs to exactly one tenant. There is no cross-tenant or
//   global search function at all, so one tenant's text can never be returned to another.
// - Read-only towards the claims engine: it never imports the store, the ledger or a decision
//   path. It keeps its own in-memory index and can be dropped at any time without data loss
//   (the source text stays where it came from; indexing again rebuilds the same index).
// - Indexing is idempotent: the same source chunk with the same text is not embedded twice.
// - Every result carries its provenance (source type, id, chunk, content hash, page) and the
//   model id and revision that produced the vectors.
// - A similarity score says two texts read alike. It is NOT a fraud, risk or truth score and
//   must not be shown or used as one.
// - Off unless CLAIMTRACE_RETRIEVAL_ENABLED=true. Not persisted (see
//   docs/ai/ADR-001-semantic-retrieval-persistence.md for why and what must happen first).
import { createHash } from 'node:crypto';
import { ModelUnavailable } from './modelRuntime';
import { EMBEDDING_DIM, miniLmEmbedder, type TextEmbedder } from './textEmbedder';

export const SIMILARITY_NOTE = 'Similarity shows that two texts read alike. It is not a fraud, risk or truth score. A person checks the source.';
const TENANT = /^[A-Za-z0-9_-]{1,64}$/;
const SOURCE_TYPES = ['evidence_text', 'document_text', 'case_note', 'synthetic'] as const;
export type SourceType = typeof SOURCE_TYPES[number];

export interface ChunkInput {
  source_type: SourceType; source_id: string; chunk_id: string; text: string;
  provenance?: { page?: number; evidence_sha256?: string; label?: string };
}
export interface SearchHit {
  source_type: SourceType; source_id: string; chunk_id: string; similarity: number; excerpt: string;
  provenance: { content_sha256: string; page?: number; evidence_sha256?: string; label?: string; indexed_at: string };
  model: { id: string; revision: string };
}
interface Entry { input: ChunkInput; sha: string; vector: Float32Array; indexed_at: string }

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
const keyOf = (c: Pick<ChunkInput, 'source_type' | 'source_id' | 'chunk_id'>) => `${c.source_type}\u0000${c.source_id}\u0000${c.chunk_id}`;

function assertTenant(tenantId: string) {
  if (typeof tenantId !== 'string' || !TENANT.test(tenantId)) throw Error('A single valid tenant id is required.');
}

/** Splits text into overlapping word windows sized for the 128-token model limit. */
export function chunkText(text: string, maxWords = 80, overlap = 15): string[] {
  const words = String(text ?? '').split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const out: string[] = [];
  for (let start = 0; start < words.length; start += maxWords - overlap) {
    out.push(words.slice(start, start + maxWords).join(' '));
    if (start + maxWords >= words.length) break;
  }
  return out;
}

export interface RetrievalOptions { embedder: TextEmbedder; maxChunksPerTenant?: number }

export function createSemanticIndex(opts: RetrievalOptions) {
  const maxChunks = opts.maxChunksPerTenant ?? 20_000;
  const tenants = new Map<string, Map<string, Entry>>();
  const tenantIndex = (tenantId: string) => {
    let t = tenants.get(tenantId);
    if (!t) { t = new Map(); tenants.set(tenantId, t); }
    return t;
  };

  return {
    model: opts.embedder.model,

    /** Adds or refreshes chunks for one tenant. Unchanged chunks are skipped, not re-embedded. */
    async index(tenantId: string, chunks: ChunkInput[]) {
      assertTenant(tenantId);
      const idx = tenantIndex(tenantId);
      const todo: Array<{ c: ChunkInput; sha: string; existed: boolean }> = [];
      let unchanged = 0;
      for (const c of chunks) {
        if (!SOURCE_TYPES.includes(c.source_type) || !c.source_id || !c.chunk_id || typeof c.text !== 'string') throw Error('Each chunk needs a known source type, source id, chunk id and text.');
        const text = c.text.trim();
        if (!text) continue;
        const sha = sha256(text);
        const prev = idx.get(keyOf(c));
        if (prev && prev.sha === sha) { unchanged++; continue; }
        todo.push({ c: { ...c, text }, sha, existed: Boolean(prev) });
      }
      const newCount = todo.filter((t) => !t.existed).length;
      if (idx.size + newCount > maxChunks) throw Error(`This tenant's retrieval index is full (${maxChunks} chunks).`);
      const vectors = todo.length ? await opts.embedder.embed(todo.map((t) => t.c.text)) : [];
      const at = new Date().toISOString();
      todo.forEach((t, i) => {
        if (vectors[i]?.length !== EMBEDDING_DIM) throw new ModelUnavailable('model_output_invalid');
        idx.set(keyOf(t.c), { input: t.c, sha: t.sha, vector: vectors[i], indexed_at: at });
      });
      return { added: newCount, updated: todo.length - newCount, unchanged, total: idx.size };
    },

    /** Removes every chunk of one source for one tenant. */
    remove(tenantId: string, source_type: SourceType, source_id: string) {
      assertTenant(tenantId);
      const idx = tenants.get(tenantId);
      if (!idx) return 0;
      let n = 0;
      for (const [k, e] of idx) if (e.input.source_type === source_type && e.input.source_id === source_id) { idx.delete(k); n++; }
      return n;
    },

    /** Nearest chunks within ONE tenant. Results never include another tenant's chunks. */
    async search(tenantId: string, query: string, { k = 5, minSimilarity = 0 } = {}): Promise<{ hits: SearchHit[]; note: string; model: { id: string; revision: string } }> {
      assertTenant(tenantId);
      const q = String(query ?? '').trim();
      const idx = tenants.get(tenantId);
      if (!q || !idx || !idx.size) return { hits: [], note: SIMILARITY_NOTE, model: opts.embedder.model };
      const [qv] = await opts.embedder.embed([q]);
      const scored: Array<{ e: Entry; s: number }> = [];
      for (const e of idx.values()) {
        let s = 0;
        for (let d = 0; d < EMBEDDING_DIM; d++) s += qv[d] * e.vector[d];
        if (s >= minSimilarity) scored.push({ e, s });
      }
      scored.sort((a, b) => b.s - a.s);
      const hits = scored.slice(0, Math.max(1, Math.min(k, 50))).map(({ e, s }) => ({
        source_type: e.input.source_type, source_id: e.input.source_id, chunk_id: e.input.chunk_id,
        similarity: Math.round(s * 1000) / 1000,
        excerpt: e.input.text.slice(0, 240),
        provenance: { content_sha256: e.sha, indexed_at: e.indexed_at, ...e.input.provenance },
        model: opts.embedder.model,
      }));
      return { hits, note: SIMILARITY_NOTE, model: opts.embedder.model };
    },

    stats(tenantId: string) {
      assertTenant(tenantId);
      return { chunks: tenants.get(tenantId)?.size ?? 0, model: opts.embedder.model };
    },

    /** Drops one tenant's index (for example on tenant offboarding). */
    drop(tenantId: string) { assertTenant(tenantId); return tenants.delete(tenantId); },
  };
}

export type SemanticIndex = ReturnType<typeof createSemanticIndex>;

export const retrievalEnabled = (env: NodeJS.ProcessEnv = process.env) => env.CLAIMTRACE_RETRIEVAL_ENABLED === 'true';

let defaultIndex: SemanticIndex | null = null;
/** The process-wide index, or null when retrieval is switched off. */
export function semanticIndex(env: NodeJS.ProcessEnv = process.env): SemanticIndex | null {
  if (!retrievalEnabled(env)) return null;
  if (!defaultIndex) defaultIndex = createSemanticIndex({ embedder: miniLmEmbedder() });
  return defaultIndex;
}
