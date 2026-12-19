// Semantic retrieval and the MiniLM embedder. Logic tests use a small stand-in embedder so they
// run everywhere; the real-model tests run when the pinned weights are installed
// (node scripts/fetch-models.mjs --only minilm-l6-v2) and are skipped otherwise. Synthetic text only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createSemanticIndex, chunkText, semanticIndex, SIMILARITY_NOTE } from './semanticRetrieval';
import { basicTokens, createWordPiece, meanPoolNormalise, miniLmEmbedder, loadWordPiece, EMBEDDING_DIM, type TextEmbedder } from './textEmbedder';
import { modelEntry } from './modelRuntime';

// Stand-in: hashes words into 384 buckets. Enough to test the index, not a language model.
function bagOfWords(): TextEmbedder & { calls: number } {
  const e = {
    calls: 0,
    model: { id: 'test-bag-of-words', revision: 'test' },
    async embed(texts: string[]) {
      e.calls += texts.length;
      return texts.map((t) => {
        const v = new Float32Array(EMBEDDING_DIM);
        for (const w of t.toLowerCase().split(/\W+/).filter(Boolean)) {
          let h = 0;
          for (const ch of w) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
          v[h % EMBEDDING_DIM] += 1;
        }
        const n = Math.hypot(...v) || 1;
        return v.map((x) => x / n);
      });
    },
  };
  return e;
}

test('retrieval: search never crosses tenants, even for identical text', async () => {
  const idx = createSemanticIndex({ embedder: bagOfWords() });
  await idx.index('ten_00000001', [{ source_type: 'synthetic', source_id: 'A-1', chunk_id: '0', text: 'windscreen cracked by hail on the N1' }]);
  await idx.index('ten_00000015', [{ source_type: 'synthetic', source_id: 'B-1', chunk_id: '0', text: 'windscreen cracked by hail on the N1' }]);
  const a = await idx.search('ten_00000001', 'hail windscreen');
  assert.deepEqual(a.hits.map((h) => h.source_id), ['A-1']);
  const b = await idx.search('ten_00000015', 'hail windscreen');
  assert.deepEqual(b.hits.map((h) => h.source_id), ['B-1']);
  assert.deepEqual((await idx.search('ten_99999999', 'hail')).hits, []);
});

test('retrieval: a tenant id is mandatory; wildcard or empty tenants are refused', async () => {
  const idx = createSemanticIndex({ embedder: bagOfWords() });
  for (const bad of ['', '*', '%', 'ten 1', '../x', undefined as unknown as string]) {
    await assert.rejects(idx.search(bad, 'x'), /tenant/);
    await assert.rejects(idx.index(bad, []), /tenant/);
  }
  assert.equal('searchAll' in idx || 'globalSearch' in idx, false, 'no global search exists');
});

test('retrieval: indexing is idempotent and re-embeds only changed text', async () => {
  const emb = bagOfWords();
  const idx = createSemanticIndex({ embedder: emb });
  const chunk = { source_type: 'case_note' as const, source_id: 'N-7', chunk_id: '0', text: 'tow truck arrived two hours after the accident' };
  assert.deepEqual(await idx.index('ten_00000001', [chunk]), { added: 1, updated: 0, unchanged: 0, total: 1 });
  assert.deepEqual(await idx.index('ten_00000001', [chunk]), { added: 0, updated: 0, unchanged: 1, total: 1 });
  assert.equal(emb.calls, 1);
  assert.deepEqual(await idx.index('ten_00000001', [{ ...chunk, text: 'tow truck arrived next morning' }]), { added: 0, updated: 1, unchanged: 0, total: 1 });
  assert.equal(emb.calls, 2);
  assert.equal(idx.remove('ten_00000001', 'case_note', 'N-7'), 1);
  assert.equal(idx.stats('ten_00000001').chunks, 0);
});

