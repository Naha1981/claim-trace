import test from 'node:test';
import assert from 'node:assert/strict';
import { safeErrorText, friendlyMessage, GENERIC_FAILURE } from '../friendlyError';

test('safeErrorText passes human messages and hides technical ones', () => {
  assert.equal(safeErrorText(new Error('Add your name first, so the team knows who said what.')), 'Add your name first, so the team knows who said what.');
  assert.equal(safeErrorText(new Error(friendlyMessage(403, {}))), 'Your role cannot do this. Ask an admin for access.');
  assert.equal(safeErrorText(new Error('Keep messages under 500 characters.')), 'Keep messages under 500 characters.');
  for (const raw of ['Failed to fetch', 'NetworkError when attempting to fetch resource.', 'Unexpected token < in JSON at position 0', "Cannot read properties of undefined (reading 'x')", 'PAGE_TIMEOUT', 'Request failed (500)', 'Firebase: Error (auth/invalid-credential).', 'x is not a function', 'The user aborted a request.']) {
    assert.equal(safeErrorText(new Error(raw), 'Fallback.'), 'Fallback.', raw);
  }
  assert.equal(safeErrorText({ weird: true }), GENERIC_FAILURE);
  assert.equal(safeErrorText(new Error('x'.repeat(300)), 'Fallback.'), 'Fallback.');
});
