// Downloads the CommunityForensics-DeepfakeDet-ViT FP32 ONNX model (MIT licence)
// if it is not already present. Used by the Docker build; locally you can copy
// the file to models/deepfakedet-vit-fp32.onnx instead.
import fs from 'node:fs';
import path from 'node:path';

const MODEL_URL = 'https://huggingface.co/buildborderless/CommunityForensics-DeepfakeDet-ViT/resolve/main/onnx/model.onnx';
const DEST = path.resolve('models', 'deepfakedet-vit-fp32.onnx');

if (fs.existsSync(DEST)) {
  console.log('media-check model already present, skipping download');
  process.exit(0);
}
fs.mkdirSync(path.dirname(DEST), { recursive: true });
const res = await fetch(MODEL_URL, { redirect: 'follow' });
if (!res.ok) throw new Error(`model download failed: HTTP ${res.status}`);
fs.writeFileSync(DEST, Buffer.from(await res.arrayBuffer()));
console.log(`media-check model downloaded (${fs.statSync(DEST).size} bytes)`);
