// ClaimTrace Assistant register checks (Phase E): a PERSON checks a register; the app records it.
//
// None of the six registers permits automated searching (owner, 13 Dec), so nothing automated
// ever touches a register. The flow is:
//   1. The check card opens the register's public page in the person's OWN browser (a normal link).
//      ClaimTrace logs who opened which register, and when.
//   2. The person searches the register themselves.
//   3. The person records the result on the card: Found, Not found or Can't tell, with the page
//      they searched and a screenshot they took. ClaimTrace logs the page, the time and the
//      screenshot's fingerprint, and keeps the screenshot in that insurer's own storage.
//   4. If the register's page looks different (the search moved, a new step, no results shown),
//      the person reports "Page looks different". Then "Not found" cannot be recorded on that card,
//      and the register is paused for everyone (no "Not found" on any of its cards) until
//      Forensics or Compliance re-checks it and switches it back on.
// The rules live here, apart from the screens, so each has a plain unit test.
import { APPROVED_LOOKUP_SITES, isApprovedLookupHost, type LookupSite } from './allowlist';

/** Screenshots: PNG or JPEG only, recognised by their first bytes, at most 3 MB. */
export const SHOT_LIMITS = Object.freeze({ maxBytes: 3 * 1024 * 1024 });

export interface UrlVerdict { ok: boolean; code?: 'BAD_URL' | 'NOT_HTTPS' | 'NOT_ON_LIST' | 'CREDENTIALS_IN_URL' | 'OTHER_REGISTER'; host?: string; site?: LookupSite['id'] }

/** The page a person says they searched must be on that register's own approved hosts (HTTPS, port 443). */
export function checkRegisterPage(raw: string, register: LookupSite['id']): UrlVerdict {
  let u: URL;
  try { u = new URL(String(raw)); } catch { return { ok: false, code: 'BAD_URL' }; }
  const host = u.hostname.toLowerCase().replace(/\.$/, '');
  if (u.protocol !== 'https:') return { ok: false, code: 'NOT_HTTPS', host };
  if (u.username || u.password) return { ok: false, code: 'CREDENTIALS_IN_URL', host };
  const port = u.port ? Number(u.port) : 443;
  if (!isApprovedLookupHost(host, port)) return { ok: false, code: 'NOT_ON_LIST', host };
  const site = APPROVED_LOOKUP_SITES.find((s) => s.hosts.includes(host));
  if (site?.id !== register) return { ok: false, code: 'OTHER_REGISTER', host, site: site?.id };
  return { ok: true, host, site: site.id };
}

/** A screenshot the person attached: base64 PNG or JPEG. Returns the bytes and the file type, or why not. */
export function readScreenshot(raw: unknown): { ok: true; bytes: Buffer; ext: 'png' | 'jpg' } | { ok: false; error: string } {
  if (typeof raw !== 'string' || raw.length === 0) return { ok: false, error: 'Attach a screenshot of the register page.' };
  const b64 = raw.replace(/^data:image\/(png|jpeg);base64,/, '');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) return { ok: false, error: 'The screenshot could not be read.' };
  if (b64.length > Math.ceil(SHOT_LIMITS.maxBytes / 3) * 4) return { ok: false, error: 'The screenshot is larger than 3 MB.' };
  const bytes = Buffer.from(b64, 'base64');
  if (bytes.length > SHOT_LIMITS.maxBytes) return { ok: false, error: 'The screenshot is larger than 3 MB.' };
  if (bytes.length > 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { ok: true, bytes, ext: 'png' };
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { ok: true, bytes, ext: 'jpg' };
  return { ok: false, error: 'The screenshot must be a PNG or JPEG image.' };
}
