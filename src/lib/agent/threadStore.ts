/**
 * Per-bot chat threads, persisted in this browser only (localStorage).
 * Sample chats contain fictional data; nothing is sent anywhere. Each agent
 * keeps its own thread, capped so storage stays small.
 */

const PREFIX = 'claimtrace-thread-v1:';
export const MAX_THREAD_MESSAGES = 50;

export interface StoredMessage {
  role: string;
  text: string;
  model?: string;
  provider?: string;
  at?: string;
}

type StoreLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;

function clean(v: unknown): StoredMessage[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter((m) => m && typeof (m as StoredMessage).text === 'string' && typeof (m as StoredMessage).role === 'string')
    .slice(-MAX_THREAD_MESSAGES) as StoredMessage[];
}

export function loadAllThreads(storage?: StoreLike): Record<string, StoredMessage[]> {
  const out: Record<string, StoredMessage[]> = {};
  try {
    const s = storage || window.localStorage;
    for (let i = 0; i < s.length; i++) {
      const k = s.key(i);
      if (k === null || k.slice(0, PREFIX.length) !== PREFIX) continue;
      try {
        const msgs = clean(JSON.parse(s.getItem(k) || '[]'));
        if (msgs.length) out[k.slice(PREFIX.length)] = msgs;
      } catch {
        /* skip a corrupt entry */
      }
    }
  } catch {
    /* storage denied */
  }
  return out;
}

export function saveAllThreads(h: Record<string, StoredMessage[]>, storage?: StoreLike): void {
  const keys = Object.keys(h);
  if (!keys.length) return;
  try {
    const s = storage || window.localStorage;
    for (const k of keys) {
      const msgs = clean(h[k]);
      if (!msgs.length) s.removeItem(PREFIX + k);
      else s.setItem(PREFIX + k, JSON.stringify(msgs));
    }
  } catch {
    /* quota or denied: chat still works, just not kept */
  }
}

export function clearThread(agentId: string, storage?: StoreLike): void {
  try {
    (storage || window.localStorage).removeItem(PREFIX + agentId);
  } catch {
    /* storage denied */
  }
}
