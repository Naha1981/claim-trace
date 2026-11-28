// Research brief tests.
// Proves: question validation, brief composition with numbered citations in
// order, access times recorded, honest limits section, no empty briefs.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { buildBrief, validateResearchQuestion } from '../../src/lib/agent/researchBrief';

const F = [
  { title: 'Funeral insurance', url: 'https://en.wikipedia.org/wiki/Funeral_insurance', extract: 'Funeral insurance is cover that pays out on death.', accessedAt: '2026-11-28T15:40:00.000Z' },
  { title: 'Waiting period', url: 'https://en.wikipedia.org/wiki/Waiting_period', extract: 'A waiting period is the time before cover takes effect.', accessedAt: '2026-11-28T15:40:00.000Z' },
];

describe('research question validation', () => {
  it('trims and accepts a real question', () => {
    assert.equal(validateResearchQuestion('  What is a waiting period?  '), 'What is a waiting period?');
  });

  it('rejects short and oversized questions', () => {
    assert.throws(() => validateResearchQuestion('why?'), /QUESTION_TOO_SHORT/);
    assert.throws(() => validateResearchQuestion('x'.repeat(301)), /QUESTION_TOO_LONG/);
  });
});

describe('draft brief composition', () => {
  it('numbers findings and citations in order with access times', () => {
    const md = buildBrief('What is a waiting period?', F, '2026-11-28T15:40:01.000Z');
    assert.match(md, /1\. Funeral insurance is cover that pays out on death\. \[1\]/);
    assert.match(md, /2\. A waiting period is the time before cover takes effect\. \[2\]/);
    assert.match(md, /\[1\] Funeral insurance - https:\/\/en\.wikipedia\.org\/wiki\/Funeral_insurance \(accessed 2026-11-28T15:40:00\.000Z\)/);
    assert.match(md, /Public open sources only/);
    assert.match(md, /not verification/i);
  });

  it('refuses an empty findings list', () => {
    assert.throws(() => buildBrief('q', [], 'now'), /NO_FINDINGS/);
  });
});
