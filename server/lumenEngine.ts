import { compileQuestion, supportedQuestions, type CompiledQuery } from './lumenCompiler';
import {
  getSnapshot,
  snapshotFingerprint,
  SNAPSHOT_ID,
  type WorkbenchSnapshot,
} from './lumenSnapshot';

/**
 * In-process analytical engine for the ClaimTrace Intelligence Workbench.
 *
 * Replaces the retired standalone Python/Lumen service: the deterministic
 * compiler (lumenCompiler.ts) turns a supported question into an analytical
 * query, and this module executes the equivalent aggregation directly over
 * the synthetic snapshot (lumenSnapshot.ts) — same dataset, same answers,
 * same SQL text returned for transparency. No second service, no external
 * model, no database access: the snapshot is pseudonymous synthetic data
 * only, and every answer is read-only.
 */

const DATASET = 'synthetic-demo';
const MAX_ROWS = 200;
const ENGINE_LABEL = 'in-process analytical engine (TypeScript)';

export type WorkbenchCell = string | number | boolean | string[];
export type WorkbenchRow = Record<string, WorkbenchCell>;

export interface WorkbenchAnswer {
  dataset: string;
  snapshot_id: string;
  snapshot_fingerprint: string;
  data_months: string;
  question: string;
  unsupported: boolean;
  intent?: string;
  title?: string;
  sql: string | null;
  columns: string[];
  rows: WorkbenchRow[];
  row_count: number;
  truncated?: boolean;
  chart: { type: string; title: string } | null;
  explanation_level: string;
  explanation: string;
  engine?: string;
  supported_questions?: string[];
}

interface GroupedRow {
  key: string;
  count: number;
  insured: Set<string>;
  claimIds: string[];
  firstMonth: string;
  lastMonth: string;
}

function cohortStart(maxMonth: string): string | null {
  // Mirrors the compiler: the six-month cohort starts five months before the
  // snapshot's latest lodged month. Recomputed here from the compiled SQL's
  // own WHERE clause is overkill — the compiler and engine share maxMonth.
  const y = Number(maxMonth.slice(0, 4));
  const m = Number(maxMonth.slice(5, 7));
  const total = y * 12 + (m - 1) - 5;
  return `${String(Math.floor(total / 12)).padStart(4, '0')}-${String((total % 12) + 1).padStart(2, '0')}`;
}

// The cohort filter is detected from the compiled SQL itself ('lodged_month >='):
// the compiler is the single source of truth for which intents carry a cohort.
function applyCohort(
  snapshot: WorkbenchSnapshot,
  compiled: CompiledQuery,
  maxMonth: string,
): WorkbenchSnapshot['claims'] {
  if (!compiled.sql.includes('lodged_month >=')) return snapshot.claims;
  const start = cohortStart(maxMonth);
  return snapshot.claims.filter((c) => c.lodged_month >= (start ?? ''));
}

function groupByToken(
  claims: WorkbenchSnapshot['claims'],
  tokenOf: (c: WorkbenchSnapshot['claims'][number]) => string,
): Map<string, GroupedRow> {
  const groups = new Map<string, GroupedRow>();
  for (const c of claims) {
    const key = tokenOf(c);
    let g = groups.get(key);
    if (!g) {
      g = { key, count: 0, insured: new Set(), claimIds: [], firstMonth: c.lodged_month, lastMonth: c.lodged_month };
      groups.set(key, g);
    }
    g.count += 1;
    g.insured.add(c.insured_token);
    g.claimIds.push(c.claim_id);
    if (c.lodged_month < g.firstMonth) g.firstMonth = c.lodged_month;
    if (c.lodged_month > g.lastMonth) g.lastMonth = c.lodged_month;
  }
  return groups;
}

/** Stable descending sort: ties keep first-appearance order (DuckDB left tie order parallel-dependent). */
function byCountDesc<T>(items: T[], value: (x: T) => number): T[] {
  return items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => value(b.item) - value(a.item) || a.index - b.index)
    .map(({ item }) => item);
}

