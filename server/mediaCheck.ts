// Media integrity check (C1 lead): scores claim photos/videos with the
// CommunityForensics-DeepfakeDet-ViT model (MIT licence,
// https://huggingface.co/buildborderless/CommunityForensics-DeepfakeDet-ViT).
// Everything runs in-process on CPU (onnxruntime-node) with ffmpeg for
// decode; no external calls. The result is a lead for a human investigator,
// never a verdict, and a check failure never blocks evidence ingestion.
//
// The weights are pinned (server/modelManifest.json, revision ac6ee45…, the July 2026 corrected
// export) and installed by scripts/fetch-models.mjs. Before first use the file is checked against
// its pinned SHA-256 and the loaded graph against the expected inputs and outputs (one float
// input [N,3,384,384], one logit [N,1]); anything else answers "unavailable" with a reason code.
import { execFile } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import crypto from 'node:crypto';
import {
  MEDIA_CHECK_MODEL_ID,
  MEDIA_CHECK_THRESHOLD,
  MEDIA_CHECK_LEAD_NOTE,
  MEDIA_CHECK_CLEAN_NOTE,
  type MediaCheckResult,
} from '../src/lib/engine/mediaCheckTypes';
import {
  checkSessionIo, defaultModelPath, modelEntry, ModelUnavailable, oneAtATime, recordModelRun,
  verifyModelFile, withTimeout, type ModelEntry, type ModelFileEntry,
} from './modelRuntime';

let ffmpegBinPromise: Promise<string> | null = null;
function ffmpegBin(): Promise<string> {
  if (!ffmpegBinPromise) {
    ffmpegBinPromise = (async () => {
      if (process.env.FFMPEG_PATH) return process.env.FFMPEG_PATH;
      try {
        const m = await import('ffmpeg-static');
        if (m.default) return m.default as unknown as string;
      } catch {
        // fall through to system ffmpeg
      }
      return 'ffmpeg';
    })();
  }
  return ffmpegBinPromise;
}
const INPUT_SIZE = 384;
const RESIZE_EDGE = 440;
const MAX_VIDEO_FRAMES = 2;
const MAX_THUMBS = 3;
const CLIP_MEAN = [0.48145466, 0.4578275, 0.40821073];
const CLIP_STD = [0.26862954, 0.26130258, 0.27577711];

type OrtSession = {
  run(feeds: Record<string, unknown>): Promise<Record<string, { data: Float32Array; dims: readonly number[] }>>;
  inputNames: readonly string[]; outputNames: readonly string[];
  inputMetadata?: ReadonlyArray<{ name: string; type?: string; shape?: ReadonlyArray<number | string> }>;
  outputMetadata?: ReadonlyArray<{ name: string; type?: string; shape?: ReadonlyArray<number | string> }>;
};

function ffmpeg(args: string[], opts: { input?: Buffer; timeoutMs?: number } = {}): Promise<Buffer> {
  return ffmpegBin().then((bin) => new Promise((resolve, reject) => {
    const child = execFile(
      bin,
      ['-hide_banner', '-loglevel', 'error', ...args],
      { encoding: 'buffer', maxBuffer: 256 * 1024 * 1024, timeout: opts.timeoutMs ?? 30_000 },
      (err, stdout, stderr) => {
        if (err) return reject(new Error(`ffmpeg failed: ${String(stderr).slice(0, 300)}`));
        resolve(stdout as Buffer);
      },
    );
    if (opts.input && child.stdin) {
      child.stdin.write(opts.input);
      child.stdin.end();
    }
  }));
}

