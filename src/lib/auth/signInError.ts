// Decides whether a start-up error means "this person needs to sign in".
// The friendly wording (SIGN_IN_MESSAGE) changed once and silently broke a word match, so an
// insurer's signed-out visitor saw an error page instead of the sign-in form. Keep every
// wording the server or the friendly-error layer can produce here, in one place, with a test.
import { SIGN_IN_MESSAGE } from '../friendlyError';

export function isSignInError(message: string | null | undefined): boolean {
  if (!message) return false;
  if (message === SIGN_IN_MESSAGE) return true;
  return /sign-in (is )?required|sign in first|you are signed out|sign-in has expired/i.test(message);
}
