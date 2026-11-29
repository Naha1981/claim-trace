import React from 'react';
import { FileUp, Landmark, Download } from 'lucide-react';
import { formatCents } from '../../lib/enterprise/format';
import type { BankBatch } from '../../lib/enterprise/types';
import { downloadJson, useOperations } from './useOperations';

const exampleStatement =
  'line_id,date,reference,amount\nSYN-BANK-001,2026-11-29,SYN-RECEIPT-01,1250.00\nSYN-BANK-002,2026-11-29,SYN-UNKNOWN,200.00';
const exampleExpected =
  'line_id,date,reference,amount\nSYN-EXPECTED-001,2026-11-29,SYN-RECEIPT-01,1250.00';

export function BankWorkbench() {
  const { state, error, busy, mutate, load, setError } = useOperations();
  const [statement, setStatement] = React.useState('');
  const [expected, setExpected] = React.useState('');
  const [label, setLabel] = React.useState('Synthetic receipt review');
  const [selected, setSelected] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState('');
  const batch =
    state?.batches.find((item) => item.id === selected) || state?.batches[0];
  async function upload(
    file: File | undefined,
    update: (text: string) => void,
  ) {
    if (!file) return;
    if (file.size > 250000) {
      setError('Use a CSV file smaller than 250 KB.');
      return;
    }
    try {
      update(await file.text());
    } catch {
      setError('Could not read that CSV file.');
    }
  }
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setNotice('');
    const created = await mutate<BankBatch>('/bank-imports', {
      label,
      statement_csv: statement,
      expected_csv: expected,
    });
    if (created) {
      setSelected(created.id);
      setNotice(
        'Statement imported and match proposals saved. No ledger balance was changed.',
      );
    }
  }
  const proposed =
    batch?.proposals.filter((row) => row.status === 'proposed') || [];
  return (
    <section className="ops-desk" aria-label="Bank matching workspace">
      <div className="ops-intro">
        <div>
          <p className="enterprise-eyebrow">Finance operations</p>
          <h2>Bank matching & reconciliation</h2>
          <p>
            Import receipts, compare exact references and amounts, and
            investigate exceptions before any accounting approval.
          </p>
        </div>
        <span className="enterprise-chip">
          <Landmark size={14} /> Bank feed not connected
        </span>
      </div>
      <div className="ops-warning">
        Uploaded sample CSVs are source inputs—not verified bank feeds. Matches
        are proposals only. This workbench does not update the savings ledger or
        establish cash receipt.
      </div>
      {error && (
        <p className="ops-error" role="alert">
          {error}
          <button onClick={() => void load()}>Reload workspace</button>
        </p>
      )}
      {notice && (
        <p className="ops-success" role="status">
          {notice}
        </p>
      )}
      <form onSubmit={submit} className="ops-card ops-form">
        <div className="ops-card-heading">
          <h3>Import a receipt batch</h3>
          <button
            type="button"
            onClick={() => {
              setStatement(exampleStatement);
              setExpected(exampleExpected);
            }}
          >
            Load synthetic CSV example
          </button>
        </div>
        <label>
          Batch label
          <input
            value={label}
            required
            minLength={3}
            maxLength={120}
            onChange={(event) => setLabel(event.target.value)}
          />
        </label>
        <p>
          Header for both files: <code>line_id,date,reference,amount</code>. ISO
          dates, positive rand amounts and unique source line IDs. Up to 500
          rows per file. No bank account numbers required.
        </p>
        <div className="ops-form-grid">
          <label>
            Statement CSV
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={(event) =>
                void upload(event.target.files?.[0], setStatement)
              }
            />
            <textarea
              aria-label="Statement CSV content"
              value={statement}
              required
              rows={7}
              onChange={(event) => setStatement(event.target.value)}
            />
          </label>
          <label>
            Expected receipts CSV
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={(event) =>
                void upload(event.target.files?.[0], setExpected)
              }
            />
            <textarea
              aria-label="Expected receipts CSV content"
              value={expected}
              required
              rows={7}
              onChange={(event) => setExpected(event.target.value)}
            />
          </label>
        </div>
        <div className="ops-actions">
          <button className="ops-primary" disabled={busy}>
            <FileUp size={16} />
            Import and propose matches
          </button>
          <small>
            Duplicate statements and reused source line IDs are rejected.
          </small>
        </div>
      </form>
      {state && !state.batches.length && (
        <div className="ops-card ops-empty">
          No imported batches yet. Load the synthetic example or supply
          synthetic CSV files.
        </div>
      )}
      {batch && (
        <div className="ops-card">
          <div className="ops-card-heading">
            <h3>Match proposals & exceptions</h3>
            <select
              aria-label="Imported batch"
              value={batch.id}
              onChange={(event) => setSelected(event.target.value)}
            >
              {state?.batches.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label} ·{' '}
                  {new Date(item.imported_at).toLocaleString('en-ZA')}
                </option>
              ))}
            </select>
          </div>
          <div className="ops-stats">
            <div>
              <span>Statement receipts</span>
              <strong>{batch.statement.length}</strong>
            </div>
            <div>
              <span>Unique match proposals</span>
              <strong>{proposed.length}</strong>
            </div>
            <div>
              <span>Unresolved exceptions</span>
              <strong>{batch.proposals.length - proposed.length}</strong>
            </div>
            <div>
              <span>Proposed amount · not booked</span>
              <strong>
                {formatCents(
                  proposed.reduce((sum, row) => sum + row.amount_cents, 0),
                )}
              </strong>
            </div>
          </div>
          <div className="ops-table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Statement line</th>
                  <th>Reference</th>
                  <th>Amount</th>
                  <th>Expected receipt</th>
                  <th>Match state</th>
                </tr>
              </thead>
              <tbody>
                {batch.proposals.map((proposal) => (
                  <tr key={proposal.line_id}>
                    <td>{proposal.line_id}</td>
                    <td>
                      {
                        batch.statement.find(
                          (line) => line.line_id === proposal.line_id,
                        )?.reference
                      }
                    </td>
                    <td>{formatCents(proposal.amount_cents)}</td>
                    <td>{proposal.expected_id || 'No unique match'}</td>
                    <td>
                      <span
                        className={`ops-status ${proposal.status === 'proposed' ? '' : 'ops-status-warning'}`}
                      >
                        {proposal.status.replaceAll('_', ' ')}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="ops-hash">
            Statement SHA-256: {batch.statement_sha256}
          </p>
          <p className="ops-hash">
            Expected-receipts SHA-256: {batch.expected_sha256}
          </p>
          <div className="ops-actions">
            <button
              onClick={() =>
                downloadJson(batch, `bank-proposals-${batch.id}.json`)
              }
            >
              <Download size={15} />
              Export matching pack
            </button>
            <span>Ledger updated: no · Finance reconciliation is separate</span>
          </div>
        </div>
      )}
    </section>
  );
}
