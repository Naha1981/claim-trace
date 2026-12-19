// Evaluation only: can tenant-scoped vector search live in Postgres with pgvector, under row-level
// security, and give the same answers as the in-memory index? Uses PGlite (Postgres in WASM) with
// the pgvector extension from a scratch folder, so no dependency is added to ClaimTrace:
//   mkdir /tmp/pgv && cd /tmp/pgv && npm i @electric-sql/pglite@0.6.3 @electric-sql/pglite-pgvector@0.1.3
//   node node_modules/tsx/dist/cli.mjs scripts/model-eval/pgvector-eval.ts /tmp/pgv/node_modules
// Synthetic notes only. Needs the pinned MiniLM weights installed.
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createSemanticIndex } from '../../server/semanticRetrieval';
import { miniLmEmbedder } from '../../server/textEmbedder';
import { NOTES, QUERIES } from './syntheticCorpus.mjs';

const modDir = path.resolve(process.argv[2] || '/tmp/pgv/node_modules');
const load = (p: string) => import(pathToFileURL(path.join(modDir, p)).href);
const { PGlite } = await load('@electric-sql/pglite/dist/index.js');
const { vector } = await load('@electric-sql/pglite-pgvector/dist/index.js');

const embedder = miniLmEmbedder();
const vecs = await embedder.embed(NOTES.map((n) => n[1]));
const lit = (v: Float32Array) => `[${Array.from(v).join(',')}]`;

const db = new PGlite({ extensions: { vector } });
const result: Record<string, unknown> = {};
await db.exec(`
  CREATE EXTENSION IF NOT EXISTS vector;
  CREATE TABLE retrieval_chunk (
    tenant_id text NOT NULL, source_type text NOT NULL, source_id text NOT NULL, chunk_id text NOT NULL,
    content_sha256 text NOT NULL, model_id text NOT NULL, model_revision text NOT NULL,
    embedding vector(384) NOT NULL,
    PRIMARY KEY (tenant_id, source_type, source_id, chunk_id, model_revision));
  CREATE INDEX retrieval_chunk_hnsw ON retrieval_chunk USING hnsw (embedding vector_ip_ops);
  ALTER TABLE retrieval_chunk ENABLE ROW LEVEL SECURITY;
  ALTER TABLE retrieval_chunk FORCE ROW LEVEL SECURITY;
  CREATE POLICY tenant_only ON retrieval_chunk USING (tenant_id = current_setting('app.tenant_id', true))
    WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
  CREATE ROLE ct_app_eval NOLOGIN;
  GRANT SELECT, INSERT ON retrieval_chunk TO ct_app_eval;
`);
result.pgvector_version = (await db.query(`SELECT extversion FROM pg_extension WHERE extname = 'vector'`)).rows[0];

await db.exec('SET ROLE ct_app_eval');
for (const tenant of ['ten_00000001', 'ten_00000015']) {
  await db.query(`SELECT set_config('app.tenant_id', $1, false)`, [tenant]);
  for (let i = 0; i < NOTES.length; i++) {
    // Tenant B gets only half the notes, under different ids, so a leak would be visible.
    if (tenant === 'ten_00000015' && i % 2) continue;
    const sid = tenant === 'ten_00000001' ? NOTES[i][0] : `B-${NOTES[i][0]}`;
    // Idempotent upsert: same key and content hash is a no-op.
    await db.query(`INSERT INTO retrieval_chunk VALUES ($1,'synthetic',$2,'0',$3,$4,$5,$6::vector) ON CONFLICT DO NOTHING`,
      [tenant, sid, `sha-${i}`, embedder.model.id, embedder.model.revision, lit(vecs[i])]);
  }
}
// Writing a row for another tenant must be refused by the policy.
await db.query(`SELECT set_config('app.tenant_id', 'ten_00000001', false)`);
try {
  await db.query(`INSERT INTO retrieval_chunk VALUES ('ten_00000015','synthetic','X','0','s','m','r',$1::vector)`, [lit(vecs[0])]);
  result.cross_tenant_insert = 'ALLOWED (bad)';
} catch { result.cross_tenant_insert = 'refused by row-level security'; }

const mem = createSemanticIndex({ embedder });
await mem.index('ten_00000001', NOTES.map(([id, text]) => ({ source_type: 'synthetic' as const, source_id: id, chunk_id: '0', text })));
let agree = 0, leaks = 0;
const t0 = performance.now();
for (const [q] of QUERIES) {
  const [qv] = await embedder.embed([q]);
  const rows = (await db.query(`SELECT source_id, (embedding <#> $1::vector) * -1 AS sim FROM retrieval_chunk ORDER BY embedding <#> $1::vector LIMIT 3`, [lit(qv)])).rows as Array<{ source_id: string }>;
  leaks += rows.filter((r) => r.source_id.startsWith('B-')).length;
  const memTop = (await mem.search('ten_00000001', q, { k: 3 })).hits.map((h) => h.source_id);
  if (JSON.stringify(rows.map((r) => r.source_id)) === JSON.stringify(memTop)) agree++;
}
result.queries = QUERIES.length;
result.top3_identical_to_in_memory = agree;
result.rows_from_other_tenant_returned = leaks;
result.query_loop_ms = Math.round(performance.now() - t0);
await db.query(`SELECT set_config('app.tenant_id', 'ten_00000015', false)`);
result.tenant_b_visible_rows = (await db.query('SELECT count(*)::int AS n FROM retrieval_chunk')).rows[0];
await db.query(`SELECT set_config('app.tenant_id', '', false)`);
result.no_tenant_visible_rows = (await db.query('SELECT count(*)::int AS n FROM retrieval_chunk')).rows[0];
await db.close();
console.log(JSON.stringify(result, null, 2));
