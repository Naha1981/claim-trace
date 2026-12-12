import React from "react";
import { formatDateTime } from '../utils/format';
import { safeErrorText } from '../lib/friendlyError';
import { authHeader, storedAuth } from "../lib/auth/clientAuth";
import "./forensic-desk.css";
const headers = () => {
  let code = "";
  try {
    code = localStorage.getItem("nahashield-access-code") || "";
  } catch {
    /* no storage */
  }
  return {
    ...authHeader(),
    ...(code ? { "x-nahashield-access-code": code } : {}),
  };
};
async function api(path: string, method = "GET", body?: unknown) {
  const token = storedAuth()?.token;
  const r = await fetch("/api/external-research" + path, {
    method,
    headers: { ...headers(), "content-type": "application/json" },
    cache: "no-store",
    redirect: "error",
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await r.json();
  if (token !== storedAuth()?.token)
    throw Error("Session changed; reopen research.");
  if (!r.ok) throw Error(data.error || "Research unavailable.");
  return data;
}
/** Plain-language reasons for honest access failures. ClaimTrace never
 * bypasses these; no evidence is created when they occur. */
const ACCESS_BARRIER_TEXT: Record<string, string> = {
  BOT_CHECK_DETECTED_NO_BYPASS:
    "The source showed a bot check or CAPTCHA. ClaimTrace stopped and did not try to get around it. No evidence was recorded; open the source manually if needed.",
  LOGIN_OR_PAYWALL_NO_BYPASS:
    "The source requires a login or subscription. ClaimTrace does not bypass access controls. No evidence was recorded.",
  ACCESS_RESTRICTED_NO_BYPASS:
    "The source refused access (401/403). Nothing was bypassed and no evidence was recorded.",
  ROBOTS_DISALLOWED:
    "The source's robots.txt does not allow this page to be fetched automatically. No evidence was recorded.",
  SOURCE_OPERATOR_REVIEW_REQUIRED:
    "This source is switched off on the research service. Only reviewed sources (currently SAFLII) can be used.",
  SERVICE_QUEUE_FULL_RETRY_LATER:
    "The research service is busy (it runs one job at a time). Try again in a few minutes.",
};

export function ExternalResearchView({ onSignIn }: { onSignIn: () => void }) {
  const [context, setContext] = React.useState<any>();
  const [tab, setTab] = React.useState("Research search");
  const [source, setSource] = React.useState("saflii");
  const [topic, setTopic] = React.useState("insurance_fraud");
  const [mode, setMode] = React.useState("retrieve");
  const [url, setUrl] = React.useState("");
  const [purpose, setPurpose] = React.useState("");
  const [authorised, setAuthorised] = React.useState(false);
  const [selected, setSelected] = React.useState<any>();
  const [claim, setClaim] = React.useState("");
  const [reason, setReason] = React.useState("");
  const [monitors, setMonitors] = React.useState<any[]>([]);
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const epoch = React.useRef(0);
  const pending = React.useRef<any>(undefined);
  React.useEffect(() => {
    let session = storedAuth()?.token;
    const check = () => {
      if (session !== storedAuth()?.token) {
        session = storedAuth()?.token;
        epoch.current++;
        setContext(undefined);
        setSelected(undefined);
        setPurpose("");
        setReason("");
        setUrl("");
        setAuthorised(false);
        setMonitors([]);
        pending.current = undefined;
      }
    };
    const timer = setInterval(check, 500);
    window.addEventListener("storage", check);
    return () => {
      clearInterval(timer);
      window.removeEventListener("storage", check);
    };
  }, []);
  const act = async (fn: () => Promise<void>) => {
    const g = epoch.current;
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      if (g === epoch.current)
        setError(safeErrorText(e, "Research unavailable."));
    } finally {
      setBusy(false);
    }
  };
  const load = async () => {
    const g = epoch.current,
      value = await api("/context");
    if (g !== epoch.current) return;
    setContext(value);
    setClaim((c) => c || value.claims[0]?.claim_id || "");
  };
  const open = async (id: string) => {
    const g = epoch.current;
    const value = await api("/jobs/" + id);
    if (g === epoch.current) setSelected(value);
    await load();
  };
  const download = async (id: string, suffix: string) => {
    const token = storedAuth()?.token;
    const r = await fetch("/api/external-research/jobs/" + id + "/" + suffix, {
      headers: headers(),
      cache: "no-store",
      redirect: "error",
    });
    if (!r.ok)
      throw Error("Evidence download unavailable or integrity failed.");
    const b = await r.blob();
    if (token !== storedAuth()?.token)
      throw Error("Session changed; download blocked.");
    const u = URL.createObjectURL(b),
      a = document.createElement("a");
    a.href = u;
    a.download =
      "claimtrace-research-" + id + (suffix === "pack" ? ".zip" : ".bin");
    a.click();
    setTimeout(() => URL.revokeObjectURL(u), 1000);
  };
  const record = selected?.record;
  const library = (context?.library || []).filter((r: any) =>
    tab === "News intelligence"
      ? r.source_classification === "Secondary"
      : tab === "Regulatory intelligence"
        ? ["fsca", "fic", "ombud", "osti"].includes(r.source_id)
        : tab === "Court case intelligence"
          ? ["saflii", "judiciary"].includes(r.source_id)
          : true,
  );
  return (
    <main className="forensic-desk">
      <header className="fd-heading">
        <div>
          <p className="fd-eyebrow">CLAIMTRACE / PUBLIC-SOURCE RESEARCH</p>
          <h1>External Intelligence &amp; Evidence Research</h1>
          <p>
            Find sources. Preserve context. Verify before relying on a finding.
          </p>
        </div>
        <span className="fd-badge">Human-led · synthetic evaluation</span>
      </header>
      <div className="fd-safety">
        Primary describes the publisher, not confirmation of a statement. News
        allegations are secondary reporting, not established court findings. No
        automatic identity matching, adverse claim action or financial
        recognition.
      </div>
      <div className="fd-toolbar">
        <button disabled={busy} onClick={() => void act(load)}>
          Open research workspace
        </button>
        <button onClick={onSignIn}>Sign in</button>
        <span>
          {context?.connected
            ? "External endpoint configured — real independent retrieval still requires verification."
            : "External service not connected. Local installation does not remove Arena network restrictions."}
        </span>
      </div>
      {error && (
        <p role="alert" className="fd-error">
          {error}
        </p>
      )}
      <nav className="fd-tabs" aria-label="Research sections">
        {[
          "Research search",
          "Court case intelligence",
          "Case library",
          "Regulatory intelligence",
          "News intelligence",
          "Research history",
          "Monitoring",
        ].map((t) => (
          <button
            key={t}
            aria-current={tab === t ? "page" : undefined}
            onClick={() => setTab(t)}
          >
            {t}
          </button>
        ))}
      </nav>
      {!context ? (
        <p>
          Sign in and open your research workspace. The service is independently
          deployable; nothing here claims a live judgment has been retrieved.
        </p>
      ) : (
        <div className="fd-layout">
          <aside className="fd-card">
            <h2>Research request</h2>
            <label>
              Source organisation
              <select
                value={source}
                onChange={(e) => {
                  setSource(e.target.value);
                  setMode("retrieve");
                }}
              >
                {context.sources.map((s: any) => (
                  <option key={s.id} value={s.id}>
                    {s.organisation} · {s.classification}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Public-interest topic
              <select value={topic} onChange={(e) => setTopic(e.target.value)}>
                {Object.entries(context.topics).map(([k, v]) => (
                  <option key={k} value={k}>
                    {String(v)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Retrieval mode
              <select value={mode} onChange={(e) => setMode(e.target.value)}>
                <option value="retrieve">Retrieve public document URL</option>
                {source === "saflii" && (
                  <option value="search">Search SAFLII public index</option>
                )}
              </select>
            </label>
            {mode === "retrieve" && (
              <label>
                Original public document URL
                <input
                  type="url"
                  value={url}
                  maxLength={2048}
                  onChange={(e) => setUrl(e.target.value)}
                />
              </label>
            )}
            <p className="fd-muted">
              Fixed nonpersonal topics only. Do not put private claimant
              identifiers in URLs or queries. Source terms, robots,
              CAPTCHA/paywalls and operator source review apply. Blocked sources
              remain blocked.
            </p>
            <label>
              Local lawful purpose
              <textarea
                maxLength={500}
                value={purpose}
                onChange={(e) => setPurpose(e.target.value)}
              />
            </label>
            <label className="fd-check">
              <input
                type="checkbox"
                checked={authorised}
                onChange={(e) => setAuthorised(e.target.checked)}
              />
              I authorise necessary public-source research for this purpose. No
              claimant details are sent.
            </label>
            <button
              disabled={
                busy ||
                !context.connected ||
                !authorised ||
                purpose.trim().length < 12 ||
                (mode === "retrieve" && !url)
              }
              onClick={() =>
                void act(async () => {
                  const body = {
                    request_id: crypto.randomUUID(),
                    mode,
                    source_id: source,
                    topic,
                    url: mode === "search" ? null : url,
                    purpose,
                    authorised: true,
                  };
                  pending.current = body;
                  const result = await api("/jobs", "POST", body);
                  pending.current = undefined;
                  setSelected(result);
                  await load();
                })
              }
            >
              Queue external research
            </button>
            {pending.current && (
              <button
                disabled={busy}
                onClick={() =>
                  void act(async () => {
                    const result = await api("/jobs", "POST", pending.current);
                    pending.current = undefined;
                    setSelected(result);
                    await load();
                  })
                }
              >
                Reconcile same submission
              </button>
            )}
          </aside>
          <section className="fd-card fd-main">
            <h2>{tab}</h2>
            {tab === "Monitoring" ? (
              <>
                <p>
                  Approved public document URLs only, once daily for seven days.
                  No private tracking. New publication discovery depends on
                  source index/feed accessibility, not unrestricted crawling.
                </p>
                <button
                  disabled={busy || !context.connected}
                  onClick={() =>
                    void act(async () =>
                      setMonitors((await api("/monitors")).monitors),
                    )
                  }
                >
                  Refresh monitors
                </button>
                {monitors.map((m) => (
                  <article className="fd-record" key={m.id}>
                    <p>
                      {m.source_id} · {m.topic}
                    </p>
                    <p>
                      Expires {formatDateTime(m.expires_at)} ·{" "}
                      {m.last_error || "No monitor error recorded"}
                    </p>
                    <button
                      disabled={busy}
                      onClick={() =>
                        void act(async () => {
                          await api("/monitors/" + m.id, "DELETE");
                          setMonitors((await api("/monitors")).monitors);
                        })
                      }
                    >
                      Stop monitor
                    </button>
                  </article>
                ))}
              </>
            ) : (
              <>
                {[
                  "Case library",
                  "Court case intelligence",
                  "Regulatory intelligence",
                  "News intelligence",
                ].includes(tab) ? (
                  <>
                    {library.length === 0 && (
                      <p>
                        No retrieved source records in this workspace. Empty is
                        not a sign of absence.
                      </p>
                    )}
                    {library.map((r: any) => (
                      <article className="fd-record" key={r.sha256}>
                        <h3>{r.title || "Title not supplied by source"}</h3>
                        <p>
                          {r.source_organisation} · {r.source_classification}{" "}
                          publisher · {r.verification_status}
                        </p>
                        <p>{r.sha256}</p>
                        <button
                          disabled={busy}
                          onClick={() => void act(() => open(r.job_id))}
                        >
                          View source document
                        </button>
                      </article>
                    ))}
                  </>
                ) : (
                  <ul className="fd-case-list">
                    {context.jobs.map((j: any) => (
                      <li key={j.id}>
                        <button
                          disabled={busy}
                          onClick={() => void act(() => open(j.id))}
                        >
                          {j.source_id} · {j.topic}
                          <small>
                            {j.status} · {formatDateTime(j.created_at)}
                            {j.duplicate_of ? " · duplicate detected" : ""}
                          </small>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {selected && (
                  <article className="fd-record">
                    <h3>Research job {selected.id.slice(0, 8)}</h3>
                    <p>
                      Status: {selected.status} {selected.error?.code || ""}
                    </p>
                    {selected.error?.code &&
                      ACCESS_BARRIER_TEXT[selected.error.code] && (
                        <p role="status" className="fd-error">
                          {ACCESS_BARRIER_TEXT[selected.error.code]}
                        </p>
                      )}
                    <div className="fd-toolbar">
                      <button
                        disabled={busy}
                        onClick={() => void act(() => open(selected.id))}
                      >
                        Refresh job status
                      </button>
                      <button
                        disabled={
                          busy ||
                          ![
                            "QUEUED",
                            "RUNNING",
                            "SUBMISSION_UNCERTAIN",
                          ].includes(selected.status)
                        }
                        onClick={() =>
                          void act(async () => {
                            await api(
                              "/jobs/" + selected.id + "/cancel",
                              "POST",
                              {},
                            );
                            await open(selected.id);
                          })
                        }
                      >
                        Cancel job
                      </button>
                    </div>
                    {record && (
                      <>
                        <h3>
                          {record.title || "Title not supplied by source"}
                        </h3>
                        <p>
                          {record.source_organisation} ·{" "}
                          <strong>
                            {record.source_classification} publisher
                          </strong>{" "}
                          · {record.verification_status}
                        </p>
                        <p>
                          Publication:{" "}
                          {record.publication_date || "Not supplied"} ·
                          Retrieved: {formatDateTime(record.retrieved_at)}
                        </p>
                        <p>
                          Original URL:{" "}
                          <a
                            href={record.original_url}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            {record.original_url}
                          </a>
                        </p>
                        <p>
                          SHA-256: <code>{record.sha256}</code> ·{" "}
                          {record.integrity_status}
                        </p>
                        <p>{record.original_retention}</p>
                        {selected.duplicate_of && (
                          <p>
                            Duplicate bytes already indexed. Reference:{" "}
                            {selected.duplicate_of}. Duplicate does not mean
                            corroborating independent evidence.
                          </p>
                        )}
                        <div className="fd-toolbar">
                          <button
                            disabled={busy}
                            onClick={() =>
                              void act(() => download(selected.id, "pack"))
                            }
                          >
                            Download evidence pack
                          </button>
                          <button
                            disabled={
                              busy ||
                              record.integrity_status !==
                                "ORIGINAL_HASH_CHECKED"
                            }
                            onClick={() =>
                              void act(() => download(selected.id, "original"))
                            }
                          >
                            Download integrity-checked original
                          </button>
                          <button
                            disabled={busy || !authorised}
                            onClick={() =>
                              void act(async () => {
                                await api("/monitors", "POST", {
                                  job_id: selected.id,
                                  authorised: true,
                                });
                                setTab("Monitoring");
                                setMonitors((await api("/monitors")).monitors);
                              })
                            }
                          >
                            Monitor daily for seven days
                          </button>
                        </div>
                        <details open>
                          <summary>
                            Relevant passages — source-linked, not verified
                            findings
                          </summary>
                          {record.relevant_passages.map((p: any, i: number) => (
                            <blockquote key={i}>
                              <p>{p.text}</p>
                              <small>
                                Extracted text offsets {p.start}–{p.end}
                              </small>
                            </blockquote>
                          ))}
                        </details>
                        <details>
                          <summary>
                            Evidence document viewer — extracted text
                          </summary>
                          <pre>{record.extracted_text}</pre>
                        </details>
                        <details>
                          <summary>
                            Names, dates, case references and organisations —
                            unverified literal extraction
                          </summary>
                          <pre>
                            {JSON.stringify(
                              record.extracted_information,
                              null,
                              2,
                            )}
                          </pre>
                        </details>
                        {record.candidates?.map((candidate: any, i: number) => (
                          <p key={i}>
                            <a
                              href={candidate.url}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              {candidate.title || candidate.url}
                            </a>{" "}
                            · unverified search candidate; retrieve explicitly
                          </p>
                        ))}
                        <h3>Associate with a claim</h3>
                        <p>
                          Association records investigator relevance, not
                          identity, a court finding or an approved claim
                          decision. Claim information stays in ClaimTrace. Use
                          the existing independent findings/adverse-decision
                          process.
                        </p>
                        <label>
                          Accessible claim
                          <select
                            value={claim}
                            onChange={(e) => setClaim(e.target.value)}
                          >
                            {context.claims.map((c: any) => (
                              <option key={c.claim_id}>{c.claim_id}</option>
                            ))}
                          </select>
                        </label>
                        <label>
                          Association reason
                          <textarea
                            maxLength={1000}
                            value={reason}
                            onChange={(e) => setReason(e.target.value)}
                          />
                        </label>
                        <button
                          disabled={busy || !claim || reason.trim().length < 12}
                          onClick={() =>
                            void act(async () => {
                              await api(
                                "/jobs/" + selected.id + "/associate",
                                "POST",
                                { claim_id: claim, reason },
                              );
                              await load();
                            })
                          }
                        >
                          Associate as unverified external evidence
                        </button>
                        {Object.values(context.links)
                          .filter(
                            (l: any) =>
                              l.sha256 === record.sha256 &&
                              l.source_id === record.source_id,
                          )
                          .map((l: any) => (
                            <p key={l.claim_id}>
                              {l.claim_id} · {l.status} ·{" "}
                              {l.evidence_id || "Host audit pending"}
                            </p>
                          ))}
                      </>
                    )}
                  </article>
                )}
              </>
            )}
          </section>
        </div>
      )}
    </main>
  );
}
