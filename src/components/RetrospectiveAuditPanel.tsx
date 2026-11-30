import React from "react";
import { authHeader } from "../lib/auth/clientAuth";
import {
  makeAuditPayments,
  validateAuditPayment,
  type AuditPayment,
  type AuditLead,
} from "../lib/engine/retrospectiveAudit";
import { formatCents } from "../lib/enterprise/format";

async function request(path: string, body?: unknown) {
  const response = await fetch("/api/retrospective" + path, {
    method: body === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json", ...authHeader() },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const result = await response.json();
  if (!response.ok)
    throw Error(
      result.error || "Audit request failed. No successful result is claimed.",
    );
  return result;
}
function download(name: string, text: string, type = "application/json") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function RetrospectiveAuditPanel() {
  const [rows, setRows] = React.useState<AuditPayment[]>([]);
  const [jobId, setJobId] = React.useState("");
  const [result, setResult] = React.useState<any>(null);
  const [leads, setLeads] = React.useState<
    Array<AuditLead & { evidence_id: string }>
  >([]);
  const [message, setMessage] = React.useState("");
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [consent, setConsent] = React.useState(false);
  const inFlight = React.useRef(false);
  async function guarded(task: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      await task();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Audit unavailable.");
    } finally {
      setBusy(false);
      inFlight.current = false;
    }
  }
  async function load(id: string) {
    const snapshot = await request(`/jobs/${encodeURIComponent(id)}`);
    const findings = await request(`/jobs/${encodeURIComponent(id)}/findings`);
    setResult(snapshot);
    setLeads(findings.items);
    setMessage(
      `Audit ${snapshot.status}: ${snapshot.rows} payment rows retained. No money booked.`,
    );
    return snapshot;
  }
  async function run() {
    await guarded(async () => {
      let id = jobId;
      if (!id) {
        const job = await request("/jobs", {
          synthetic_only: true,
          period_start: "2026-06-01",
          period_end: "2026-11-30",
        });
        id = job.id;
        setJobId(id);
      }
      // Retries use the same job and chunk indices. The server verifies hashes;
      // changed content cannot silently replace earlier chunks.
      for (let i = 0; i < rows.length; i += 5000) {
        setMessage(
          `Uploading chunk ${i / 5000 + 1} of ${Math.ceil(rows.length / 5000)}…`,
        );
        await request(`/jobs/${encodeURIComponent(id)}/chunks`, {
          chunk_index: i / 5000,
          rows: rows.slice(i, i + 5000),
        });
      }
      await request(`/jobs/${encodeURIComponent(id)}/run`, {});
      await load(id);
    });
  }
  return (
    <section className="network-box" aria-label="Durable six-month audit">
      <h3>Six-month audit · durable 5,000-row chunks</h3>
      <p>
        June–November 2026 · synthetic payment records only · up to 100,000
        rows. Cross-chunk comparisons use the entire job. This is deterministic
        analysis, not an AI or external verification run.
      </p>
      <p>
        Candidate exposure is not protected, saved, found or recovered money.
        Finance sign-off and bank reconciliation remain outstanding. No claim or
        ledger is changed.
      </p>
      <div className="network-controls">
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            const sample = makeAuditPayments(10000);
            sample[5000] = {
              ...sample[5000],
              claim_id: sample[0].claim_id,
              policy_id: sample[0].policy_id,
              insured_id: sample[0].insured_id,
            };
            setRows(sample);
            setJobId("");
            setResult(null);
            setLeads([]);
            setMessage(
              "10,000 fictional payment rows prepared; one cross-chunk excess-payment candidate planted.",
            );
          }}
        >
          Prepare 10,000-row synthetic audit
        </button>
        <label>
          Synthetic payments JSON
          <input
            type="file"
            accept="application/json,.json"
            disabled={busy}
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (!file) return;
              void guarded(async () => {
                if (file.size > 40_000_000)
                  throw Error("Synthetic JSON file limit is 40 MB.");
                const input = JSON.parse(await file.text());
                if (
                  !Array.isArray(input) ||
                  !input.length ||
                  input.length > 100000
                )
                  throw Error("Upload 1–100,000 synthetic payment records.");
                const checked = input.map((row) =>
                  validateAuditPayment(row, "2026-06-01", "2026-11-30"),
                );
                setRows(checked);
                setJobId("");
                setResult(null);
                setLeads([]);
                setMessage(`${checked.length} synthetic records prepared.`);
              });
            }}
          />
        </label>
      </div>
      <label>
        <input
          type="checkbox"
          checked={consent}
          disabled={busy}
          onChange={(event) => setConsent(event.target.checked)}
        />{" "}
        I confirm fictional aliases only; this run is not a claim decision,
        recovery action or Finance approval.
      </label>
      <div className="network-controls">
        <button
          type="button"
          disabled={busy || !consent || !rows.length}
          onClick={() => void run()}
        >
          Run or retry six-month audit
        </button>
        <button
          type="button"
          disabled={busy || !rows.length}
          onClick={() =>
            download("synthetic-six-month-payments.json", JSON.stringify(rows))
          }
        >
          Download synthetic input
        </button>
      </div>
      <label>
        Audit job ID
        <input
          aria-label="Audit job ID"
          value={jobId}
          disabled={busy}
          onChange={(event) => setJobId(event.target.value)}
        />
      </label>
      <button
        type="button"
        disabled={busy || !jobId}
        onClick={() =>
          void guarded(async () => {
            await load(jobId);
          })
        }
      >
        Reload saved audit
      </button>
      <p role="status">{message}</p>
      {error && <p role="alert">{error}</p>}
      {result?.summary && (
        <>
          <dl>
            <dt>Claims reviewed</dt>
            <dd>{result.summary.claims_reviewed}</dd>
            <dt>Unverified candidate exposure</dt>
            <dd>{formatCents(result.summary.candidate_exposure_cents)}</dd>
            <dt>Protected / saved / found / recovered / fees booked</dt>
            <dd>R 0.00 / R 0.00 / R 0.00 / R 0.00 / R 0.00</dd>
            <dt>Finance / bank reconciliation</dt>
            <dd>Not signed off / not reconciled</dd>
          </dl>
          <p>
            Provisional Class A: {result.summary.class_a_candidates} · Class B:{" "}
            {result.summary.class_b_candidates} · Class C:{" "}
            {result.summary.class_c_candidates}. First {leads.length} of{" "}
            {result.findings_count} findings shown.
          </p>
          {leads.map((lead) => (
            <details key={lead.evidence_id}>
              <summary>
                {lead.rule} · {lead.claim_ids.join(", ")} · Tier {lead.tier}{" "}
                candidate
              </summary>
              <p>
                Record reference: {lead.evidence_id}. Evidence class:{" "}
                {lead.evidence_class}.
              </p>
              <p>Innocent explanation: {lead.innocent_explanation}</p>
              <p>Resolution: {lead.resolution}</p>
              <p>
                Independent human verification required. Review and appeal
                route: Needs Your OK. No adverse action was proposed.
              </p>
            </details>
          ))}
          <ul>
            {result.limits.map((limit: string) => (
              <li key={limit}>{limit}</li>
            ))}
          </ul>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void guarded(async () => {
                const all: unknown[] = [];
                for (
                  let offset = 0;
                  offset < result.findings_count;
                  offset += 500
                ) {
                  const page = await request(
                    `/jobs/${encodeURIComponent(result.id)}/findings?limit=500&offset=${offset}`,
                  );
                  all.push(...page.items);
                }
                const snapshot = await request(
                  `/jobs/${encodeURIComponent(result.id)}`,
                );
                download(
                  "six-month-audit-review-pack.json",
                  JSON.stringify({ ...snapshot, findings: all }, null, 2),
                );
              })
            }
          >
            Export complete JSON review pack
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void guarded(async () => {
                const { jsPDF } = await import("jspdf");
                const pdf = new jsPDF();
                const text = [
                  "SYNTHETIC AUDIT - NOT FINANCE SIGNED",
                  `Job: ${result.id}`,
                  "Period: June-November 2026",
                  `Payment rows: ${result.rows}; claims: ${result.summary.claims_reviewed}`,
                  `Unverified exposure: ${formatCents(result.summary.candidate_exposure_cents)}`,
                  "Protected / saved / found / recovered / fees: R 0.00",
                  "Finance: not signed. Bank: not reconciled. ROI: not established.",
                  `Audit reference: ${result.audit_reference}`,
                  "No external checks, claim decisions or messages executed.",
                  "Lawrence would not pay for this yet.",
                  ...result.limits,
                ];
                const lines = pdf.splitTextToSize(text.join("\n\n"), 175);
                let y = 18;
                for (const line of lines) {
                  if (y > 280) {
                    pdf.addPage();
                    y = 18;
                  }
                  pdf.text(line, 16, y);
                  y += 6;
                }
                pdf.save("six-month-audit-draft.pdf");
              })
            }
          >
            Export draft audit PDF
          </button>
        </>
      )}
    </section>
  );
}
