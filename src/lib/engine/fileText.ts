// Turns the bytes of an insurer export into text the CSV reader understands.
// Real exports are not always UTF-8 with commas: Excel on a South African
// machine often saves Windows-1252 text with semicolons, and "Unicode text"
// exports are UTF-16 with tabs.

export type DecodedText = { text: string; encoding: 'utf-8' | 'utf-16le' | 'utf-16be' | 'windows-1252' };

export function decodeClaimsBytes(bytes: Uint8Array): DecodedText {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return { text: new TextDecoder('utf-16le').decode(bytes.subarray(2)), encoding: 'utf-16le' };
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return { text: new TextDecoder('utf-16be').decode(bytes.subarray(2)), encoding: 'utf-16be' };
  const body = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? bytes.subarray(3) : bytes;
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(body), encoding: 'utf-8' };
  } catch {
    return { text: new TextDecoder('windows-1252').decode(body), encoding: 'windows-1252' };
  }
}

const CANDIDATES = [',', ';', '\t', '|'] as const;

/** The field separator used on the header line (quotes respected). Defaults to a comma. */
export function detectDelimiter(text: string): string {
  const start = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  let end = start;
  let inQuotes = false;
  while (end < text.length) {
    const ch = text[end];
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes && (ch === '\n' || ch === '\r')) break;
    end++;
  }
  const header = text.slice(start, end).replace(/"[^"]*"/g, '');
  let best = ',';
  let bestCount = 0;
  for (const d of CANDIDATES) {
    const count = header.split(d).length - 1;
    if (count > bestCount) { best = d; bestCount = count; }
  }
  return best;
}
