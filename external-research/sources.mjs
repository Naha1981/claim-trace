// Classification describes publisher provenance, never truth of an allegation.
export const SOURCES = [
  ["saflii", "SAFLII", "Primary", ["www.saflii.org", "saflii.org"]],
  [
    "judiciary",
    "South African Judiciary",
    "Primary",
    ["www.judiciary.org.za", "judiciary.org.za"],
  ],
  [
    "government",
    "South African Government",
    "Primary",
    ["www.gov.za", "gov.za"],
  ],
  [
    "fsca",
    "Financial Sector Conduct Authority",
    "Primary",
    ["www.fsca.co.za", "fsca.co.za"],
  ],
  [
    "ombud",
    "Ombud Council",
    "Primary",
    ["www.ombudcouncil.org.za", "ombudcouncil.org.za"],
  ],
  [
    "osti",
    "OSTI (legacy source; availability not assumed)",
    "Primary",
    ["www.osti.co.za", "osti.co.za"],
  ],
  [
    "fic",
    "Financial Intelligence Centre",
    "Primary",
    ["www.fic.gov.za", "fic.gov.za"],
  ],
  ["news24", "News24", "Secondary", ["www.news24.com", "news24.com"]],
  [
    "groundup",
    "GroundUp",
    "Secondary",
    ["www.groundup.org.za", "groundup.org.za"],
  ],
  [
    "dailymaverick",
    "Daily Maverick",
    "Secondary",
    ["www.dailymaverick.co.za", "dailymaverick.co.za"],
  ],
  ["iol", "IOL", "Secondary", ["www.iol.co.za", "iol.co.za"]],
  [
    "timeslive",
    "TimesLIVE",
    "Secondary",
    ["www.timeslive.co.za", "timeslive.co.za"],
  ],
  [
    "businessday",
    "Business Day",
    "Secondary",
    ["www.businesslive.co.za", "businesslive.co.za"],
  ],
].map(([id, organisation, classification, hosts]) => ({
  id,
  organisation,
  classification,
  hosts,
}));
export const TOPICS = {
  insurance_fraud: "insurance fraud",
  funeral_claims: "funeral insurance death claims",
  beneficiary_disputes: "life insurance beneficiary dispute",
  document_disputes: "insurance document authenticity",
  enforcement: "insurance regulatory enforcement notice",
};
export class ResearchError extends Error {
  constructor(code, retryable = false) {
    super(code);
    this.code = code;
    this.retryable = retryable;
  }
}
export function approvedUrl(value, sourceId) {
  let u;
  try {
    u = new URL(value);
  } catch {
    throw new ResearchError("INVALID_URL");
  }
  const source = SOURCES.find((s) => s.id === sourceId);
  if (
    !source ||
    u.protocol !== "https:" ||
    (u.port && u.port !== "443") ||
    u.username ||
    u.password ||
    u.hash ||
    u.href.length > 2048 ||
    !source.hosts.includes(u.hostname) ||
    /(?:login|signin|captcha|account|logout)/i.test(u.pathname)
  )
    throw new ResearchError("SOURCE_URL_NOT_PERMITTED");
  return u;
}
export function validateJob(body) {
  if (
    !body ||
    Object.keys(body).sort().join(",") !==
      "mode,purpose,request_id,source_id,topic,url" ||
    !/^[a-f0-9-]{36}$/.test(body.request_id) ||
    !Object.hasOwn(TOPICS, body.topic) ||
    !["retrieve", "search"].includes(body.mode) ||
    typeof body.purpose !== "string" ||
    body.purpose.length < 12 ||
    body.purpose.length > 500
  )
    throw new ResearchError("INVALID_RESEARCH_REQUEST");
  // Purpose is recorded locally. Never a free-text query or claimant identifier.
  if (body.mode === "search") {
    if (body.source_id !== "saflii" || body.url !== null)
      throw new ResearchError("SOURCE_SEARCH_NOT_CONFIGURED_USE_PUBLIC_URL");
    return {
      ...body,
      url: `https://www.saflii.org/cgi-bin/sinosrch-adw.cgi?query=${encodeURIComponent(TOPICS[body.topic])}&submit=Search&mask_path=za`,
    };
  }
  const u = approvedUrl(body.url, body.source_id);
  if (u.search)
    throw new ResearchError("PUBLIC_URL_QUERY_REQUIRES_REVIEWED_ADAPTER");
  return { ...body };
}
