// Deceased-identity (body-swap), mortuary and unnatural-death checks.
//
// "Body swap" here means a claim where the body buried or examined may not be
// the person on the policy: for example an unclaimed body registered under a
// policyholder's identity. These checks look only at the paperwork trail
// (registration, release, identification, intake). They NEVER compare faces
// and never use biometrics: a missing or mismatched identification is a data
// gap or a lead for a person to verify with the mortuary, Home Affairs or
// Forensic Pathology Services through authorised channels.
//
// South African references (review aids; counsel confirms):
// - Births and Deaths Registration Act 51 of 1992: a death is reported and
//   registered, and a burial order issued, before burial.
// - Inquests Act 58 of 1959 and Forensic Pathology Services: unnatural deaths
//   are reported to the police and examined by a forensic pathologist.

import { type CheckResult, check, clear, gap, hoursBetween, lead, notApplicable } from './checkResult';

export type IdentificationMethod = 'family_visual' | 'fingerprint_dha' | 'id_document_on_body' | 'dental' | 'dna' | 'none' | 'unknown';

export interface DeceasedIdentityFacts {
  date_of_death: string | null; // ISO date-time where known
  death_registered_at: string | null;
  burial_order_issued_at: string | null;
  body_released_at: string | null;
  mortuary_intake_at: string | null;
  mortuary_intake_name_matches_policy: boolean | null; // name on the intake register vs the policy life
  mortuary_intake_recorded_as_unidentified: boolean | null;
  identification_method: IdentificationMethod | null;
  identified_by_claimant_only: boolean | null;
  dha_fingerprint_result: 'match' | 'no_match' | 'not_done' | null; // Home Affairs fingerprint verification, if the insurer has it
  deceased_id_photo_inconsistency_noted: boolean | null; // noted by a person on the file; never computed by face matching
  policy_life_activity_after_death: number | null; // e.g. premiums paid in person, clinic visits, transactions by the life after the death date
  place_of_death: 'hospital' | 'home' | 'mortuary_direct' | 'other' | null;
}

const VERIFY_MORTUARY = 'Confirm the intake and release registers directly with the mortuary, on its published number.';

