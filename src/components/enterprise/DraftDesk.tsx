import React from 'react';
import {
  FileText,
  Send,
  Download,
  Plus,
  CheckCheck,
  LockKeyhole,
} from 'lucide-react';
import type {
  DraftInput,
  DraftKind,
  InvoiceInput,
  OperationsDraft,
} from '../../lib/enterprise/types';
import {
  invoiceTotals,
  zarToCents,
} from '../../lib/engine/enterpriseOperations';
import { formatCents } from '../../lib/enterprise/format';
import { storedAuth } from '../../lib/auth/clientAuth';
import { downloadJson, useOperations } from './useOperations';
import { safeErrorText } from '../../lib/friendlyError';
import { useDataMode } from '../../lib/uiSettings';

export interface DraftSource {
  id: string;
  title: string;
  body: string;
}
const labels: Record<DraftKind, string> = {
  inquiry: 'Inquiry',
  legal: 'Legal review pack',
  dispatch: 'Dispatch pack',
  invoice: 'Invoice draft',
  document: 'Board document',
};
const statusLabel = (status: string) => status.replaceAll('_', ' ');

async function exportPdf(draft: OperationsDraft, own = false) {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF();
  const totals = draft.invoice_totals;
  const text = `${own ? 'DRAFT' : 'SAMPLE DRAFT'} - NOT FOR ISSUE\n${draft.title}\nReference: ${draft.case_ref}\nState: ${statusLabel(draft.status)} | Revision ${draft.version}\n\n${draft.body}\n${draft.invoice ? '\nLINE ITEMS\n' + draft.invoice.lines.map((line) => `${line.description} | ${line.quantity} x ${formatCents(line.unit_cents)}`).join('\n') : ''}${totals ? `\nSubtotal: ${formatCents(totals.subtotal_cents)}\nTax assumption: ${formatCents(totals.tax_cents)}\nDraft total: ${formatCents(totals.total_cents)}` : ''}\n\nContent SHA-256: ${draft.content_sha256}\n${draft.source_document ? `Bound source: ${draft.source_document.id} | v${draft.source_document.version}\nSource content hash: ${draft.source_document.content_sha256}\n` : ''}${draft.review ? `Content reviewer: ${draft.review.actor}\nReview reason: ${draft.review.reason}\n` : 'No content approval recorded.\n'}Integrity hash is not a certified signature. This is not legal advice, a tax invoice, a payment instruction, delivery confirmation or a claim decision.`;
  const lines: string[] = doc.splitTextToSize(text, 175);
  let y = 18;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  for (const line of lines) {
    if (y > 275) {
      doc.addPage();
      y = 18;
    }
    doc.text(line, 16, y);
    y += 5;
  }
  doc.save(`${own ? 'draft' : 'sample-draft'}-${draft.id}.pdf`);
}

