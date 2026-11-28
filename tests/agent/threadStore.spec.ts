// Per-bot thread persistence tests.
// Proves: roundtrip save/load per agent, cap at MAX_THREAD_MESSAGES, corrupt
// entries skipped, empty threads removed, denied storage never throws.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { loadAllThreads, saveAllThreads, clearThread, MAX_THREAD_MESSAGES } from '../../src/lib/agent/threadStore';

function fakeStorage() {
  const map = new Map<string, string>();
  return {
    get length() { return map.size; },
    key: (i: number) => Array.from(map.keys())[i] ?? null,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
    _map: map,
  };
}

describe('thread store', () => {
  it('roundtrips separate threads per agent', () => {
    const s = fakeStorage();
    saveAllThreads({ a1: [{ role: 'user', text: 'q1' }, { role: 'assistant', text: 'a1' }], a2: [{ role: 'user', text: 'q2' }] }, s);
    const h = loadAllThreads(s);
    assert.equal(h.a1.length, 2);
    assert.equal(h.a2.length, 1);
    assert.equal(h.a1[1].text, 'a1');
  });

  it('caps a thread at MAX_THREAD_MESSAGES, keeping the newest', () => {
    const s = fakeStorage();
    const msgs = Array.from({ length: MAX_THREAD_MESSAGES + 10 }, (_, i) => ({ role: 'user', text: 'm' + i }));
    saveAllThreads({ a1: msgs }, s);
    const h = loadAllThreads(s);
    assert.equal(h.a1.length, MAX_THREAD_MESSAGES);
    assert.equal(h.a1[MAX_THREAD_MESSAGES - 1].text, 'm' + (MAX_THREAD_MESSAGES + 9));
  });

  it('skips corrupt entries and drops empty threads', () => {
    const s = fakeStorage();
    s._map.set('claimtrace-thread-v1:bad', '{not json');
    s._map.set('claimtrace-thread-v1:ghost', '[]');
    saveAllThreads({ gone: [] }, s);
    const h = loadAllThreads(s);
    assert.deepEqual(Object.keys(h), []);
    assert.equal(s._map.has('claimtrace-thread-v1:gone'), false);
  });

  it('clears one thread without touching others', () => {
    const s = fakeStorage();
    saveAllThreads({ a1: [{ role: 'user', text: 'x' }], a2: [{ role: 'user', text: 'y' }] }, s);
    clearThread('a1', s);
    const h = loadAllThreads(s);
    assert.equal(h.a1, undefined);
    assert.equal(h.a2.length, 1);
  });

  it('ignores foreign keys and never throws on denied storage', () => {
    const s = fakeStorage();
    s._map.set('other-app-key', '[]');
    assert.deepEqual(loadAllThreads(s), {});
    const denied = {
      get length() { return 0; },
      key: () => { throw new Error('denied'); },
      getItem: () => { throw new Error('denied'); },
      setItem: () => { throw new Error('denied'); },
      removeItem: () => { throw new Error('denied'); },
    };
    assert.doesNotThrow(() => saveAllThreads({ a1: [{ role: 'user', text: 'x' }] }, denied as never));
    assert.doesNotThrow(() => clearThread('a1', denied as never));
  });
});
