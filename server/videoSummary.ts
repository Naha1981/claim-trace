// Adjuster video summary (approved 5 Dec 2026, "Add video summary"): renders
// the ~30 second per-claim video from buildVideoSummarySpec. Slides are drawn
// with node-canvas (MIT) and encoded with ffmpeg-static; no external calls and
// no audio track. Every frame repeats that leads are not findings. Rendering
// failures degrade to a clear 'unavailable' answer, never a blocked claim.
import { execFile } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import crypto from 'node:crypto';
import express from 'express';
import { fileURLToPath } from 'node:url';
import { dataPath } from './dataPaths';
import { ORIGINAL_REVIEW_ROLES } from './evidenceOriginals';
import { buildVideoSummarySpec, type VideoSummarySlide, type VideoSummarySpec } from '../src/lib/engine/videoSummarySpec';
import type { NahaShieldStore } from './store';
import type { RoleId } from '../src/lib/engine/types';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WIDTH = 540;
const HEIGHT = 960;
const RENDER_TIMEOUT_MS = 120_000;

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

type CanvasLike = {
  getContext(kind: '2d'): CanvasRenderingContext2D;
  toBuffer(mime: 'image/png'): Buffer;
};
type CanvasModule = {
  createCanvas(width: number, height: number): CanvasLike;
  registerFont(src: string, options: { family: string; weight?: string }): void;
  loadImage(src: Buffer): Promise<{ width: number; height: number } & CanvasImageSource>;
};
let canvasPromise: Promise<CanvasModule> | null = null;
function loadCanvas(): Promise<CanvasModule> {
  if (!canvasPromise) {
    canvasPromise = (async () => {
      const mod = (await import('canvas')) as unknown as CanvasModule;
      const fontsDir = path.join(ROOT, 'node_modules', 'dejavu-fonts-ttf', 'ttf');
      mod.registerFont(path.join(fontsDir, 'DejaVuSans.ttf'), { family: 'DejaVu Sans' });
      mod.registerFont(path.join(fontsDir, 'DejaVuSans-Bold.ttf'), { family: 'DejaVu Sans', weight: 'bold' });
      return mod;
    })();
    canvasPromise.catch(() => {
      canvasPromise = null;
    });
  }
  return canvasPromise;
}

const ACCENT: Record<VideoSummarySlide['kind'], string> = {
  title: '#0ea5e9',
  facts: '#38bdf8',
  timeline: '#38bdf8',
  leads: '#f59e0b',
  photo: '#0ea5e9',
  closing: '#0ea5e9',
};

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth || !current) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

async function renderSlidePng(canvas: CanvasModule, slide: VideoSummarySlide, photo?: Buffer): Promise<Buffer> {
  const cv = canvas.createCanvas(WIDTH, HEIGHT);
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  ctx.fillStyle = ACCENT[slide.kind];
  ctx.fillRect(0, 0, WIDTH, 10);

  let cursorY = 90;
  if (slide.photoEvidenceId && photo) {
    const img = await canvas.loadImage(photo);
    const maxH = 620;
    const scale = Math.min(WIDTH / img.width, maxH / img.height, 1.5);
    const w = img.width * scale;
    const h = img.height * scale;
    ctx.drawImage(img, (WIDTH - w) / 2, cursorY, w, h);
    cursorY += h + 46;
  }

  ctx.fillStyle = '#f1f5f9';
  ctx.font = 'bold 34px "DejaVu Sans"';
  for (const line of wrapLines(ctx, slide.heading, WIDTH - 80)) {
    ctx.fillText(line, 40, cursorY);
    cursorY += 46;
  }
  cursorY += 12;
  ctx.font = '26px "DejaVu Sans"';
  ctx.fillStyle = '#94a3b8';
  for (const raw of slide.lines) {
    for (const line of wrapLines(ctx, raw, WIDTH - 80)) {
      if (cursorY > HEIGHT - 90) break;
      ctx.fillText(line, 40, cursorY);
      cursorY += 38;
    }
  }

  ctx.font = '18px "DejaVu Sans"';
  ctx.fillStyle = '#64748b';
  ctx.fillText('Leads, not findings. A person decides.', 40, HEIGHT - 40);
  return cv.toBuffer('image/png');
}

function ffmpeg(args: string[], timeoutMs: number): Promise<void> {
  return ffmpegBin().then(
    (bin) =>
      new Promise((resolve, reject) => {
        execFile(bin, ['-hide_banner', '-loglevel', 'error', ...args], { timeout: timeoutMs }, (err, _stdout, stderr) => {
          if (err) return reject(new Error(`ffmpeg failed: ${String(stderr).slice(0, 300)}`));
          resolve();
        });
      }),
  );
}