test('retrieval: every hit carries provenance, model revision and the not-a-risk-score note', async () => {
  const idx = createSemanticIndex({ embedder: bagOfWords() });
  await idx.index('ten_00000001', [{ source_type: 'document_text', source_id: 'DOC-3', chunk_id: 'p2-1', text: 'quotation for replacement headlamp', provenance: { page: 2, evidence_sha256: 'sha256:' + 'a'.repeat(64) } }]);
  const r = await idx.search('ten_00000001', 'headlamp quotation');
  assert.equal(r.note, SIMILARITY_NOTE);
  assert.match(r.note, /not a fraud, risk or truth score/);
  const h = r.hits[0];
  assert.equal(h.provenance.page, 2);
  assert.match(h.provenance.content_sha256, /^[0-9a-f]{64}$/);
  assert.equal(h.provenance.evidence_sha256, 'sha256:' + 'a'.repeat(64));
  assert.deepEqual(h.model, { id: 'test-bag-of-words', revision: 'test' });
  assert.equal(Object.keys(h).some((k) => /risk|fraud|score|verdict/.test(k)), false, 'no risk-like field names');
});

test('retrieval: capacity limit and unknown source types are refused before embedding', async () => {
  const emb = bagOfWords();
  const idx = createSemanticIndex({ embedder: emb, maxChunksPerTenant: 2 });
  const c = (id: string) => ({ source_type: 'synthetic' as const, source_id: id, chunk_id: '0', text: `text ${id}` });
  await idx.index('ten_00000001', [c('1'), c('2')]);
  await assert.rejects(idx.index('ten_00000001', [c('3')]), /index is full/);
  await assert.rejects(idx.index('ten_00000001', [{ ...c('4'), source_type: 'ledger' as never }]), /known source type/);
  assert.equal(emb.calls, 2);
});

test('retrieval: off by default; only CLAIMTRACE_RETRIEVAL_ENABLED=true turns it on', () => {
  assert.equal(semanticIndex({}), null);
  assert.equal(semanticIndex({ CLAIMTRACE_RETRIEVAL_ENABLED: '1' }), null);
});

test('retrieval: the module never imports the store, ledger or decision paths (read-only by construction)', () => {
  for (const f of ['semanticRetrieval.ts', 'textEmbedder.ts', 'modelRuntime.ts']) {
    const src = fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), f), 'utf8');
    const imports = [...src.matchAll(/from '([^']+)'/g)].map((m) => m[1]);
    for (const i of imports) assert.match(i, /^(node:|\.\/(modelRuntime|textEmbedder|boundedLog)$|onnxruntime-node$)/, `${f} imports ${i}`);
  }
});

test('chunkText: overlapping windows, nothing lost at the end', () => {
  const words = Array.from({ length: 170 }, (_, i) => `w${i}`).join(' ');
  const chunks = chunkText(words, 80, 15);
  assert.equal(chunks.length, 3);
  assert.ok(chunks[0].startsWith('w0 ') && chunks[1].startsWith('w65 ') && chunks.at(-1)!.endsWith('w169'));
  assert.deepEqual(chunkText('   '), []);
});

test('WordPiece: greedy longest match, ## continuations, punctuation split, accents stripped, unknown word', () => {
  const vocab = new Map(['[PAD]', '[UNK]', '[CLS]', '[SEP]', 'claim', '##ant', 'cafe', 're', '##sume', ',', '.', 'r', '##12'].map((t, i) => [t, i]));
  const wp = createWordPiece(vocab);
  assert.deepEqual(basicTokens('Claimant, Café.'), ['claimant', ',', 'cafe', '.']);
  assert.deepEqual(wp.encode('Claimant, Café. résumé R12 zzz'), [2, 4, 5, 9, 6, 10, 7, 8, 11, 12, 1, 3]);
});

test('mean pooling ignores padding and returns unit vectors', () => {
  const dim = 2;
  const hidden = new Float32Array([1, 0, 3, 0, 99, 99]); // one row, three tokens, last is padding
  const [v] = meanPoolNormalise(hidden, [[1, 1, 0]], 3, dim);
  assert.deepEqual([...v], [1, 0]);
});

const minilm = modelEntry('minilm-l6-v2');
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const MINILM_PRESENT = minilm.files.every((f) => fs.existsSync(path.join(ROOT, f.dest)));