function execute(intent: string, snapshot: WorkbenchSnapshot, claims: WorkbenchSnapshot['claims']): { columns: string[]; rows: WorkbenchRow[] } {
  const claimById = new Map(snapshot.claims.map((c) => [c.claim_id, c]));

  switch (intent) {
    case 'banking_patterns': {
      const groups = [...groupByToken(claims, (c) => c.bank_token).values()]
        .filter((g) => g.insured.size > 1);
      const ordered = groups
        .map((g, index) => ({ g, index }))
        .sort((a, b) => b.g.count - a.g.count || b.g.insured.size - a.g.insured.size || a.index - b.index)
        .map(({ g }) => g);
      const rows = ordered.slice(0, 50).map((g) => ({
        banking_reference: g.key,
        claims: g.count,
        insured_persons: g.insured.size,
        first_seen_month: g.firstMonth,
        last_seen_month: g.lastMonth,
        claim_refs: [...g.claimIds],
      }));
      return { columns: ['banking_reference', 'claims', 'insured_persons', 'first_seen_month', 'last_seen_month', 'claim_refs'], rows };
    }

    case 'phone_patterns': {
      const groups = [...groupByToken(claims, (c) => c.phone_token).values()]
        .filter((g) => g.insured.size > 1);
      const rows = byCountDesc(groups, (g) => g.count).slice(0, 50).map((g) => ({
        phone_reference: g.key,
        claims: g.count,
        insured_persons: g.insured.size,
        claim_refs: [...g.claimIds],
      }));
      return { columns: ['phone_reference', 'claims', 'insured_persons', 'claim_refs'], rows };
    }

    case 'financial_measures': {
      const byMonth = new Map<string, { exposure: number; verified: number; recovered: number; cost: number }>();
      for (const f of snapshot.financials) {
        const m = byMonth.get(f.month) ?? { exposure: 0, verified: 0, recovered: 0, cost: 0 };
        m.exposure += f.exposure_cents;
        m.verified += f.verified_cents;
        m.recovered += f.recovered_cents;
        m.cost += f.cost_cents;
        byMonth.set(f.month, m);
      }
      const rows = [...byMonth.entries()]
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([month, v]) => ({
          month,
          potential_exposure_cents: v.exposure,
          finance_verified_cents: v.verified,
          recovered_cash_cents: v.recovered,
          investigation_cost_cents: v.cost,
        }));
      return { columns: ['month', 'potential_exposure_cents', 'finance_verified_cents', 'recovered_cash_cents', 'investigation_cost_cents'], rows };
    }

    case 'waiting_boundary': {
      const rows = snapshot.claims
        .filter((c) => c.waiting_days >= 80 && c.waiting_days <= 100)
        .sort((a, b) => a.waiting_days - b.waiting_days || (a.claim_id < b.claim_id ? -1 : 1))
        .slice(0, 100)
        .map((c) => ({
          claim_id: c.claim_id,
          provider_id: c.provider_id,
          product_class: c.product_class,
          rag: c.rag,
          waiting_days: c.waiting_days,
          inception_date: c.inception_date,
          death_date: c.death_date,
        }));
      return { columns: ['claim_id', 'provider_id', 'product_class', 'rag', 'waiting_days', 'inception_date', 'death_date'], rows };
    }

    case 'provider_concentration': {
      const groups = new Map<string, { leads: number; claims: Set<string> }>();
      for (const f of snapshot.findings) {
        if (f.outcome !== 'lead') continue;
        const claim = claimById.get(f.claim_id);
        if (!claim) continue;
        const g = groups.get(claim.provider_id) ?? { leads: 0, claims: new Set<string>() };
        g.leads += 1;
        g.claims.add(f.claim_id);
        groups.set(claim.provider_id, g);
      }
      const rows = byCountDesc([...groups.entries()], ([, g]) => g.leads).slice(0, 20).map(([provider, g]) => ({
        provider,
        review_leads: g.leads,
        claims_affected: g.claims.size,
      }));
      return { columns: ['provider', 'review_leads', 'claims_affected'], rows };
    }

    // 'missing_evidence' is handled by executeMissingEvidence (it needs the
    // compiled SQL's bank-statement variant flag), never reaching this switch.

    case 'multiple_leads': {
      const perClaim = new Map<string, Set<string>>();
      for (const f of snapshot.findings) {
        if (f.outcome !== 'lead') continue;
        const checks = perClaim.get(f.claim_id) ?? new Set<string>();
        checks.add(f.check_id);
        perClaim.set(f.claim_id, checks);
      }
      const groups = new Map<number, string[]>();
      for (const [claimId, checks] of perClaim) {
        if (checks.size < 2) continue;
        const list = groups.get(checks.size) ?? [];
        list.push(claimId);
        groups.set(checks.size, list);
      }
      const rows = [...groups.entries()]
        .sort(([a], [b]) => b - a)
        .map(([leadCount, claimIds]) => ({
          independent_lead_checks: leadCount,
          claims: claimIds.length,
          example_claim_refs: [...claimIds].sort().slice(0, 6),
        }));
      return { columns: ['independent_lead_checks', 'claims', 'example_claim_refs'], rows };
    }

    case 'check_frequency': {
      const groups = new Map<string, { leads: number; claims: Set<string> }>();
      for (const f of snapshot.findings) {
        if (f.outcome !== 'lead') continue;
        const g = groups.get(f.check_id) ?? { leads: 0, claims: new Set<string>() };
        g.leads += 1;
        g.claims.add(f.claim_id);
        groups.set(f.check_id, g);
      }
      const rows = byCountDesc([...groups.entries()], ([, g]) => g.leads).map(([checkId, g]) => ({
        check_id: checkId,
        review_leads: g.leads,
        claims_affected: g.claims.size,
      }));
      return { columns: ['check_id', 'review_leads', 'claims_affected'], rows };
    }

    case 'rag_trend': {
      const byMonth = new Map<string, { red: number; amber: number; green: number; grey: number; total: number }>();
      for (const c of claims) {
        const m = byMonth.get(c.lodged_month) ?? { red: 0, amber: 0, green: 0, grey: 0, total: 0 };
        if (c.rag === 'RED') m.red += 1;
        else if (c.rag === 'AMBER') m.amber += 1;
        else if (c.rag === 'GREEN') m.green += 1;
        else if (c.rag === 'GREY') m.grey += 1;
        m.total += 1;
        byMonth.set(c.lodged_month, m);
      }
      const rows = [...byMonth.entries()]
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([month, v]) => ({ month, red: v.red, amber: v.amber, green: v.green, grey: v.grey, total_claims: v.total }));
      return { columns: ['month', 'red', 'amber', 'green', 'grey', 'total_claims'], rows };
    }

    case 'operational_workload': {
      const groups = new Map<string, { claims: number; red: number; amber: number }>();
      for (const c of claims) {
        const g = groups.get(c.status) ?? { claims: 0, red: 0, amber: 0 };
        g.claims += 1;
        if (c.rag === 'RED') g.red += 1;
        else if (c.rag === 'AMBER') g.amber += 1;
        groups.set(c.status, g);
      }
      const rows = byCountDesc([...groups.entries()], ([, g]) => g.claims).map(([status, g]) => ({
        status,
        claims: g.claims,
        red: g.red,
        amber: g.amber,
      }));
      return { columns: ['status', 'claims', 'red', 'amber'], rows };
    }

    default:
      return { columns: [], rows: [] };
  }
}

