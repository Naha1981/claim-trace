// One CSV cell for exports people open in Excel, Google Sheets or LibreOffice (Phase 2 F-23).
// Text that starts with = + - @ (also full-width, or after leading spaces/control characters), or
// with a tab or line break, is read by spreadsheets as a formula. So a claim reference such as
// =HYPERLINK(...) in an uploaded file could run when a board pack is opened. Such text gets a
// leading apostrophe, which spreadsheets show as plain text. Real numbers (for example -120.50)
// are left as numbers. Same rule as reviewCsvCell in src/components/reviewCsv.ts.
export function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value);
  if (typeof value !== 'number' && (/^[\s\u0000-\u001f\u007f]*[=+\-@＝＋－＠]/u.test(text) || /^[\s\u0000-\u001f\u007f]*[\t\r\n]/u.test(text))) text = "'" + text;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** A whole CSV row. */
export const csvRow = (cells: unknown[]): string => cells.map(csvCell).join(',');
