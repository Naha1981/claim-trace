import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (file: string) => fs.readFileSync(file, 'utf8');

test('Daily Triage keeps four server-derived action buckets and the existing route links', () => {
  const tiles = read('src/components/triage/TriageTiles.tsx');
  const model = read('src/lib/routing/triage.ts');
  for (const label of ['Urgent pre-payout review', 'Post-pay leads', 'Normal claims process', 'Verification needed']) {
    assert.ok(tiles.includes(label), `missing triage action bucket: ${label}`);
  }
  assert.match(tiles, /ACTION_ORDER\.map/);
  assert.match(tiles, /href={t\.href}/);
  assert.match(tiles, /data-testid={\x60triage-count-\$\{light\}\x60}/);
  assert.match(model, /metrics\.counts/);
  assert.match(model, /metrics\.value_cents/);
});

test('claims queue separates rule signals from verification completeness', () => {
  const queue = read('src/components/triage/ClaimsByLight.tsx');
  assert.match(queue, /counted_hard\.length/);
  assert.match(queue, /counted_soft\.length/);
  assert.match(queue, /route\?\.completeness/);
  assert.match(queue, /Verification incomplete/);
  assert.match(queue, /Assessment complete/);
  assert.match(queue, /route\?\.review_kind/);
  assert.match(queue, /review\?\.deadline_at/);
  assert.match(queue, /review\?\.owner/);
  assert.match(queue, /No configured risk signal reported/);
});

test('case workspace presents four work areas without deleting its ten underlying tabs', () => {
  const screen = read('src/components/CaseWorkspaceView.tsx');
  const styles = read('src/design.css');
  for (const label of [
    'Overview',
    'Evidence & Forensics',
    'Identity / Address / Network',
    'Decisions & Audit',
  ]) assert.ok(screen.includes(label), `missing case work area: ${label}`);
  for (const id of ['overview', 'timeline', 'identity', 'relationships', 'geospatial', 'telecom', 'documents', 'ai', 'decisions', 'audit']) {
    assert.match(screen, new RegExp(`id: ['"]${id}['"]`), `original case tab ${id} was removed`);
  }
  assert.match(screen, /api\/audit\/view/);
  assert.match(styles, /grid-template-columns:\s*minmax\(0,\s*7fr\)\s+minmax\(270px,\s*3fr\)/);
  assert.match(styles, /\.cw-decision-rail\s*\{[\s\S]*?position:\s*sticky/);
  assert.match(styles, /@media \(max-width:\s*1100px\)/);
  assert.match(screen, /cw-subsection-picker/);
  assert.doesNotMatch(screen, /cw-subtabs/);
  assert.match(screen, /Assigned owner/);
  assert.match(screen, /useClaimRouting/);
  assert.match(screen, /state: 'Not checked'/);
  assert.match(screen, /sampleOnly/);
  assert.match(screen, /Estimated policy inception/);
  assert.doesNotMatch(screen, /2026-11-25/);
});

test('a selected claim remains anchored from triage through the report and human-review screens', () => {
  const home = read('src/components/HomeView.tsx');
  const report = read('src/components/claim-report/ClaimReportView.tsx');
  const workspace = read('src/components/CaseWorkspaceView.tsx');
  const review = read('src/components/NeedsOkView.tsx');
  assert.match(home, /case-workspace\?claim=\$\{encodeURIComponent\(c\.claim_id\)\}/);
  assert.match(report, /onOpenCase/);
  assert.match(report, /case-workspace\?claim=\$\{encodeURIComponent\(claimRef\)\}/);
  assert.match(workspace, /requestedClaimRef/);
  assert.match(workspace, /No other claim has been opened/);
  assert.match(review, /requestedClaimRef/);
  assert.match(review, /No other claim has been selected/);
  assert.match(review, /selectedId \? queue\.find/);
});

test('look-back results stay ahead of repeat upload controls after a file is analysed', () => {
  const lookback = read('src/components/RetrospectiveLeakageView.tsx');
  const renderStart = lookback.indexOf('return <div className="network-page"');
  const resultsStart = lookback.indexOf('{data&&<>', renderStart);
  const repeatUpload = lookback.indexOf('{data&&<details className="lb-run-another"', resultsStart);
  assert.ok(renderStart >= 0 && resultsStart > renderStart && repeatUpload > resultsStart);
  assert.match(lookback, /\{!data && uploadPanel\}/);
  assert.match(lookback, /const uploadPanel = \(/);
  assert.equal((lookback.match(/HistoricalAuditUpload onResult=\{setData\}/g) ?? []).length, 1);
  const styles = read('src/unify.css');
  assert.match(styles, /\.lb-run-another[\s\S]*?background:\s*var\(--ct-surface\)/);
});
