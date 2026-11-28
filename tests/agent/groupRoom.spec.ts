// Group room tests.
// Proves: turn order follows the manager's picks, guards reject empty picks
// and short questions, and the local sample reply names the specialist lane,
// echoes the question and is honestly labelled as no-model sample output.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { buildRoomTurns, localSampleReply, CLAIMS_AGENTS_URL } from '../../src/lib/agent/groupRoom';
import { WORKFORCE_TEAM } from '../../src/lib/agent/team';

describe('group room turns', () => {
  it('orders one turn per picked specialist, in pick order', () => {
    const turns = buildRoomTurns(['Claims-Agents', 'Document Evidence Analyst'], 'What should a reviewer check?');
    assert.deepEqual(turns.map((t) => t.agentName), ['Claims-Agents', 'Document Evidence Analyst']);
    assert.ok(turns.every((t) => t.question === 'What should a reviewer check?'));
  });

  it('rejects empty picks, short questions and oversized rooms', () => {
    assert.throws(() => buildRoomTurns([], 'question'), /PICK_AT_LEAST_ONE_AGENT/);
    assert.throws(() => buildRoomTurns(['Claims-Agents'], 'hi'), /QUESTION_TOO_SHORT/);
    assert.throws(() => buildRoomTurns(Array(13).fill('Claims-Agents'), 'a real question'), /TOO_MANY_AGENTS/);
  });
});

describe('local sample reply', () => {
  it('names the specialist lane and is honestly labelled', () => {
    const r = localSampleReply('Consent & Insurable-Interest Analyst', 'SYN-CASE-01 has an unsigned form. What now?');
    assert.match(r, /consent evidence/i);
    assert.match(r, /SYN-CASE-01 has an unsigned form/);
    assert.match(r, /Sample reply, no model run/);
    assert.match(r, /human review/i);
  });

  it('truncates very long questions', () => {
    const r = localSampleReply('Claims-Agents', 'x'.repeat(300));
    assert.ok(r.length < 700);
  });
});

describe('team registry', () => {
  it('keeps all 12 specialists', () => {
    assert.equal(WORKFORCE_TEAM.length, 12);
  });

  it('points the full chat link at the separate Claims-Agents app', () => {
    assert.match(CLAIMS_AGENTS_URL, /^https:\/\/claims-agents-production\.up\.railway\.app\//);
  });
});

describe('Claims-Agents roster merge', () => {
  it('maps eleven specialists to their Claims-Agents keys with real missions', async () => {
    const { TEAM_KEYS, WORKFORCE_TEAM } = await import('../../src/lib/agent/team');
    assert.equal(Object.keys(TEAM_KEYS).length, 11);
    for (const [name, key] of Object.entries(TEAM_KEYS)) {
      assert.match(key, /^[a-z-]+$/);
      const job = WORKFORCE_TEAM.find(([n]) => n === name)?.[1] || '';
      assert.ok(job.length > 60, name + ' should carry its Claims-Agents mission');
    }
    assert.equal(WORKFORCE_TEAM.length, 12);
  });
});
