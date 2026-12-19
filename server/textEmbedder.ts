// Local sentence embeddings with all-MiniLM-L6-v2 (Apache-2.0), pinned in server/modelManifest.json.
//
// Runs on onnxruntime-node in this process, loaded on first use. The tokenizer is the model's own
// BERT WordPiece vocabulary (tokenizer.json of the pinned revision) implemented here, so no extra
// package is needed: lower-case, accent stripping, punctuation split, greedy longest-match
// WordPiece, [CLS] … [SEP], at most 128 tokens (the pinned tokenizer's truncation). The sentence
// vector is the attention-masked mean of the last hidden state, L2-normalised, as in the model's
// sentence-transformers configuration (Pooling mean + Normalize).
//
// Output is a 384-number vector for similarity search. It is not a fraud, risk or truth signal.
import fs from 'node:fs';
import {
  checkSessionIo, defaultModelPath, modelEntry, ModelUnavailable, oneAtATime, recordModelRun,
  verifyModelFile, withTimeout, type ModelEntry, type ModelFileEntry,
} from './modelRuntime';

export const EMBEDDING_DIM = 384;
const MAX_TOKENS = 128;
const MAX_WORD_CHARS = 100;

// ---------- BERT basic tokenizer + WordPiece ----------
const isControl = (cp: number) => {
  if (cp === 9 || cp === 10 || cp === 13) return false;
  return /\p{C}/u.test(String.fromCodePoint(cp));
};
const isWhitespace = (ch: string) => /\s/u.test(ch);
const isPunctuation = (ch: string) => {
  const cp = ch.codePointAt(0)!;
  if ((cp >= 33 && cp <= 47) || (cp >= 58 && cp <= 64) || (cp >= 91 && cp <= 96) || (cp >= 123 && cp <= 126)) return true;
  return /\p{P}/u.test(ch);
};
const isCjk = (cp: number) =>
  (cp >= 0x4e00 && cp <= 0x9fff) || (cp >= 0x3400 && cp <= 0x4dbf) || (cp >= 0x20000 && cp <= 0x2a6df) ||
  (cp >= 0x2a700 && cp <= 0x2b73f) || (cp >= 0x2b740 && cp <= 0x2b81f) || (cp >= 0x2b820 && cp <= 0x2ceaf) ||
  (cp >= 0xf900 && cp <= 0xfaff) || (cp >= 0x2f800 && cp <= 0x2fa1f);

/** BertNormalizer(clean_text, handle_chinese_chars, lowercase, strip_accents) + BertPreTokenizer. */
export function basicTokens(text: string): string[] {
  let cleaned = '';
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    if (cp === 0 || cp === 0xfffd || isControl(cp)) continue;
    if (isWhitespace(ch)) cleaned += ' ';
    else if (isCjk(cp)) cleaned += ` ${ch} `;
    else cleaned += ch;
  }
  const lowered = cleaned.toLowerCase().normalize('NFD').replace(/\p{Mn}/gu, '');
  const out: string[] = [];
  for (const word of lowered.split(' ')) {
    if (!word) continue;
    let current = '';
    for (const ch of word) {
      if (isPunctuation(ch)) {
        if (current) out.push(current);
        out.push(ch);
        current = '';
      } else current += ch;
    }
    if (current) out.push(current);
  }
  return out;
}

export interface WordPieceTokenizer { encode(text: string): number[]; vocabSize: number }

export function createWordPiece(vocab: Map<string, number>): WordPieceTokenizer {
  const id = (t: string) => {
    const v = vocab.get(t);
    if (v === undefined) throw Error(`vocabulary has no ${t}`);
    return v;
  };
  const CLS = id('[CLS]');
  const SEP = id('[SEP]');
  const UNK = id('[UNK]');
  function wordPiece(word: string): number[] {
    const chars = [...word];
    if (chars.length > MAX_WORD_CHARS) return [UNK];
    const ids: number[] = [];
    let start = 0;
    while (start < chars.length) {
      let end = chars.length;
      let found: number | undefined;
      while (start < end) {
        const piece = (start > 0 ? '##' : '') + chars.slice(start, end).join('');
        found = vocab.get(piece);
        if (found !== undefined) break;
        end--;
      }
      if (found === undefined) return [UNK];
      ids.push(found);
      start = end;
    }
    return ids;
  }
  return {
    vocabSize: vocab.size,
    encode(text: string) {
      const ids = basicTokens(text).flatMap(wordPiece).slice(0, MAX_TOKENS - 2);
      return [CLS, ...ids, SEP];
    },
  };
}

export function loadWordPiece(tokenizerJsonPath: string): WordPieceTokenizer {
  const t = JSON.parse(fs.readFileSync(tokenizerJsonPath, 'utf8'));
  if (t?.model?.type !== 'WordPiece' || t?.normalizer?.type !== 'BertNormalizer' || t.normalizer.lowercase !== true) {
    throw new ModelUnavailable('tokenizer_unexpected');
  }
  return createWordPiece(new Map(Object.entries(t.model.vocab as Record<string, number>)));
}

// ---------- embedding model ----------
type Tensor = { data: Float32Array; dims: readonly number[] };
type OrtSession = {
  run(feeds: Record<string, unknown>): Promise<Record<string, Tensor>>;
  inputNames: readonly string[]; outputNames: readonly string[];
  inputMetadata?: ReadonlyArray<{ name: string; type?: string; shape?: ReadonlyArray<number | string> }>;
  outputMetadata?: ReadonlyArray<{ name: string; type?: string; shape?: ReadonlyArray<number | string> }>;
};