export function DraftDesk({
  kind,
  sources,
  intro,
}: {
  kind: DraftKind;
  sources: DraftSource[];
  intro: string;
}) {
  const operations = useOperations();
  const ownData = useDataMode() === 'insurer';
  const { state, busy, error, mutate, setError } = operations;
  const [selected, setSelected] = React.useState<OperationsDraft | null>(null);
  const [sourceId, setSourceId] = React.useState(
    sources[0]?.id || 'SYN-GENERAL',
  );
  const [title, setTitle] = React.useState(
    `${labels[kind]} · ${sources[0]?.id || 'SYN-GENERAL'}`,
  );
  const [body, setBody] = React.useState(
    sources[0]?.body ||
      `${ownData ? 'DRAFT' : 'SAMPLE DRAFT'}. Record the purpose, source references and next human review step here. No external action has been approved.`,
  );
  const [channel, setChannel] = React.useState<DraftInput['channel']>(
    kind === 'inquiry'
      ? 'whatsapp'
      : kind === 'dispatch'
        ? 'email'
        : 'internal',
  );
  const [reason, setReason] = React.useState('');
  const [reviewDecision, setReviewDecision] = React.useState('approve_content');
  const [notice, setNotice] = React.useState('');
  const [lines, setLines] = React.useState([
    {
      description: 'Describe the contracted service',
      quantity: '1',
      price: '0.00',
    },
  ]);
  const [tax, setTax] = React.useState('0');
  const [filter, setFilter] = React.useState('all');
  const drafts =
    state?.drafts.filter(
      (draft) =>
        draft.kind === kind && (filter === 'all' || draft.status === filter),
    ) || [];
  const current = selected
    ? state?.drafts.find((draft) => draft.id === selected.id) || selected
    : null;
  const locked = Boolean(
    current && ['pending_review', 'reviewed'].includes(current.status),
  );
  let invoice: InvoiceInput | undefined;
  let financeError = '';
  let totals;
  if (kind === 'invoice') {
    try {
      const bps = zarToCents(tax);
      invoice = {
        lines: lines.map((line) => ({
          description: line.description,
          quantity: Number(line.quantity),
          unit_cents: zarToCents(line.price),
        })),
        tax_basis_points: bps,
      };
      totals = invoiceTotals(invoice);
    } catch (cause) {
      financeError =
        safeErrorText(cause, 'Invalid line item.');
    }
  }
  function loadDraft(draft: OperationsDraft) {
    setSelected(draft);
    setTitle(draft.title);
    setSourceId(draft.case_ref);
    setBody(draft.body);
    setChannel(draft.channel);
    setNotice('');
    setReason('');
    if (draft.invoice) {
      setTax(String(draft.invoice.tax_basis_points / 100));
      setLines(
        draft.invoice.lines.map((line) => ({
          description: line.description,
          quantity: String(line.quantity),
          price: (line.unit_cents / 100).toFixed(2),
        })),
      );
    }
  }
  function newDraft() {
    setSelected(null);
    setNotice('');
    setReason('');
    setTitle(`${labels[kind]} · ${sources[0]?.id || 'SYN-GENERAL'}`);
    setSourceId(sources[0]?.id || 'SYN-GENERAL');
    setBody(
      sources[0]?.body ||
        `${ownData ? 'DRAFT' : 'SAMPLE DRAFT'}. Record the source references, purpose and next human review step here.`,
    );
    setLines([
      {
        description: 'Describe the contracted service',
        quantity: '1',
        price: '0.00',
      },
    ]);
    setTax('0');
  }
  async function save(event: React.FormEvent) {
    event.preventDefault();
    setNotice('');
    if (financeError) {
      setError(financeError);
      return;
    }
    const input: DraftInput = {
      kind,
      title,
      body,
      case_ref: sourceId,
      channel,
      ...(invoice ? { invoice } : {}),
    };
    const result = await mutate<OperationsDraft>(
      current ? `/drafts/${current.id}/revise` : '/drafts',
      { ...input, ...(current ? { version: current.version } : {}) },
    );
    if (result) {
      loadDraft(result);
      setNotice('Draft saved to this workspace. Nothing sent or paid.');
    }
  }
  async function transition(action: 'submit' | 'review' | 'send') {
    if (!current) return;
    const result = await mutate<OperationsDraft>(
      `/drafts/${current.id}/${action}`,
      { version: current.version, reason, decision: reviewDecision },
    );
    if (result) {
      loadDraft(result);
      setNotice(
        action === 'submit'
          ? 'Submitted for independent content review. No external action authorised.'
          : 'Content review recorded. No delivery, payment or claim decision occurred.',
      );
    }
  }
  const dirty = Boolean(
    current &&
      (title !== current.title ||
        body !== current.body ||
        sourceId !== current.case_ref ||
        channel !== current.channel ||
        (kind === 'invoice' &&
          JSON.stringify(invoice) !== JSON.stringify(current.invoice))),
  );
  return (
    <section className="ops-desk" aria-label={`${labels[kind]} workspace`}>
      <div className="ops-intro">
        <div>
          <p className="enterprise-eyebrow">New enterprise workspace</p>
          <h2>{labels[kind]} workbench</h2>
          <p>{intro}</p>
        </div>
        <button onClick={newDraft}>
          <Plus size={16} />
          New draft
        </button>
      </div>
      <div className="ops-warning">
        <LockKeyhole size={17} />
        <span>
          Sample records only. Content review is not claim approval. Provider
          not configured: no messages, legal filings, invoices or payments are
          issued.
        </span>
      </div>
      {error && (
        <div className="ops-error" role="alert">
          {error}
          <button onClick={() => void operations.load()}>
            Reload workspace
          </button>
        </div>
      )}
      {notice && (
        <p className="ops-success" role="status">
          {notice}
        </p>
      )}
      <div className="ops-split">
        <aside className="ops-card ops-saved">
          <div className="ops-card-heading">
            <h3>Saved drafts</h3>
            <span>{drafts.length}</span>
          </div>
          <label>
            Filter status
            <select
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
            >
              <option value="all">All statuses</option>
              {['draft', 'pending_review', 'reviewed', 'changes_requested'].map(
                (status) => (
                  <option key={status} value={status}>
                    {statusLabel(status)}
                  </option>
                ),
              )}
            </select>
          </label>
          {!state && !error && <p role="status">Loading saved work…</p>}
          {state && !drafts.length && (
            <p className="ops-empty">
              No drafts in this view. Start with a source record on the right.
            </p>
          )}
          {drafts.map((draft) => (
            <button
              className={`ops-draft-row ${current?.id === draft.id ? 'is-selected' : ''}`}
              key={draft.id}
              onClick={() => loadDraft(draft)}
            >
              <FileText size={17} />
              <span>
                <strong>{draft.title}</strong>
                <small>
                  {statusLabel(draft.status)} · v{draft.version}
                </small>
              </span>
            </button>
          ))}
        </aside>
        <div className="ops-card">
          <div className="ops-card-heading">
            <h3>{current ? 'Review saved content' : 'Prepare a new draft'}</h3>
            <span className="enterprise-chip">
              {current ? statusLabel(current.status) : 'Unsaved'}
              {dirty ? ' · unsaved edits' : ''}
            </span>
          </div>
          <form onSubmit={save} className="ops-form">
            <div className="ops-form-grid">
              <label>
                Source reference
                <select
                  aria-label="Source reference"
                  value={sourceId}
                  disabled={locked}
                  onChange={(event) => {
                    const source = sources.find(
                      (item) => item.id === event.target.value,
                    );
                    setSourceId(event.target.value);
                    if (source) {
                      setBody(source.body);
                      setTitle(`${labels[kind]} · ${source.id}`);
                    }
                  }}
                >
                  {!sources.some((source) => source.id === sourceId) && (
                    <option value={sourceId}>{sourceId}</option>
                  )}
                  {sources.map((source) => (
                    <option key={source.id} value={source.id}>
                      {source.title}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Delivery channel
                <select
                  aria-label="Delivery channel"
                  value={channel}
                  disabled={locked}
                  onChange={(event) =>
                    setChannel(event.target.value as DraftInput['channel'])
                  }
                >
                  <option value="internal">Internal only</option>
                  <option value="email">Email draft</option>
                  <option value="whatsapp">WhatsApp draft</option>
                  <option value="print">Print pack</option>
                </select>
              </label>
            </div>
            <label>
              Draft title
              <input
                value={title}
                required
                minLength={3}
                maxLength={160}
                disabled={locked}
                onChange={(event) => setTitle(event.target.value)}
              />
            </label>
            <label>
              Draft content
              <textarea
                aria-label="Draft content"
                value={body}
                required
                minLength={20}
                maxLength={20000}
                rows={12}
                disabled={locked}
                onChange={(event) => setBody(event.target.value)}
              />
            </label>
            {kind === 'invoice' && (
              <fieldset disabled={locked}>
                <legend>
                  Contract line items · no assumed performance fee
                </legend>
                {lines.map((line, index) => (
                  <div className="ops-invoice-line" key={index}>
                    <label>
                      Service {index + 1}
                      <input
                        value={line.description}
                        required
                        maxLength={200}
                        onChange={(event) =>
                          setLines((items) =>
                            items.map((item, n) =>
                              n === index
                                ? { ...item, description: event.target.value }
                                : item,
                            ),
                          )
                        }
                      />
                    </label>
                    <label>
                      Quantity {index + 1}
                      <input
                        type="number"
                        min="1"
                        max="10000"
                        step="1"
                        value={line.quantity}
                        onChange={(event) =>
                          setLines((items) =>
                            items.map((item, n) =>
                              n === index
                                ? { ...item, quantity: event.target.value }
                                : item,
                            ),
                          )
                        }
                      />
                    </label>
                    <label>
                      Unit ZAR {index + 1}
                      <input
                        inputMode="decimal"
                        value={line.price}
                        onChange={(event) =>
                          setLines((items) =>
                            items.map((item, n) =>
                              n === index
                                ? { ...item, price: event.target.value }
                                : item,
                            ),
                          )
                        }
                      />
                    </label>
                    <button
                      type="button"
                      disabled={locked || lines.length === 1}
                      aria-label={`Remove line ${index + 1}`}
                      onClick={() =>
                        setLines((items) => items.filter((_, n) => n !== index))
                      }
                    >
                      ×
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  disabled={locked || lines.length >= 50}
                  onClick={() =>
                    setLines((items) => [
                      ...items,
                      { description: '', quantity: '1', price: '0.00' },
                    ])
                  }
                >
                  Add line item
                </button>
                <label>
                  Tax assumption (%)
                  <input
                    aria-label="Tax assumption (%)"
                    value={tax}
                    inputMode="decimal"
                    onChange={(event) => setTax(event.target.value)}
                  />
                  <small>
                    Confirm registration and applicable tax treatment
                    independently. This is not a tax invoice.
                  </small>
                </label>
                {financeError ? (
                  <p className="ops-error">{financeError}</p>
                ) : (
                  totals && (
                    <dl className="ops-totals">
                      <div>
                        <dt>Subtotal</dt>
                        <dd>{formatCents(totals.subtotal_cents)}</dd>
                      </div>
                      <div>
                        <dt>Tax assumption</dt>
                        <dd>{formatCents(totals.tax_cents)}</dd>
                      </div>
                      <div>
                        <dt>Draft total</dt>
                        <dd>{formatCents(totals.total_cents)}</dd>
                      </div>
                    </dl>
                  )
                )}
              </fieldset>
            )}
            <div className="ops-actions">
              <button
                className="ops-primary"
                type="submit"
                disabled={busy || locked || Boolean(financeError)}
              >
                Save draft
              </button>
              {current && !locked && (
                <button
                  type="button"
                  disabled={busy || dirty}
                  onClick={() => void transition('submit')}
                >
                  <Send size={15} />
                  Submit for review
                </button>
              )}
              {current && (
                <>
                  <button
                    type="button"
                    disabled={dirty}
                    onClick={() => {
                      downloadJson(current, `draft-${current.id}.json`);
                      setNotice(`Record exported: draft-${current.id}.json was sent to your browser's downloads (${new Date().toLocaleTimeString()}). It is a sample draft, not for issue.`);
                    }}
                  >
                    <Download size={15} />
                    Export record
                  </button>
                  <button
                    type="button"
                    disabled={dirty}
                    onClick={() => {
                      void exportPdf(current, ownData)
                        .then(() => setNotice(`Draft PDF created: ${ownData ? 'draft' : 'sample-draft'}-${current.id}.pdf was sent to your browser's downloads (${new Date().toLocaleTimeString()}). It is marked ${ownData ? 'DRAFT' : 'SAMPLE DRAFT'}, not for issue.`))
                        .catch(() =>
                          setError('PDF export failed. No document was issued.'),
                        );
                    }}
                  >
                    Download draft PDF
                  </button>
                </>
              )}
            </div>
          </form>
          {current && (
            <div className="ops-review">
              <p className="enterprise-eyebrow">Independent content review</p>
              <p>
                {storedAuth()
                  ? 'An authorised reviewer other than the author may review the saved content.'
                  : 'Sign in as an authorised, independent reviewer to record content approval.'}
              </p>
              {current.status === 'pending_review' && (
                <>
                  <label>
                    Review decision
                    <select
                      value={reviewDecision}
                      onChange={(event) =>
                        setReviewDecision(event.target.value)
                      }
                    >
                      <option value="approve_content">
                        Approve content only
                      </option>
                      <option value="request_changes">Request changes</option>
                    </select>
                  </label>
                  <label>
                    Reviewer reason
                    <textarea
                      aria-label="Reviewer reason"
                      value={reason}
                      minLength={8}
                      maxLength={1000}
                      rows={3}
                      onChange={(event) => setReason(event.target.value)}
                    />
                  </label>
                  <button
                    disabled={busy || reason.trim().length < 8}
                    onClick={() => void transition('review')}
                  >
                    <CheckCheck size={15} />
                    Record content review
                  </button>
                </>
              )}
              {current.review && (
                <p>
                  Reviewed by {current.review.actor}: {current.review.reason}
                </p>
              )}
              <p className="ops-hash">
                Content SHA-256: {current.content_sha256}
              </p>
              <small>
                Hash integrity is not a certified signature or legal
                admissibility finding.
              </small>
              {kind === 'dispatch' && (
                <button disabled={busy} onClick={() => void transition('send')}>
                  Check dispatch readiness
                </button>
              )}
            </div>
          )}
        </div>
      </div>
      {state && (
        <details className="ops-card ops-audit">
          <summary>
            Workspace review trail ·{' '}
            {state.audit_valid
              ? 'Stored hash chain intact'
              : 'Integrity check failed'}
          </summary>
          <p>
            Filtered to your accessible records. Internal integrity checks are
            not independent audit certification.
          </p>
          <ol>
            {state.audit
              .slice(-20)
              .reverse()
              .map((event) => (
                <li key={event.id}>
                  <time>{new Date(event.at).toLocaleString('en-ZA')}</time>
                  <strong>{event.action.replaceAll('_', ' ')}</strong>
                  <span>
                    {event.actor} · v{event.version}
                  </span>
                </li>
              ))}
          </ol>
        </details>
      )}
    </section>
  );
}
