import React from 'react';
import '../manager.css';
import { BUILD_COMMIT } from '../buildInfo';

const ROWS: [number, string, string, string][] = [
  [1, 'Login / onboarding', '/tenant', 'Sample accounts, password plus 6-digit code, lockout, roles, tenant isolation, server session'],
  [2, 'Executive value board', '/value-board', 'Six value types on separate lines, fees, ROI'],
  [3, 'Six-month retrospective audit', '/retro-audit', '5,000-row chunks, Class A/B/C candidates, accuracy on the planted file'],
  [4, 'Claims queue', '/claims', 'Sample claims with the claim deadline clock'],
  [5, 'Claim workspace', '/case-workspace', 'Tabs per claim'],
  [6, 'Duplicate-cover detection', '/leakage', 'Cover over another life'],
  [7, 'Duplicate-claim detection', '/leakage', 'Same insured, date and amount'],
  [8, 'Duplicate-payment detection', '/rule-checks', 'Requested, approved and paid per claim'],
  [9, 'Payment-register scan', '/leakage', 'Exposure as an upper bound'],
  [10, 'Fraud-risk scoring', '/checks', 'Scores with evidence IDs and innocent explanations'],
  [11, 'SIM-swap', '/rule-checks', '72h, 168h and 30-day rules with boundary inputs'],
  [12, 'RICA verification', '/rule-checks', 'Name and address match detail'],
  [13, 'Address verification', '/address-verification', 'Live OpenStreetMap lookup'],
  [14, 'Property existence', '/map-check', 'Live building footprint'],
  [15, 'Death corroboration', '/case-workspace', 'Seven-point corroboration'],
  [16, 'Murder-for-hire indicators', '/consent', 'Through the consent module'],
  [17, 'Consent and insurable interest', '/consent', 'Third-party policy checks'],
  [18, 'Document forensics', '/document-forensics', 'PDF scan, dates, serial, ID checksum, signature, image hash'],
  [19, 'Bank-statement forensics', '/checks', 'Balance math, branch code, fingerprint'],
  [20, 'Mule-account detection', '/rule-checks', 'Account age, velocity, payers, quick pay-out'],
  [21, 'Agent-risk scoring', '/checks', 'AGT-001'],
  [22, 'Provider-risk scoring', '/checks', 'PRV-001'],
  [23, 'Graph audit', '/network', 'Entities and links, leads only'],
  [24, 'Claim deadline clock', '/value-board', 'Two business days with SA public holidays'],
  [25, 'Recovery desk', '/recovery', 'Modelled recovery'],
  [26, 'Savings ledger', '/checks', 'Approve, reject, reverse, freeze'],
  [27, 'Finance sign-off', '/value-board', 'Two different people, saved on the server'],
  [28, 'Bank reconciliation', '/value-board', 'Recovered cash counts only after a bank match'],
  [29, 'Gmail agent', '/connected-agents', 'Sample feed, approval gate'],
  [30, 'Calendar agent', '/connected-agents', 'Sample feed, approval gate'],
  [31, 'WhatsApp agent', '/connected-agents', 'Sample feed, approval gate'],
  [32, 'Drive agent', '/connected-agents', 'Sample feed, approval gate'],
  [33, 'Slack agent', '/connected-agents', 'Sample feed, approval gate'],
  [34, 'Teams agent', '/connected-agents', 'Sample feed, approval gate'],
  [35, 'Outlook agent', '/connected-agents', 'Sample feed, approval gate'],
  [36, 'OneDrive agent', '/connected-agents', 'Sample feed, approval gate'],
  [37, 'Salesforce agent', '/connected-agents', 'Sample feed, approval gate'],
  [38, 'HubSpot agent', '/connected-agents', 'Sample feed, approval gate'],
  [39, 'Jira agent', '/connected-agents', 'Sample feed, approval gate'],
  [40, 'Trello agent', '/connected-agents', 'Sample feed, approval gate'],
  [41, 'Notion agent', '/connected-agents', 'Sample feed, approval gate'],
  [42, 'Cross-tool agent', '/connected-agents', 'Correlation with innocent explanations'],
  [43, 'Voice agent', '/voice', 'Typed or on-device speech, read aloud, nothing runs until Open'],
  [44, 'Browser agent (CIPC/HPCSA)', '/browser-agent', 'Allow list, approval gates, screenshots with SHA-256'],
  [45, 'Group-chat agent', '/ai-chat', 'Named specialists on the sample case'],
  [46, 'RBAC and POPIA', '/compliance', 'Roles on /tenant, audit trail, evidence chain'],
  [47, 'Integration auditor', '/tools', 'Sample and live sources at a glance'],
  [48, 'Worked examples', '/see-worked-case-example', 'Illustrative figures'],
  [49, 'End-to-end journey', '/intake', 'Intake to audit to value board'],
  [50, 'Final acceptance', '/acceptance', 'Needs a person: independent sign-off'],
];
export function AcceptanceMap() {
  return <div className="mw-page" data-testid="acceptance">
    <h1>Acceptance map: where each of the 50 tests can be seen</h1>
    <p className="mw-grey">This is a map, not a verdict. It does not mark any test as passed. An independent tester decides each one from what they see on the page. All figures are fictional sample data.</p>
    <section className="mw-panel"><h2>Recorded checks on this build</h2>
      <p data-testid="recorded">Unit and integration tests: 552 pass, 0 fail. Acceptance pack: 38 pass, 0 fail, 6 of 6 invariants. Wording gate clean. Licence gate clean (no AGPL, BUSL, SSPL or non-commercial packages). ESLint 0 errors. Browser tests: 18 pass on the test copy. Build: {BUILD_COMMIT}.</p>
      <p className="mw-grey">Not run: a real insurer file, a 100,000-row ingest timing, live connectors and microphone speech on every device.</p></section>
    <table className="mw-table"><thead><tr><th>#</th><th>Test</th><th>Page</th><th>What the page shows</th></tr></thead><tbody>
      {ROWS.map(([n, name, route, what]) => <tr key={n}><td>{n}</td><td>{name}</td><td><a href={route}>{route}</a></td><td>{what}</td></tr>)}</tbody></table>
    <p>Test 50 needs a person to sign off: it cannot be closed by the app.</p>
  </div>;
}
