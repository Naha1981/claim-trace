import { mapHeaders, CANONICAL_COLUMNS } from '../src/lib/engine/claimsFileIngest';

// Reads claims tables out of PDF exports and scanned documents.
// Digital PDFs: text extraction with the bundled pdfjs-dist (open source).
// Scans and photos: OCR with tesseract.js (open source), loaded lazily so the
// server never depends on it at startup. Table reading is best-effort: the
// File check card shows exactly which columns were understood, so a misread
// table is visible before any finding is trusted.

// Turns extracted text lines into header + row records. A line becomes the
// header when at least two of its cells are recognisable claim columns; the
// rows after it are the claims.
export function tableTextToRows(text: string): { headers: string[]; rows: Array<Record<string, string>> } {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const splitLine = (line: string): string[] => {
    // Cells are separated by pipes, tabs or runs of 2+ spaces. A plain CSV
    // line (single spaces inside values, commas between cells) also works.
    if (line.includes('|')) return line.split('|').map((c) => c.trim());
    if (line.includes('\t')) return line.split('\t').map((c) => c.trim());
    if (/\s{2,}/.test(line)) return line.split(/\s{2,}/).map((c) => c.trim());
    if (line.includes(',')) return line.split(',').map((c) => c.trim());
    return [line];
  };
  let headers: string[] | null = null;
  const rows: Array<Record<string, string>> = [];
  for (const line of lines) {
    const cells = splitLine(line);
    if (!headers) {
      if (cells.length >= 2) {
        const mapping = mapHeaders(cells);
        if (Object.keys(mapping.matched).length >= 2 && mapping.matched.claim_ref) {
          headers = cells;
        }
      }
      continue;
    }
    const rec: Record<string, string> = {};
    let any = false;
    headers.forEach((h, i) => {
      const v = (cells[i] ?? '').trim();
      if (h) rec[h] = v;
      if (v) any = true;
    });
    if (any && cells.length >= 2) rows.push(rec);
  }
  if (!headers) throw new Error('No claims table found in this document. A table with a claim number column is needed.');
  return { headers, rows };
}

type PdfTextItem = { x: number; y: number; h: number; str: string };

/** Cluster items into reading lines by baseline proximity (tolerance from the
 * median item height, so a value sitting a few points off its label's
 * baseline — the usual table-cell offset — still lands on the label's line). */
function clusterBaselines(items: PdfTextItem[], tol: number): PdfTextItem[][] {
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const lines: PdfTextItem[][] = [];
  for (const it of sorted) {
    const cur = lines[lines.length - 1];
    const refY = cur ? cur.reduce((sum, i) => sum + i.y, 0) / cur.length : it.y;
    if (cur && Math.abs(it.y - refY) <= tol) cur.push(it);
    else lines.push([it]);
  }
  for (const line of lines) line.sort((a, b) => a.x - b.x);
  return lines;
}

const baselineOf = (line: PdfTextItem[]): number => line.reduce((sum, i) => sum + i.y, 0) / Math.max(1, line.length);
const lineTextOf = (line: PdfTextItem[]): string => line.map((i) => i.str.trim()).join('  ');

/**
 * Reading lines for one page, by column position — not by raw line order.
 * Two-column forms (labels left, values right) often offset the value column
 * by a few points, so a plain y-grouping emits every label first and every
 * value later, and a label-driven reader then pairs each label with the NEXT
 * label. When the page's item starts form two clear columns and most
 * baseline-lines hold items from only one column, pair each left line with
 * the nearest right line on (nearly) the same baseline and emit them as one
 * "label  value" line. Pages whose lines already span columns (statements,
 * tables, single-column letters) keep the plain baseline reading.
 */
