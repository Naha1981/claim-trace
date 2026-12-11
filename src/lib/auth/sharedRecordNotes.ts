// Plain-language notes for the optional Google sign-in and the shared approval
// record (Firestore). The raw Firebase errors carry codes and, once wrapped,
// the signer's uid and e-mail; none of that is shown on screen.
//
// Since the Firestore rules changed, a person can no longer create their own
// approver profile: an administrator must invite them first. Until then the
// shared record refuses their writes and reads. Signatures still save in
// ClaimTrace, so the refusal is a note, not a failure.

export type SharedRecordStep = 'sign_in' | 'profile' | 'watch' | 'sign' | 'revoke';

const NOT_INVITED: Record<SharedRecordStep, string> = {
  sign_in: 'Sign-in was refused. Ask your administrator to invite you as an approver.',
  profile: "You're signed in. Your approver profile hasn't been set up yet, so signatures stay in ClaimTrace only. Ask your administrator to invite you.",
  watch: 'The shared sign-off record is open to invited approvers only. Signatures still save in ClaimTrace.',
  sign: "This signature was saved in ClaimTrace. It wasn't copied to the shared sign-off record because you haven't been invited as an approver yet.",
  revoke: "The signature was removed in ClaimTrace. The shared sign-off record wasn't changed because you haven't been invited as an approver yet.",
};

function rawText(err: unknown): string {
  if (err && typeof err === 'object') {
    const code = (err as { code?: unknown }).code;
    const message = (err as { message?: unknown }).message;
    return `${typeof code === 'string' ? code : ''} ${typeof message === 'string' ? message : ''}`.toLowerCase();
  }
  return String(err ?? '').toLowerCase();
}

export function isSharedRecordRefusal(err: unknown): boolean {
  const t = rawText(err);
  return t.includes('permission-denied') || t.includes('permission_denied') || t.includes('insufficient permissions') || t.includes('permission denied');
}

export function sharedRecordNote(err: unknown, step: SharedRecordStep): string {
  const t = rawText(err);
  if (step === 'sign_in') {
    if (t.includes('popup-closed-by-user') || t.includes('cancelled-popup-request') || t.includes('user-cancelled')) return 'Sign-in was cancelled.';
    if (t.includes('popup-blocked')) return 'Your browser blocked the sign-in window. Allow pop-ups for this site and try again.';
    if (t.includes('not initialized') || t.includes('not initialised')) return "Google sign-in isn't available on this site.";
    if (t.includes('network-request-failed') || t.includes('offline')) return "Sign-in couldn't reach Google. Check your connection and try again.";
  }
  if (isSharedRecordRefusal(err)) return NOT_INVITED[step];
  if (t.includes('offline') || t.includes('unavailable') || t.includes('network')) {
    return "The shared sign-off record can't be reached right now. Signatures still save in ClaimTrace.";
  }
  if (step === 'sign_in') return "Sign-in didn't finish. Please try again.";
  return "The shared sign-off record couldn't be updated. Signatures still save in ClaimTrace.";
}
