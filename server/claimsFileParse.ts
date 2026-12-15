import type ExcelJS from 'exceljs';
import { lazyAdmZip, lazyExcelJs } from './lazyModules';

// Reads insurer Excel exports (.xlsx / .xlsm) into plain header + row records
// for claimsFileIngest. In-memory only; the workbook is discarded after use.

const MAX_ROWS = 150_000;

function cellText(cell: ExcelJS.Cell): string {
  const v = cell.value;
  if (v == null) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object') {
    // Rich text, formula results and hyperlinks: use the rendered text.
    return String(cell.text ?? '').trim();
  }
  return String(v).trim();
}

export type ParsedSheet = {
  sheet_name: string;
  source_rows: number[];
  ignored_sheets: string[];
  headers: string[];
  rows: Array<Record<string, string>>;
};

export async function rowsFromXlsx(buffer: Buffer, sheetName?: string): Promise<ParsedSheet> {
  // Bound central-directory sizes before ExcelJS decompresses XML.
  const entries = new (lazyAdmZip())(buffer).getEntries();
  if (entries.length > 2048 || entries.reduce((n, entry) => n + entry.header.size, 0) > 512 * 1024 * 1024 || entries.some(entry => entry.header.size > 256 * 1024 * 1024 || (entry.header.size > 1024 * 1024 && entry.header.size / Math.max(1, entry.header.compressedSize) > 1000))) throw Error('Workbook archive exceeds safe expanded-size or entry limits.');
  const workbook = new (lazyExcelJs().Workbook)();
  await workbook.xlsx.load(buffer as unknown as ExcelJS.Buffer);
  const sheet = sheetName
    ? workbook.getWorksheet(sheetName)
    : workbook.worksheets.find((w) => w.actualRowCount > 0);
  if (!sheet) throw new Error('No sheet with data found in this workbook');

  // Header row: the first row with at least two non-empty cells, so exports
  // with a title banner above the table still read correctly.
  let headerRowNumber = 0;
  let headers: string[] = [];
  sheet.eachRow({ includeEmpty: false }, (row, n) => {
    if (headerRowNumber) return;
    const cells: string[] = [];
    row.eachCell({ includeEmpty: true }, (cell) => cells.push(cellText(cell)));
    const nonEmpty = cells.filter((c) => c !== '');
    if (nonEmpty.length >= 2) {
      headerRowNumber = n;
      headers = cells;
    }
  });
  if (!headerRowNumber) throw new Error(`No header row found on sheet "${sheet.name}"`);

  const namedHeaders = headers.filter(Boolean);
  if (headers.some(h => !h) || new Set(namedHeaders.map(h => h.toLowerCase())).size !== namedHeaders.length || headers.length > 256) throw Error('Workbook headers must be unique and nonempty, with at most 256 columns.');
  const rows: Array<Record<string, string>> = [];
  const source_rows: number[] = [];
  sheet.eachRow({ includeEmpty: false }, (row, n) => {
    if (n <= headerRowNumber) return;
    if (row.cellCount > headers.length && row.values && Array.from({ length: row.cellCount - headers.length }, (_, i) => cellText(row.getCell(headers.length + i + 1))).some(Boolean)) throw Error('Workbook record contains data outside the mapped header. No fields discarded.');
    const rec: Record<string, string> = {};
    let any = false;
    headers.forEach((h, i) => {
      if (!h) return;
      const value = cellText(row.getCell(i + 1));
      rec[h] = value;
      if (value !== '') any = true;
    });
    if (any) {
      if (rows.length >= MAX_ROWS) throw Error('Workbook exceeds 150000 source records. No truncated analysis was performed.');
      rows.push(rec); source_rows.push(n);
    }
  });

  return { sheet_name: sheet.name, source_rows, ignored_sheets: workbook.worksheets.filter(w => w !== sheet && w.actualRowCount > 0).map(w => w.name), headers: headers.filter(Boolean), rows };
}
