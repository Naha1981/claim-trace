// Local model benchmark on synthetic inputs only. Measures what is installed and says what is not.
//   node node_modules/tsx/dist/cli.mjs scripts/model-eval/bench-models.ts > bench.json
// Reports load time, latency (p50/p95), resident memory and, for retrieval, quality against a
// keyword baseline on invented claim notes. DeepfakeDet is measured only when its pinned weights are
// installed; FP32 and INT8 are compared only when both are installed. Never sends anything anywhere.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createSemanticIndex } from '../../server/semanticRetrieval';
import { miniLmEmbedder } from '../../server/textEmbedder';
import { createMediaChecker } from '../../server/mediaCheck';
import { defaultModelPath, modelEntry, verifyModelFile } from '../../server/modelRuntime';
import { NOTES, QUERIES, keywordRank } from './syntheticCorpus.mjs';

const mb = () => Math.round(process.memoryUsage().rss / 1e6);
const pct = (xs: number[], p: number) => { const s = [...xs].sort((a, b) => a - b); return Math.round(s[Math.min(s.length - 1, Math.floor(p * s.length))] * 10) / 10; };
async function time<T>(fn: () => Promise<T>) { const t = performance.now(); const r = await fn(); return { ms: performance.now() - t, r }; }

async function installed(id: string) {
  const e = modelEntry(id);
  for (const f of e.files) if (await verifyModelFile(defaultModelPath(f), f)) return false;
  return true;
}

const report: Record<string, unknown> = {
  host: { cpus: os.cpus().length, cpu_model: os.cpus()[0]?.model, total_mem_mb: Math.round(os.totalmem() / 1e6), node: process.versions.node },
  rss_start_mb: mb(),
};

if (await installed('minilm-l6-v2')) {
  const e = miniLmEmbedder();
  const before = mb();
  const load = await time(() => e.embed(['warm up']));
  const afterLoad = mb();
  const single: number[] = [];
  for (let i = 0; i < 30; i++) single.push((await time(() => e.embed([QUERIES[i % QUERIES.length][0]]))).ms);
  const batch: number[] = [];
  for (let i = 0; i < 5; i++) batch.push((await time(() => e.embed(NOTES.map((n) => n[1])))).ms);
  const idx = createSemanticIndex({ embedder: e });
  const indexed = await time(() => idx.index('ten_00000001', NOTES.map(([id, text]) => ({ source_type: 'synthetic' as const, source_id: id, chunk_id: '0', text }))));
  let r1 = 0, r3 = 0, mrr = 0, k1 = 0, k3 = 0, kmrr = 0;
  const search: number[] = [];
  for (const [q, want] of QUERIES) {
    const s = await time(() => idx.search('ten_00000001', q, { k: NOTES.length }));
    search.push(s.ms);
    const ids = s.r.hits.map((h) => h.source_id);
    const rank = ids.indexOf(want) + 1;
    r1 += rank === 1 ? 1 : 0; r3 += rank > 0 && rank <= 3 ? 1 : 0; mrr += rank ? 1 / rank : 0;
    const kw = keywordRank(q, NOTES);
    const krank = kw.indexOf(want) + 1;
    k1 += krank === 1 ? 1 : 0; k3 += krank <= 3 ? 1 : 0; kmrr += 1 / krank;
  }
  const n = QUERIES.length;
  report.minilm = {
    revision: e.model.revision,
    first_call_including_load_ms: Math.round(load.ms),
    rss_added_by_load_mb: afterLoad - before,
    single_sentence_ms: { p50: pct(single, 0.5), p95: pct(single, 0.95) },
    batch_of_16_notes_ms: { p50: pct(batch, 0.5), p95: pct(batch, 0.95) },
    index_16_notes_ms: Math.round(indexed.ms),
    search_ms: { p50: pct(search, 0.5), p95: pct(search, 0.95) },
    retrieval_quality: {
      corpus: `${NOTES.length} invented notes, ${n} paraphrased queries (scripts/model-eval/syntheticCorpus.mjs)`,
      minilm: { recall_at_1: r1 / n, recall_at_3: r3 / n, mrr: Math.round((mrr / n) * 1000) / 1000 },
      keyword_baseline: { recall_at_1: k1 / n, recall_at_3: k3 / n, mrr: Math.round((kmrr / n) * 1000) / 1000 },
    },
    rss_after_mb: mb(),
  };
} else report.minilm = 'not installed: node scripts/fetch-models.mjs --only minilm-l6-v2';

// Synthetic frames: flat colours and a gradient, 384x384 RGB. They test speed and stability, not accuracy.
const frames = [0, 128, 255].map((v) => Buffer.alloc(384 * 384 * 3, v));
const grad = Buffer.alloc(384 * 384 * 3);
for (let i = 0; i < grad.length; i++) grad[i] = (i / 3) % 256;
frames.push(grad);
const scores: Record<string, number[]> = {};
for (const id of ['deepfakedet-vit-fp32', 'deepfakedet-vit-int8']) {
  if (!(await installed(id))) { report[id] = `not installed: node scripts/fetch-models.mjs --only ${id}`; continue; }
  const entry = modelEntry(id);
  const file = entry.files[0];
  const c = createMediaChecker({ entry: { ...entry, io: modelEntry('deepfakedet-vit-fp32').io }, file, modelPath: defaultModelPath(file) });
  const before = mb();
  const load = await time(() => c.scoreFrames([frames[0]]));
  const runs: number[] = [];
  for (let i = 0; i < 10; i++) runs.push((await time(() => c.scoreFrames([frames[i % frames.length]]))).ms);
  scores[id] = await c.scoreFrames(frames);
  report[id] = {
    revision: entry.revision, file_mb: Math.round(file.bytes / 1e6),
    first_frame_including_load_ms: Math.round(load.ms), rss_added_mb: mb() - before,
    frame_ms: { p50: pct(runs, 0.5), p95: pct(runs, 0.95) },
    synthetic_frame_scores: scores[id].map((s) => Math.round(s * 1000) / 1000),
  };
}
if (scores['deepfakedet-vit-fp32'] && scores['deepfakedet-vit-int8']) {
  const a = scores['deepfakedet-vit-fp32'], b = scores['deepfakedet-vit-int8'];
  report.fp32_vs_int8 = {
    max_abs_score_difference: Math.max(...a.map((x, i) => Math.abs(x - b[i]))),
    same_side_of_threshold: a.every((x, i) => (x >= 0.5) === (b[i] >= 0.5)),
    note: 'Synthetic frames only. Reviewed real/synthetic media are needed before INT8 could replace FP32.',
  };
}
report.rss_end_mb = mb();
const out = JSON.stringify(report, null, 2);
if (process.argv[2]) fs.writeFileSync(path.resolve(process.argv[2]), out + '\n');
console.log(out);
