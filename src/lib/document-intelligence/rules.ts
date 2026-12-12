// Document-intelligence rules. Every output is an investigation LEAD with evidence,
// a benign explanation and a next check. Nothing here is an accusation or a saving.
export type Field = { label: string; value: string; original?: string; page: number | null; bbox?: unknown };
export type Doc = { name: string; sha256: string; fields: Field[]; markdown?: string; reviewed?: boolean };
export type Source = { file: string; page: number | null; field: string; value: string };
export type Lead = {
  id: string;
  rule: string;
  title: string;
  wording: string;
  benign_explanation: string;
  next_check: string;
  claim_ref: string | null;
  amount_at_stake_cents: number;
  sources: Source[];
  status: 'lead_pending_human_review';
};

const CLAIM = 'claim-form.pdf';
const PAY = 'payment-advice.pdf';
const POL = 'policy-schedule.pdf';

const get = (d: Doc | undefined, label: string): Field | undefined => d?.fields.find((f) => f.label === label);
const val = (d: Doc | undefined, label: string) => get(d, label)?.value?.trim() || undefined;
const src = (d: Doc, f: string): Source => ({ file: d.name, page: get(d, f)?.page ?? null, field: f, value: val(d, f) ?? '' });

/** Strict ZAR parse to whole cents. Returns null for anything that is not a plain amount. */
export function toCents(v: string | undefined): number | null {
  if (v === undefined) return null;
  const s = v.replace(/^R\s*/i, '').replace(/[\s,]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const [r, c = ''] = s.split('.');
  return Number(r) * 100 + Number((c + '00').slice(0, 2));
}
const isoDate = (v: string | undefined) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : null);

function mk(n: number, rule: string, title: string, wording: string, benign: string, next: string, claim: string | null, cents: number, sources: Source[]): Lead {
  return { id: `DOC-${String(n).padStart(3, '0')}`, rule, title, wording, benign_explanation: benign, next_check: next, claim_ref: claim, amount_at_stake_cents: cents, sources, status: 'lead_pending_human_review' };
}

