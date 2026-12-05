import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ROUTE_REGISTRY, parseRouteFromLocation } from '../routes';
import { FindingReviewsWorkspace } from './FindingReviewsWorkspace';
import { WorkspaceFindingReviewDesk } from './WorkspaceFindingReviewDesk';
test('dedicated finding review route is registered exactly once and parsed without a sample case', () => {
  assert.equal(ROUTE_REGISTRY.filter(r => r.route === '/finding-reviews').length, 1);
  const old = globalThis.window;
  try { Object.defineProperty(globalThis, 'window', { value: { location: { pathname: '/finding-reviews' } }, configurable: true, writable: true }); assert.equal(parseRouteFromLocation(), '/finding-reviews'); }
  finally { if (old === undefined) Reflect.deleteProperty(globalThis, 'window'); else globalThis.window = old; }
});
test('standalone workspace renders honest signed access and draft-only guidance without sample context or fabricated records', () => {
  const html = renderToStaticMarkup(React.createElement(FindingReviewsWorkspace, { role: 'head_of_forensics', onSignIn: () => { throw Error('No auto navigation'); } }));
  assert(html.includes('Finding review workspace')); assert(html.includes('No sample case is selected or linked')); assert(html.includes('Sign in for workspace access')); assert(html.includes('DRAFT outputs only')); assert(html.includes('Workspace claim ID')); assert(html.includes('Find permitted workspace records'));
  assert(!html.includes('sample case above')); assert(!html.includes('Selected workspace record:')); assert(!html.includes('No permitted matching records')); assert(!html.includes('Download DRAFT JSON'));
});
test('embedded review desk retains explicit separate sample/workspace identity guidance', () => {
  const html = renderToStaticMarkup(React.createElement(WorkspaceFindingReviewDesk, { role: 'head_of_forensics' })); assert(html.includes('not an automatic link to the sample case above')); assert(html.includes('Selecting an ID does not link it to the sample case above'));
});
