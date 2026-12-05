import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { SyntheticExtractPreflight } from './SyntheticExtractPreflight';

test('preflight exercise starts without a report, fabricated success, upload or implicit import', () => {
  const html = renderToStaticMarkup(React.createElement(SyntheticExtractPreflight));
  assert(html.includes('separate exercise')); assert(html.includes('not the signed workspace records above')); assert(html.includes('All insurer processing and release gates remain unaccepted'));
  assert(html.includes('Run synthetic preflight')); assert(html.includes('Synthetic preflight scenario'));
  assert(!html.includes('Synthetic preflight result')); assert(!html.includes('Fixture controls match')); assert(!html.includes('type="file"')); assert(!html.includes('<textarea')); assert(!html.includes('<details open'));
});