function executeMissingEvidence(snapshot: WorkbenchSnapshot, onlyBankStatement: boolean): { columns: string[]; rows: WorkbenchRow[] } {
  const groups = new Map<string, { missing: number; claims: Set<string> }>();
  for (const e of snapshot.evidence_items) {
    if (e.present) continue;
    if (onlyBankStatement && e.doc_type !== 'Bank statement') continue;
    const g = groups.get(e.doc_type) ?? { missing: 0, claims: new Set<string>() };
    g.missing += 1;
    g.claims.add(e.claim_id);
    groups.set(e.doc_type, g);
  }
  const rows = byCountDesc([...groups.entries()], ([, g]) => g.missing).map(([docType, g]) => ({
    doc_type: docType,
    missing_documents: g.missing,
    claims_affected: g.claims.size,
  }));
  return { columns: ['doc_type', 'missing_documents', 'claims_affected'], rows };
}

/** Answer one supported-form question against the synthetic snapshot. */
export function answerQuestion(question: string, snapshot: WorkbenchSnapshot = getSnapshot()): WorkbenchAnswer {
  const months = snapshot.claims.map((c) => c.lodged_month).sort();
  const minMonth = months[0] ?? '';
  const maxMonth = months[months.length - 1] ?? '';
  const base = {
    dataset: DATASET,
    snapshot_id: SNAPSHOT_ID,
    snapshot_fingerprint: snapshotFingerprint(snapshot),
    data_months: `${minMonth}..${maxMonth}`,
    question,
  };

  const compiled = compileQuestion(question, maxMonth);
  if (!compiled) {
    return {
      ...base,
      unsupported: true,
      explanation_level: 'Not found',
      explanation:
        'This pilot understands a fixed set of analytical question forms (no external AI model ' +
        'is called). Try one of the supported questions, or rephrase using banking, provider, ' +
        'evidence, traffic-light, waiting-period or financial-outcome terms.',
      supported_questions: supportedQuestions(),
      sql: null,
      columns: [],
      rows: [],
      row_count: 0,
      chart: null,
    };
  }

  const claims = applyCohort(snapshot, compiled, maxMonth);
  const result = compiled.intent === 'missing_evidence'
    ? executeMissingEvidence(snapshot, compiled.sql.includes("doc_type = 'Bank statement'"))
    : execute(compiled.intent, snapshot, claims);
  const rows = result.rows.slice(0, MAX_ROWS);
  return {
    ...base,
    unsupported: false,
    intent: compiled.intent,
    title: compiled.title,
    sql: compiled.sql,
    columns: result.columns,
    rows,
    row_count: result.rows.length,
    truncated: result.rows.length > MAX_ROWS,
    chart: { type: compiled.chartType, title: compiled.title },
    explanation_level: compiled.explanationLevel,
    explanation: compiled.explanation,
    engine: ENGINE_LABEL,
  };
}
