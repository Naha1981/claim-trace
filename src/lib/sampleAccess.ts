// The public landing is available to every visitor. This flag is set only when someone chooses
// the sample workspace; it also sets a cookie the server can see. Signing in or leaving the
// sample clears it again.
const KEY = 'ct-look-around';
const COOKIE_ON = 'ct_sample=1; path=/; max-age=86400; samesite=lax';
const COOKIE_OFF = 'ct_sample=; path=/; max-age=0; samesite=lax';

/** True once this browser chose to look around the sample workspace. */
export function lookingAround(): boolean {
  try { return sessionStorage.getItem(KEY) === '1'; } catch { return false; }
}

export function setLookingAround(on: boolean): void {
  try { if (on) sessionStorage.setItem(KEY, '1'); else sessionStorage.removeItem(KEY); } catch { /* storage unavailable */ }
  try { document.cookie = on ? COOKIE_ON : COOKIE_OFF; } catch { /* cookies unavailable */ }
}

/** Full page load, so the server sees the cookie on the next data request. */
export function openSample(): void { setLookingAround(true); window.location.assign('/'); }

/** Leave the sample and go back to sign-in. */
export function leaveSample(): void { setLookingAround(false); window.location.assign('/login'); }