/** Run ffmpeg against a temp input file (mp4 demuxing needs a seekable file). */
async function ffmpegOnBytes(bytes: Buffer, ext: string, args: string[], timeoutMs?: number): Promise<Buffer> {
  const tmp = path.join(os.tmpdir(), `mediacheck-${crypto.randomUUID()}.${ext}`);
  fs.writeFileSync(tmp, bytes);
  try {
    return await ffmpeg(['-i', tmp, ...args], { timeoutMs });
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

/** Decode an image or video to square RGB frames: shortest edge 440 (bicubic), centre crop 384. */
async function decodeFrames(bytes: Buffer, kind: 'image' | 'video'): Promise<Buffer[]> {
  const scale = `scale=if(lt(iw\\,ih)\\,${RESIZE_EDGE}\\,-2):if(lt(iw\\,ih)\\,-2\\,${RESIZE_EDGE}):flags=bicubic`;
  const vf =
    kind === 'video'
      ? `fps=1,${scale},crop=${INPUT_SIZE}:${INPUT_SIZE}`
      : `${scale},crop=${INPUT_SIZE}:${INPUT_SIZE}`;
  const limit = kind === 'video' ? MAX_VIDEO_FRAMES : 1;
  const ext = kind === 'video' ? 'mp4' : 'img';
  const raw = await ffmpegOnBytes(bytes, ext, ['-vf', vf, '-frames:v', String(limit), '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1']);
  const frameBytes = INPUT_SIZE * INPUT_SIZE * 3;
  if (raw.length < frameBytes) throw new ModelUnavailable('no_decodable_frames');
  const frames: Buffer[] = [];
  for (let off = 0; off + frameBytes <= raw.length; off += frameBytes) {
    frames.push(raw.subarray(off, off + frameBytes));
  }
  return frames;
}

/** RGB24 HWC bytes -> CHW float32, CLIP mean/std (the pinned revision's preprocessing). */
export function toTensor(frame: Buffer): Float32Array {
  const px = INPUT_SIZE * INPUT_SIZE;
  const data = new Float32Array(3 * px);
  for (let i = 0; i < px; i += 1) {
    for (let c = 0; c < 3; c += 1) {
      data[c * px + i] = (frame[i * 3 + c] / 255 - CLIP_MEAN[c]) / CLIP_STD[c];
    }
  }
  return data;
}

const sigmoid = (v: number) => 1 / (1 + Math.exp(-v));

async function frameToThumb(frame: Buffer): Promise<string> {
  const jpeg = await ffmpeg(
    ['-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${INPUT_SIZE}x${INPUT_SIZE}`, '-i', 'pipe:0', '-vf', 'scale=192:-2', '-frames:v', '1', '-f', 'mjpeg', 'pipe:1'],
    { input: frame },
  );
  return `data:image/jpeg;base64,${jpeg.toString('base64')}`;
}

export function verdictFor(score: number): 'possible_synthetic_lead' | 'no_strong_signal' {
  return score >= MEDIA_CHECK_THRESHOLD ? 'possible_synthetic_lead' : 'no_strong_signal';
}

function unavailable(kind: 'image' | 'video', reason: string, revision: string, started: number): MediaCheckResult {
  return {
    status: 'unavailable',
    kind,
    score: null,
    threshold: MEDIA_CHECK_THRESHOLD,
    verdict_lead: null,
    model: MEDIA_CHECK_MODEL_ID,
    note: reason === 'low_memory'
      ? 'Automated media check skipped on this low-memory host. Human review still required.'
      : 'Automated media check did not run on this file. Human review still required.',
    model_revision: revision,
    duration_ms: Date.now() - started,
    reason,
  };
}

export interface MediaCheckerOptions {
  entry: ModelEntry;
  /** File to load; it must match `file`'s pinned size and digest. */
  modelPath: string;
  file: ModelFileEntry;
  timeoutMs?: number;
  /** Free-memory floor for video decode (bytes). */
  videoMinFreeBytes?: number;
}

/** Builds a checker around one pinned model file. The default one is `mediaCheckEvidence`. */
export function createMediaChecker(opts: MediaCheckerOptions) {
  const timeoutMs = opts.timeoutMs ?? opts.entry.timeout_ms;
  const serial = oneAtATime(2);
  let sessionPromise: Promise<OrtSession> | null = null;

  function loadSession(): Promise<OrtSession> {
    if (!sessionPromise) {
      sessionPromise = (async () => {
        const problem = await verifyModelFile(opts.modelPath, opts.file);
        if (problem) throw new ModelUnavailable(problem);
        const ort = await import('onnxruntime-node');
        const session = (await ort.InferenceSession.create(opts.modelPath, {
          executionProviders: ['cpu'],
          logSeverityLevel: 3,
          intraOpNumThreads: 1,
        })) as unknown as OrtSession;
        const io = opts.entry.io ? checkSessionIo(session, opts.entry.io) : 'io_spec_missing';
        if (io) throw new ModelUnavailable(`model_${io}`);
        return session;
      })();
      // A failed load is retried on the next file (for example once the model has been installed).
      sessionPromise.catch(() => { sessionPromise = null; });
    }
    return sessionPromise;
  }

  async function scoreFrames(frames: Buffer[]): Promise<number[]> {
    const session = await loadSession();
    const ort = await import('onnxruntime-node');
    const scores: number[] = [];
    for (const frame of frames) {
      const tensor = new ort.Tensor('float32', toTensor(frame), [1, 3, INPUT_SIZE, INPUT_SIZE]);
      const out = await session.run({ [session.inputNames[0]]: tensor });
      const logits = out[session.outputNames[0]];
      const value = Number(logits.data[0]);
      if (logits.data.length !== 1 || !Number.isFinite(value)) throw new ModelUnavailable('model_output_invalid');
      scores.push(sigmoid(value));
    }
    return scores;
  }

  /**
   * Score an ingested evidence photo or video. Never throws: any failure
   * returns status 'unavailable' so ingestion and human review proceed.
   */
  async function check(params: { bytes: Uint8Array; mimeType: string }): Promise<MediaCheckResult> {
    const kind = params.mimeType.startsWith('video/') ? 'video' : 'image';
    const started = Date.now();
    const revision = opts.entry.revision;
    const finish = (r: MediaCheckResult) => {
      recordModelRun({ model: opts.entry.id, revision, status: r.status === 'checked' ? 'ok' : 'unavailable', reason: r.reason, duration_ms: r.duration_ms ?? 0 });
      return r;
    };
    try {
      // Free-tier hosts run with little headroom; video decode + the model can
      // OOM the process, which try/catch cannot catch. Skip gracefully instead.
      if (kind === 'video' && os.freemem() < (opts.videoMinFreeBytes ?? 400 * 1024 * 1024)) {
        return finish(unavailable(kind, 'low_memory', revision, started));
      }
      const result = await serial(() => withTimeout((async () => {
        const frames = await decodeFrames(Buffer.from(params.bytes), kind);
        const scores = await scoreFrames(frames);
        return { frames, scores };
      })(), timeoutMs));
      const { frames, scores } = result;
      const score = Math.max(...scores);
      const flaggedIdx = scores
        .map((s, i) => ({ s, i }))
        .filter((x) => x.s >= MEDIA_CHECK_THRESHOLD)
        .sort((a, b) => b.s - a.s)
        .slice(0, MAX_THUMBS)
        .map((x) => x.i);
      const thumbs: string[] = [];
      if (kind === 'video') {
        for (const i of flaggedIdx) thumbs.push(await frameToThumb(frames[i]));
      }
      return finish({
        status: 'checked',
        kind,
        score: Math.round(score * 1000) / 1000,
        threshold: MEDIA_CHECK_THRESHOLD,
        verdict_lead: verdictFor(score),
        model: MEDIA_CHECK_MODEL_ID,
        frames_checked: scores.length,
        flagged_frames: flaggedIdx.length,
        ...(thumbs.length ? { flagged_thumbs: thumbs } : {}),
        note: verdictFor(score) === 'possible_synthetic_lead' ? MEDIA_CHECK_LEAD_NOTE : MEDIA_CHECK_CLEAN_NOTE,
        model_revision: revision,
        duration_ms: Date.now() - started,
      });
    } catch (e) {
      const reason = e instanceof ModelUnavailable ? e.reason : /ffmpeg/i.test(String((e as Error)?.message)) ? 'decode_failed' : 'model_error';
      return finish(unavailable(kind, reason, revision, started));
    }
  }

  return { check, scoreFrames };
}

let defaultChecker: ReturnType<typeof createMediaChecker> | null = null;
function checker() {
  if (!defaultChecker) {
    const entry = modelEntry('deepfakedet-vit-fp32');
    const file = entry.files[0];
    // MEDIA_CHECK_MODEL_PATH may move the file, but it must still be the pinned file.
    defaultChecker = createMediaChecker({ entry, file, modelPath: process.env.MEDIA_CHECK_MODEL_PATH || defaultModelPath(file) });
  }
  return defaultChecker;
}

/**
 * Score an ingested evidence photo or video. Never throws: any failure
 * returns status 'unavailable' so ingestion and human review proceed.
 */
export function mediaCheckEvidence(params: { bytes: Uint8Array; mimeType: string }): Promise<MediaCheckResult> {
  try {
    return checker().check(params);
  } catch {
    return Promise.resolve(unavailable(params.mimeType.startsWith('video/') ? 'video' : 'image', 'manifest_unreadable', 'unknown', Date.now()));
  }
}