export function deceasedIdentityChecks(f: DeceasedIdentityFacts): CheckResult[] {
  const out: CheckResult[] = [];

  const b1 = { id: 'B1', rule: 'Body released before the death was registered', severity: 'priority_review' as const, innocent: 'Registers are often completed late; the release time may have been captured wrongly.', next_step: VERIFY_MORTUARY };
  const h1 = hoursBetween(f.death_registered_at, f.body_released_at);
  out.push(check(b1, h1 !== null, h1 !== null && h1 < 0, h1 === null ? '' : h1 < 0 ? `Released ${Math.abs(Math.round(h1))} hours before registration` : 'Released after registration', 'registration or release time missing'));

  const b2 = { id: 'B2', rule: 'Body released before a burial order was issued', innocent: 'The burial order may exist but not be on file yet.', next_step: 'Ask the family or parlour for the burial order and check it with Home Affairs through the authorised channel.' };
  const h2 = hoursBetween(f.burial_order_issued_at, f.body_released_at);
  out.push(check(b2, h2 !== null, h2 !== null && h2 < 0, h2 === null ? '' : h2 < 0 ? `Released ${Math.abs(Math.round(h2))} hours before the burial order` : 'Released after the burial order', 'burial order or release time missing'));

  const b3 = { id: 'B3', rule: 'Mortuary intake recorded before the time of death', severity: 'priority_review' as const, innocent: 'Time of death is often estimated; a body found later can carry an earlier estimate.', next_step: VERIFY_MORTUARY };
  const h3 = hoursBetween(f.date_of_death, f.mortuary_intake_at);
  out.push(check(b3, h3 !== null, h3 !== null && h3 < -1, h3 === null ? '' : h3 < -1 ? `Intake ${Math.abs(Math.round(h3))} hours before the recorded death` : 'Intake after death', 'death or intake time missing'));

  const b4 = { id: 'B4', rule: 'Body received unidentified, later registered as the policy life', severity: 'priority_review' as const, innocent: 'Accident victims without ID are often identified by family days later.', next_step: 'Ask the mortuary how and by whom the body was identified, and when.' };
  out.push(check(b4, f.mortuary_intake_recorded_as_unidentified !== null, f.mortuary_intake_recorded_as_unidentified === true, f.mortuary_intake_recorded_as_unidentified ? 'Intake recorded as unidentified' : 'Identified at intake', 'intake register not seen'));

  const b5 = { id: 'B5', rule: 'Name on the mortuary intake differs from the policy life', innocent: 'Clan names, initials and spelling differ between registers.', next_step: VERIFY_MORTUARY };
  out.push(check(b5, f.mortuary_intake_name_matches_policy !== null, f.mortuary_intake_name_matches_policy === false, f.mortuary_intake_name_matches_policy ? 'Names agree' : 'Names differ', 'intake name not compared'));

  const b6 = { id: 'B6', rule: 'Identification only by the claimant, with no independent method', innocent: 'Family identification is normal and usually correct.', next_step: 'Ask whether Home Affairs fingerprint verification was done; never compare faces in this tool.' };
  const independent = f.identification_method === 'fingerprint_dha' || f.identification_method === 'dental' || f.identification_method === 'dna' || f.identification_method === 'id_document_on_body';
  if (f.identification_method === null || f.identification_method === 'unknown') out.push(gap(b6, 'identification method not recorded'));
  else if (f.identification_method === 'none') out.push(lead({ ...b6, severity: 'priority_review' }, 'No identification recorded'));
  else out.push(!independent && f.identified_by_claimant_only === true ? lead(b6, 'Identified by the claimant only') : clear(b6, `Identified by ${f.identification_method.replace(/_/g, ' ')}`));

  const b7 = { id: 'B7', rule: 'Home Affairs fingerprint verification did not match', severity: 'priority_review' as const, innocent: 'Poor-quality prints from a deceased person often fail to match.', next_step: 'Repeat through the authorised channel before drawing any conclusion.' };
  if (f.dha_fingerprint_result === null || f.dha_fingerprint_result === 'not_done') out.push(gap(b7, 'fingerprint verification not done or not on file'));
  else out.push(f.dha_fingerprint_result === 'no_match' ? lead(b7, 'Recorded as no match') : clear(b7, 'Recorded as match'));

  const b8 = { id: 'B8', rule: 'A person noted that the ID photo and the deceased look inconsistent', innocent: 'Old ID photos, illness and post-mortem change appearance a great deal.', next_step: 'Treat as a data gap to resolve with fingerprints or the mortuary; this tool never compares faces.' };
  out.push(f.deceased_id_photo_inconsistency_noted === null ? gap(b8, 'no note on the file') : f.deceased_id_photo_inconsistency_noted ? gap(b8, 'a reviewer noted an inconsistency that needs independent identification') : clear(b8, 'No inconsistency noted'));

  const b9 = { id: 'B9', rule: 'Activity in the policy life\u2019s name after the date of death', severity: 'priority_review' as const, innocent: 'Debit orders run until stopped; family members use the person\u2019s card or phone.', next_step: 'Check what kind of activity it was before contacting anyone.' };
  out.push(check(b9, f.policy_life_activity_after_death !== null, (f.policy_life_activity_after_death ?? 0) > 0, `${f.policy_life_activity_after_death ?? 0} event(s) after death`, 'activity data not available'));

  return out;
}

// ---------- Unnatural and accidental deaths ----------

export type MannerOfDeath = 'natural' | 'unnatural' | 'accident' | 'suicide' | 'homicide' | 'undetermined' | null;

export type PolicyProductCategory = 'funeral' | 'microinsurance' | 'underwritten_life' | 'other' | 'unknown';

/** Product class of the policy under review. Only 'funeral' and 'microinsurance'
 * carry the statutory 12-month suicide exclusion cap (PPR Rule 2A.7.2/2A.7.3);
 * standard underwritten 'life' keeps its configured policy-wording period. */
export type ProductClass = 'funeral' | 'microinsurance' | 'life' | 'other';

