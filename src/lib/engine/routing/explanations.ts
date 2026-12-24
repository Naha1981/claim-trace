// Plain explanations that sit next to a flag on the evidence report.
//
// Two sentences per rule, in the investigator's own language:
//   innocent  why a genuine claim can produce exactly this flag
//   clears    what a person would need to see for it to stop counting
//
// This is deliberately a separate map rather than a field on the rule: the rule
// catalogue is versioned and an assessment keeps the version it was made with,
// so adding a sentence here must never change a catalogue version or an
// assessment. A test fails if a rule in the catalogue has no entry.

export interface RuleExplanation {
  /** Why a genuine claim can look like this. Never a verdict. */
  innocent: string;
  /** What would stop the flag counting. */
  clears: string;
}

export const RULE_EXPLANATIONS: Record<string, RuleExplanation> = {
  'H-01': {
    innocent: 'Families often share one bank account or one phone number, and a funeral parlour may collect on behalf of several households. A shared value on its own says nothing about the claim.',
    clears: 'A verified family, executor, funeral parlour or group-scheme relationship on file stops this counting.',
  },
  'H-02': {
    innocent: 'The waiting period runs from the cover effective date, and a reinstatement after a lapse can restart it. A death near the boundary can fall inside it through a genuine mix-up of dates.',
    clears: 'Verified product terms plus a confirmed waiting-period exception, such as cover continued from a previous insurer.',
  },
  'H-03': {
    innocent: 'A family member using the deceased person\'s phone or account after the death produces exactly this signal, and so can a stale or mis-matched record.',
    clears: 'A record showing who was active, and why, checked against an authorised source by a person.',
  },
  'S-01': {
    innocent: 'Capture errors are common: a date typed one day out, a surname spelt differently on an ID copy. Both documents can be genuine.',
    clears: 'An explanation already on file, or a corrected document that agrees with the others.',
  },
  'S-02': {
    innocent: 'In rural areas, and at night, a family often reports a death to the parlour or the scheme before any doctor or clinic is involved.',
    clears: 'A death notification from a medical practitioner, or a clinic record that matches.',
  },
  'S-03': {
    innocent: 'Registration can take weeks where the family must travel to a rural office, or where the death happened across a border.',
    clears: 'A registration record that shows the delay and why it happened.',
  },
  'S-04': {
    innocent: 'People register a death where the family home is, not where they live. In a small book one office can look unusual without anything being wrong.',
    clears: 'A registration record that fits the family home area on the claim.',
  },
  'S-05': {
    innocent: 'One doctor may certify most deaths in a district hospital or a hospice.',
    clears: 'A practice or hospital that serves that area.',
  },
  'S-06': {
    innocent: 'An agent selling in a poor area with high lapse rates can show early claims with nothing wrong behind them.',
    clears: 'The agent book explained by the area and the product sold.',
  },
  'S-07': {
    innocent: 'A family member using the deceased person\'s phone or account after the death produces exactly this signal.',
    clears: 'A record showing who used the account, and why.',
  },
  'S-08': {
    innocent: 'A beneficiary who is a cousin, a dependant or a customary heir is often declared on the policy but not yet verified.',
    clears: 'The declared relationship verified against the family records.',
  },
  'S-09': {
    innocent: 'An account in a spouse\'s name, or an estate account opened after the death, will not match the claimant\'s name.',
    clears: 'The bank\'s own confirmation of who holds the account.',
  },
  'C-01': {
    innocent: 'Several small, unrelated indicators can fire together on a genuine claim that happens to have a busy paper trail.',
    clears: 'This combination rule is proposed and not approved, so it never counts toward a light.',
  },
};

/** The explanation for one rule. Falls back to the rule's own exemptions when no entry exists. */
export function explanationFor(ruleId: string, exemptions: readonly string[] = []): RuleExplanation {
  const known = RULE_EXPLANATIONS[ruleId];
  if (known) return known;
  return {
    innocent: 'The rule\'s own description does not record a separate innocent explanation yet.',
    clears: exemptions.length ? exemptions.join('; ') : 'No clearing condition is recorded for this rule yet.',
  };
}
