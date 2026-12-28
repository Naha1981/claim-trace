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

test('signed-out home is the landing/auth screen behind the boot splash, never the two-box skeleton', () => {
  const app = read('src/App.tsx');
  const auth = read('src/components/v2/AuthScreen.tsx');
  const main = read('src/main.tsx');
  // / signed out renders the auth screen itself (splash while its chunk loads)...
  assert.match(app, /route === '\/' && !storedAuth\(\) && !lookingAround\(\)/);
  assert.match(app, /fallback=\{<BootSplash attempt=\{0\} \/>\}><AuthScreenV2/);
  assert.doesNotMatch(app, /PublicLandingPage/);
  // ...with the approved headline, trust copy and both entries on the one screen.
  for (const copy of [
    'Catch costly claims leakage without slowing 48-hour payouts.',
    'POPIA-aligned tenant isolation',
    'CIPC 2026/085731/07',
    'SARS Good Standing (valid to 13 Dec 2027)',
  ]) assert.ok(auth.includes(copy), `auth screen missing: ${copy}`);
  assert.match(auth, /openSample\(\); onVisitor\(\)/, 'visitor entry uses the ct_sample=1 sample path');
  // And the splash is held during the bounded host warm-up (the #124 behaviour).
  assert.match(main, /await warmupRequest;/);
  assert.doesNotMatch(main, /if \(!publicRoute[^)]*\) await warmupRequest/);
});

test('case workspace and evidence report share one audited PDF/print path (Step 6)', () => {
  const workspace = read('src/components/CaseWorkspaceView.tsx');
  assert.match(workspace, /data-testid="case-evidence-report"/);
  assert.match(workspace, /auditUi\('download_pdf', \{ claim_ref: claim\.claim_id \}\)/);
  assert.match(workspace, /\/claim-report\?claim=/);
  const report = read('src/components/claim-report/ClaimReportView.tsx');
  assert.match(report, /auditUi\('print', \{ claim_ref: r\.claimRef \}\)/);
  assert.match(report, /data-testid="report-print-note"/);
  assert.doesNotMatch(report, /onClick=\{\(\) => window\.print\(\)\}/, 'no unaudited direct print remains');
});

test('claims queue separates rule signals from verification completeness', () => {
  const queue = read('src/components/triage/ClaimsByLight.tsx');
  assert.match(queue, /counted_hard\.length/);
  assert.match(queue, /counted_soft\.length/);
  assert.match(queue, /route\?\.completeness/);
  assert.match(queue, /Verification incomplete/);
  assert.match(queue, /Assessment complete/);
  assert.match(queue, /route\?\.review_kind/);
  assert.match(queue, /review\s*\?\s*formatDate\(review\.deadline_at\)/);
  assert.match(queue, /ownerShortLabel\(review\.kind\)/, 'Step 5: the drill-down shows the short owner label, not the long team string');
  assert.doesNotMatch(queue, /review\?\.owner/);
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

test('evidence uploads and manual vault entries remain bound to a valid claim', () => {
  const app = read('src/App.tsx');
  const vault = read('src/components/EvidenceVaultView.tsx');
  const ingestion = read('src/components/EvidenceIngestion.tsx');
  const review = read('src/components/NeedsOkView.tsx');
  const workspace = read('src/components/CaseWorkspaceView.tsx');
  assert.match(app, /allowedClaimRefs=\{[^\n]*\(data\.claims_preview \?\? \[\]\)\.map/);
  assert.match(app, /claimRef=\{new URLSearchParams\(search\)\.get\('claim'\)/);
  assert.match(vault, /allowedClaimRefs\.includes/);
  assert.match(vault, /lockedCaseRef=\{claimRef \|\| undefined\}/);
  assert.match(vault, /disabled=\{Boolean\(claimRef\)\}/);
  assert.doesNotMatch(vault, /SYN-RC-004/);
  assert.match(ingestion, /suggestedRef\.toLowerCase\(\)\s*!==\s*lockedCaseRef\.trim\(\)\.toLowerCase\(\)/);
  assert.match(ingestion, /has not been staged or sealed/);
  assert.match(ingestion, /allowedCaseRefs\.includes\(caseRef\.trim\(\)\)/);
  assert.match(review, /\/vault\?claim=\$\{encodeURIComponent\(entry\.review\.claim_ref\)\}/);
  assert.match(workspace, /\/vault\?claim=\$\{encodeURIComponent\(claim\.claim_id\)\}/);
});

test('claim notices use the selected claim and a reviewer-selected date; missing payout data is not zero', () => {
  const claims = read('src/components/ClaimsPreviewView.tsx');
  const agentDrafts = read('src/lib/engine/claimsAgents.ts');
  assert.match(claims, /setNoticeText\(selectedClaim[\s\S]*selectedClaim\.claim_id/);
  assert.match(claims, /expectedCompletionDate/);
  assert.match(claims, /preparedNoticeText/);
  assert.match(claims, /disabled=\{!noticeReady\}/);
  assert.match(claims, /Paid out/);
  assert.match(claims, /Not recorded/);
  assert.doesNotMatch(claims, /15 December 2026|<strong className="ct-money">R 0<\/strong>/);
  assert.doesNotMatch(agentDrafts, /15 December 2026/);
});

test('unknown URLs render a safe Not Found state and stale app loads cannot overwrite newer state', () => {
  const routes = read('src/routes.ts');
  const app = read('src/App.tsx');
  assert.match(routes, /return '\/not-found'/);
  assert.match(app, /Page not found/);
  assert.match(app, /Go to Daily Triage/);
  assert.match(app, /loadGeneration/);
  assert.match(app, /generation !== loadGeneration\.current/);
});

test('evidence inspector is a labelled modal with Escape and focus restoration', () => {
  const screen = read('src/components/CaseWorkspaceView.tsx');
  assert.match(screen, /aria-modal="true"/);
  assert.match(screen, /aria-labelledby="case-evidence-inspector-title"/);
  assert.match(screen, /event\.key === 'Escape'/);
  assert.match(screen, /inspectorReturnFocusRef\.current\?\.focus\(\)/);
});