export interface UnnaturalDeathFacts {
  manner_on_certificate: MannerOfDeath;
  policy_has_accidental_benefit: boolean | null;
  accidental_benefit_claimed: boolean | null;
  police_case_number: string | null;
  forensic_post_mortem_report: boolean | null;
  certifier_type: 'forensic_pathologist' | 'medical_practitioner' | 'other' | null;
  police_report_says_accident_or_violence: boolean | null;
  policy_age_days: number | null;
  suicide_exclusion_days: number | null; // configured wording for underwritten life products
  /** Exact product category from the insurer's policy record; never inferred. */
  policy_product_category?: PolicyProductCategory | null;
  /** Original policy commencement date, not a renewal date (renewal does not reset the cap). */
  policy_inception_date?: string | null;
  /** ISO date of death, used for exact calendar-month comparison. */
  date_of_death?: string | null;
  /** Policy wording period in calendar months for funeral/microinsurance products. */
  suicide_exclusion_months?: number | null;
  product_class?: ProductClass | null; // PPR 2A.7.2/2A.7.3 capped classes (legacy day-based cap)
  cover_increased_days_before_death: number | null;
}

/** PPR Rule 2A.7.2 / 2A.7.3: funeral and microinsurance wording may not rely on a
 * suicide exclusion longer than 12 months. The effective period for those classes
 * is min(configured, 365) — the cap does not reset on renewal — and wording that
 * asks for more is flagged for compliance review by U8. Standard underwritten
 * life keeps its configured policy-wording period unchanged. */
export const STATUTORY_SUICIDE_CAP_DAYS = 365;

export function effectiveSuicideExclusionDays(
  configured: number | null,
  productClass?: ProductClass | null,
): { days: number | null; overCap: boolean } {
  if (configured === null) return { days: null, overCap: false };
  if (productClass !== 'funeral' && productClass !== 'microinsurance') return { days: configured, overCap: false };
  return { days: Math.min(configured, STATUTORY_SUICIDE_CAP_DAYS), overCap: configured > STATUTORY_SUICIDE_CAP_DAYS };
}

function validIsoDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/** Add calendar months, clamping to the last day of the target month (29 Feb + 12m = 28 Feb). */
export function addCalendarMonths(date: string, months: number): string | null {
  if (!validIsoDate(date) || !Number.isSafeInteger(months) || months < 0) return null;
  const [year, month, day] = date.split('-').map(Number);
  const first = new Date(Date.UTC(year, month - 1 + months, 1));
  const targetYear = first.getUTCFullYear();
  const targetMonth = first.getUTCMonth();
  const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  const targetDay = Math.min(day, lastDay);
  return `${String(targetYear).padStart(4, '0')}-${String(targetMonth + 1).padStart(2, '0')}-${String(targetDay).padStart(2, '0')}`;
}

