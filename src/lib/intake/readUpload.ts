import { decodeClaimsBytes } from '../engine/fileText';
// Reads a chosen claims file in the browser without mangling text. CSV bytes are decoded as UTF-8 (a leading
// byte-order mark is dropped); other formats are sent as base64. Kept free of DOM types so it can be tested in Node.

/** Text of a CSV export: UTF-8 (with or without a BOM), UTF-16, or Windows-1252 from older Excel. */
export function decodeCsvBytes(bytes: Uint8Array): string {
  return decodeClaimsBytes(bytes).text;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(bin);
}

/** Data rows in a CSV: non-empty lines after the header line. */
export function countCsvRows(text: string): number {
  const lines = text.split(/\r\n|\n|\r/).filter((l) => l.trim() !== '');
  return Math.max(0, lines.length - 1);
}

export const isCsvName = (name: string): boolean => /\.csv$/i.test(name);
export const isExcelName = (name: string): boolean => /\.(xlsx|xlsm)$/i.test(name);

export interface ReadStepFailure { step: string; name: string; message: string }
export class ChosenFileReadError extends Error {
  failures: ReadStepFailure[];
  constructor(failures: ReadStepFailure[]) {
    const f = failures[0];
    super(`step "${f.step}" threw ${f.name}: ${f.message}`);
    this.name = 'ChosenFileReadError';
    this.failures = failures;
  }
}

/**
 * The one reader for a chosen claims file, used by Intake and by the leakage page. It reads the file once with
 * arrayBuffer(); only if that throws does it try FileReader and then text(), one after the other. If every step
 * fails it throws a ChosenFileReadError that names each step and the error it raised, and logs it to the console.
 */
export async function readChosenFileBytes(f: Blob & { name?: string }): Promise<Uint8Array> {
  const failures: ReadStepFailure[] = [];
  const note = (step: string, e: unknown) => failures.push({ step, name: (e as Error)?.name || 'Error', message: (e as Error)?.message || String(e) });
  try { return new Uint8Array(await f.arrayBuffer()); } catch (e) { note('Blob.arrayBuffer', e); }
  try {
    const buf = await new Promise<ArrayBuffer>((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(r.result as ArrayBuffer);
      r.onerror = () => rej(r.error || new Error('FileReader failed'));
      r.readAsArrayBuffer(f);
    });
    return new Uint8Array(buf);
  } catch (e) { note('FileReader.readAsArrayBuffer', e); }
  try { return new TextEncoder().encode(await f.text()); } catch (e) { note('Blob.text', e); }
  const err = new ChosenFileReadError(failures);
  try { console.error('ClaimTrace file read failed', { file: f.name, size: (f as Blob).size, failures }); } catch { /* no console */ }
  throw err;
}

/** One-line description of a failed read for an on-screen banner. */
export function describeReadFailure(e: unknown): string {
  if (e instanceof ChosenFileReadError) return e.failures.map((x) => `${x.step}: ${x.name}: ${x.message}`).join(' | ');
  return `${(e as Error)?.name || 'Error'}: ${(e as Error)?.message || String(e)}`;
}

/**
 * Reads the file chosen in an input. The first attempt starts at once, on the File the event handed over. If it fails
 * (some tools stage the file a moment after the events fire, so the first File can be empty or unreadable), the file is
 * fetched again from input.files after 400 ms and after 1.5 s and read again. Every attempt logs its size to the console.
 */
export async function readChosenInput(input: { files: FileList | null }, first: Blob & { name?: string }): Promise<Uint8Array> {
  const waits = [0, 400, 1100];
  let lastErr: unknown;
  for (let n = 0; n < waits.length; n++) {
    if (waits[n]) await new Promise((r) => setTimeout(r, waits[n]));
    const f = n === 0 ? first : (input.files?.[0] as (Blob & { name?: string }) | undefined);
    if (!f) { lastErr = new Error('the browser no longer holds the chosen file'); continue; }
    try { console.info('ClaimTrace file read attempt', { attempt: n + 1, file: f.name, size: f.size, lastModified: (f as File).lastModified }); } catch { /* no console */ }
    try {
      const bytes = await readChosenFileBytes(f);
      if (bytes.length === 0 && f.size === 0 && n < waits.length - 1) { lastErr = new Error('the browser reports the file as empty (0 bytes)'); continue; }
      return bytes;
    } catch (e) { lastErr = e; }
  }
  throw lastErr;
}

/**
 * Request parts for POST /api/leakage/upload: the file goes as the raw body, not JSON or base64, so a
 * 12-month export (100,000+ rows) fits. CSV text is decoded here first (BOM dropped) and sent as UTF-8.
 */
export function lookbackUploadParts(name: string, bytes: Uint8Array): { body: string | Uint8Array; headers: Record<string, string> } {
  const excel = isExcelName(name);
  return {
    body: excel ? bytes : decodeCsvBytes(bytes),
    headers: {
      'Content-Type': excel ? 'application/octet-stream' : 'text/csv; charset=utf-8',
      'X-File-Name': encodeURIComponent(name),
    },
  };
}
