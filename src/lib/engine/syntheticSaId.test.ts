import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { saIdCheckDigit, syntheticValidSaId } from './syntheticSaId';
import { saIdChecksumValid } from './docForensics';

test('run-time check digit matches the checksum the app enforces', () => {
  for (const base of ['800101500908', '600101500908', '000101000000', '991231999999']) {
    assert.equal(saIdChecksumValid(syntheticValidSaId(base)), true, base);
    const wrong = base + String((Number(saIdCheckDigit(base)) + 1) % 10);
    assert.equal(saIdChecksumValid(wrong), false, wrong);
  }
  assert.throws(() => saIdCheckDigit('123'));
});

test('the repository stores no checksum-valid 13-digit ID number with a real date of birth', () => {
  let tracked = '';
  try { tracked = execFileSync('git', ['grep', '-I', '-n', '-o', '-E', '(^|[^0-9])[0-9]{2}(0[1-9]|1[0-2])(0[1-9]|[12][0-9]|3[01])[0-9]{4}[01][89][0-9]([^0-9]|$)', '--', 'src', 'server', 'tests', 'db', 'scripts', 'e2e'], { encoding: 'utf8' }).trim(); }
  catch (e) { if ((e as { status?: number }).status !== 1) throw e; } // git grep exits 1 when nothing matches
  const hits = tracked.split('\n').filter(Boolean).map((l) => { const [file, , match] = l.split(/:(\d+):/); return { file, id: match.replace(/\D/g, '') }; })
    .filter(({ id }) => id.length === 13 && saIdChecksumValid(id));
  assert.deepEqual(hits, [], 'replace with a wrong check digit, or build it with syntheticValidSaId()');
});
