#!/usr/bin/env node
// Run by the operator from the approved independent environment AFTER review.
// This script was not used to claim live retrieval in Arena. No token in args,
// report, source URL, logs or query. No arbitrary model/browser commands.
import fs from "node:fs";
import { randomUUID, createHash } from "node:crypto";
import { approvedUrl } from "./sources.mjs";
const base = new URL(process.env.RESEARCH_VERIFY_SERVICE_URL || ""),
  doc = process.env.RESEARCH_VERIFY_DOCUMENT_URL,
  sourceId = process.env.RESEARCH_VERIFY_SOURCE_ID || "saflii",
  caseRef = process.env.RESEARCH_VERIFY_CASE_REFERENCE;
if (
  base.protocol !== "https:" ||
  base.username ||
  base.password ||
  base.pathname !== "/" ||
  base.search ||
  base.hash ||
  /^(?:localhost|127\.|\[|0\.)/.test(base.hostname)
)
  throw Error("Approved external HTTPS service origin required.");
if (!["saflii", "judiciary", "government"].includes(sourceId))
  throw Error("A reviewed primary court/government source is required.");
approvedUrl(doc, sourceId);
if (sourceId === "saflii" && !/\/za\/cases\//.test(new URL(doc).pathname))
  throw Error(
    "Supply an actual public SAFLII judgment URL, not a search page.",
  );
if (
  typeof caseRef !== "string" ||
  caseRef.trim().length < 6 ||
  caseRef.length > 150
)
  throw Error("Operator-reviewed public case reference required.");
const file = process.env.RESEARCH_VERIFY_TOKEN_FILE;
if (!file || !fs.lstatSync(file).isFile() || fs.statSync(file).mode & 0o077)
  throw Error("Private secret-manager credential file required.");
const token = fs.readFileSync(file, "utf8").trim();
if (token.length < 32) throw Error("Invalid service credential.");
const scope = createHash("sha256")
  .update("independent-public-document-verification")
  .digest("hex");
async function call(p, method = "GET", body) {
  const r = await fetch(new URL(p, base), {
    method,
    redirect: "error",
    signal: AbortSignal.timeout(15000),
    headers: {
      authorization: "Bearer " + token,
      "x-research-scope": scope,
      "content-type": "application/json",
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await r.text();
  if (text.length > 3 * 1024 * 1024) throw Error("Oversized response");
  const data = JSON.parse(text);
  if (!r.ok) throw Error("Service/source verification failed: " + r.status);
  return data;
}
const health = await call("/v1/health");
if (!health.deployment_ref)
  throw Error("Reviewed deployment reference required.");
const id = randomUUID();
await call("/v1/jobs", "POST", {
  request_id: id,
  mode: "retrieve",
  source_id: sourceId,
  topic: "insurance_fraud",
  url: doc,
  purpose: "Operator-authorised real public judgment retrieval verification.",
});
let result;
for (let i = 0; i < 70; i++) {
  await new Promise((r) => setTimeout(r, 2000));
  result = await call("/v1/jobs/" + id);
  if (["SUCCEEDED", "FAILED", "CANCELLED"].includes(result.status)) break;
}
if (result?.status !== "SUCCEEDED" || !result.record?.original_base64)
  throw Error(
    "Real document not successfully retrieved/preserved: " +
      (result?.error?.code || result?.status),
  );
const bytes = Buffer.from(result.record.original_base64, "base64"),
  hash = createHash("sha256").update(bytes).digest("hex");
if (hash !== result.record.sha256 || !result.record.extracted_text?.trim())
  throw Error("Original hash/extraction verification failed.");
const normalise = (s) => s.replace(/\s+/g, " ").toLowerCase();
if (!normalise(result.record.extracted_text).includes(normalise(caseRef)))
  throw Error(
    "Reviewed case reference not found in actual extracted source text.",
  );
const duplicateId = randomUUID();
await call("/v1/jobs", "POST", {
  request_id: duplicateId,
  mode: "retrieve",
  source_id: sourceId,
  topic: "insurance_fraud",
  url: doc,
  purpose: "Operator-authorised duplicate document verification.",
});
let duplicate;
for (let i = 0; i < 70; i++) {
  await new Promise((r) => setTimeout(r, 2000));
  duplicate = await call("/v1/jobs/" + duplicateId);
  if (["SUCCEEDED", "FAILED"].includes(duplicate.status)) break;
}
if (
  duplicate?.status !== "SUCCEEDED" ||
  typeof duplicate.duplicate_of !== "string" ||
  duplicate.record?.sha256 !== hash ||
  duplicate.duplicate_of === duplicateId
)
  throw Error("Duplicate verification did not pass.");
const report = {
  kind: "operator_run_external_retrieval_observation_not_legal_truth_or_release_approval",
  service_origin: base.origin,
  deployment_ref: health.deployment_ref,
  original_url: result.record.original_url,
  final_url: result.record.final_url,
  retrieved_at: result.record.retrieved_at,
  sha256: hash,
  original_bytes: bytes.length,
  extracted_text_sha256: createHash("sha256")
    .update(result.record.extracted_text)
    .digest("hex"),
  operator_reviewed_case_reference: caseRef,
  source_classification: result.record.source_classification,
  verification_status: "UNVERIFIED",
  duplicate_detected: true,
  claimant_data_used: false,
  limitations: [
    "Public source retrieval does not establish the truth/applicability of a judgment to a claim.",
    "Operator must retain host/network/TLS/custody logs and independently review the document; source code cannot certify execution outside Arena.",
  ],
};
fs.writeFileSync(
  "external-research-verification.json",
  JSON.stringify(report, null, 2) + "\n",
  { mode: 0o600 },
);
console.log(
  "Observation saved to external-research-verification.json. No legal/insurer release approval granted.",
);
