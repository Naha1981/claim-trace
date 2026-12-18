# ADR-001: Where semantic-retrieval vectors live

Status: **proposed. No persistence is built.** The retrieval service is in-memory and off by default until the owner decides.
Date: 18 December 2026.

## Context

`server/semanticRetrieval.ts` embeds tenant text with the pinned all-MiniLM-L6-v2 model (384 numbers per chunk) and searches within one tenant. Today the index lives in memory and is rebuilt by indexing again. Vectors derived from real claim text are personal data under POPIA: they can be partly inverted and they link to claimant text. They need the same tenant isolation, retention and deletion as the source text.

## Options evaluated

| Option | Evidence | Result |
|---|---|---|
| A. In memory per process (current) | Unit tests prove tenant isolation, idempotency and provenance. Synthetic benchmark: 16 notes indexed in 87 ms; search p50 6.9 ms | Works; lost on restart; per-instance RAM (≈1.5 KB per chunk plus the 105 MB model) |
| B. pgvector in PGlite | `scripts/model-eval/pgvector-eval.ts` with `@electric-sql/pglite-pgvector@0.1.3` (pgvector 0.8.7) in a scratch folder: HNSW index, `FORCE ROW LEVEL SECURITY` with `app.tenant_id`, cross-tenant insert refused, 0 cross-tenant rows returned, top 3 identical to the in-memory index for 16/16 queries | Works in evaluation. Would add a new dependency (extension tarball) to the PGlite path |
| C. pgvector in the real Render Postgres | Render documents `CREATE EXTENSION vector;` for PostgreSQL 13 and later. **Not run here**: no Postgres server with pgvector was available in this sandbox, and the insurer database is not to be touched | Unverified |

## Decision (proposed)

1. Keep **A** while retrieval is off by default and only synthetic text is indexed.
2. Before any real text is indexed, persist with **C** using the table shape that was proven under B:
   - Key: `(tenant_id, source_type, source_id, chunk_id, model_revision)`
   - Columns: `content_sha256`, `model_id`, `embedding vector(384)`
   - HNSW `vector_ip_ops` index
   - `FORCE ROW LEVEL SECURITY` on `tenant_id = current_setting('app.tenant_id')`, the same pattern as the existing tenant tables
   - Rows are deleted when their source is deleted, and re-embedded when `model_revision` changes
3. That needs a numbered migration (015), a test against real Postgres 16 and 17 in `postgres-integration`, a privacy review and owner approval. None of these exist yet.

## Never

- A search function that does not take a tenant id.
- Showing or storing similarity as a fraud or risk score.
- Indexing insurer text before the data-sharing agreement and POPIA sign-off.
