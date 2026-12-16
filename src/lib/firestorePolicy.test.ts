// F-19 (POPIA): claim data must not reach Google Firestore unless the owner has
// switched shared sync on after sign-off. These checks fail on the old
// src/lib/firebase.ts, which connected on every page load and synced approvals
// (case reference, amount, signer names) whenever an approver used Google sign-in.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { firestoreSyncEnabled } from './firestorePolicy';

const src = fs.readFileSync(new URL('./firebase.ts', import.meta.url), 'utf8');

/** Body of a top-level function declaration, by brace matching. */
function fnBody(name: string): string {
  const m = [...src.matchAll(/(?:export\s+)?(?:async\s+)?function\s+(\w+)\s*\(/g)].find((x) => x[1] === name);
  assert.ok(m, `function ${name} exists`);
  // The body brace ends the signature line (") {", "}> {", "| null {"); a parameter
  // or return type opening "(x: {" or "Promise<{" is not the body.
  const sig = /[^:<(\s]\s*\{[ \t]*\n/g;
  sig.lastIndex = m.index!;
  const open = src.indexOf('{', sig.exec(src)!.index);
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) return src.slice(open + 1, i);
  }
  throw new Error(`unbalanced ${name}`);
}

/** Source with every function body removed: what runs when the module loads. */
function topLevelOnly(): string {
  let out = '';
  let depth = 0;
  let inFn = false;
  const lines = src.split('\n');
  for (const line of lines) {
    if (!inFn && /^(export\s+)?(async\s+)?function\s/.test(line)) inFn = true;
    if (inFn) {
      for (const ch of line) { if (ch === '{') depth++; else if (ch === '}') depth--; }
      if (depth === 0 && line.includes('}')) inFn = false;
      continue;
    }
    out += line + '\n';
  }
  return out;
}

test('shared Firestore sync is OFF unless explicitly switched on', () => {
  assert.equal(firestoreSyncEnabled(undefined), false);
  assert.equal(firestoreSyncEnabled({}), false);
  for (const v of ['', 'true', '1', 'yes', 'enabled', 'off', 'ON ']) {
    assert.equal(firestoreSyncEnabled({ VITE_CLAIMTRACE_FIRESTORE_SYNC: v }), v.trim().toLowerCase() === 'on', v);
  }
  assert.equal(firestoreSyncEnabled({ VITE_CLAIMTRACE_FIRESTORE_SYNC: 'on' }), true);
});

test('nothing connects to Firebase or Firestore when a page loads', () => {
  const top = topLevelOnly();
  assert.doesNotMatch(top, /initializeApp\s*\(/, 'no Firebase app started at load');
  assert.doesNotMatch(top, /getFirestore\s*\(/, 'no Firestore at load');
  assert.doesNotMatch(top, /getAuth\s*\(/, 'no Firebase Auth at load');
  assert.doesNotMatch(top, /testConnection\s*\(/, 'no connection ping at load');
  assert.doesNotMatch(src, /export\s+const\s+(db|auth)\b/, 'no eagerly built db/auth exports');
});

test('Firestore is only reachable through the sync switch', () => {
  assert.equal((src.match(/getFirestore\s*\(/g) ?? []).length, 1, 'exactly one place opens Firestore');
  const gate = fnBody('firestore').trim();
  assert.match(gate.split('\n')[0], /if\s*\(\s*!firestoreSyncEnabled\(\)\s*\)\s*return null;/, 'first line refuses when sync is off');
  assert.match(fnBody('firestore'), /getFirestore\s*\(/);
  for (const name of ['testConnection', 'syncStakeholderProfileToFirestore', 'syncApprovalRecordToFirestore', 'subscribeFirestoreApprovalCount']) {
    const body = fnBody(name);
    assert.match(body, /const db = firestore\(\);/, `${name} gets Firestore through the switch`);
    assert.match(body, /if \(!db\b/, `${name} stops when the switch is off`);
  }
});

test('the approval screen no longer reads an eagerly started Firebase session', () => {
  const ui = fs.readFileSync(new URL('../components/StakeholderApprovalWorkflow.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(ui, /\bauth\?\.currentUser/);
  assert.match(ui, /currentStakeholder\(\)/);
  assert.match(ui, /Shared Google copy: off/);
});
