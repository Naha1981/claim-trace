import test from 'node:test';
import assert from 'node:assert/strict';
import { realShapedIdCount } from './uploadStore';
import { syntheticValidSaId, saIdCheckDigit } from '../src/lib/engine/syntheticSaId';

test('counts only 13-digit cells with a real date and a valid check digit', () => {
  const valid = syntheticValidSaId('800101500908');
  const wrongDigit = '800101500908' + String((Number(saIdCheckDigit('800101500908')) + 1) % 10);
  const badMonth = syntheticValidSaId('801301500908');
  const rows: Array<Record<string, string>> = [{ id: valid, other: 'x' }, { id: wrongDigit }, { id: badMonth }, { id: 'SYN-ID-0001' }, { phone: ` ${valid} ` }];
  assert.equal(realShapedIdCount(rows), 2);
  assert.equal(realShapedIdCount([]), 0);
});
