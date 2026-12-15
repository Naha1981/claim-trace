// Large libraries that only one action needs (a PDF export, reading an Excel or zip file) are loaded the
// first time that action runs, not when the server starts. Each one costs 15–30 MB of memory once loaded;
// keeping them out of start-up is part of fitting a 512 MB host (see docs/MEMORY.md).
// createRequire keeps the callers synchronous, so no function signature changes. Node caches each module
// after the first load, so later calls are as fast as a normal import.
import { createRequire } from 'node:module';
import type { jsPDF as JsPdf } from 'jspdf';
import type ExcelJSType from 'exceljs';
import type AdmZipType from 'adm-zip';
import type autoTableType from 'jspdf-autotable';

const load = createRequire(import.meta.url);

export const lazyJsPdf = (): typeof JsPdf => (load('jspdf') as { jsPDF: typeof JsPdf }).jsPDF;
export const lazyAutoTable = (): typeof autoTableType => (load('jspdf-autotable') as { default: typeof autoTableType }).default;
export const lazyExcelJs = (): typeof ExcelJSType => load('exceljs') as typeof ExcelJSType;
export const lazyAdmZip = (): typeof AdmZipType => load('adm-zip') as typeof AdmZipType;
