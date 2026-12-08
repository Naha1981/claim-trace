import type { NavRoute } from '../../routes';

// Kept apart from the workspace so the router can check a route without loading the page.
export const ENTERPRISE_ROUTES: NavRoute[] = [
  '/risk-radar',
  '/inquiries',
  '/bank-reconciliation',
  '/legal-escalation',
  '/dispatch',
  '/finance',
  '/document-studio',
];
