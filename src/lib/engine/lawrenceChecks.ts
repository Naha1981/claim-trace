// Sample-data checks for the the pilot contact test pack: planted-entity risk scores, bank-statement
// forensics, savings class A/B/C and a reversible, freezable savings ledger.
// Everything is fixed rules on fictional data. A score is a lead for a person, never a finding.

export type RuleHit = { rule: string; points: number; evidence_id: string };
export type Scored = { id: string; kind: 'claim' | 'agent' | 'provider'; score: number; band: 'Low' | 'Moderate' | 'High'; hits: RuleHit[]; innocent: string[]; human_action: string };
const band = (s: number): Scored['band'] => (s >= 60 ? 'High' : s >= 30 ? 'Moderate' : 'Low');
const finish = (id: string, kind: Scored['kind'], hits: RuleHit[], innocent: string[], action: string): Scored => {
  const score = Math.min(100, hits.reduce((a, h) => a + h.points, 0));
  return { id, kind, score, band: band(score), hits, innocent, human_action: action };
};

export const PLANTED = {
  claim: { id: 'CLM-2026-00887', days_policy_to_death: 9, cover_raised_days_before: 21, policies_on_deceased: 3, payer_funds_unrelated_lives: 4, beneficiary_immediate_family: false, third_party_proposer: true, consent_on_file: false, doc_hash_reused: true, address_geocode: 'data gap' },
  agent: { id: 'AGT-001', policies_sold: 120, lapsed_within_90d: 41, agent_phone_on_claim: 3, duplicate_policies: 5, early_claims_30d: 7, clawbacks: 6, complaints: 4, peer_lapse_rate: 0.12 },
  provider: { id: 'PRV-001', kind: 'funeral parlour', claims_6m: 64, peer_median_claims_6m: 22, shared_bank_account_with_other_provider: true, doc_anomalies: 6, fraud_linked_claims: 3, address_geocode: 'data gap', innocent_control_adjust: -10 },
} as const;

export function scoreClaim(c = PLANTED.claim): Scored {
  const hits: RuleHit[] = [];
  const add = (ok: boolean, rule: string, points: number, ev: string) => { if (ok) hits.push({ rule, points, evidence_id: ev }); };
  add(c.days_policy_to_death <= 14, 'Claim within 14 days of the policy start', 20, 'EV-POL-0887-01');
  add(c.cover_raised_days_before <= 30, 'Cover increased in the 30 days before the event', 15, 'EV-POL-0887-02');
  add(c.policies_on_deceased >= 3, 'Three or more policies on the same life', 15, 'EV-POL-0887-03');
  add(c.payer_funds_unrelated_lives >= 3, 'One payer funds several unrelated lives', 15, 'EV-PAY-0887-01');
  add(!c.beneficiary_immediate_family, 'Beneficiary is not immediate family', 5, 'EV-BEN-0887-01');
  add(c.third_party_proposer, 'Policy proposed by a third party', 5, 'EV-POL-0887-04');
  add(!c.consent_on_file, 'No insured-person consent on file', 10, 'EV-CON-0887-01');
  add(c.doc_hash_reused, 'Same document fingerprint appears on another claim', 15, 'EV-DOC-0887-01');
  return finish(c.id, 'claim', hits, [
    'A funeral cover bought after a diagnosis is common and lawful.',
    'A relative may pay for several family members, and a stokvel can pay for many lives.',
    'Consent may exist on paper and just not be uploaded yet.',
    'A shared template or one doctor can produce matching document fingerprints.',
    'The address could not be matched on the open map. Rural and informal addresses often do not match, so that is not counted.',
  ], 'A named reviewer checks the consent form, the payer link and the document source, then decides. Nothing is held or sent automatically.');
}

