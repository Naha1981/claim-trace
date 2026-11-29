// Browser-side dHash generation for evidence images: decode with canvas and
// hash locally so cross-claim perceptual matching has a hash to compare.
// Nothing leaves the device except the 16-char hash. Sample data only.
import { dHashFromRgba } from './engine/docForensics';

export async function dHashForImageFile(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D is unavailable in this browser.');
  ctx.drawImage(bitmap, 0, 0);
  const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  bitmap.close();
  return dHashFromRgba(width, height, data);
}
