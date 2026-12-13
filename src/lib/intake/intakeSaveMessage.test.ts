import test from 'node:test';
import assert from 'node:assert/strict';
import { intakeSaveMessage } from './intakeSaveMessage';

test('a clean save names the frozen snapshots and links to them', () => {
  const m = intakeSaveMessage({ stored: 4, skipped: [], intake_frozen: 4, intake_already_frozen: 0, intake_database: true, intake_failed: false });
  assert.equal(m.status, '4 saved. Intake frozen for 4 claims.');
  assert.equal(m.warning, '');
  assert.equal(m.snapshotLink, true);
});

test('a failed freeze is said plainly and never looks like a clean save', () => {
  const m = intakeSaveMessage({ stored: 4, skipped: [], intake_frozen: 0, intake_already_frozen: 0, intake_database: null, intake_failed: true });
  assert.match(m.warning, /intake snapshot failed/);
  assert.match(m.warning, /Save the file again/);
  assert.doesNotMatch(m.status, /frozen/);
  assert.equal(m.snapshotLink, false);
});

test('no database, or a database that did not finish setting up, is a warning too', () => {
  const off = intakeSaveMessage({ stored: 2, skipped: [{}], intake_database: false, intake_failed: false });
  assert.equal(off.status, '2 saved, 1 skipped.');
  assert.match(off.warning, /not connected/);
  const notReady = intakeSaveMessage({ stored: 2, skipped: [], intake_database: false, intake_database_not_ready: true, intake_failed: false });
  assert.match(notReady.warning, /did not finish setting up/);
  assert.equal(notReady.snapshotLink, false);
});

test('re-saving a file reports snapshots that were already frozen', () => {
  const m = intakeSaveMessage({ stored: 0, skipped: [{}, {}], intake_frozen: 0, intake_already_frozen: 2, intake_database: true, intake_failed: false });
  assert.equal(m.status, '0 saved, 2 skipped. Intake frozen for 0 claims (2 already frozen).');
  assert.equal(m.snapshotLink, true);
});

test('real-shaped ID numbers add a warning but never block the save or hide the snapshot link', () => {
  const m = intakeSaveMessage({ stored: 3, skipped: [], intake_frozen: 3, real_shaped_ids: 2 });
  assert.equal(m.status.startsWith('3 saved.'), true);
  assert.match(m.warning, /2 ID numbers in this file pass the South African ID check\. Test data is fine\./);
  assert.equal(m.snapshotLink, true);
  assert.equal(intakeSaveMessage({ stored: 1, skipped: [], real_shaped_ids: 0 }).warning, '');
});