test('MiniLM tokenizer matches the reference Hugging Face tokenizer ids', { skip: !MINILM_PRESENT }, () => {
  const tok = loadWordPiece(path.join(ROOT, 'models/minilm-l6-v2/tokenizer.json'));
  // Reference ids from the `tokenizers` library (0.21.1) on the pinned tokenizer.json.
  assert.deepEqual(tok.encode('Invoice INV#88-112 for R12,450.00 — panel-beating & respray (VAT incl.)'),
    [101, 1999, 6767, 6610, 1999, 2615, 1001, 6070, 1011, 11176, 2005, 1054, 12521, 1010, 10332, 1012, 4002, 1517, 5997, 1011, 6012, 1004, 24501, 18098, 4710, 1006, 12436, 2102, 4297, 2140, 1012, 1007, 102]);
  assert.deepEqual(tok.encode("Café owner's résumé naïve façade"), [101, 7668, 3954, 1005, 1055, 13746, 15743, 8508, 102]);
  assert.deepEqual(tok.encode('emoji 🚗💥 crash 中文'), [101, 7861, 29147, 2072, 100, 5823, 1746, 1861, 102]);
  assert.equal(tok.encode('word '.repeat(400)).length, 128);
});

test('MiniLM real inference: unit vectors, paraphrase closer than unrelated text, batch equals single', { skip: !MINILM_PRESENT }, async () => {
  const e = miniLmEmbedder();
  assert.deepEqual(e.model, { id: 'minilm-l6-v2', revision: '1110a243fdf4706b3f48f1d95db1a4f5529b4d41' });
  const [a, b, c] = await e.embed(['That is a happy person', 'That is a very happy person', 'Today is a sunny day']);
  const dot = (x: Float32Array, y: Float32Array) => x.reduce((s, v, i) => s + v * y[i], 0);
  assert.ok(Math.abs(dot(a, a) - 1) < 1e-5);
  // Reference values from the Python `tokenizers` + onnxruntime pipeline on the same pinned files: 0.943 and 0.257.
  assert.ok(Math.abs(dot(a, b) - 0.943) < 0.005, `paraphrase ${dot(a, b)}`);
  assert.ok(Math.abs(dot(a, c) - 0.257) < 0.005, `unrelated ${dot(a, c)}`);
  const [single] = await e.embed(['Today is a sunny day']);
  assert.ok(dot(single, c) > 0.99999, 'padding in a batch does not change a vector');
});

test('MiniLM retrieval on synthetic claim notes: the right note ranks first, tenants stay apart', { skip: !MINILM_PRESENT }, async () => {
  const idx = createSemanticIndex({ embedder: miniLmEmbedder() });
  const notes = [
    ['N1', 'Vehicle was parked outside the shopping centre when hail cracked the windscreen and dented the bonnet.'],
    ['N2', 'Geyser burst in the ceiling overnight and water damaged the lounge carpets and a couch.'],
    ['N3', 'Laptop and cellphone stolen from the car after the window was smashed at a petrol station.'],
    ['N4', 'Rear-ended at a traffic light; the other driver admitted fault and gave insurance details.'],
  ];
  await idx.index('ten_00000001', notes.map(([id, text]) => ({ source_type: 'synthetic' as const, source_id: id, chunk_id: '0', text })));
  await idx.index('ten_00000015', [{ source_type: 'synthetic', source_id: 'OTHER', chunk_id: '0', text: 'Hailstorm cracked the windscreen of the parked car.' }]);
  const cases: Array<[string, string]> = [
    ['storm damage to the car glass', 'N1'], ['plumbing leak ruined furniture', 'N2'],
    ['break-in theft of electronics from vehicle', 'N3'], ['collision from behind at a robot', 'N4'],
  ];
  for (const [q, want] of cases) {
    const r = await idx.search('ten_00000001', q, { k: 2 });
    assert.equal(r.hits[0].source_id, want, q);
    assert.ok(r.hits.every((h) => h.source_id !== 'OTHER'));
  }
});
