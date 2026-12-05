import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { parseFindingClaimPage, WorkspaceFindingClaimPicker } from './WorkspaceFindingClaimPicker';
const first = { items: Array.from({ length: 10 }, (_, i) => ({ claim_id: `SYN-${i}` })), page: 1, page_size: 10, total_count: 11, has_more: true };
test('picker accepts complete scoped ID pages and honest empty or final pages', () => {
  assert.deepEqual(parseFindingClaimPage(first, 1, 'SYN-'), first);
  assert.deepEqual(parseFindingClaimPage({ items: [{ claim_id: 'SYN-z' }], page: 2, page_size: 10, total_count: 11, has_more: false }, 2, 'syn-').items, [{ claim_id: 'SYN-z' }]);
  assert.equal(parseFindingClaimPage({ items: [], page: 1, page_size: 10, total_count: 0, has_more: false }, 1, '').total_count, 0);
});
test('picker rejects inconsistent, duplicate, out-of-order, sensitive or wrong-query pages', () => {
  for (const value of [null, { ...first, page: 2 }, { ...first, total_count: -1 }, { ...first, has_more: false }, { ...first, items: first.items.slice(1) }, { ...first, items: [...first.items].reverse() }, { ...first, items: first.items.map(() => ({ claim_id: 'SYN-same' })) }, { ...first, items: first.items.map(v => ({ ...v, policy_id: 'SYN-private' })) }]) assert.throws(() => parseFindingClaimPage(value, 1, ''));
  assert.throws(() => parseFindingClaimPage(first, 1, 'no-match'));
});
test('picker initial render does not fetch or fabricate permitted IDs, counts or empty results', () => {
  const html = renderToStaticMarkup(React.createElement(WorkspaceFindingClaimPicker, { role: 'head_of_forensics', request: async () => { throw Error('No SSR fetch'); }, onSelect: () => { throw Error('No automatic selection'); } }));
  assert(html.includes('Find permitted workspace records')); assert(html.includes('does not link it to the sample case')); assert(!html.includes('matching workspace records · Page')); assert(!html.includes('No permitted matching records')); assert(!html.includes('Select workspace record '));
});
