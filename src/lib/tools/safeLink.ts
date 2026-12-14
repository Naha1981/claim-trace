// A link taken from loaded data (a server answer or a parsed file) is only used when it is a plain
// https address. Anything else (javascript:, data:, http:, user:pass@) gives no link, so text from a
// file can never become a clickable script. The address is rebuilt from its checked parts.
export function safeExternalHref(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || raw.length > 2048) return undefined;
  let u: URL;
  try { u = new URL(raw.trim()); } catch { return undefined; }
  if (u.protocol !== 'https:' || u.username || u.password || !u.hostname) return undefined;
  return 'https://' + u.host + u.pathname + u.search + u.hash;
}