function pageReadingLines(items: PdfTextItem[]): string[] {
  if (!items.length) return [];
  const heights = items.map((i) => i.h).filter((h) => h > 0).sort((a, b) => a - b);
  const medH = heights.length ? heights[Math.floor(heights.length / 2)] : 10;
  const tol = Math.max(2, medH * 0.45);
  const global = clusterBaselines(items, tol);
  const starts = [...new Set(items.map((i) => Math.round(i.x)))].sort((a, b) => a - b);
  let gutter: number | undefined;
  let bestGap = 30;
  for (let i = 0; i < starts.length - 1; i++) {
    const gap = starts[i + 1] - starts[i];
    const leftCount = items.filter((it) => Math.round(it.x) <= starts[i]).length;
    if (gap > bestGap && leftCount >= 4 && items.length - leftCount >= 4) {
      bestGap = gap;
      gutter = (starts[i] + starts[i + 1]) / 2;
    }
  }
  if (gutter === undefined) return global.map(lineTextOf);
  const singleColumn = global.filter((l) => !l.some((i) => i.x >= gutter!) || !l.some((i) => i.x < gutter!)).length;
  if (singleColumn / global.length < 0.6) return global.map(lineTextOf);
  const left = clusterBaselines(items.filter((i) => i.x < gutter!), tol);
  const right = clusterBaselines(items.filter((i) => i.x >= gutter!), tol);
  const gaps: number[] = [];
  for (let i = 1; i < left.length; i++) gaps.push(Math.abs(baselineOf(left[i - 1]) - baselineOf(left[i])));
  const medGap = gaps.length ? [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 2)] : 14;
  const band = Math.max(6, medGap * 0.7);
  const used = new Set<number>();
  const out: Array<{ y: number; text: string }> = [];
  for (const l of left) {
    const y = baselineOf(l);
    let best = -1;
    let bestD = Number.POSITIVE_INFINITY;
    right.forEach((r, ri) => {
      if (used.has(ri)) return;
      const d = Math.abs(baselineOf(r) - y);
      if (d < bestD) { bestD = d; best = ri; }
    });
    if (best >= 0 && bestD <= band) {
      used.add(best);
      out.push({ y, text: `${lineTextOf(l)}  ${lineTextOf(right[best])}` });
    } else {
      out.push({ y, text: lineTextOf(l) });
    }
  }
  right.forEach((r, ri) => { if (!used.has(ri)) out.push({ y: baselineOf(r), text: lineTextOf(r) }); });
  out.sort((a, b) => b.y - a.y);
  return out.map((o) => o.text);
}

/** Text per page, in page order — page boundaries matter for checks like per-page serials. */
export async function pdfToTextPages(buffer: Buffer, maxPages?: number): Promise<string[]> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: true,
    disableFontFace: true,
  });
  const doc = await loadingTask.promise;
  if (maxPages !== undefined && doc.numPages > maxPages) { await loadingTask.destroy(); throw Error('PDF_PAGE_LIMIT'); }
  const pages: string[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    const items: PdfTextItem[] = [];
    for (const item of content.items) {
      if (!('str' in item) || !item.str.trim()) continue;
      const transform = (item as { transform: number[] }).transform;
      items.push({
        x: transform[4],
        y: transform[5],
        h: Math.abs(transform[3]) || (item as { height?: number }).height || 10,
        str: item.str,
      });
    }
    pages.push(pageReadingLines(items).join('\n'));
  }
  await loadingTask.destroy();
  return pages;
}

export async function pdfToText(buffer: Buffer, maxPages?: number): Promise<string> {
  return (await pdfToTextPages(buffer, maxPages)).join('\n');
}

/**
 * One real extraction pass over a PDF, with the counts a reader needs to say
 * honestly what happened: how many pages were read, how many non-whitespace
 * characters came out of each, and whether any page carried readable text
 * (a run of more than 40). Extraction failures throw — callers report the
 * error itself; nothing here infers why a page yielded no text.
 */
export async function extractPdfText(buffer: Buffer, maxPages?: number): Promise<{
  pages: string[];
  charsPerPage: number[];
  totalChars: number;
  readable: boolean;
}> {
  const pages = await pdfToTextPages(buffer, maxPages);
  const charsPerPage = pages.map((p) => p.replace(/\s/g, '').length);
  const totalChars = charsPerPage.reduce((a, b) => a + b, 0);
  return { pages, charsPerPage, totalChars, readable: charsPerPage.some((c) => c > 40) };
}