/** Analyse one claim pack. Missing or unreadable fields never produce a lead; they are listed in `not_assessed`. */
export function analysePack(docs: Doc[]): { leads: Lead[]; not_assessed: string[] } {
  const claim = docs.find((d) => d.name === CLAIM), pay = docs.find((d) => d.name === PAY), pol = docs.find((d) => d.name === POL);
  const leads: Lead[] = [];
  const na: string[] = [];
  const claimRef = val(claim, 'Claim reference') ?? val(pay, 'Claim reference') ?? null;
  let n = 0;
  const push = (rule: string, title: string, wording: string, benign: string, next: string, cents: number, sources: Source[]) =>
    leads.push(mk(++n, rule, title, wording, benign, next, claimRef, cents, sources));
  const need = (ok: boolean, what: string) => { if (!ok) na.push(what); return ok; };
  const paid = toCents(val(pay, 'Paid amount ZAR'));

  if (claim && pay && need(!!val(claim, 'Bank reference') && !!val(pay, 'Bank reference'), 'Bank reference comparison needs both claim form and payment advice')) {
    const a = val(claim, 'Bank reference')!, b = val(pay, 'Bank reference')!;
    if (a !== b) push('bank_reference_differs', 'Payment destination needs review',
      'The bank reference on the claim form differs from the payment advice. This is an investigation lead, not a finding of wrongdoing or a verified saving.',
      'An approved bank-detail change may not be included in this pack.',
      'Obtain the authorised beneficiary-change instruction and reconcile the payment destination through the insurer approved process.',
      paid ?? 0, [src(claim, 'Bank reference'), src(pay, 'Bank reference')]);
  }
  if (claim && pay) {
    const req = toCents(val(claim, 'Requested amount ZAR'));
    if (need(req !== null && paid !== null, 'Requested vs paid amount needs a readable amount on both documents') && paid! > req!)
      push('paid_exceeds_requested', 'Paid amount is higher than requested',
        'The paid amount is higher than the requested amount. This is a lead for review, not a finding of overpayment.',
        'The claim may have been revised upward or include interest or costs not shown in this pack.',
        'Obtain the revised claim or the assessor note that explains the difference.', paid! - req!, [src(claim, 'Requested amount ZAR'), src(pay, 'Paid amount ZAR')]);
  }
  if (pol && pay) {
    const ben = toCents(val(pol, 'Benefit amount ZAR'));
    if (need(ben !== null && paid !== null, 'Paid vs benefit amount needs a readable amount on both documents') && paid! > ben!)
      push('paid_exceeds_benefit', 'Paid amount is higher than the policy benefit',
        'The paid amount is higher than the benefit on the policy schedule. This is a lead for review, not a finding of overpayment.',
        'A rider, indexation or earlier endorsement may raise the benefit and may be missing from this pack.',
        'Obtain the full policy history and any endorsements.', paid! - ben!, [src(pol, 'Benefit amount ZAR'), src(pay, 'Paid amount ZAR')]);
  }
  for (const [label, a, b] of [['Policy reference', claim, pol], ['Policy reference', claim, pay], ['Claim reference', claim, pay], ['Insured reference', claim, pol], ['Beneficiary reference', claim, pol]] as const) {
    const x = val(a, label), y = val(b, label);
    if (a && b && x && y && x !== y)
      push(`${label.toLowerCase().replace(/ /g, '_')}_differs`, `${label} differs between documents`,
        `The ${label.toLowerCase()} on ${a.name} differs from ${b.name}. This is an investigation lead, not a finding of wrongdoing.`,
        'A typing error, re-issued reference or document from another claim may have been included.',
        'Confirm the reference against the insurer system of record.', paid ?? 0, [src(a, label), src(b, label)]);
  }
  const cd = isoDate(val(claim, 'Claim date')), pd = isoDate(val(pay, 'Payment date')), inc = isoDate(val(pol, 'Inception date'));
  if (cd && pd && pd < cd)
    push('paid_before_claim', 'Payment date is before the claim date',
      'The payment date is earlier than the claim date. This is a lead for review, not a finding of wrongdoing.',
      'The claim form may carry a later re-submission date, or the payment may relate to an earlier claim.',
      'Check the claim registration timestamp and the payment ledger.', paid ?? 0, [src(claim!, 'Claim date'), src(pay!, 'Payment date')]);
  if (cd && inc && cd < inc)
    push('claim_before_inception', 'Claim date is before policy inception',
      'The claim date is earlier than the policy inception date. This is a lead for review, not a finding of wrongdoing.',
      'The policy may have been replaced or re-incepted, or the date may be mistyped.',
      'Check prior policy history and the original claim notification.', paid ?? 0, [src(claim!, 'Claim date'), src(pol!, 'Inception date')]);
  return { leads, not_assessed: na };
}

/** Across several packs: the same payment reference appearing on different claims. */
export function crossPackLeads(packs: Array<{ id: string; docs: Doc[] }>): Lead[] {
  const seen = new Map<string, Array<{ pack: string; claim: string | null; doc: Doc }>>();
  for (const p of packs) {
    const pay = p.docs.find((d) => d.name === PAY);
    const ref = val(pay, 'Payment reference');
    if (pay && ref) seen.set(ref, [...(seen.get(ref) ?? []), { pack: p.id, claim: val(pay, 'Claim reference') ?? null, doc: pay }]);
  }
  const out: Lead[] = [];
  let n = 100;
  for (const [ref, hits] of seen) {
    const claims = new Set(hits.map((h) => h.claim));
    if (hits.length > 1 && claims.size > 1)
      out.push(mk(++n, 'payment_reference_reused', 'Same payment reference appears on different claims',
        'The same payment reference appears on payment advices for different claims. This is an investigation lead, not a confirmed duplicate payment.',
        'A batch payment or a reference re-used by the payer system may cover several claims.',
        'Check the bank statement lines for each payment.', null, 0,
        hits.map((h) => ({ file: `${h.pack}/${h.doc.name}`, page: get(h.doc, 'Payment reference')?.page ?? null, field: 'Payment reference', value: ref }))));
  }
  return out;
}
