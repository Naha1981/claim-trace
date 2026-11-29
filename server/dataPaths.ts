import path from 'node:path';

/** One explicit persistent-volume root; browser tests use their own directory. */
export function dataPath(...parts: string[]): string {
  return path.resolve(process.env.NAHASHIELD_DATA_DIR || path.join(process.cwd(), '.data'), ...parts);
}
