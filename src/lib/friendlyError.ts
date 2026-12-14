// One place that turns a failed API response into plain words for the screen.
// Never shows a status code or an internal error code to the user.

export const SIGN_IN_MESSAGE = 'You are signed out, or your sign-in has expired. Sign in again to do this.';

const CODE_LIKE = /^[A-Z0-9_]{3,}$/;

function messageOf(body: unknown): string {
  if (!body || typeof body !== 'object') return '';
  const e = (body as { error?: unknown; message?: unknown }).error;
  if (typeof e === 'string') return e;
  if (e && typeof e === 'object' && typeof (e as { message?: unknown }).message === 'string') return (e as { message: string }).message;
  const m = (body as { message?: unknown }).message;
  return typeof m === 'string' ? m : '';
}

export function needsSignIn(status: number, body?: unknown): boolean {
  if (status === 401) return true;
  if (body && typeof body === 'object' && (body as { login_on?: unknown }).login_on === true) return true;
  const msg = messageOf(body);
  return msg === 'AUTH_REQUIRED' || /sign-in (is )?required|sign in first/i.test(msg);
}

export function friendlyMessage(status: number, body?: unknown, fallback = 'That did not work. Nothing was changed. Try again.'): string {
  if (needsSignIn(status, body)) return SIGN_IN_MESSAGE;
  const raw = messageOf(body).trim();
  const human = raw && !CODE_LIKE.test(raw) && !/\(\d{3}\)/.test(raw) && raw.length <= 240 ? raw : '';
  if (status === 403) return human || 'Your role cannot do this. Ask an admin for access.';
  if (status === 404) return human || 'We could not find that. It may have been moved.';
  if (status === 429) return human || 'Too many tries. Wait a minute and try again.';
  if (status >= 500) return 'The service is busy. Try again in a moment. Nothing was changed.';
  return human || fallback;
}

/** Read a JSON body safely, then throw an Error with a friendly message when the response failed. */
export async function throwIfFailed(res: Response, fallback?: string): Promise<unknown> {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(friendlyMessage(res.status, body, fallback));
  return body;
}

const TECHNICAL = /failed to fetch|networkerror|load failed|network request|unexpected (token|end)|json\.parse|json at position|not valid json|is not a function|is not defined|undefined|\bnull\b|cannot read|typeerror|syntaxerror|referenceerror|\bat \S+ \(|econn|etimedout|firebase|auth\/|abort|stack|exception|status code|http \d|\(\d{3}\)/i;

export const GENERIC_FAILURE = 'That did not work. Nothing was changed. Try again.';

/**
 * Text that is safe to show for any caught error. Messages written for people
 * (for example by friendlyMessage) pass through; technical text such as a
 * network failure, a code exception, a status or an error code is replaced by
 * the fallback.
 */
export function safeErrorText(err: unknown, fallback: string = GENERIC_FAILURE): string {
  const msg = (err instanceof Error ? err.message : typeof err === 'string' ? err : '').trim();
  if (!msg || msg.length > 240 || CODE_LIKE.test(msg) || TECHNICAL.test(msg)) return fallback;
  return msg;
}
