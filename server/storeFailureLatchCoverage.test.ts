import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import { NahaShieldStore } from './store';

const source = ts.createSourceFile('server/store.ts', fs.readFileSync('server/store.ts', 'utf8'), ts.ScriptTarget.Latest, true);
const declaration = source.statements.find(n => ts.isClassDeclaration(n) && n.name?.text === 'NahaShieldStore') as ts.ClassDeclaration;
const methods = declaration.members.filter((m): m is ts.MethodDeclaration => ts.isMethodDeclaration(m) && !m.modifiers?.some(x => (x.kind === ts.SyntaxKind.PrivateKeyword || x.kind === ts.SyntaxKind.ProtectedKeyword)));

test('every supported public store method starts with the failure guard', () => {
  assert(methods.length >= 24, 'retain the full public operation inventory');
  for (const method of methods) assert.equal(method.body?.statements[0]?.getText(source), 'this.assertUsable();', method.name.getText(source));
});

test('all public operations and persistence backstop reject a failed instance before argument access or IO', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-latch-coverage-'));
  try {
    const store = new NahaShieldStore('ws_' + 'ca'.repeat(16)); (store as any).stateFile = path.join(root, 'state.json'); await store.init();
    const sync = t.mock.method(fs, 'fsyncSync', () => { throw Error('synthetic failure'); });
    try { await assert.rejects(store.updateAnomalyThreshold(48, 'head_of_forensics', 'synthetic'), /LOCAL_STATE_WRITE_FAILED/); }
    finally { sync.mock.restore(); }
    const memory = JSON.stringify((store as any).state); const disk = fs.readFileSync((store as any).stateFile, 'utf8');
    for (const method of methods) {
      const name = method.name.getText(source);
      await assert.rejects(async () => { await (store as any)[name](undefined); }, /STORE_UNAVAILABLE/, name);
    }
    assert.throws(() => (store as any).persistLocal(), /STORE_UNAVAILABLE/);
    assert.equal(JSON.stringify((store as any).state), memory, 'no later operation changed dirty projection');
    assert.equal(fs.readFileSync((store as any).stateFile, 'utf8'), disk);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
