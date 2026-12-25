/** Shared read policy. Client presentation never grants authority to a request. */
const STAFF_SETTINGS_ROLES = new Set([
  'assessor', 'claims_manager', 'investigator', 'senior_investigator', 'head_of_recoveries',
  'finance', 'compliance', 'legal', 'executive', 'insurer_admin', 'admin', 'auditor', 'manager',
]);
export const SETTINGS_ADMIN_MESSAGE = 'Only an organisation administrator can manage users, roles, organisation MFA or billing. Ask your administrator for help.';
export function canViewIntegrationStatus(role: string): boolean {
  return role === 'head_of_forensics' || STAFF_SETTINGS_ROLES.has(role);
}
export function canOpenSettingsPage(role: string, route: string): boolean {
  if (route === '/settings/integrations') return canViewIntegrationStatus(role);
  return STAFF_SETTINGS_ROLES.has(role);
}
export const makerCheckerHelp = 'To protect payment and approval decisions, two different administrators are required. Add another administrator → they sign in → they approve the pending role. A new Finance or Claims Manager account stays paused until that approval. You cannot approve your own request.';
export const settingsRoleWords = (role: string) => role.replace(/_/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase()).replace(/\bOf\b/g, 'of');
