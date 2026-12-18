// Installs the pinned CommunityForensics-DeepfakeDet-ViT FP32 ONNX model (MIT licence) to
// models/deepfakedet-vit-fp32.onnx. Kept for existing instructions; the work is done by
// scripts/fetch-models.mjs, which pins the revision, checks the SHA-256 and writes atomically.
// On Render, set CLAIMTRACE_MEDIA_MODEL_INSTALL=true and `npm run build` installs it.
import { readManifest, installModel } from './fetch-models.mjs';

const model = readManifest().models.find((m) => m.id === 'deepfakedet-vit-fp32');
try {
  await installModel(model);
} catch (e) {
  console.error(`media-check model not installed: ${e.message}`);
  process.exitCode = 1;
}