export function scoreAgent(a = PLANTED.agent): Scored {
  const hits: RuleHit[] = [];
  const lapse = a.lapsed_within_90d / a.policies_sold;
  if (lapse > a.peer_lapse_rate * 2) hits.push({ rule: `Lapse within 90 days is ${(lapse * 100).toFixed(0)}% against a peer rate of ${(a.peer_lapse_rate * 100).toFixed(0)}%`, points: 20, evidence_id: 'EV-AGT-001-01' });
  if (a.agent_phone_on_claim >= 2) hits.push({ rule: 'Agent phone number appears on several claims', points: 20, evidence_id: 'EV-AGT-001-02' });
  if (a.duplicate_policies >= 3) hits.push({ rule: 'Several duplicate policies for the same life', points: 15, evidence_id: 'EV-AGT-001-03' });
  if (a.early_claims_30d >= 5) hits.push({ rule: 'Several claims in the first 30 days', points: 15, evidence_id: 'EV-AGT-001-04' });
  if (a.clawbacks >= 5) hits.push({ rule: 'Repeated commission clawbacks', points: 10, evidence_id: 'EV-AGT-001-05' });
  if (a.complaints >= 3) hits.push({ rule: 'Several complaints or appeals', points: 5, evidence_id: 'EV-AGT-001-06' });
  return finish(a.id, 'agent', hits, [
    'An agent who sells in a high-lapse area or to a single employer group can look worse than peers.',
    'The agent phone may be on claims because the agent helps families fill in forms.',
    'Duplicate policies can come from a client who asked for a second plan.',
  ], 'A sales-quality manager reviews the sample with the agent present. Commission action only after a human decision.');
}

export function scoreProvider(p = PLANTED.provider): Scored {
  const hits: RuleHit[] = [];
  if (p.claims_6m > p.peer_median_claims_6m * 2) hits.push({ rule: `${p.claims_6m} claims in 6 months against a peer median of ${p.peer_median_claims_6m}`, points: 25, evidence_id: 'EV-PRV-001-01' });
  if (p.shared_bank_account_with_other_provider) hits.push({ rule: 'Bank account shared with another provider', points: 20, evidence_id: 'EV-PRV-001-02' });
  if (p.doc_anomalies >= 5) hits.push({ rule: 'Several document anomalies', points: 20, evidence_id: 'EV-PRV-001-03' });
  if (p.fraud_linked_claims >= 3) hits.push({ rule: 'Claims already linked to an open review', points: 15, evidence_id: 'EV-PRV-001-04' });
  hits.push({ rule: 'Innocent-control adjustment (large parlour in a high-mortality area)', points: p.innocent_control_adjust, evidence_id: 'EV-PRV-001-05' });
  return finish(p.id, 'provider', hits, [
    'A large or well-known parlour naturally handles more claims than the median.',
    'Two parlours can share a bank account when they have one owner.',
    'Document anomalies can come from a printer or scanner, not intent.',
    'The address could not be matched on the open map, which is a data gap and is not counted.',
  ], 'A provider-relations lead asks the parlour for its own records. A person decides any panel change.');
}

