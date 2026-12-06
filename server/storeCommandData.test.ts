import test from 'node:test';
import assert from 'node:assert/strict';
import { cloneCommandData } from './storeCommandData';

test('owned data detaches nested records while preserving undefined and internal identity relationships', () => {
  const nested = { values: ['synthetic'], optional: undefined }; const input = { first: nested, second: nested };
  const copy = cloneCommandData(input); assert.deepEqual(copy, input);
  assert.notEqual(copy.first, nested); assert.equal(copy.first, copy.second);
  assert(Object.hasOwn(copy.first, 'optional')); copy.first.values.push('caller edit'); assert.equal(nested.values.length, 1);
});

test('owned data inspection terminates for cycles without exporting the original cycle', () => {
  const value: any = { synthetic: true }; value.self = value;
  const copy = cloneCommandData(value); assert.equal(copy.self, copy); assert.notEqual(copy, value);
  // Cloning is not persistent schema validation: the local JSON writer still rejects cycles.
});

test('owned data detaches Map keys, Set members and Date values', () => {
  const key = { id: 'synthetic' }; const member = { when: new Date('2026-11-29T00:00:00Z') };
  const input = new Map([[key, new Set([member])]]); const copy = cloneCommandData(input);
  const [[newKey, values]] = copy; const [newMember] = values;
  assert.notEqual(newKey, key); assert.notEqual(newMember, member); assert.notEqual(newMember.when, member.when);
  newMember.when.setUTCFullYear(2000); assert.equal(member.when.getUTCFullYear(), 2026);
});

test('owned binary input retains bytes with independent backing memory', () => {
  const input = Buffer.from('synthetic'); const copy = cloneCommandData(input);
  assert.deepEqual([...copy], [...input]); copy[0] = 0; assert.notEqual(input[0], 0);
});

test('owned data rejects noncloneable input rather than shallow fallback', () => {
  assert.throws(() => cloneCommandData({ nested: { fn: () => 'synthetic' } }), { name: 'DataCloneError' });
});


test('owned data refuses unsupported native objects with hidden state rather than assuming enumeration is sufficient', () => {
  const error = new Error('synthetic', { cause: { shared: new SharedArrayBuffer(8) } });
  assert.throws(() => cloneCommandData({ nested: error }), /STORE_DATA_TYPE_NOT_SUPPORTED/);
  const expression = cloneCommandData({ expression: /synthetic/gi });
  assert.equal(expression.expression.source, 'synthetic');
});
