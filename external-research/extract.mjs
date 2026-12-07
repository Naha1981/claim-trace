import { createHash } from "node:crypto";
import { fork } from "node:child_process";
import { SOURCES, TOPICS, approvedUrl, ResearchError } from "./sources.mjs";
export const sha256 = (data) => createHash("sha256").update(data).digest("hex");
export function pdfText(bytes, signal, heapMb = 384) {
  return new Promise((resolve, reject) => {
    const child = fork(new URL("./pdf-worker.mjs", import.meta.url), [], {
      execArgv: ["--max-old-space-size=" + heapMb],
      env: { PATH: process.env.PATH || "/usr/bin:/bin" },
      stdio: ["ignore", "ignore", "ignore", "ipc"],
      serialization: "advanced",
    });
    let settled = false;
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      child.kill("SIGKILL");
      error ? reject(error) : resolve(value);
    };
    const abort = () => finish(new ResearchError("PDF_CANCELLED"));
    const timer = setTimeout(
      () => finish(new ResearchError("PDF_EXTRACTION_TIMEOUT")),
      20000,
    );
    signal?.addEventListener("abort", abort, { once: true });
    child.on("error", () => finish(new ResearchError("PDF_EXTRACTION_FAILED")));
    child.on("exit", () => finish(new ResearchError("PDF_EXTRACTION_FAILED")));
    child.on("message", (m) => {
      if (m?.ok && typeof m.text === "string" && m.text.length <= 64000)
        finish(null, m.text);
      else finish(new ResearchError("PDF_EXTRACTION_FAILED_OR_SCANNED"));
    });
    if (signal?.aborted) abort();
    else child.send({ bytes });
  });
}
export function annotations(text, topic) {
  const words = TOPICS[topic].split(" "),
    passages = [];
  for (const word of words) {
    let pos = text.toLowerCase().indexOf(word.toLowerCase());
    if (pos < 0) continue;
    const start = Math.max(0, pos - 120),
      end = Math.min(text.length, pos + word.length + 240);
    if (!passages.some((p) => p.start === start))
      passages.push({
        start,
        end,
        text: text.slice(start, end),
        classification:
          "Exact passage from extracted text; not a verified finding",
      });
  }
  const unique = (regex) => [...new Set(text.match(regex) || [])].slice(0, 30);
  return {
    relevant_passages: passages.slice(0, 6),
    extracted_information: {
      dates: unique(/\b(?:19|20)\d{2}[-/]\d{2}[-/]\d{2}\b/g),
      case_references: unique(/\[\d{4}\]\s+[A-Z][A-Z0-9]{2,15}\s+\d+\b/g),
      names: unique(
        /\b(?:Applicant|Respondent|Plaintiff|Defendant|Judge):[^\n]{2,120}/g,
      ),
      organisations: unique(
        /\b[A-Z][A-Za-z &-]{2,65}(?:Limited|Ltd|Authority|Council|Commission)\b/g,
      ),
      status: "UNVERIFIED_RULE_EXTRACTION",
      limitation:
        "Heuristic literal extraction, not identity matching, complete NLP, legal interpretation or a court-finding determination.",
    },
  };
}
export async function extractRecord(
  document,
  job,
  inspect,
  signal,
  { pdfHeapMb = 384 } = {},
) {
  let text,
    title = null,
    date = null,
    links = [],
    engine;
  if (document.type === "application/pdf") {
    if (!document.bytes.subarray(0, 5).equals(Buffer.from("%PDF-")))
      throw new ResearchError("INVALID_PDF_SIGNATURE");
    text = await pdfText(document.bytes, signal, pdfHeapMb);
    engine =
      "Existing PDF.js text layer, isolated process, 30 pages/64k characters";
  } else if (document.type === "text/plain") {
    text = new TextDecoder("utf-8", { fatal: true }).decode(document.bytes);
    engine = "Strict UTF-8 text";
  } else {
    new TextDecoder("utf-8", { fatal: true }).decode(document.bytes);
    const out = await inspect(document, signal);
    if (/noarchive|noindex/i.test(out.robots || ""))
      throw new ResearchError("SOURCE_RETENTION_RESTRICTED");
    text = out.text;
    title = typeof out.title === "string" ? out.title.slice(0, 500) : null;
    date =
      typeof out.date === "string" &&
      /^\d{4}-\d{2}-\d{2}(?:T.*)?$/.test(out.date) &&
      Number.isFinite(Date.parse(out.date)) &&
      new Date(out.date.slice(0, 10) + "T00:00:00Z")
        .toISOString()
        .slice(0, 10) === out.date.slice(0, 10)
        ? out.date
        : null;
    links = out.links || [];
    engine = out.engine;
  }
  if (!text.trim() || text.length > 100000)
    throw new ResearchError("EMPTY_OR_OVERSIZED_EXTRACTION");
  const source = SOURCES.find((s) => s.id === job.source_id),
    hash = sha256(document.bytes);
  return {
    source_id: source.id,
    source_organisation: source.organisation,
    original_url: document.original_url,
    final_url: document.final_url,
    title,
    publication_date: date,
    retrieved_at: new Date().toISOString(),
    document_type:
      job.mode === "search"
        ? "Search results"
        : document.type === "application/pdf"
          ? "PDF"
          : document.type === "text/plain"
            ? "Text"
            : "HTML",
    mime_type: document.type,
    extracted_text: text,
    ...annotations(text, job.topic),
    sha256: hash,
    source_classification: source.classification,
    verification_status: "UNVERIFIED",
    retrieval_errors: [],
    processing: {
      engine,
      source_review_ref: document.review_ref,
      hash_meaning:
        "Integrity of retrieved bytes, not authenticity, identity or truth.",
    },
    original_base64: document.retain_original
      ? document.bytes.toString("base64")
      : null,
    original_retention: document.retain_original
      ? "Operator-approved preservation"
      : "Not retained: source policy does not authorise preservation",
    candidates:
      job.mode === "search"
        ? links
            .flatMap((link) => {
              try {
                return [
                  {
                    url: approvedUrl(link.url, job.source_id).href,
                    title:
                      typeof link.title === "string"
                        ? link.title.slice(0, 200)
                        : null,
                    status: "UNVERIFIED_CANDIDATE",
                  },
                ];
              } catch {
                return [];
              }
            })
            .slice(0, 20)
        : [],
  };
}
