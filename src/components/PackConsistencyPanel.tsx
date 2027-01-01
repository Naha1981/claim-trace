import React from 'react';
import { checkPack, parseStatementLines, type ConsistencyCheck, type ConsistencyResult, type PackFacts, type PackVerdict } from '../lib/engine/documentConsistency';
import { syntheticValidSaId } from '../lib/engine/syntheticSaId';
import { authHeader } from '../lib/auth/clientAuth';
import { bytesToBase64 } from '../lib/intake/readUpload';
import { friendlyMessage } from '../lib/friendlyError';
import type { DocumentFinding } from '../lib/engine/docForensics';

// Does the claim pack agree with itself? Left: what the claim says. Right:
// what the documents say. Every check is listed with what to do next.
// Nothing here approves or rejects a claim.

const RESULT_LABEL: Record<ConsistencyResult, string> = { consistent: 'Agrees', inconsistent: 'Does not agree', cannot_verify: 'Cannot check: ask the issuer' };

const SAMPLE_LINES = `2026-09-01, Opening deposit, 1500.00, 2500.00
2026-09-05, Groceries, -420.50, 2079.50
2026-09-12, Salary, 16800.00, 8879.50
2026-09-20, Airtime, -99.00, 8780.50`;

type Form = Record<'insured_name' | 'date_of_death' | 'submitted_at' | 'payee_name' | 'payee_gender' | 'bank_account' | 'holder' | 'account_number' | 'opening' | 'closing' | 'lines' | 'id_number' | 'id_name' | 'dc_name' | 'dc_date' | 'dc_issued', string>;

export function editedPackSample(): Form {
  return {
    insured_name: 'Sipho Dlamini (fictional)', date_of_death: '2026-10-02', submitted_at: '2026-10-06', payee_name: 'Thandi Dlamini (fictional)', payee_gender: 'Female', bank_account: '62123456789',
    holder: 'Joe Soap (fictional)', account_number: '62123456789', opening: '1000.00', closing: '8780.50', lines: SAMPLE_LINES,
    id_number: syntheticValidSaId('850412512308'), id_name: 'Thandi Dlamini', dc_name: 'Sipho Dlamini', dc_date: '2026-10-02', dc_issued: '2026-10-03',
  };
}
const EMPTY = Object.fromEntries(Object.keys(editedPackSample()).map((k) => [k, ''])) as Form;
const money = (s: string) => (s.trim() === '' ? null : Number(s.replace(/[R\s,]/g, '')));

export function factsFromForm(f: Form): PackFacts {
  return {
    claim: { insured_name: f.insured_name, date_of_death: f.date_of_death, submitted_at: f.submitted_at, payee_name: f.payee_name, payee_gender: f.payee_gender, bank_account: f.bank_account },
    statement: f.lines.trim() || f.holder || f.opening || f.closing ? { account_holder: f.holder, account_number: f.account_number, opening_balance: money(f.opening), closing_balance: money(f.closing), lines: parseStatementLines(f.lines) } : undefined,
    id_document: f.id_number || f.id_name ? { id_number: f.id_number, name: f.id_name } : undefined,
    death_certificate: f.dc_name || f.dc_date ? { name: f.dc_name, date_of_death: f.dc_date, issued: f.dc_issued } : undefined,
  };
}

export type AssessedPack = {
  documents: Array<{ file_name: string; type: string; fields: Record<string, string>; transactions: number; error?: string }>;
  pack: PackVerdict;
  findings: DocumentFinding[];
};

