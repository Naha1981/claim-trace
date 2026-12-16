// Phase 2 F-28: uploaded file content sent as base64 is checked before it is decoded.
// Node's Buffer.from(x, 'base64') silently skips characters that are not base64, so a damaged
// upload used to come out as a few stray bytes and was then reported as "a header line but no
// claim rows", which sent people looking in the wrong place.

/** The decoded bytes, or null when the text is not valid base64 (standard or URL-safe alphabet;
 *  line breaks and spaces are allowed, as some encoders wrap lines). */
export function strictBase64(text: string): Buffer | null {
  const s = text.replace(/[\s]+/g, '');
  if (!s) return Buffer.alloc(0);
  if (!/^[A-Za-z0-9+/_-]+={0,2}$/.test(s)) return null;
  const body = s.replace(/=+$/, '');
  if (body.length % 4 === 1) return null; // no whole byte can end there
  if (s.includes('=') && s.length % 4 !== 0) return null; // padded text must be a multiple of 4
  return Buffer.from(body.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
}

export const BAD_BASE64 = { error: 'The file could not be read: it arrived damaged or was not sent as a file. Nothing was added. Pick the file again.', code: 'FILE_NOT_DECODED' } as const;
