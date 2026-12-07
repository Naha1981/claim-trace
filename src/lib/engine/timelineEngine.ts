// General claim-timeline engine. Builds one ordered timeline from events on
// any claim (policy, people, documents, bank, phone, mortuary, payment) and
// checks it against a list of ordering rules and suspicious-gap rules.
//
// Rules are data, so new patterns can be added without code. Missing events
// are data gaps, never findings. Each anomaly is a lead with an innocent
// explanation; nothing here holds, declines or pays.

export type TimelineEventType =
  | 'policy_issued' | 'cover_increased' | 'beneficiary_changed' | 'contact_changed' | 'sim_swap'
  | 'bank_changed' | 'date_of_death' | 'death_registered' | 'burial_order_issued' | 'mortuary_intake'
  | 'body_released' | 'burial' | 'executor_letter_issued' | 'claim_lodged' | 'document_created'
  | 'document_uploaded' | 'otp_sent' | 'payment_released' | 'premium_paid';

export interface TimelineEvent {
  type: TimelineEventType;
  at: string; // ISO date or date-time
  source: string; // where the date came from, e.g. 'policy admin', 'death certificate'
  label?: string;
}

export interface OrderRule {
  id: string;
  kind: 'order';
  first: TimelineEventType;
  then: TimelineEventType;
  /** Tolerance in hours for estimated times (e.g. time of death). */
  tolerance_hours?: number;
  rule: string;
  innocent: string;
  severity: 'review' | 'priority_review';
}

export interface GapRule {
  id: string;
  kind: 'gap';
  from: TimelineEventType;
  to: TimelineEventType;
  /** Lead when `to` happens within this many hours AFTER `from`. */
  within_hours: number;
  rule: string;
  innocent: string;
  severity: 'review' | 'priority_review';
}

export type TimelineRule = OrderRule | GapRule;

export const DEFAULT_TIMELINE_RULES: TimelineRule[] = [
  { id: 'T1', kind: 'order', first: 'policy_issued', then: 'date_of_death', rule: 'Death dated before the policy started', innocent: 'Back-dated issue dates and capture errors.', severity: 'priority_review' },
  { id: 'T2', kind: 'order', first: 'date_of_death', then: 'death_registered', tolerance_hours: 24, rule: 'Death registered before the date of death', innocent: 'Estimated time of death or a capture error.', severity: 'priority_review' },
  { id: 'T3', kind: 'order', first: 'date_of_death', then: 'mortuary_intake', tolerance_hours: 1, rule: 'Mortuary intake before the date of death', innocent: 'Time of death estimated after the body was found.', severity: 'priority_review' },
  { id: 'T4', kind: 'order', first: 'death_registered', then: 'body_released', rule: 'Body released before the death was registered', innocent: 'Registers completed late.', severity: 'priority_review' },
  { id: 'T5', kind: 'order', first: 'date_of_death', then: 'executor_letter_issued', rule: 'Executor letter issued before the death', innocent: 'Typing error in a date.', severity: 'priority_review' },
  { id: 'T6', kind: 'order', first: 'date_of_death', then: 'claim_lodged', rule: 'Claim lodged before the date of death', innocent: 'Wrong date of death captured.', severity: 'priority_review' },
  { id: 'T7', kind: 'order', first: 'claim_lodged', then: 'payment_released', rule: 'Payment released before the claim was lodged', innocent: 'Funeral advance under a separate process.', severity: 'priority_review' },
  { id: 'T8', kind: 'order', first: 'document_created', then: 'document_uploaded', rule: 'Document file created after it was uploaded', innocent: 'Clock differences between devices.', severity: 'review' },
  { id: 'T9', kind: 'order', first: 'date_of_death', then: 'burial', rule: 'Burial dated before the death', innocent: 'Capture error.', severity: 'priority_review' },
  { id: 'G1', kind: 'gap', from: 'policy_issued', to: 'date_of_death', within_hours: 48, rule: 'Death within 48 hours of the policy starting', innocent: 'Deaths do happen early in a policy by chance.', severity: 'priority_review' },
  { id: 'G2', kind: 'gap', from: 'cover_increased', to: 'date_of_death', within_hours: 90 * 24, rule: 'Death within 90 days of a cover increase', innocent: 'Increases and deaths can coincide by chance.', severity: 'review' },
  { id: 'G3', kind: 'gap', from: 'sim_swap', to: 'bank_changed', within_hours: 72, rule: 'Bank change within 72 hours after a SIM swap', innocent: 'A new phone and a new account can be part of one move.', severity: 'priority_review' },
  { id: 'G4', kind: 'gap', from: 'contact_changed', to: 'claim_lodged', within_hours: 30 * 24, rule: 'Claim within 30 days after contact details changed', innocent: 'Families update details when someone falls ill.', severity: 'review' },
  { id: 'G5', kind: 'gap', from: 'claim_lodged', to: 'bank_changed', within_hours: 90 * 24, rule: 'Bank change after the claim was lodged', innocent: 'An account opened for the payout.', severity: 'priority_review' },
  { id: 'G6', kind: 'gap', from: 'claim_lodged', to: 'beneficiary_changed', within_hours: 90 * 24, rule: 'Beneficiary changed after the claim was lodged', innocent: 'An administrative correction.', severity: 'priority_review' },
  { id: 'G7', kind: 'gap', from: 'bank_changed', to: 'payment_released', within_hours: 24, rule: 'Payment released within 24 hours after a bank change', innocent: 'Fast processing of an urgent funeral claim.', severity: 'priority_review' },
  { id: 'G8', kind: 'gap', from: 'date_of_death', to: 'premium_paid', within_hours: 365 * 24, rule: 'Premium paid in person after the date of death', innocent: 'Debit orders continue until stopped; family may keep paying.', severity: 'review' },
];

