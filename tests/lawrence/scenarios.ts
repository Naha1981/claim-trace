export interface LawrenceScenario {
  id: number;
  title: string;
  route: string;
  agent: string;
  status: "fail" | "blocked";
  missing: string;
  suites: string[];
}
const shared = ["server/workspaceApi.test.ts", "server/apiSecurity.test.ts"];
const spec: Array<[string, string, string, string, ("fail" | "blocked")?]> = [
  [
    "Login and onboarding",
    "/login",
    "DevSecOps & Privacy Assurance Analyst",
    "Self-service tenant/user creation, MFA enrolment, password reset and enforceable retention are not implemented on this branch.",
  ],
  [
    "Executive value board",
    "/",
    "Claims-Agents",
    "All requested dimensions, Excel/CSV exports, measured 30-second usability and Finance-approved monthly ROI are not proven.",
  ],
  [
    "Six-month retrospective audit",
    "/leakage",
    "Investigator Lead",
    "Durable chunk analysis covers numerical payment and alias/hash comparisons only; full risk families and verified Finance/recovery outcomes remain missing.",
  ],
  [
    "Claims queue",
    "/claims",
    "Claims SLA & Completeness Coordinator",
    "The queue does not expose the full requested filter/sort/assignment/document/callback/approval workflow end to end.",
  ],
  [
    "Claim workspace",
    "/case-workspace",
    "Investigator Lead",
    "CLM-2026-00887 is not a seeded case. No silent substitution is accepted; all requested panels are not proven together.",
  ],
  [
    "Duplicate-cover detection",
    "/network",
    "Network, Timeline & Payout Pattern Analyst",
    "All device/perceptual-image/cross-insurer matching, prevention approvals and value attribution are not connected end to end.",
  ],
  [
    "Duplicate-claim detection",
    "/network",
    "Network, Timeline & Payout Pattern Analyst",
    "Every requested identity/device/image/provider signal and integrated approval/value trail is not proven.",
  ],
  [
    "Duplicate-payment detection",
    "/leakage",
    "Network, Timeline & Payout Pattern Analyst",
    "Numerical payment candidates are supported, but claim-specific document/image/late-notice investigation and confirmed outcomes are incomplete.",
  ],
  [
    "Payment-register scan",
    "/leakage",
    "Claims-Agents",
    "Register candidates are not a Finance-approved savings statement, reconciled recovery or monthly ROI.",
  ],
  [
    "Fraud-risk scoring",
    "/risk-radar",
    "Investigator Lead",
    "Illustrative source-linked signals are not validated fraud probability, full evidence-strength scoring or proven value impact.",
  ],
  [
    "SIM-swap detection",
    "/workforce",
    "Entity & Geospatial Verification Analyst",
    "Fixed simulated telecom scenarios are not live operator data or all requested time-window checks.",
    "blocked",
  ],
  [
    "RICA verification",
    "/workforce",
    "Entity & Geospatial Verification Analyst",
    "No authorised live RICA source is configured; match evidence and claim-specific integration cannot be verified.",
    "blocked",
  ],
  [
    "Address verification",
    "/map-preview",
    "Entity & Geospatial Verification Analyst",
    "Public landmark maps do not implement Google Address Validation, Street View, satellite or claimant/property verification.",
    "blocked",
  ],
  [
    "Property-existence check",
    "/map-preview",
    "Entity & Geospatial Verification Analyst",
    "No reviewed structure-detection/footprint/imagery-quality source is configured. Rural or missing imagery is never an adverse finding.",
    "blocked",
  ],
  [
    "Death corroboration",
    "/case-workspace",
    "Document Evidence Analyst",
    "Registry/medical/mortuary/police/bank/telco sources are not connected; sample statements do not corroborate an actual death.",
    "blocked",
  ],
  [
    "Murder-for-hire detection",
    "/consent",
    "Consent & Insurable-Interest Analyst",
    "No validated cross-source corroboration or full pattern suite. Timing, third-party cover and consent gaps must not establish an allegation.",
  ],
  [
    "Consent and insurable interest",
    "/consent",
    "Consent & Insurable-Interest Analyst",
    "Template/sample checks do not prove independent-contact, silent-duress and integrated value/approval evidence for the requested case.",
  ],
  [
    "Document forensics",
    "/workforce#workforce-tools",
    "Document Evidence Analyst",
    "The full OCR/signature/perceptual-hash/date/serial/bank-math suite across all listed document types is not delivered.",
  ],
  [
    "Bank-statement forensics",
    "/workforce#workforce-tools",
    "Document Evidence Analyst",
    "No complete bank OCR/balance/branch-code/metadata/mule workflow. A PDF re-save is not evidence of wrongdoing.",
  ],
  [
    "Mule-account detection",
    "/network",
    "Network, Timeline & Payout Pattern Analyst",
    "Shared aliases are leads, not verified account age, velocity, ownership or a complete claim-specific account-risk workflow.",
  ],
  [
    "Agent-risk scoring",
    "/risk-radar",
    "Agent Remuneration Auditor",
    "AGT-001 commission/lapse/clawback/appeal/complaint records and all requested sales/conduct dimensions are not integrated.",
  ],
  [
    "Provider-risk scoring",
    "/risk-radar",
    "Network, Timeline & Payout Pattern Analyst",
    "PRV-001 peer-adjusted risk scoring and verified provider outcomes are not integrated.",
  ],
  [
    "Graph audit",
    "/network",
    "Network, Timeline & Payout Pattern Analyst",
    "The graph uses fixed fixtures rather than the full six-month imported dataset with an approved graph-audit report and value attribution.",
  ],
  [
    "PPR clock",
    "/claims",
    "Claims SLA & Completeness Coordinator",
    "This branch retains legacy submission-based/14-day dispute behavior; all-documents start and two-day capped pause/escalation/notification need reconciliation with newer main.",
  ],
  [
    "Recovery desk",
    "/recovery",
    "Investigator Lead",
    "Valuation and separate API payment/reconciliation controls exist; full UI-to-Finance-to-bank lifecycle and actual returned cash are not demonstrated.",
  ],
  [
    "Savings ledger",
    "/savings-ledger",
    "Claims-Agents",
    "New exact-cent commercial evaluator is not wired to authoritative lifecycle/Finance/statement-freeze records; all requested fee/value rules are not end-to-end.",
  ],
  [
    "Finance sign-off",
    "/finance",
    "Claims-Agents",
    "Content approval of an invoice draft is not savings sign-off. No complete authoritative fee/statement-freeze/ROI integration.",
  ],
  [
    "Bank reconciliation",
    "/bank-reconciliation",
    "Claims-Agents",
    "Enterprise matching produces proposals only. It is not an approved ledger-posting or bank-confirmed recovery workflow.",
  ],
  [
    "Gmail agent",
    "/tools",
    "Tool & Integration Auditor",
    "Composio runtime has no connected account in synthetic acceptance; connection-only router does not implement evidence search/extraction.",
    "blocked",
  ],
  [
    "Calendar agent",
    "/tools",
    "Tool & Integration Auditor",
    "No connected Calendar account or claim-event retrieval/extraction executor; event creation must remain approval-gated.",
    "blocked",
  ],
  [
    "WhatsApp agent",
    "/tools",
    "Tool & Integration Auditor",
    "No connected WhatsApp account or evidence retrieval/attachment workflow; no replies sent.",
    "blocked",
  ],
  [
    "Drive agent",
    "/tools",
    "Tool & Integration Auditor",
    "No connected Drive account or claim-file retrieval/hash/Vault executor.",
    "blocked",
  ],
  [
    "Slack agent",
    "/tools",
    "Tool & Integration Auditor",
    "No connected Slack account or thread/attachment retrieval/hash/Vault executor.",
    "blocked",
  ],
  [
    "Teams agent",
    "/tools",
    "Tool & Integration Auditor",
    "Teams is not supported by this branch connection registry; no evidence executor.",
  ],
  [
    "Outlook agent",
    "/tools",
    "Tool & Integration Auditor",
    "No connected Outlook account or combined mail/calendar evidence executor.",
    "blocked",
  ],
  [
    "OneDrive agent",
    "/tools",
    "Tool & Integration Auditor",
    "OneDrive is not supported by this branch connection registry; no evidence executor.",
  ],
  [
    "Salesforce agent",
    "/tools",
    "Tool & Integration Auditor",
    "Salesforce is not supported by this branch connection registry; no record/attachment executor.",
  ],
  [
    "HubSpot agent",
    "/tools",
    "Tool & Integration Auditor",
    "HubSpot is not supported by this branch connection registry; no record/attachment executor.",
  ],
  [
    "Jira agent",
    "/tools",
    "Tool & Integration Auditor",
    "Jira is not supported by this branch connection registry; no reviewed task-creation executor.",
  ],
  [
    "Trello agent",
    "/tools",
    "Tool & Integration Auditor",
    "Trello is not supported by this branch connection registry; no reviewed card-creation executor.",
  ],
  [
    "Notion agent",
    "/tools",
    "Tool & Integration Auditor",
    "No connected Notion account or reviewed brief/evidence-sharing executor.",
    "blocked",
  ],
  [
    "Cross-tool agent",
    "/tools",
    "Tool & Integration Auditor",
    "Cross-tool scoped retrieval, correlation and approval-bound evidence storage are not implemented.",
  ],
  [
    "Voice agent",
    "/workforce#commands",
    "Claims-Agents",
    "Voice supports a small navigation allowlist with confirmation, not the twelve requested business commands. Native microphone recognition is not tested by typed commands.",
  ],
  [
    "Browser agent",
    "/workforce",
    "Entity & Geospatial Verification Analyst",
    "Hosted tasks are restricted synthetic fixtures; CIPC/HPCSA searches require permitted sources and an authorised executor.",
    "blocked",
  ],
  [
    "Group-chat agent",
    "/workforce#agent-chat",
    "Investigator Lead",
    "No live model or all-six-specialist claim tool traces are available; a chat response would not prove an approval card or evidence save.",
    "blocked",
  ],
  [
    "RBAC and POPIA agent",
    "/compliance",
    "DevSecOps & Privacy Assurance Analyst",
    "Tenant/RBAC controls have regression coverage, but self-service users, complete rights/retention/breach workflows and compliance sign-off are not proven.",
  ],
  [
    "Integration-auditor agent",
    "/tools",
    "Tool & Integration Auditor",
    "Status distinguishes connection from execution but live permissions/scopes/quotas/failure evidence and a complete audit report are unavailable.",
  ],
  [
    "Worked-example agent",
    "/see-worked-case-example",
    "Claims-Agents",
    "Worked examples are hypothetical demonstrations, not independent evidence of real verified revenue outcomes.",
  ],
  [
    "End-to-end user journey",
    "/intake",
    "Investigator Lead",
    "The complete signup-to-policy-to-claim-to-specialist-to-reconciliation-to-Finance journey has missing stages.",
  ],
  [
    "Final acceptance",
    "/reports",
    "Investigator Lead",
    "Prior full scenarios remain failed/blocked. General planted-risk recall, 100% mutation catch and all CI enforcement conditions are not established.",
  ],
];
export const LAWRENCE_SCENARIOS: LawrenceScenario[] = spec.map(
  ([title, route, agent, missing, status], i) => ({
    id: i + 1,
    title,
    route,
    agent,
    missing,
    status: status || "fail",
    suites:
      i === 2 || i === 7 || i === 8
        ? [
            "server/lawrenceAudit.test.ts",
            "src/lib/engine/retrospectiveAudit.test.ts",
          ]
        : i === 25 || i === 26
          ? [
              "src/lib/engine/lawrenceCommercial.test.ts",
              "server/enterpriseOperations.test.ts",
            ]
          : shared,
  }),
);
