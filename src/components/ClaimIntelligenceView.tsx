import React from "react";
import { formatDate } from '../utils/format';
import { safeErrorText } from '../lib/friendlyError';
import { authHeader, storedAuth } from "../lib/auth/clientAuth";
import { ScanSearch } from "lucide-react";
import { EmptyState } from "./EmptyState";
import "./forensic-desk.css";

const headers = () => {
  let code = "";
  try {
    code = localStorage.getItem("nahashield-access-code") || "";
  } catch {
    /* no storage */
  }
  return { ...authHeader(), ...(code ? { "x-nahashield-access-code": code } : {}) };
};
async function api(path: string, method = "GET", body?: unknown) {
  const token = storedAuth()?.token;
  const r = await fetch("/api/claim-intelligence" + path, {
    method,
    headers: { ...headers(), "content-type": "application/json" },
    cache: "no-store",
    redirect: "error",
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await r.json();
  if (token !== storedAuth()?.token) throw Error("Session changed; reopen ClaimTrace Intelligence.");
  if (!r.ok) throw Error(data.error || "ClaimTrace Intelligence unavailable.");
  return data;
}
const fileToBase64 = (f: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
    reader.onerror = () => reject(Error("Could not read the capture file."));
    reader.readAsDataURL(f);
  });

export function ClaimIntelligenceView({ onSignIn }: { onSignIn: () => void }) {
  const [context, setContext] = React.useState<any>();
  const [claimId, setClaimId] = React.useState("");
  const [kase, setKase] = React.useState<any>();
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [form, setForm] = React.useState<Record<string, any>>({
    purpose: "",
    lawful_basis: "claim_assessment",
    reason: "",
    subject: "deceased",
    type: "username",
    value: "",
    source_document: "",
    claimant_name: "",
    deceased_name: "",
    death_date: "",
    n_url: "",
    n_publisher: "",
    n_published: "",
    n_death: "",
    n_match: "unclear",
    note: "",
  });
  const [file, setFile] = React.useState<File | null>(null);
  const [review, setReview] = React.useState<Record<string, { assessment: string; comment: string }>>({});
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));
  const act = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(safeErrorText(e, "Unavailable."));
    } finally {
      setBusy(false);
    }
  };
  const load = async (select?: string) => {
    const v = await api("/context");
    setContext(v);
    const id = select || claimId || v.cases[0]?.claim_id || "";
    setClaimId(id);
    if (id) setKase(await api("/cases/" + encodeURIComponent(id)));
  };
  const post = async (path: string, body: unknown, method = "POST") => {
    const v = await api("/cases/" + encodeURIComponent(claimId) + path, method, body);
    if (v && v.claim_id) setKase(v);
    else setKase(await api("/cases/" + encodeURIComponent(claimId)));
    setContext(await api("/context"));
  };
  const download = async () => {
    const r = await fetch("/api/claim-intelligence/cases/" + encodeURIComponent(claimId) + "/dossier", {
      headers: headers(),
      cache: "no-store",
      redirect: "error",
    });
    if (!r.ok) throw Error("Dossier export unavailable.");
    const u = URL.createObjectURL(await r.blob()),
      a = document.createElement("a");
    a.href = u;
    a.download = `claimtrace-intelligence-${claimId}.zip`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(u), 1000);
  };
  if (!storedAuth()?.token)
    return (
      <EmptyState
        icon={ScanSearch}
        headingLevel="h1"
        title="ClaimTrace Intelligence"
        body="Deceased-person checks for funeral claims. Every search needs a named sign-in and a second person's approval."
        points={["Public-record leads, never findings", "Four-eyes approval before any search", "Dossier export with sources"]}
        action={<button type="button" className="ct-btn-primary" onClick={onSignIn}>Sign in</button>}
      />
    );
  const a = kase?.assessment;
  const leads = (kase?.items || []).filter((i: any) => i.kind === "profile_lead");
  const notices = (kase?.items || []).filter((i: any) => i.kind === "death_notice");
  const signals = (kase?.items || []).filter((i: any) => i.kind === "identifier_signal");
  const TOOL_NAMES: Record<string, string> = { maigret: "Maigret", social_analyzer: "Social Analyzer", spiderfoot: "SpiderFoot" };
  const timeline = [
    ...(kase?.items || []).map((i: any) => ({ at: i.discovered_at, text: i.kind === "death_notice" ? `Death notice captured: ${i.publisher}` : i.kind === "identifier_signal" ? `Identifier signal (${i.subject}): ${i.signal}` : `Possible profile (${i.subject}): ${i.site}` })),
    ...(kase?.searches || []).map((s: any) => ({ at: s.completed_at || s.submitted_at || "", text: `${TOOL_NAMES[s.tool] || s.tool} search (${s.subject}): ${s.status}${s.error ? " · " + s.error : ""}` })),
    ...(kase?.notes || []).map((n: any) => ({ at: n.at, text: "Note: " + n.note.slice(0, 80) })),
  ]
    .filter((t) => t.at)
    .sort((x, y) => String(y.at).localeCompare(String(x.at)));
  const ItemRow = ({ i }: { i: any }) => {
    const r = review[i.id] || { assessment: "possible", comment: "" };
    return (
      <li className="fd-record">
        <strong>{i.kind === "death_notice" ? i.publisher : i.kind === "identifier_signal" ? i.signal.replace("_", " ") : i.site}</strong> · {i.subject} ·{" "}
        {i.kind === "identifier_signal" ? (
          <span>{i.value}</span>
        ) : (
          <a href={i.url} target="_blank" rel="noreferrer noopener">
            {i.url}
          </a>
        )}
        <div>
          <small>
            Found {formatDate(i.discovered_at)} · Published {i.published_at ? formatDate(i.published_at) : "unknown"} · {i.retrieval_method} · Confidence {i.confidence} · {i.verification}
          </small>
        </div>
        {i.kind === "death_notice" && (
          <div>
            <small>
              Stated date of death: {i.stated_death_date ?? "not stated"} · Name matches: {i.name_matches} · Capture SHA-256: {i.capture_sha256 ?? "no copy captured"}
            </small>
          </div>
        )}
        {(i.also_found_by || []).length > 0 && (
          <div>
            <small>Also found by: {i.also_found_by.join(", ")} (same URL from another tool; still a lead, not identity)</small>
          </div>
        )}
        {i.record_sha256 && (
          <div>
            <small>Record SHA-256: {i.record_sha256}</small>
          </div>
        )}
        <p>
          <em>{i.identity_match}</em>
        </p>
        {(i.reviews || []).map((rv: any, n: number) => (
          <p key={n}>
            <small>
              {rv.at} {rv.role} assessed {rv.assessment}: {rv.comment}
            </small>
          </p>
        ))}
        <div className="fd-toolbar">
          <select aria-label={"Assessment for " + i.id} value={r.assessment} onChange={(e) => setReview((v) => ({ ...v, [i.id]: { ...r, assessment: e.target.value } }))}>
            <option value="confirmed">Confirmed</option>
            <option value="probable">Probable</option>
            <option value="possible">Possible</option>
            <option value="rejected">Rejected (not this person / irrelevant)</option>
          </select>
          <input aria-label={"Review comment for " + i.id} placeholder="Why? (what you checked)" value={r.comment} onChange={(e) => setReview((v) => ({ ...v, [i.id]: { ...r, comment: e.target.value } }))} />
          <button disabled={busy} onClick={() => void act(() => post("/items/" + i.id + "/review", r))}>
            Record assessment
          </button>
        </div>
      </li>
    );
  };
  return (
    <section className="fd-shell" aria-label="ClaimTrace Intelligence">
      <header>
        <h1>ClaimTrace Intelligence</h1>
        <p>
          Automated claimant and deceased investigation support. Every result is a <strong>lead for human review</strong>, not a finding. Nothing here can reject, delay or repudiate a claim.
        </p>
        <button disabled={busy} onClick={() => void act(() => load())}>
          {context ? "Refresh" : "Open ClaimTrace Intelligence"}
        </button>
      </header>
      {error && (
        <p role="alert" className="fd-error">
          {error}
        </p>
      )}
      {context && (
        <>
          <p role="status">
            OSINT worker: {context.worker_connected ? "connected" : "not connected (searches are queued as NOT_SUBMITTED until a worker outside Arena is deployed)"}. Tools:{" "}
            {Object.values(context.tools || {}).join(" · ")}. Every result is a lead for human review, never a finding.
          </p>
          <div className="fd-grid">
            <nav aria-label="Claims">
              <h2>Claims</h2>
              <ul>
                {context.cases.map((c: any) => (
                  <li key={c.claim_id}>
                    <button aria-pressed={c.claim_id === claimId} disabled={busy} onClick={() => void act(() => load(c.claim_id))}>
                      {c.claim_id} · {c.deceased_alias}
                      <small>
                        {c.claimant_scope_open ? " · claimant referred" : " · deceased checks only"} · {c.conflicts} conflicts · {c.open_questions} questions
                      </small>
                    </button>
                  </li>
                ))}
              </ul>
            </nav>
            {kase && (
              <div>
                <h2>Claim {kase.claim_id}</h2>
                <section aria-label="Purpose and lawful basis">
                  <h3>1. Purpose and lawful basis (POPIA)</h3>
                  {kase.basis ? (
                    <p>
                      {context.lawful_bases[kase.basis.lawful_basis]} — “{kase.basis.purpose}” (recorded by {kase.basis.recorded_by})
                    </p>
                  ) : (
                    <div className="fd-toolbar">
                      <select aria-label="Lawful basis" value={form.lawful_basis} onChange={set("lawful_basis")}>
                        {Object.entries(context.lawful_bases).map(([k, v]: any) => (
                          <option key={k} value={k}>
                            {v}
                          </option>
                        ))}
                      </select>
                      <input aria-label="Purpose" placeholder="Purpose of this investigation" value={form.purpose} onChange={set("purpose")} />
                      <button disabled={busy} onClick={() => void act(() => post("/basis", { purpose: form.purpose, lawful_basis: form.lawful_basis }))}>
                        Record basis
                      </button>
                    </div>
                  )}
                  <h3>Claimant footprint</h3>
                  {kase.claimant_scope ? (
                    <p>Referred: “{kase.claimant_scope.reason}” ({kase.claimant_scope.opened_by})</p>
                  ) : (
                    <div className="fd-toolbar">
                      <input aria-label="Referral reason" placeholder="Why is this claim referred for claimant checks?" value={form.reason} onChange={set("reason")} />
                      <button disabled={busy} onClick={() => void act(() => post("/claimant-scope", { reason: form.reason }))}>
                        Open claimant checks
                      </button>
                    </div>
                  )}
                </section>
                <section aria-label="Claim facts">
                  <h3>2. Facts from submitted documents</h3>
                  <p>
                    Deceased: {kase.subjects.deceased.facts.claimed_name ?? "name not recorded"} · date of death {kase.subjects.deceased.facts.claimed_death_date ?? "not recorded"} · Claimant: {kase.subjects.claimant.facts.claimed_name ?? "not recorded"}
                  </p>
                  <div className="fd-toolbar">
                    <input aria-label="Deceased name" placeholder="Deceased name (as on certificate)" value={form.deceased_name} onChange={set("deceased_name")} />
                    <input aria-label="Claimed date of death" type="date" value={form.death_date} onChange={set("death_date")} />
                    <button disabled={busy} onClick={() => void act(() => post("/facts", { subject: "deceased", claimed_name: form.deceased_name || null, claimed_death_date: form.death_date || null }, "PUT"))}>
                      Save deceased facts
                    </button>
                    <input aria-label="Claimant name" placeholder="Claimant name" value={form.claimant_name} onChange={set("claimant_name")} />
                    <button disabled={busy} onClick={() => void act(() => post("/facts", { subject: "claimant", claimed_name: form.claimant_name || null, claimed_death_date: null }, "PUT"))}>
                      Save claimant facts
                    </button>
                  </div>
                </section>
                <section aria-label="Identifiers">
                  <h3>3. Identifiers to search (never ID numbers, bank or medical details)</h3>
                  <ul>
                    {kase.identifiers.map((i: any) => (
                      <li key={i.id}>
                        {i.subject} · {i.type}: {i.value} · from {i.source_document} · added by {i.added_by} ·{" "}
                        {i.approved_by ? (
                          `approved by ${i.approved_by}`
                        ) : (
                          <button disabled={busy} onClick={() => void act(() => post("/identifiers/" + i.id + "/approve", { confirm_purpose: true }))}>
                            Approve search (second person)
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                  <div className="fd-toolbar">
                    <select aria-label="Identifier subject" value={form.subject} onChange={set("subject")}>
                      <option value="deceased">Deceased</option>
                      <option value="claimant">Claimant</option>
                    </select>
                    <select aria-label="Identifier type" value={form.type} onChange={set("type")}>
                      <option value="username">Username</option>
                      <option value="email">Email</option>
                      <option value="phone">Phone</option>
                      <option value="full_name">Full name</option>
                      <option value="alias">Alias</option>
                    </select>
                    <input aria-label="Identifier value" placeholder="Value" value={form.value} onChange={set("value")} />
                    <input aria-label="Source document" placeholder="Which document it came from" value={form.source_document} onChange={set("source_document")} />
                    <button disabled={busy} onClick={() => void act(() => post("/identifiers", { subject: form.subject, type: form.type, value: form.value, source_document: form.source_document }))}>
                      Add identifier
                    </button>
                  </div>
                  <h3>Searches</h3>
                  <ul>
                    {kase.searches.map((s: any) => (
                      <li key={s.id}>
                        {TOOL_NAMES[s.tool] || s.tool} · {s.subject} · {s.status}
                        {s.error ? ` · ${s.error === "TOOL_NOT_INSTALLED_ON_WORKER" ? "tool not switched on at the OSINT worker" : s.error}` : ""}
                        {typeof s.leads_found === "number"
                          ? s.sites_in_scope
                            ? ` · ${s.leads_found} possible profiles of ${s.sites_in_scope} sites checked`
                            : ` · ${s.leads_found} possible profiles`
                          : ""}
                        {s.signals_found ? ` · ${s.signals_found} identifier signals` : ""}
                        {s.sites_failed ? ` · ${s.sites_failed} could not be checked (not the same as "not found")` : ""}
                        {s.bot_checks_detected ? ` · ${s.bot_checks_detected} bot checks reported, not bypassed` : ""}{" "}
                        {s.status === "NOT_SUBMITTED" ? (
                          <button disabled={busy} onClick={() => void act(() => post("/searches/" + s.id + "/retry", {}))}>
                            Retry
                          </button>
                        ) : (
                          !["SUCCEEDED", "FAILED", "CANCELLED"].includes(s.status) && (
                            <button disabled={busy} onClick={() => void act(() => post("/searches/" + s.id + "/refresh", {}))}>
                              Check results
                            </button>
                          )
                        )}
                      </li>
                    ))}
                  </ul>
                </section>
                <section aria-label="Death verification">
                  <h3>4. Death verification — capture a public death notice or obituary</h3>
                  <div className="fd-toolbar">
                    <input aria-label="Notice URL" placeholder="https://… public notice URL" value={form.n_url} onChange={set("n_url")} />
                    <input aria-label="Publisher" placeholder="Publisher" value={form.n_publisher} onChange={set("n_publisher")} />
                    <label>
                      Published <input aria-label="Notice published date" type="date" value={form.n_published} onChange={set("n_published")} />
                    </label>
                    <label>
                      Date of death stated <input aria-label="Notice date of death" type="date" value={form.n_death} onChange={set("n_death")} />
                    </label>
                    <select aria-label="Name matches" value={form.n_match} onChange={set("n_match")}>
                      <option value="yes">Name matches</option>
                      <option value="no">Name does not match</option>
                      <option value="unclear">Unclear</option>
                    </select>
                    <input aria-label="Capture file" type="file" accept=".pdf,.png,.jpg,.jpeg,.html,.txt" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
                    <button
                      disabled={busy}
                      onClick={() =>
                        void act(async () => {
                          const b64 = file ? await fileToBase64(file) : null;
                          const type = file ? (file.type || (file.name.endsWith(".txt") ? "text/plain" : "")) : null;
                          await post("/death-notices", {
                            url: form.n_url,
                            publisher: form.n_publisher,
                            published_at: form.n_published || null,
                            stated_death_date: form.n_death || null,
                            name_matches: form.n_match,
                            capture_base64: b64,
                            capture_type: type,
                          });
                          setFile(null);
                        })
                      }
                    >
                      Capture notice
                    </button>
                  </div>
                </section>
                <section aria-label="Assessment">
                  <h3>5. Correlation</h3>
                  <h4>Conflicts ({a.conflicts.length})</h4>
                  <ul>{a.conflicts.map((x: any, n: number) => <li key={n}>{x.text}</li>)}</ul>
                  <h4>Corroborations ({a.corroborations.length})</h4>
                  <ul>{a.corroborations.map((x: any, n: number) => <li key={n}>{x.text}</li>)}</ul>
                  <h4>Questions for the investigator ({a.open_questions.length})</h4>
                  <ul>{a.open_questions.map((x: any, n: number) => <li key={n}>{x.text}</li>)}</ul>
                  <h4>Suggested requests</h4>
                  <ul>{a.suggested_requests.map((x: string, n: number) => <li key={n}>{x}</li>)}</ul>
                  <p>
                    <small>{a.limitation}</small>
                  </p>
                </section>
                <section aria-label="Evidence items">
                  <h3>6. Evidence items</h3>
                  <h4>Identity footprint — possible profiles ({leads.length})</h4>
                  <ul>{leads.map((i: any) => <ItemRow key={i.id} i={i} />)}</ul>
                  <h4>Identifier signals ({signals.length})</h4>
                  <ul>{signals.map((i: any) => <ItemRow key={i.id} i={i} />)}</ul>
                  <h4>Death notices ({notices.length})</h4>
                  <ul>{notices.map((i: any) => <ItemRow key={i.id} i={i} />)}</ul>
                </section>
                <section aria-label="Checklist and notes">
                  <h3>7. Checklist, notes and timeline</h3>
                  <ul>
                    {kase.checklist.map((t: any) => (
                      <li key={t.id}>
                        <label>
                          <input type="checkbox" checked={t.done} disabled={busy} onChange={(e) => void act(() => post("/checklist/" + t.id, { done: e.target.checked }))} /> {t.text}
                        </label>
                      </li>
                    ))}
                  </ul>
                  <div className="fd-toolbar">
                    <input aria-label="Investigator note" placeholder="Investigator note" value={form.note} onChange={set("note")} />
                    <button disabled={busy} onClick={() => void act(() => post("/notes", { note: form.note }))}>
                      Add note
                    </button>
                  </div>
                  <ol aria-label="Investigation timeline">
                    {timeline.map((t, n) => (
                      <li key={n}>
                        <small>{t.at}</small> {t.text}
                      </li>
                    ))}
                  </ol>
                  <button disabled={busy} onClick={() => void act(download)}>
                    Download investigation dossier (ZIP)
                  </button>
                </section>
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}