async function renderVideoSummary(
  spec: VideoSummarySpec,
  readPhoto: (evidenceId: string) => Promise<Buffer>,
  outPath: string,
): Promise<void> {
  const canvas = await loadCanvas();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'claim-video-'));
  try {
    const list: string[] = [];
    for (let i = 0; i < spec.slides.length; i++) {
      const slide = spec.slides[i];
      const photo = slide.photoEvidenceId ? await readPhoto(slide.photoEvidenceId) : undefined;
      const png = await renderSlidePng(canvas, slide, photo);
      const file = path.join(dir, `slide-${String(i).padStart(3, '0')}.png`);
      fs.writeFileSync(file, png);
      list.push(`file '${file}'`, `duration ${slide.seconds}`);
    }
    // Concat demuxer quirk: the last file must repeat for its duration to count.
    list.push(`file '${path.join(dir, `slide-${String(spec.slides.length - 1).padStart(3, '0')}.png`)}'`);
    const listPath = path.join(dir, 'list.txt');
    fs.writeFileSync(listPath, list.join('\n'));
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    await ffmpeg(
      ['-y', '-f', 'concat', '-safe', '0', '-i', listPath, '-vf', 'fps=24,format=yuv420p', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '30', '-movflags', '+faststart', outPath],
      RENDER_TIMEOUT_MS,
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function summaryPath(claimId: string, key: string): string {
  const safe = claimId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60);
  return dataPath('video-summaries', `${safe}-${key.slice(0, 16)}.mp4`);
}

export function videoSummaryRoutes(
  getStore: () => NahaShieldStore,
  actor: (req: express.Request) => { role: RoleId; userId: string },
): express.Router {
  const r = express.Router();

  r.post('/:claimId/video-summary', async (req, res) => {
    const a = actor(req);
    if (!ORIGINAL_REVIEW_ROLES.has(a.role)) {
      res.status(403).json({ error: 'Video summary needs an authorized evidence-review role.' });
      return;
    }
    const store = getStore();
    const snap = store.getSnapshot();
    const claim = snap.claims_preview.find((c) => c.claim_id === String(req.params.claimId));
    if (!claim) {
      res.status(404).json({ error: 'Unknown claim reference.' });
      return;
    }
    const spec = buildVideoSummarySpec(claim, snap.evidence_items);
    const key = crypto.createHash('sha256').update(JSON.stringify(spec)).digest('hex');
    const outPath = summaryPath(claim.claim_id, key);
    let cached = fs.existsSync(outPath);
    try {
      if (!cached) {
        await renderVideoSummary(spec, async (id) => (await store.readEvidenceOriginal(id)).bytes, outPath);
        const dir = path.dirname(outPath);
        for (const old of fs.readdirSync(dir)) {
          if (old.startsWith(`${path.basename(outPath).slice(0, 60)}-`) && old !== path.basename(outPath)) {
            fs.rmSync(path.join(dir, old), { force: true });
          }
        }
      }
    } catch (error) {
      res.status(503).json({ error: `Video summary rendering is not available on this workspace. ${error instanceof Error ? error.message : ''}`.trim() });
      return;
    }
    await store.logAudit({
      actor_role: a.role,
      actor_id: a.userId,
      action: 'CLAIM_VIDEO_SUMMARY_GENERATED',
      object_type: 'claim',
      object_id: claim.claim_id,
      details: { seconds: spec.total_seconds, slides: spec.slides.length, cached },
    });
    res.json({
      ok: true,
      video: {
        url: `/api/claims/${encodeURIComponent(claim.claim_id)}/video-summary.mp4`,
        seconds: spec.total_seconds,
        slides: spec.slides.length,
        cached,
        generated_at: new Date().toISOString(),
      },
    });
  });

  r.get('/:claimId/video-summary.mp4', (req, res) => {
    const a = actor(req);
    if (!ORIGINAL_REVIEW_ROLES.has(a.role)) {
      res.status(403).json({ error: 'Video summary needs an authorized evidence-review role.' });
      return;
    }
    const safe = String(req.params.claimId).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60);
    const dir = dataPath('video-summaries');
    const match = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.startsWith(`${safe}-`)).sort().pop() : undefined;
    if (!match) {
      res.status(404).json({ error: 'No video summary has been made for this claim yet.' });
      return;
    }
    res.type('video/mp4');
    res.sendFile(path.join(dir, match));
  });

  return r;
}
