// Account role -> workspace desk mapping (Phase-4 P1 fix CT-LOCAL-02).
// Moved out of server.ts so the default is unit-testable.
//
// Each account role works on the nearest workspace desk. Roles with no desk of their own
// (executive, insurer_admin, beneficiary, policyholder, agent, nahalabs_support, ...) get the
// desk with the LEAST decision power: compliance_dpo. The previous default handed every
// unmapped account the finance_cfo desk — the one desk that can change fee settings, rate
// cards and import invoices (P1 CT-LOCAL-02: a read-only mapped executive changed the
// financial model settings). The fallback is therefore never finance_cfo again.
import type { RoleId } from '../src/lib/engine/types';

export const SPEC_TO_DESK: Record<string, RoleId> = {
  investigator: 'head_of_forensics', senior_investigator: 'head_of_forensics', claims_manager: 'head_of_forensics',
  legal: 'legal_recoveries', head_of_recoveries: 'legal_recoveries', finance: 'finance_cfo', compliance: 'compliance_dpo', assessor: 'underwriter',
  // Oversight roles read summaries; the compliance desk is the oversight desk.
  executive: 'compliance_dpo',
};

export const LEAST_POWER_DESK: RoleId = 'compliance_dpo';

export function deskForAccountRole(role: string): { desk: RoleId; mapped: boolean } {
  const desk = SPEC_TO_DESK[String(role)];
  if (desk) return { desk, mapped: true };
  return { desk: LEAST_POWER_DESK, mapped: false };
}