export function unnaturalDeathChecks(f: UnnaturalDeathFacts): CheckResult[] {
  const out: CheckResult[] = [];
  const unnatural = f.manner_on_certificate !== null && f.manner_on_certificate !== 'natural' && f.manner_on_certificate !== 'undetermined';
  const accidentClaimed = f.accidental_benefit_claimed === true;

  const u1 = { id: 'U1', rule: 'Unnatural or accidental death without a police case number', innocent: 'The case number may simply not be on file yet.', next_step: 'Ask the family for the case number and confirm it with the police station.' };
  if (!unnatural && !accidentClaimed) out.push(notApplicable(u1, 'Natural death and no accidental benefit claimed.'));
  else out.push(f.police_case_number ? clear(u1, 'Case number on file') : lead(u1, 'No police case number on file'));

  const u2 = { id: 'U2', rule: 'Unnatural death without a forensic post-mortem report', innocent: 'Reports from Forensic Pathology Services often take weeks.', next_step: 'Request the report through the authorised channel; do not delay a valid natural-death benefit for it.' };
  if (!unnatural && !accidentClaimed) out.push(notApplicable(u2, 'Natural death and no accidental benefit claimed.'));
  else out.push(check(u2, f.forensic_post_mortem_report !== null, f.forensic_post_mortem_report === false, f.forensic_post_mortem_report ? 'Report on file' : 'No report yet', 'report status not recorded'));

  const u3 = { id: 'U3', rule: 'Certificate says natural, but the police report describes an accident or violence', severity: 'priority_review' as const, innocent: 'A person can die of natural causes after a minor incident.', next_step: 'Ask the certifying doctor and the forensic pathologist to clarify.' };
  out.push(check(u3, f.manner_on_certificate !== null && f.police_report_says_accident_or_violence !== null, f.manner_on_certificate === 'natural' && f.police_report_says_accident_or_violence === true, f.manner_on_certificate === 'natural' && f.police_report_says_accident_or_violence ? 'Certificate and police report disagree' : 'Consistent', 'certificate manner or police report missing'));

  const u4 = { id: 'U4', rule: 'Unnatural death certified by someone other than a forensic pathologist', innocent: 'The certificate may be the first notification, before the post-mortem.', next_step: 'Check which form was used and who completed it.' };
  if (!unnatural) out.push(notApplicable(u4, 'Not certified as unnatural.'));
  else out.push(check(u4, f.certifier_type !== null, f.certifier_type !== 'forensic_pathologist', `Certified by ${f.certifier_type ?? 'unknown'}`, 'certifier type not recorded'));

  const u5 = { id: 'U5', rule: 'Accidental benefit claimed but the certificate says natural', innocent: 'The family may not know which benefit applies.', next_step: 'Explain the benefits to the family and pay what the evidence supports.' };
  if (f.policy_has_accidental_benefit === false) out.push(notApplicable(u5, 'Policy has no accidental benefit.'));
  else out.push(check(u5, f.accidental_benefit_claimed !== null && f.manner_on_certificate !== null, accidentClaimed && f.manner_on_certificate === 'natural', accidentClaimed && f.manner_on_certificate === 'natural' ? 'Accident claimed, natural certified' : 'Consistent', 'claimed benefit or certificate manner missing'));

  const product = f.policy_product_category ?? 'unknown';
  const funeralOrMicro = product === 'funeral' || product === 'microinsurance';
  const u6 = { id: 'U6', rule: 'Suicide inside the policy\u2019s suicide exclusion period', innocent: 'Exclusion wording varies; confirm the product category, original inception date and policy wording.', next_step: 'Refer the wording and dates to the claims manager. For funeral and microinsurance, never apply more than 12 calendar months from original inception.' };
  if (f.manner_on_certificate !== 'suicide') out.push(notApplicable(u6, 'Not certified as suicide.'));
  else if (funeralOrMicro) {
    // PPR 2A.7.2/2A.7.3 (calendar-month form from PR #120): the exclusion runs from
    // ORIGINAL inception for at most 12 calendar months; a renewal does not reset it.
    const months = f.suicide_exclusion_months;
    const inceptionDate = f.policy_inception_date;
    const deathDate = f.date_of_death;
    const expiry = months != null && Number.isSafeInteger(months) && months >= 0 && validIsoDate(inceptionDate) && validIsoDate(deathDate)
      ? addCalendarMonths(inceptionDate, Math.min(months, 12))
      : null;
    if (!expiry || !validIsoDate(deathDate)) out.push(gap(u6, 'product wording, original inception date or death date missing'));
    else out.push(check(u6, true, deathDate < expiry, `Product ${product}; configured exclusion ${months} month(s); effective maximum 12 months; exclusion ends ${expiry}`, 'product wording or dates missing'));
  } else if (product === 'underwritten_life') {
    if (f.suicide_exclusion_days === null) out.push(gap(u6, 'underwritten-life exclusion period not captured'));
    else out.push(check(u6, f.policy_age_days !== null, (f.policy_age_days ?? Infinity) < f.suicide_exclusion_days, `Policy ${f.policy_age_days} days old; configured exclusion ${f.suicide_exclusion_days} days`, 'policy age missing'));
  } else if (f.policy_product_category === undefined && f.product_class !== undefined && f.product_class !== null) {
    // Legacy day-based cap (kept for existing callers that pass product_class only).
    if (f.suicide_exclusion_days === null) out.push(gap(u6, 'policy exclusion period not captured'));
    else {
      const effective = effectiveSuicideExclusionDays(f.suicide_exclusion_days, f.product_class);
      const cappedNote = effective.overCap ? `; configured ${f.suicide_exclusion_days} days capped at ${STATUTORY_SUICIDE_CAP_DAYS} for this product class` : '';
      out.push(check(u6, f.policy_age_days !== null, (f.policy_age_days ?? Infinity) < (effective.days ?? Infinity), `Policy ${f.policy_age_days} days old; exclusion ${effective.days ?? f.suicide_exclusion_days} days${cappedNote}`, 'policy age missing'));
    }
  } else if (f.suicide_exclusion_days === null) out.push(gap(u6, 'policy exclusion period not captured'));
  else out.push(gap(u6, 'policy product category not captured'));

  const u7 = { id: 'U7', rule: 'Unnatural death within 90 days after a cover increase', innocent: 'Cover increases and accidents can coincide by chance.', next_step: 'Check who requested the increase and how.' };
  if (!unnatural) out.push(notApplicable(u7, 'Not certified as unnatural.'));
  else out.push(f.cover_increased_days_before_death === null ? clear(u7, 'No recent cover increase recorded') : f.cover_increased_days_before_death <= 90 ? lead(u7, `Cover increased ${f.cover_increased_days_before_death} day(s) before death`) : clear(u7, `Cover increased ${f.cover_increased_days_before_death} days before death`));

  // PPR 2A.7.2/2A.7.3 compliance flag: wording above the 12-month cap on a capped
  // product class is a lead for compliance review even when the age test clears.
  const u8 = { id: 'U8', rule: 'Funeral or microinsurance suicide exclusion exceeds 12 months', severity: 'priority_review' as const, innocent: 'The product may have been classified incorrectly, or the policy wording may have been captured from a different version.', next_step: 'Refer the wording and product classification to Compliance. Do not apply an exclusion longer than 12 calendar months to funeral or microinsurance.' };
  if (funeralOrMicro) {
    const months = f.suicide_exclusion_months;
    if (months == null || !Number.isSafeInteger(months) || months < 0) out.push(gap(u8, 'funeral/microinsurance exclusion period not captured in calendar months'));
    else out.push(check(u8, true, months > 12, `Configured funeral/microinsurance suicide exclusion: ${months} month(s); maximum permitted by this ClaimTrace rule: 12 months`, 'exclusion period missing'));
  } else if (product === 'underwritten_life') out.push(notApplicable(u8, 'Underwritten life product: retain its own configured policy wording.'));
  else if (f.policy_product_category === undefined || f.policy_product_category === null) {
    // Legacy day-based wording check (product_class callers) — wording preserved from main.
    if (f.product_class === undefined || f.product_class === null) out.push(gap(u8, 'product class not captured'));
    else if (f.product_class !== 'funeral' && f.product_class !== 'microinsurance') out.push(notApplicable(u8, 'Standard underwritten product: the statutory cap does not apply.'));
    else if (f.suicide_exclusion_days === null) out.push(gap(u8, 'policy exclusion period not captured'));
    else if (f.suicide_exclusion_days <= STATUTORY_SUICIDE_CAP_DAYS) out.push(clear(u8, `Configured ${f.suicide_exclusion_days} days; within the ${STATUTORY_SUICIDE_CAP_DAYS}-day cap`));
    else out.push(lead(u8, `Configured ${f.suicide_exclusion_days} days; capped at ${STATUTORY_SUICIDE_CAP_DAYS} days for ${f.product_class} cover`));
  } else out.push(gap(u8, 'policy product category not captured'));

  // U9: a fatal accident supplied only a traffic AR reference. A minor
  // collision may start as an AR number; a fatal case needs the CAS docket
  // and the DHA-1663 Section C forensic record.
  const u9 = { id: 'U9', rule: 'Fatal accident with only a traffic AR reference, no CAS docket', innocent: 'A minor collision may start as a traffic AR number, and a fatal case is registered as a CAS docket only once the docket is opened.', next_step: 'Confirm the CAS docket number and the DHA-1663 Section C forensic record with the investigating officer.' };
  if (f.manner_on_certificate !== 'accident') out.push(notApplicable(u9, 'Not a fatal accident claim.'));
  else {
    const caseRef = (f.police_case_number ?? '').trim();
    if (!caseRef) out.push(notApplicable(u9, 'No case reference captured; the missing-case-number rule covers this.'));
    else if (/\bCAS\b/i.test(caseRef)) out.push(clear(u9, 'CAS docket on file'));
    else if (/^\s*AR/i.test(caseRef)) out.push(lead(u9, `Traffic AR reference "${caseRef}" without a CAS docket or DHA-1663 Section C forensic record`));
    else out.push(notApplicable(u9, `Reference "${caseRef}" is neither an AR nor a CAS format.`));
  }

  return out;
}
