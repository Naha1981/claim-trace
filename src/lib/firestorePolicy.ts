// F-19 (POPIA): claim data must not leave ClaimTrace for Google Firestore unless
// the owner has signed off that transfer and switched it on deliberately.
//
// Default: OFF. Nothing connects to Firebase when a page loads; approval records
// (case reference, amount, signer names) stay in ClaimTrace's own database only.
// To switch the shared Firestore copy on after POPIA sign-off, build with
// VITE_CLAIMTRACE_FIRESTORE_SYNC=on. Google sign-in for approvers still works
// with sync off; it confirms who is signing and sends no claim data.

type EnvLike = Record<string, unknown> | undefined;

function viteEnv(): EnvLike {
  try {
    return (import.meta as unknown as { env?: EnvLike }).env;
  } catch {
    return undefined;
  }
}

export function firestoreSyncEnabled(env: EnvLike = viteEnv()): boolean {
  return String(env?.VITE_CLAIMTRACE_FIRESTORE_SYNC ?? '').trim().toLowerCase() === 'on';
}

export const FIRESTORE_SYNC_OFF_NOTE =
  'Shared Google copy is switched off: signatures are kept in ClaimTrace only.';
