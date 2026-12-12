import test from 'node:test';
import assert from 'node:assert/strict';
import { analyseInWorker, runLeakageJob, LeakageJobError } from './leakageJob';
import { buildStressBook } from '../src/lib/engine/stressBook';

function bookCsv(claims: number): string {
  const rows = buildStressBook({ claims }).rows as unknown as Record<string, unknown>[];
  const cols = Object.keys(rows[0]);
  return [cols.join(','), ...rows.map((r) => cols.map((c) => String(r[c] ?? '')).join(','))].join('\n');
}

test('a worker gives the same answer as the inline reader', async () => {
  const csv = bookCsv(3000);
  const now = '2026-12-12T08:00:00.000Z';
  const job = { mode: 'analyse' as const, fileName: 'book.csv', bytes: new TextEncoder().encode(csv), now };
  const inWorker = await analyseInWorker(job);
  const inline = await runLeakageJob({ mode: 'analyse', fileName: 'book.csv', bytes: new TextEncoder().encode(csv), now });
  assert.deepEqual(inWorker, inline);
  assert.equal(inWorker.format, 'csv');
});

test('the server thread keeps answering while a large book is read', async () => {
  const bytes = new TextEncoder().encode(bookCsv(25_000));
  let last = performance.now();
  let worstGap = 0;
  const tick = setInterval(() => { const t = performance.now(); worstGap = Math.max(worstGap, t - last); last = t; }, 20);
  try {
    const out = await analyseInWorker({ mode: 'analyse', fileName: 'big.csv', bytes });
    assert.ok((out.ingest_report as { rows_used: number }).rows_used > 25_000);
  } finally { clearInterval(tick); }
  assert.ok(worstGap < 750, `event loop blocked for ${Math.round(worstGap)} ms`);
});

test('a file too big for the memory cap fails on its own with a plain message', async () => {
  const bytes = new TextEncoder().encode(bookCsv(25_000));
  await assert.rejects(analyseInWorker({ mode: 'analyse', fileName: 'big.csv', bytes }, { memoryMb: 16 }), (e: unknown) => {
    assert.ok(e instanceof LeakageJobError);
    assert.equal(e.status, 413);
    assert.match(e.message, /more memory than this server has/);
    return true;
  });
  // The process is still fine afterwards.
  const ok = await analyseInWorker({ mode: 'analyse', fileName: 'small.csv', text: 'Claim No,Amount\nA,100\n' });
  assert.equal((ok.ingest_report as { rows_used: number }).rows_used, 1);
});

test('an unreadable file gives a plain message, and a slow one times out', async () => {
  await assert.rejects(analyseInWorker({ mode: 'analyse', fileName: 'x.csv', text: 'Nothing,Here\n1,2\n' }), (e: unknown) => {
    assert.ok(e instanceof LeakageJobError);
    assert.equal(e.status, 400);
    assert.match(e.message, /No claim reference column found/);
    return true;
  });
  await assert.rejects(analyseInWorker({ mode: 'analyse', fileName: 'big.csv', bytes: new TextEncoder().encode(bookCsv(20_000)) }, { timeoutMs: 50 }), (e: unknown) => e instanceof LeakageJobError && e.status === 504);
});

test('screening mode runs in the worker too', async () => {
  const csv = 'Claim No,Amount,Status,Date of Claim\nA,100,Open,2026-04-01\nB,200,Paid,2026-03-01\n';
  const out = await analyseInWorker({ mode: 'screen', fileName: 'q.csv', text: csv });
  assert.ok(out.screen && out.thresholds);
});
