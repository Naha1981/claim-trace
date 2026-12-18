/**
 * One sign-in form for every kind of account.
 *
 * ClaimTrace has two account stores: the named sample and seeded users (`/api/auth/login`) and the
 * organisation accounts insurers create (`/api/v1/auth/login`). A stranger cannot know which one
 * holds their account, so the main form tries the named-user sign-in first and, when that store
 * does not recognise the credentials, the organisation sign-in. It only reports a wrong password
 * when neither store accepts it; a right password is never called wrong.
 */
import type { AuthSession } from './clientAuth';

export type AnySignInResult = { kind: 'session'; session: AuthSession } | { kind: 'mfa'; mfaToken: string };

export interface SignInAnyDeps {
  named: (email: string, password: string) => Promise<AuthSession>;
  organisation: (email: string, password: string) => Promise<AnySignInResult>;
}

/** 401: this store does not hold these credentials. 429: this store is cooling down; the other may not be. */
const tryOther = (e: unknown) => {
  const status = (e as { status?: number } | null)?.status;
  return status === 401 || status === 429;
};

export async function signInAnyAccount(email: string, password: string, deps: SignInAnyDeps): Promise<AnySignInResult> {
  try {
    return { kind: 'session', session: await deps.named(email, password) };
  } catch (first) {
    if (!tryOther(first)) throw first;
    try {
      return await deps.organisation(email, password);
    } catch {
      // Neither store accepted it: the named-user message ("Email or password is wrong.") stands.
      throw first;
    }
  }
}