export interface TimelineAnomaly {
  rule_id: string;
  rule: string;
  status: 'lead' | 'gap';
  severity: 'review' | 'priority_review';
  detail: string;
  innocent: string;
  events: TimelineEvent[];
}

export interface TimelineReport {
  timeline: (TimelineEvent & { invalid_date?: boolean; in_future?: boolean })[];
  anomalies: TimelineAnomaly[];
  leads: number;
  gaps: number;
  automatic_action: false;
}

const ms = (s: string) => Date.parse(s);
const fmtHours = (h: number) => (Math.abs(h) < 48 ? `${Math.round(Math.abs(h))} hours` : `${Math.round(Math.abs(h) / 24)} days`);

/** Valid events of a type, in time order (types like bank_changed can repeat; order rules use the earliest, gap rules every occurrence). */
function ofType(events: TimelineEvent[], t: TimelineEventType) {
  return events.filter((e) => e.type === t && !Number.isNaN(ms(e.at)));
}

export function analyseTimeline(events: TimelineEvent[], rules: TimelineRule[] = DEFAULT_TIMELINE_RULES, now = new Date()): TimelineReport {
  const timeline = [...events]
    .map((e) => ({ ...e, invalid_date: Number.isNaN(ms(e.at)) || undefined, in_future: ms(e.at) > now.getTime() + 24 * 3600 * 1000 || undefined }))
    .sort((a, b) => (Number.isNaN(ms(a.at)) ? 1 : Number.isNaN(ms(b.at)) ? -1 : ms(a.at) - ms(b.at)));
  const anomalies: TimelineAnomaly[] = [];

  for (const e of timeline) {
    if (e.invalid_date) anomalies.push({ rule_id: 'T0', rule: 'Unreadable date', status: 'gap', severity: 'review', detail: `Data gap: "${e.at}" on ${e.type} (${e.source}) is not a date. Unknown is not a finding.`, innocent: 'Capture or OCR error.', events: [e] });
    else if (e.in_future) anomalies.push({ rule_id: 'TF', rule: 'Date in the future', status: 'lead', severity: 'review', detail: `${e.type} is dated ${e.at}, after today`, innocent: 'Capture error, often a wrong year.', events: [e] });
  }

  for (const r of rules) {
    if (r.kind === 'order') {
      const a = ofType(timeline, r.first);
      const b = ofType(timeline, r.then);
      if (!a.length || !b.length) {
        // A gap only when the LATER event is on the claim but the earlier one is not
        // (e.g. a payment with no lodgement date). If the later event has not happened,
        // or is not part of this claim type (no executor letter), the rule does not apply.
        if (b.length && !a.length) anomalies.push({ rule_id: r.id, rule: r.rule, status: 'gap', severity: r.severity, detail: `Data gap: ${r.then} is on the timeline but ${r.first} is not, so the order cannot be checked. Unknown is not a finding.`, innocent: r.innocent, events: b });
        continue;
      }
      const first = a[0];
      const firstThen = b[0];
      const diffH = (ms(firstThen.at) - ms(first.at)) / 3_600_000;
      if (diffH < -(r.tolerance_hours ?? 0)) anomalies.push({ rule_id: r.id, rule: r.rule, status: 'lead', severity: r.severity, detail: `${r.then} (${firstThen.at}, ${firstThen.source}) is ${fmtHours(diffH)} before ${r.first} (${first.at}, ${first.source})`, innocent: r.innocent, events: [first, firstThen] });
    } else {
      const froms = ofType(timeline, r.from);
      const tos = ofType(timeline, r.to);
      outer: for (const f of froms) {
        for (const t of tos) {
          const h = (ms(t.at) - ms(f.at)) / 3_600_000;
          if (h >= 0 && h <= r.within_hours) {
            anomalies.push({ rule_id: r.id, rule: r.rule, status: 'lead', severity: r.severity, detail: `${r.to} ${fmtHours(h)} after ${r.from} (${f.at} \u2192 ${t.at})`, innocent: r.innocent, events: [f, t] });
            break outer;
          }
        }
      }
    }
  }

  return {
    timeline,
    anomalies,
    leads: anomalies.filter((a) => a.status === 'lead').length,
    gaps: anomalies.filter((a) => a.status === 'gap').length,
    automatic_action: false,
  };
}