/** Attention-masked mean over tokens, then L2 normalisation. */
export function meanPoolNormalise(hidden: Float32Array, mask: number[][], seqLen: number, dim = EMBEDDING_DIM): Float32Array[] {
  return mask.map((row, b) => {
    const v = new Float32Array(dim);
    let count = 0;
    for (let t = 0; t < seqLen; t++) {
      if (!row[t]) continue;
      count++;
      const off = (b * seqLen + t) * dim;
      for (let d = 0; d < dim; d++) v[d] += hidden[off + d];
    }
    let norm = 0;
    for (let d = 0; d < dim; d++) { v[d] /= Math.max(count, 1); norm += v[d] * v[d]; }
    norm = Math.sqrt(norm) || 1;
    for (let d = 0; d < dim; d++) v[d] /= norm;
    return v;
  });
}

export interface TextEmbedder {
  model: { id: string; revision: string };
  embed(texts: string[]): Promise<Float32Array[]>;
}

export interface EmbedderOptions {
  entry: ModelEntry; modelPath: string; modelFile: ModelFileEntry; tokenizerPath: string; tokenizerFile: ModelFileEntry;
  batchSize?: number; timeoutMs?: number;
}

export function createTextEmbedder(opts: EmbedderOptions): TextEmbedder {
  const serial = oneAtATime(4);
  const batchSize = opts.batchSize ?? 16;
  let loaded: Promise<{ session: OrtSession; tok: WordPieceTokenizer }> | null = null;
  function load() {
    if (!loaded) {
      loaded = (async () => {
        for (const [p, f] of [[opts.modelPath, opts.modelFile], [opts.tokenizerPath, opts.tokenizerFile]] as const) {
          const problem = await verifyModelFile(p, f);
          if (problem) throw new ModelUnavailable(problem);
        }
        const tok = loadWordPiece(opts.tokenizerPath);
        const ort = await import('onnxruntime-node');
        const session = (await ort.InferenceSession.create(opts.modelPath, { executionProviders: ['cpu'], logSeverityLevel: 3, intraOpNumThreads: 1 })) as unknown as OrtSession;
        const io = opts.entry.io ? checkSessionIo(session, opts.entry.io) : 'io_spec_missing';
        if (io) throw new ModelUnavailable(`model_${io}`);
        return { session, tok };
      })();
      loaded.catch(() => { loaded = null; });
    }
    return loaded;
  }
  async function runBatch(texts: string[]): Promise<Float32Array[]> {
    const { session, tok } = await load();
    const ort = await import('onnxruntime-node');
    const encoded = texts.map((t) => tok.encode(t));
    const seqLen = Math.max(...encoded.map((e) => e.length));
    const n = encoded.length * seqLen;
    const ids = new BigInt64Array(n);
    const mask = new BigInt64Array(n);
    const maskRows = encoded.map((e, b) => {
      const row: number[] = [];
      for (let t = 0; t < seqLen; t++) {
        const on = t < e.length ? 1 : 0;
        row.push(on);
        ids[b * seqLen + t] = BigInt(on ? e[t] : 0);
        mask[b * seqLen + t] = BigInt(on);
      }
      return row;
    });
    const dims = [encoded.length, seqLen];
    const out = await session.run({
      input_ids: new ort.Tensor('int64', ids, dims),
      attention_mask: new ort.Tensor('int64', mask, dims),
      token_type_ids: new ort.Tensor('int64', new BigInt64Array(n), dims),
    });
    const hidden = out.last_hidden_state;
    if (!hidden || hidden.dims[2] !== EMBEDDING_DIM) throw new ModelUnavailable('model_output_invalid');
    return meanPoolNormalise(hidden.data, maskRows, seqLen);
  }
  return {
    model: { id: opts.entry.id, revision: opts.entry.revision },
    async embed(texts: string[]) {
      const started = Date.now();
      try {
        const vectors = await serial(() => withTimeout((async () => {
          const all: Float32Array[] = [];
          for (let i = 0; i < texts.length; i += batchSize) all.push(...await runBatch(texts.slice(i, i + batchSize)));
          return all;
        })(), opts.timeoutMs ?? opts.entry.timeout_ms));
        recordModelRun({ model: opts.entry.id, revision: opts.entry.revision, status: 'ok', duration_ms: Date.now() - started });
        return vectors;
      } catch (e) {
        const reason = e instanceof ModelUnavailable ? e.reason : 'model_error';
        recordModelRun({ model: opts.entry.id, revision: opts.entry.revision, status: 'unavailable', reason, duration_ms: Date.now() - started });
        throw e instanceof ModelUnavailable ? e : new ModelUnavailable(reason);
      }
    },
  };
}

let defaultEmbedder: TextEmbedder | null = null;
/** The pinned all-MiniLM-L6-v2 embedder from models/minilm-l6-v2/. */
export function miniLmEmbedder(): TextEmbedder {
  if (!defaultEmbedder) {
    const entry = modelEntry('minilm-l6-v2');
    const modelFile = entry.files.find((f) => f.path.endsWith('.onnx'))!;
    const tokenizerFile = entry.files.find((f) => f.path === 'tokenizer.json')!;
    defaultEmbedder = createTextEmbedder({ entry, modelFile, tokenizerFile, modelPath: defaultModelPath(modelFile), tokenizerPath: defaultModelPath(tokenizerFile) });
  }
  return defaultEmbedder;
}
