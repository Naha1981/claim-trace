// Reads a chosen claims file in the browser without mangling text. CSV bytes are decoded as UTF-8 (a leading
// byte-order mark is dropped); other formats are sent as base64. Kept free of DOM types so it can be tested in Node.

export function decodeCsvBytes(bytes: Uint8Array): string {
  let text = new TextDecoder('utf-8').decode(bytes);
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  return text;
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
