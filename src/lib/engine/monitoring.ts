// Is it working, and is it fair? Three plain checks on every review:
//
// KPIs: share of paid claims paid within 48 hours of the documents arriving,
//   the share that came out green (could go straight through), and green
//   claims that still waited longer than 48 hours (honest claims delayed).
// Fairness: flag rate by province and by language against the rest of the
//   book. A gap is a question for a person, not proof of bias or of fraud.
// Drift: rules that suddenly fire far more, or stop firing, in the latest
//   month. Usually a change in the export, sometimes a new pattern.
//
// Everything is computed from the supplied file. No outcome labels exist yet,
// so nothing here measures accuracy.

import { claimStatusKind, parseAmount, type ClaimRow } from './leakageEngine';
import type { Light } from './trafficLight';

type Flagged = { claim_ref: string; light: Light; rules: string[] };

export const FAIRNESS_MIN_CLAIMS = 30;
export const FAIRNESS_RATIO = 1.5;
export const FAIRNESS_MIN_GAP = 0.05;
export const DRIFT_MIN_CLAIMS = 30;
export const DRIFT_RATIO = 2;
export const DRIFT_MIN_FIRES = 5;

export type FairnessGroup = { name: string; claims: number; flagged: number; red: number; flag_rate: number; rest_rate: number; ratio: number | null; top_rule: string | null; watch: boolean };
export type FairnessTable = { by: 'province' | 'language'; groups: FairnessGroup[]; watch: string[] };
export type DriftMonth = { month: string; claims: number; flagged: number; flag_rate: number };
export type DriftWatch = { rule: string; earlier_per_100: number; latest_per_100: number; change: 'up' | 'stopped'; note: string };

export type Monitoring = {
  kpis: {
    paid_with_dates: number;
    paid_within_48h: number | null;
    paid_within_48h_share: number | null;
    median_days_to_pay: number | null;
    green_claims: number;
    all_claims: number;
    green_share: number;
    honest_delayed: { claims: number; value_zar: number } | null;
  };
  fairness: FairnessTable[];
  drift: { months: DriftMonth[]; watch: DriftWatch[]; latest: string | null } | null;
  notes: string[];
};

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const day = (d: string) => Date.parse(`${d}T00:00:00Z`) / 86_400_000;

