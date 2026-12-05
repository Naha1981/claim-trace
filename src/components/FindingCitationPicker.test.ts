import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { FindingCitationPicker, appendFindingCitation, parseFindingCitationPage } from './FindingCitationPicker';
const first = { claim_id: 'SYN-claim', items: Array.from({ length: 10 }, (_, i) => ({ evidence_id: `SYN-e${i}` })), page: 1, page_size: 10, total_count: 11, has_more: true, source_verified: false };
test('citation parser accepts complete scoped pages and honest empty results', () => {
  assert.deepEqual(parseFindingCitationPage(first, 'SYN-claim', 1, 'syn-e'), first);
  assert.deepEqual(parseFindingCitationPage({ ...first, items: [], total_count: 0, has_more: false }, 'SYN-claim', 1, '').items, []);
  assert.equal(parseFindingCitationPage({ ...first, page: 2, items: [{ evidence_id: 'SYN-ez' }], has_more: false }, 'SYN-claim', 2, '').items.length, 1);
});
test('citation parser rejects foreign, verified, partial, duplicated, unordered, malformed or content-bearing rows', () => {
  for (const v of [null, { ...first, claim_id: 'SYN-other' }, { ...first, source_verified: true }, { ...first, total_count: -1 }, { ...first, has_more: false }, { ...first, page: 2 }, { ...first, items: first.items.slice(1) }, { ...first, items: [...first.items].reverse() }, { ...first, items: first.items.map(() => ({ evidence_id: 'SYN-same' })) }, { ...first, items: first.items.map(e => ({ ...e, description: 'SYN private' })) }, { ...first, items: first.items.map(() => ({ evidence_id: '\u0000' })) }]) assert.throws(() => parseFindingCitationPage(v, 'SYN-claim', 1, ''));
  assert.throws(() => parseFindingCitationPage(first, 'SYN-claim', 1, 'no-match'));
});
test('citation append preserves ordered manual IDs and is idempotent without silently replacing citations', () => {
  assert.equal(appendFindingCitation(' SYN-manual \n\nSYN-e1', 'SYN-e2'), 'SYN-manual\nSYN-e1\nSYN-e2');
  assert.equal(appendFindingCitation('SYN-manual\nSYN-e1', 'SYN-e1'), 'SYN-manual\nSYN-e1');
  const full = Array.from({ length: 256 }, (_, i) => `SYN-${i}`).join('\n'); assert.equal(appendFindingCitation(full, 'SYN-0'), full); assert.throws(() => appendFindingCitation(full, 'SYN-new'));
});
test('citation append holds malformed or duplicated existing entries and malformed new IDs', () => {
  for (const text of ['SYN-e\nSYN-e', 'SYN-\u0000', 'x'.repeat(257)]) assert.throws(() => appendFindingCitation(text, 'SYN-new'));
  for (const id of ['', ' ', 'SYN-\u0000', 'x'.repeat(257)]) assert.throws(() => appendFindingCitation('', id));
});
test('initial picker offers no fabricated IDs or automatic read, and locks with the review form', () => {
  const props = { claimId: 'SYN-claim', role: 'head_of_forensics' as const, request: async () => { throw Error('No SSR fetch'); }, onSelect: () => { throw Error('No auto selection'); } };
  const html = renderToStaticMarkup(React.createElement(FindingCitationPicker, { ...props, disabled: false })); assert(html.includes('Find same-claim citation IDs')); assert(html.includes('Saving rechecks')); assert(!html.includes('matching citation IDs · Page')); assert(!html.includes('Add citation SYN'));
  const locked = renderToStaticMarkup(React.createElement(FindingCitationPicker, { ...props, disabled: true })); assert(locked.includes('disabled=""'));
});
