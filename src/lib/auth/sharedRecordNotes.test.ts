import test from 'node:test';
import assert from 'node:assert/strict';
import { isSharedRecordRefusal, sharedRecordNote } from './sharedRecordNotes';

// The wrapped error the app's Firestore helper throws: JSON with the signer's identity.
const wrapped = new Error(JSON.stringify({
  error: 'Missing or insufficient permissions.',
  authInfo: { userId: 'syn-uid-123', email: 'approver@syn-mutual.test' },
  operationType: 'write',
  path: 'orgs/syn/stakeholder_profiles/syn-uid-123',
}));
const sdkDenied = Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' });

test('a profile the rules refuse reads as "not invited yet", never as a failure or a raw code', () => {
  assert.equal(isSharedRecordRefusal(wrapped), true);
  assert.equal(isSharedRecordRefusal(sdkDenied), true);
  for (const step of ['profile', 'watch', 'sign', 'revoke'] as const) {
    for (const err of [wrapped, sdkDenied]) {
      const note = sharedRecordNote(err, step);
      assert.match(note, /administrator|invited/);
      assert.doesNotMatch(note, /permission|firestore|firebase|syn-uid|@|\{|code/i);
    }
  }
  assert.match(sharedRecordNote(wrapped, 'profile'), /^You're signed in\./);
  assert.match(sharedRecordNote(wrapped, 'sign'), /saved in ClaimTrace/);
});

test('sign-in problems get a plain next step', () => {
  const code = (c: string) => Object.assign(new Error(`Firebase: Error (${c}).`), { code: c });
  assert.equal(sharedRecordNote(code('auth/popup-closed-by-user'), 'sign_in'), 'Sign-in was cancelled.');
  assert.match(sharedRecordNote(code('auth/popup-blocked'), 'sign_in'), /Allow pop-ups/);
  assert.match(sharedRecordNote(code('auth/network-request-failed'), 'sign_in'), /connection/);
  assert.match(sharedRecordNote(new Error('Firebase Auth is not initialized in this environment.'), 'sign_in'), /isn't available/);
  assert.equal(sharedRecordNote(code('auth/internal-error'), 'sign_in'), "Sign-in didn't finish. Please try again.");
});

test('unknown and offline errors never leak their text', () => {
  const odd = new Error('FirebaseError: [code=internal]: stack at x.y (secret-host:443)');
  assert.doesNotMatch(sharedRecordNote(odd, 'sign'), /internal|secret|code/);
  assert.match(sharedRecordNote(new Error('Failed to get document because the client is offline.'), 'watch'), /can't be reached/);
  assert.match(sharedRecordNote('weird', 'revoke'), /couldn't be updated/);
  assert.match(sharedRecordNote(null, 'profile'), /couldn't be updated/);
});
