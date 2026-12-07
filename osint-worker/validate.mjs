// Input rules shared by the OSINT worker and the ClaimTrace gateway.
export class OsintError extends Error {
  constructor(code, retryable = false) {
    super(code);
    this.code = code;
    this.retryable = retryable;
  }
}

/** South African ID number: 13 digits, valid date, Luhn check digit. */
export function looksLikeSaIdNumber(value) {
  const digits = String(value).replace(/[\s-]/g, "");
  if (!/^\d{13}$/.test(digits)) return false;
  const mm = Number(digits.slice(2, 4)),
    dd = Number(digits.slice(4, 6));
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return false;
  let sum = 0;
  for (let i = 0; i < 13; i++) {
    let n = Number(digits[12 - i]);
    if (i % 2 === 1) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
  }
  return sum % 10 === 0;
}

/** Never sent to any external service: SA ID numbers, card/bank-like digit
 * runs, or text that looks like medical/cause-of-death detail. */
export function forbiddenIdentifier(value) {
  const v = String(value);
  if (looksLikeSaIdNumber(v) || /(?<!\d)\d{13}(?!\d)/.test(v.replace(/[\s-]/g, "")))
    return "SA_ID_NUMBER_NEVER_SEARCHED";
  if (/\b(?:\d[ -]?){12,19}\b/.test(v)) return "BANK_OR_CARD_NUMBER_NEVER_SEARCHED";
  if (
    /\b(?:hiv|aids|tb|tuberculosis|cancer|diagnos|cause of death|medical|illness|disease)\b/i.test(
      v,
    )
  )
    return "MEDICAL_INFORMATION_NEVER_SEARCHED";
  return null;
}

export const IDENTIFIER_TYPES = Object.freeze([
  "username",
  "email",
  "phone",
  "full_name",
  "alias",
]);

/** Normalises an identifier or throws. Only types listed above. */
export function normaliseIdentifier(type, value) {
  if (!IDENTIFIER_TYPES.includes(type)) throw new OsintError("IDENTIFIER_TYPE_NOT_ALLOWED");
  if (typeof value !== "string") throw new OsintError("IDENTIFIER_INVALID");
  const v = value.trim().normalize("NFC");
  const forbidden = forbiddenIdentifier(v);
  if (forbidden) throw new OsintError(forbidden);
  const ok = {
    username: /^[A-Za-z0-9][A-Za-z0-9._-]{1,63}$/,
    email: /^[^\s@<>"']{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,24}$/,
    phone: /^\+?[0-9 ()-]{9,20}$/,
    full_name: /^[\p{L}][\p{L}' .-]{1,119}$/u,
    alias: /^[\p{L}][\p{L}' .-]{1,119}$/u,
  }[type];
  if (!ok.test(v)) throw new OsintError("IDENTIFIER_INVALID");
  if (type === "phone") {
    const d = v.replace(/\D/g, "");
    if (d.length < 9 || d.length > 15) throw new OsintError("IDENTIFIER_INVALID");
    return d.startsWith("0") && d.length === 10 ? "+27" + d.slice(1) : "+" + d.replace(/^\+/, "");
  }
  return type === "email" ? v.toLowerCase() : v;
}

export const TOOLS = Object.freeze({
  // tool -> identifier types it actually supports
  maigret: ["username"],
  social_analyzer: ["username"],
  spiderfoot: ["email", "phone", "username"],
});

/** Plain-language meaning stored with every result. */
export const TOOL_MEANING = Object.freeze({
  maigret:
    "Possible public profiles whose URL matched the username. NOT identity verification, NOT evidence of fraud.",
  social_analyzer:
    "Possible public profiles whose page matched the username (Social Analyzer detection rate shown). NOT identity verification, NOT evidence of fraud.",
  spiderfoot:
    "Results from a few reviewed SpiderFoot lookups on the approved identifier only (accounts the identifier's owner linked publicly, phone carrier, disposable e-mail flag). Leads only: NOT identity verification, NOT evidence of fraud.",
});

export function validateJob(body) {
  if (
    !body ||
    Object.keys(body).sort().join(",") !==
      "approval_ref,identifier_type,purpose,request_id,subject_role,tool,value" ||
    !/^[a-f0-9-]{36}$/.test(body.request_id) ||
    !Object.hasOwn(TOOLS, body.tool) ||
    !["claimant", "deceased"].includes(body.subject_role) ||
    typeof body.purpose !== "string" ||
    body.purpose.length < 12 ||
    body.purpose.length > 500 ||
    typeof body.approval_ref !== "string" ||
    !/^[A-Za-z0-9:_-]{6,120}$/.test(body.approval_ref)
  )
    throw new OsintError("INVALID_OSINT_REQUEST");
  if (!TOOLS[body.tool].includes(body.identifier_type))
    throw new OsintError("TOOL_DOES_NOT_SUPPORT_IDENTIFIER_TYPE");
  return { ...body, value: normaliseIdentifier(body.identifier_type, body.value) };
}