// Rebuilds table columns from word coordinates: OCR gives every word a
// position, and a gap clearly wider than normal word spacing marks a new
// column. Cells are joined with 3 spaces so tableTextToRows can split them.
// Best-effort: the File check card shows exactly which columns were read, so
// a misread table is visible before any finding is trusted.
export function tsvToColumnText(tsv: string): string {
  type Word = { top: number; left: number; width: number; text: string };
  const lines = new Map<string, Word[]>();
  for (const raw of tsv.split('\n').slice(1)) {
    const f = raw.split('\t');
    if (f.length < 12 || f[0] !== '5') continue; // level 5 = word
    const text = f[11].trim();
    if (!text) continue;
    const key = `${f[2]}-${f[3]}-${f[4]}`; // block-par-line
    if (!lines.has(key)) lines.set(key, []);
    lines.get(key)!.push({ top: Number(f[7]), left: Number(f[6]), width: Number(f[8]), text });
  }
  const groups = [...lines.values()].map((ws) => ws.sort((a, b) => a.left - b.left));
  groups.sort((a, b) => Math.min(...a.map((w) => w.top)) - Math.min(...b.map((w) => w.top)));
  const gaps: number[] = [];
  for (const ws of groups) {
    for (let i = 1; i < ws.length; i++) gaps.push(ws[i].left - (ws[i - 1].left + ws[i - 1].width));
  }
  const positive = gaps.filter((g) => g > 0).sort((a, b) => a - b);
  // Typical word spacing is the first quartile; a column gap is clearly wider.
  const q1 = positive.length ? positive[Math.floor(positive.length / 4)] : 8;
  const columnGap = Math.max(q1 * 2.5, 30);
  return groups
    .map((ws) => {
      const cells: string[] = [ws[0].text];
      for (let i = 1; i < ws.length; i++) {
        const gap = ws[i].left - (ws[i - 1].left + ws[i - 1].width);
        if (gap > columnGap) cells.push(ws[i].text);
        else cells[cells.length - 1] += ' ' + ws[i].text;
      }
      return cells.join('   ');
    })
    .join('\n');
}

export async function ocrImageToText(buffer: Buffer): Promise<string> {
  const { createWorker } = await import('tesseract.js');
  const worker = await createWorker('eng');
  try {
    const result = await worker.recognize(buffer, {}, { tsv: true });
    const tsv = (result.data as { tsv?: string }).tsv;
    if (tsv) return tsvToColumnText(tsv);
    return result.data.text;
  } finally {
    await worker.terminate();
  }
}

export type DocumentParseResult = {
  kind: 'pdf-text' | 'pdf-scan' | 'image-ocr';
  headers: string[];
  rows: Array<Record<string, string>>;
  pages_or_engine: string;
};

export async function documentToRows(buffer: Buffer, fileName: string): Promise<DocumentParseResult> {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.pdf')) {
    let extracted: Awaited<ReturnType<typeof extractPdfText>>;
    try {
      extracted = await extractPdfText(buffer);
    } catch (e) {
      // Report the extraction error itself; never guess at why it failed.
      throw new Error(`This PDF could not be read: ${(e as Error).message}`);
    }
    const text = extracted.pages.join('\n');
    try {
      const table = tableTextToRows(text);
      return { kind: 'pdf-text', ...table, pages_or_engine: 'pdfjs text layer' };
    } catch {
      // Two different failures must not share one message: extraction that
      // returned nothing on every page, and an ordinary readable document
      // (death certificate, statement, invoice) that is not a claims table.
      if (!extracted.readable) {
        throw new Error(`This PDF has no readable text layer: extraction returned no text on any of the ${extracted.pages.length} page(s) read (${extracted.totalChars} characters in total). If the pages are photographed or scanned images, upload them as image files (PNG/JPG) so OCR can read them.`);
      }
      throw new Error(`This PDF's text was read (${extracted.totalChars} characters), but it is not a claims table: no claim reference column was found. Upload a claims table (CSV, Excel, or a PDF table with a claim number column), or use Document forensics / the claim pack check for a single claim document.`);
    }
  }
  if (/\.(png|jpe?g|webp|bmp|gif|tiff?)$/.test(lower)) {
    const text = await ocrImageToText(buffer);
    const table = tableTextToRows(text);
    return { kind: 'image-ocr', ...table, pages_or_engine: 'tesseract OCR' };
  }
  throw new Error('Supported documents: PDF, PNG, JPG, WEBP, TIFF.');
}
