export const RULES_VERSION = 'v1.0.0' as const;

export const DEFAULT_ORG_RULES = {
  version: RULES_VERSION,
  forced_sale_discount: 0.25,
  booking_factor_unauthorised: 0.10,
  fp_hourly_cost_zar: 250,
  unrelated_lives_escalation_threshold: 3,
  s300_district_max_zar: 300_000,
  s300_regional_max_zar: 1_000_000,
  s300_civil_bar_days: 60,
  ppr_initial_business_days: 2,
  ppr_dispute_business_days: 14,
  fic_advisory_working_days: 15,
  no_auto_decisions: true,
  pepuda_age_free_consent_tiering: true,
  phase3_psi_locked: true,
} as const;