// ---- Bank-statement forensics ----
export const SA_BRANCH_CODES: Record<string, string> = { '632005': 'ABSA', '250655': 'FNB', '051001': 'Standard Bank', '198765': 'Nedbank', '470010': 'Capitec', '679000': 'TymeBank' };
export type Stmt = { name: string; bank: string; branch_code: string; opening: number; credits: number[]; debits: number[]; closing: number; producer: string; sha256_other_claims: string[]; sha256: string };
export const EDITORS = /canva|photoshop|illustrator|ilovepdf|smallpdf|sejda|pdf-xchange editor|gimp|word|libreoffice|microsoft.*print to pdf/i;
export type Finding = { check: string; result: 'ok' | 'lead' | 'data gap'; detail: string };
export function checkStatement(s: Stmt): Finding[] {
  const out: Finding[] = [];
  const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
  const calc = Math.round((s.opening + sum(s.credits) - sum(s.debits)) * 100) / 100;
  out.push(Math.abs(calc - s.closing) < 0.005 ? { check: 'Balance math', result: 'ok', detail: `Opening + credits - debits = ${calc.toFixed(2)}, matches the closing balance.` } : { check: 'Balance math', result: 'lead', detail: `Opening + credits - debits = ${calc.toFixed(2)} but the statement shows ${s.closing.toFixed(2)}. A rounding or a missing line can explain this; a person checks.` });
  const bank = SA_BRANCH_CODES[s.branch_code];
  out.push(!s.branch_code ? { check: 'Branch code', result: 'data gap', detail: 'No branch code on the statement. Not counted against anyone.' } : !bank ? { check: 'Branch code', result: 'lead', detail: `${s.branch_code} is not a universal branch code in the sample list. Some banks use branch-specific codes.` } : bank.toLowerCase() === s.bank.toLowerCase() ? { check: 'Branch code', result: 'ok', detail: `${s.branch_code} is the ${bank} universal code.` } : { check: 'Branch code', result: 'lead', detail: `${s.branch_code} belongs to ${bank} but the statement says ${s.bank}.` });
  out.push(!s.producer ? { check: 'PDF producer', result: 'data gap', detail: 'No producer recorded in the file.' } : EDITORS.test(s.producer) ? { check: 'PDF producer', result: 'lead', detail: `Made with "${s.producer}". Customers often re-save or convert statements, so this alone proves nothing.` } : { check: 'PDF producer', result: 'ok', detail: `Producer "${s.producer}" is not an editing tool.` });
  out.push(s.sha256_other_claims.includes(s.sha256) ? { check: 'Duplicate file fingerprint', result: 'lead', detail: 'The same file fingerprint is attached to another claim. One family can submit one statement twice.' } : { check: 'Duplicate file fingerprint', result: 'ok', detail: 'No other claim has this fingerprint.' });
  return out;
}
export async function sha256Hex(data: ArrayBuffer | string): Promise<string> {
  const buf = typeof data === 'string' ? new TextEncoder().encode(data) : new Uint8Array(data);
  const h = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
export const SAMPLE_STATEMENTS: Stmt[] = [
  { name: 'Sample statement A (clean)', bank: 'FNB', branch_code: '250655', opening: 5000, credits: [12000, 800], debits: [3500.5, 1200], closing: 13099.5, producer: 'Bank statement engine 4.2', sha256_other_claims: [], sha256: 'a1' },
  { name: 'Sample statement B (edited)', bank: 'Nedbank', branch_code: '632005', opening: 5000, credits: [12000], debits: [3500], closing: 20500, producer: 'Canva', sha256_other_claims: ['b2'], sha256: 'b2' },
  { name: 'Sample statement C (details missing)', bank: 'Capitec', branch_code: '', opening: 100, credits: [50], debits: [20], closing: 130, producer: '', sha256_other_claims: [], sha256: 'c3' },
];

// ---- Savings classes ----
export type Cls = 'A' | 'B' | 'C' | 'D';
// Step 8 (D7): fee on gross under the one model — 15% of creditable (A credited
// 100%, B 50%). The rows below carry the FEE; creditable value is amount x class credit.
export const RATE: Record<Cls, number> = { A: 0.15, B: 0.075, C: 0, D: 0 };
export type Cand = { id: string; label: string; amount: number; stage: 'before_payout' | 'after_payment' | 'flagged' | 'advisory'; proof: boolean; reconciled: boolean; claim_ref: string };
export function classify(c: Cand): { cls: Cls; why: string } {
  if (c.stage === 'before_payout' && c.proof) return { cls: 'A', why: 'Stopped before payout and a recorded step proves it.' };
  if (c.stage === 'after_payment' && c.proof && c.reconciled) return { cls: 'B', why: 'Found after payment, proven, and matched to a bank line.' };
  if (c.stage === 'advisory') return { cls: 'D', why: 'Advice or monitoring only. No money moved.' };
  return { cls: 'C', why: 'Flagged but not proven or not reconciled yet. It earns nothing until it is.' };
}
export function classTotals(cands: Cand[]) {
  const seen = new Set<string>(); const rows = cands.map((c) => { const dup = seen.has(c.claim_ref); seen.add(c.claim_ref); const k = classify(c); return { ...c, ...k, duplicate_of_earlier_row: dup, fee: dup ? 0 : c.amount * RATE[k.cls] }; });
  const by = (cl: Cls) => rows.filter((r) => r.cls === cl && !r.duplicate_of_earlier_row);
  const sum = (a: { amount: number }[]) => a.reduce((x, r) => x + r.amount, 0);
  return { rows, exposure: sum(rows.filter((r) => !r.duplicate_of_earlier_row)), class_a: sum(by('A')), class_b: sum(by('B')), class_c: sum(by('C')), class_d: sum(by('D')), fee: rows.reduce((x, r) => x + r.fee, 0) };
}
export const SAMPLE_CANDS: Cand[] = [
  { id: 'S1', label: 'Duplicate funeral claim stopped', amount: 85000, stage: 'before_payout', proof: true, reconciled: false, claim_ref: 'CLM-2026-00887' },
  { id: 'S2', label: 'Same claim counted again (must not add)', amount: 85000, stage: 'before_payout', proof: true, reconciled: false, claim_ref: 'CLM-2026-00887' },
  { id: 'S3', label: 'Overpayment found and repaid', amount: 40000, stage: 'after_payment', proof: true, reconciled: true, claim_ref: 'CLM-2026-00412' },
  { id: 'S4', label: 'Overpayment found, repayment not yet on the bank statement', amount: 30000, stage: 'after_payment', proof: true, reconciled: false, claim_ref: 'CLM-2026-00533' },
  { id: 'S5', label: 'Flag awaiting a person', amount: 120000, stage: 'flagged', proof: false, reconciled: false, claim_ref: 'CLM-2026-00601' },
  { id: 'S6', label: 'Process advice only', amount: 15000, stage: 'advisory', proof: false, reconciled: false, claim_ref: 'CLM-2026-00702' },
];

// ---- Savings ledger with approval, reversal and month freeze ----
export type LEntry = { id: string; month: string; label: string; cls: Cls; amount: number; status: 'draft' | 'pending' | 'approved' | 'rejected' | 'reversed'; approver?: string; reverses?: string; reason?: string };
export type Ledger = { entries: LEntry[]; frozen: Record<string, { by: string; total: number }>; audit: { n: number; action: string; entry?: string }[] };
export const newLedger = (): Ledger => ({ entries: [], frozen: {}, audit: [] });
const log = (l: Ledger, action: string, entry?: string): Ledger => ({ ...l, audit: [...l.audit, { n: l.audit.length + 1, action, entry }] });
const guard = (l: Ledger, month: string) => { if (l.frozen[month]) throw new Error('MONTH_FROZEN'); };
export function addEntry(l: Ledger, e: Omit<LEntry, 'status'>): Ledger { guard(l, e.month); if (e.amount <= 0) throw new Error('AMOUNT_POSITIVE'); return log({ ...l, entries: [...l.entries, { ...e, status: 'draft' }] }, 'create', e.id); }
export function setStatus(l: Ledger, id: string, status: 'pending' | 'approved' | 'rejected', approver?: string, reason?: string): Ledger {
  const e = l.entries.find((x) => x.id === id); if (!e) throw new Error('NOT_FOUND'); guard(l, e.month);
  if (status === 'approved' && !approver) throw new Error('APPROVER_REQUIRED');
  if (status === 'rejected' && !reason) throw new Error('REASON_REQUIRED');
  return log({ ...l, entries: l.entries.map((x) => (x.id === id ? { ...x, status, approver, reason } : x)) }, status, id);
}
export function reverse(l: Ledger, id: string, by: string, reason: string, month: string): Ledger {
  const e = l.entries.find((x) => x.id === id); if (!e || e.status !== 'approved') throw new Error('ONLY_APPROVED'); if (!reason) throw new Error('REASON_REQUIRED'); guard(l, month);
  const rid = `${id}-REV`; if (l.entries.some((x) => x.id === rid)) throw new Error('ALREADY_REVERSED');
  return log({ ...l, entries: [...l.entries.map((x) => (x.id === id ? { ...x, status: 'reversed' as const } : x)), { id: rid, month, label: `Reversal of ${id}`, cls: e.cls, amount: e.amount, status: 'approved', approver: by, reverses: id, reason }] }, 'reverse', id);
}
export const fee = (l: Ledger, month?: string) => l.entries.filter((e) => (!month || e.month === month)).reduce((s, e) => s + (e.reverses ? 0 : e.status === 'approved' ? e.amount * RATE[e.cls] : 0), 0);
export function freeze(l: Ledger, month: string, by: string): Ledger { guard(l, month); if (l.entries.some((e) => e.month === month && (e.status === 'draft' || e.status === 'pending'))) throw new Error('OPEN_ENTRIES'); return log({ ...l, frozen: { ...l.frozen, [month]: { by, total: fee(l, month) } } }, `freeze ${month}`); }