export function buildMonitoring(rows: ClaimRow[], flagged: Flagged[]): Monitoring {
  const lightBy = new Map(flagged.map((f) => [f.claim_ref, f]));
  const first = new Map<string, ClaimRow>();
  for (const r of rows) if (r.claim_ref && !first.has(r.claim_ref)) first.set(r.claim_ref, r);
  const claims = [...first.values()];
  const notes: string[] = [];

  // ---- KPIs ----
  const paid = claims.filter((r) => claimStatusKind(r.status || '') === 'paid' && r.received_at && r.payment_date);
  const delays = paid.map((r) => ({ r, d: day(r.payment_date) - day(r.received_at) })).filter((x) => Number.isFinite(x.d) && x.d >= 0);
  const within = delays.filter((x) => x.d <= 2).length;
  const sorted = delays.map((x) => x.d).sort((a, b) => a - b);
  const median = sorted.length ? sorted[Math.floor((sorted.length - 1) / 2)] : null;
  const greenLate = delays.filter((x) => x.d > 2 && !lightBy.has(x.r.claim_ref));
  const green = claims.filter((r) => !lightBy.has(r.claim_ref)).length;
  if (!delays.length) notes.push('Deadline KPIs need both a received date and a payment date in the file.');
  else notes.push('Days are counted between dates, so "within 48 hours" means paid within two calendar days of the documents arriving.');

  // ---- Fairness ----
  const fairness: FairnessTable[] = [];
  for (const by of ['province', 'language'] as const) {
    const withValue = claims.filter((r) => (r[by] || '').trim());
    if (withValue.length < FAIRNESS_MIN_CLAIMS) continue;
    const groups = new Map<string, ClaimRow[]>();
    for (const r of withValue) { const k = r[by].trim(); groups.set(k, [...(groups.get(k) ?? []), r]); }
    const totalFlagged = withValue.filter((r) => lightBy.has(r.claim_ref)).length;
    const rows_: FairnessGroup[] = [];
    for (const [name, g] of groups) {
      const f = g.filter((r) => lightBy.has(r.claim_ref));
      const restN = withValue.length - g.length;
      const restRate = restN ? (totalFlagged - f.length) / restN : 0;
      const rate = f.length / g.length;
      const ratio = restRate > 0 ? rate / restRate : null;
      const ruleCount = new Map<string, number>();
      for (const r of f) for (const rule of lightBy.get(r.claim_ref)!.rules) ruleCount.set(rule, (ruleCount.get(rule) ?? 0) + 1);
      const top = [...ruleCount.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
      const watch = g.length >= FAIRNESS_MIN_CLAIMS && rate - restRate >= FAIRNESS_MIN_GAP && (ratio == null ? rate > 0 : ratio >= FAIRNESS_RATIO);
      rows_.push({ name, claims: g.length, flagged: f.length, red: f.filter((r) => lightBy.get(r.claim_ref)!.light === 'red').length, flag_rate: r3(rate), rest_rate: r3(restRate), ratio: ratio == null ? null : Math.round(ratio * 10) / 10, top_rule: top, watch });
    }
    rows_.sort((a, b) => b.flag_rate - a.flag_rate || b.claims - a.claims);
    fairness.push({
      by,
      groups: rows_,
      watch: rows_.filter((g) => g.watch).map((g) => `${g.name}: ${g.flagged} of ${g.claims} claims flagged, ${g.ratio ?? 'many'} times the rest of the book${g.top_rule ? `, mostly "${g.top_rule}"` : ''}. Check whether this is a real pattern or a rule that treats this group unfairly before acting on these claims.`),
    });
  }
  if (!fairness.length) notes.push(`Fairness by province or language needs that column with at least ${FAIRNESS_MIN_CLAIMS} claims.`);

  // ---- Drift ----
  const byMonth = new Map<string, ClaimRow[]>();
  for (const r of claims) if (/^\d{4}-\d{2}/.test(r.claim_date || '')) { const m = r.claim_date.slice(0, 7); byMonth.set(m, [...(byMonth.get(m) ?? []), r]); }
  const months = [...byMonth.keys()].sort().filter((m) => byMonth.get(m)!.length >= DRIFT_MIN_CLAIMS);
  let drift: Monitoring['drift'] = null;
  if (months.length >= 3) {
    const latest = months[months.length - 1];
    const earlier = months.slice(0, -1);
    const monthRows: DriftMonth[] = months.map((m) => { const g = byMonth.get(m)!; const f = g.filter((r) => lightBy.has(r.claim_ref)).length; return { month: m, claims: g.length, flagged: f, flag_rate: r3(f / g.length) }; });
    const fires = (m: string) => { const c = new Map<string, number>(); for (const r of byMonth.get(m)!) for (const rule of lightBy.get(r.claim_ref)?.rules ?? []) c.set(rule, (c.get(rule) ?? 0) + 1); return c; };
    const latestFires = fires(latest);
    const earlierN = earlier.reduce((n, m) => n + byMonth.get(m)!.length, 0);
    const earlierFires = new Map<string, number>();
    for (const m of earlier) for (const [k, v] of fires(m)) earlierFires.set(k, (earlierFires.get(k) ?? 0) + v);
    const watch: DriftWatch[] = [];
    const per100 = (n: number, d: number) => Math.round((n / d) * 1000) / 10;
    const latestN = byMonth.get(latest)!.length;
    for (const rule of new Set([...latestFires.keys(), ...earlierFires.keys()])) {
      const a = per100(earlierFires.get(rule) ?? 0, earlierN), b = per100(latestFires.get(rule) ?? 0, latestN);
      if ((latestFires.get(rule) ?? 0) >= DRIFT_MIN_FIRES && b >= Math.max(a * DRIFT_RATIO, a + 1)) watch.push({ rule, earlier_per_100: a, latest_per_100: b, change: 'up', note: 'Fires far more often this month. A new pattern, a new distribution channel, or a change in how the export fills this field.' });
      else if ((earlierFires.get(rule) ?? 0) >= DRIFT_MIN_FIRES * earlier.length && !latestFires.get(rule)) watch.push({ rule, earlier_per_100: a, latest_per_100: 0, change: 'stopped', note: 'Stopped firing this month. Check that the column it needs is still in the export.' });
    }
    drift = { months: monthRows, watch, latest };
  } else notes.push(`Drift needs at least three months with ${DRIFT_MIN_CLAIMS} or more claims each.`);

  return {
    kpis: {
      paid_with_dates: delays.length,
      paid_within_48h: delays.length ? within : null,
      paid_within_48h_share: delays.length ? r3(within / delays.length) : null,
      median_days_to_pay: median,
      green_claims: green,
      all_claims: claims.length,
      green_share: claims.length ? r3(green / claims.length) : 0,
      honest_delayed: delays.length ? { claims: greenLate.length, value_zar: Math.round(greenLate.reduce((t, x) => t + parseAmount(x.r.amount_zar || ''), 0)) } : null,
    },
    fairness,
    drift,
    notes,
  };
}