/** Send documents to the server reader: names each type, pulls fields, runs the pack checks on what was read. Nothing is stored server-side. */
export async function assessUploadedDocuments(files: Array<{ name: string; bytes: Uint8Array }>): Promise<AssessedPack> {
  const res = await fetch('/api/intake/documents/assess', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeader() },
    body: JSON.stringify({ documents: files.map((f) => ({ file_name: f.name, content_base64: bytesToBase64(f.bytes) })) }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(friendlyMessage(res.status, data));
  return data as AssessedPack;
}

const checkList = (checks: ConsistencyCheck[]) => (
  <ul className="pc-results">
    {checks.map((c) => (
      <li key={c.id} className={`pc-r pc-r-${c.result}`} data-testid={`pc-${c.id}`}>
        <span className="pc-chip">{RESULT_LABEL[c.result]}</span>
        <div><b>{c.group}: {c.label}</b><p>{c.detail}</p>{c.result !== 'consistent' && <small>Next: {c.next_step}</small>}</div>
      </li>
    ))}
  </ul>
);

export function PackConsistencyPanel() {
  const [f, setF] = React.useState<Form>(editedPackSample);
  const [upFiles, setUpFiles] = React.useState<File[]>([]);
  const [upBusy, setUpBusy] = React.useState(false);
  const [upError, setUpError] = React.useState('');
  const [up, setUp] = React.useState<AssessedPack | null>(null);
  const v = React.useMemo(() => checkPack(factsFromForm(f)), [f]);
  async function readDocuments() {
    if (!upFiles.length) { setUpError('Choose at least one claim document (PDF) first.'); return; }
    setUpBusy(true); setUpError('');
    try {
      const files = await Promise.all(upFiles.map(async (file) => ({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) })));
      setUp(await assessUploadedDocuments(files));
    } catch (e) {
      setUpError(e instanceof Error ? e.message : 'The documents could not be read.');
    } finally { setUpBusy(false); }
  }
  const field = (k: keyof Form, label: string, type = 'text') => (
    <label className="pc-field">{label}<input type={type} value={f[k]} aria-label={label} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></label>
  );
  return (
    <section className="pc" data-testid="pack-check" aria-label="Claim pack consistency">
      <div className="pc-head">
        <div>
          <h2>Does the claim pack agree with itself?</h2>
          <p>A file alone cannot show whether a well-made document is genuine. ClaimTrace checks that the documents agree with each other and with the claim, and flags what it cannot check.</p>
        </div>
        <div className="pc-actions">
          <button type="button" className="ct-btn ct-btn-secondary" onClick={() => setF(editedPackSample())}>Load edited sample</button>
          <button type="button" className="ct-btn ct-btn-secondary" onClick={() => setF(EMPTY)}>Clear</button>
        </div>
      </div>
      <div className="pc-upload">
        <p><b>Or read the documents themselves.</b> Choose a claim pack — claim form, death certificate, ID, bank statement, invoice (PDFs). ClaimTrace reads each document, names what it is, pulls the named fields off the page, and runs the same checks on what it read, instead of asking a person to retype the facts. Nothing is stored. Sign in first.</p>
        <input type="file" accept=".pdf,.txt" multiple aria-label="Claim documents to read" onChange={(e) => setUpFiles([...(e.target.files ?? [])])} />
        <button type="button" className="ct-btn ct-btn-secondary" disabled={upBusy} onClick={() => void readDocuments()}>{upBusy ? 'Reading…' : 'Read documents and check the pack'}</button>
        {upError && <p role="alert">{upError}</p>}
        {up && (
          <div data-testid="pack-upload-result">
            {up.documents.map((d) => (
              <div key={d.file_name}>
                <p><b>{d.file_name}</b> — read as: {d.type.replace(/_/g, ' ')}{d.error ? ` (${d.error})` : ''}</p>
                {!d.error && Object.keys(d.fields).length > 0 && (
                  <dl>{Object.entries(d.fields).map(([k, val]) => <div key={k}><dt>{k.replace(/_/g, ' ')}</dt><dd>{val}</dd></div>)}</dl>
                )}
              </div>
            ))}
            <p><b>From the documents:</b> {up.pack.text}</p>
            {checkList(up.pack.checks)}
            {up.findings.length > 0 && (
              <ul>{up.findings.map((x) => <li key={x.finding_id}><b>{x.kind.replace(/_/g, ' ')}</b><p>{x.summary}</p><p><b>Innocent explanations:</b> {x.innocent_explanations.join(' ')}</p><p><b>What resolves it:</b> {x.next_human_step}</p></li>)}</ul>
            )}
          </div>
        )}
      </div>
      <div className={`pc-verdict pc-${v.verdict}`} role="status" data-testid="pack-verdict">
        <b>{v.verdict === 'inconsistent' ? 'Does not agree' : v.verdict === 'not_verified' ? 'Not verified' : 'Agrees with itself'}</b>
        <span>{v.text}</span>
      </div>
      <ul className="pc-results">
        {v.checks.map((c) => (
          <li key={c.id} className={`pc-r pc-r-${c.result}`} data-testid={`pc-${c.id}`}>
            <span className="pc-chip">{RESULT_LABEL[c.result]}</span>
            <div><b>{c.group}: {c.label}</b><p>{c.detail}</p>{c.result !== 'consistent' && <small>Next: {c.next_step}</small>}</div>
          </li>
        ))}
      </ul>
      <details className="network-info">
        <summary>Edit the details</summary>
        <div className="pc-grid">
          <fieldset><legend>The claim says</legend>
            {field('insured_name', 'Insured person')}{field('date_of_death', 'Date of death', 'date')}{field('submitted_at', 'Claim submitted', 'date')}
            {field('payee_name', 'Payee')}{field('payee_gender', 'Payee gender')}{field('bank_account', 'Account to pay')}
          </fieldset>
          <fieldset><legend>The documents say</legend>
            {field('holder', 'Statement account holder')}{field('account_number', 'Statement account number')}
            {field('opening', 'Opening balance')}{field('closing', 'Closing balance')}
            <label className="pc-field pc-wide">Statement lines: date, description, amount, balance<textarea rows={5} value={f.lines} aria-label="Statement lines" onChange={(e) => setF({ ...f, lines: e.target.value })} /></label>
            {field('id_number', 'Number printed on the ID card')}{field('id_name', 'Name on the ID')}
            {field('dc_name', 'Name on death certificate')}{field('dc_date', 'Date of death on certificate', 'date')}{field('dc_issued', 'Certificate issued', 'date')}
          </fieldset>
        </div>
      </details>
    </section>
  );
}
