// Outside data sources ("providers"), one plug-in contract each.
//
// Every outside check ClaimTrace can make (Home Affairs, doctor and company
// registers, bank account verification, phone line and SIM, court records,
// public-record person search, photo and video check, maps) is described here
// once: what it is asked, what it must answer, and what each answer means in
// plain words. Three modes per source, set by configuration only:
//
//   off        - the check is not available (default for register lookups).
//   synthetic  - a deterministic made-up answer, labelled SYNTHETIC DATA.
//   live       - a licensed provider's HTTPS API that speaks this contract.
//                Refused by this build's release gate until the pilot
//                agreement, POPIA sign-off and release acceptance exist.
//
// No provider is named: each live source is "provider to be selected". No
// register website is ever opened by software; a register check is a licensed
// API call that a person approves, or a person searching the site themselves.
//
// Pure TypeScript, no Node APIs: the screens use it too.

export const CONTRACT_VERSION = 'ct-provider-1';
export const SYNTHETIC_PROVIDER_LABEL = 'SYNTHETIC DATA, no real people';
export const PROVIDER_TO_BE_SELECTED = 'provider to be selected';

export const PROVIDER_KINDS = [
  'home_affairs', 'doctor_register', 'company_register', 'bank_verification', 'telecom', 'court_records', 'person_search', 'media_check', 'geocode', 'messaging',
] as const;
export type ProviderKind = (typeof PROVIDER_KINDS)[number];
export const isProviderKind = (x: unknown): x is ProviderKind => typeof x === 'string' && (PROVIDER_KINDS as readonly string[]).includes(x);

export type FieldType = 'string' | 'number' | 'boolean' | 'enum' | 'list';
export type FieldSpec = { name: string; type: FieldType; required?: boolean; values?: readonly string[]; note: string };

export type ProviderSpec = {
  kind: ProviderKind;
  label: string;
  /** One line: what the check answers. */
  checks: string;
  /** Rules and screens that use the answer. */
  used_by: string;
  /** A register or personal-record lookup: off by default, and every call needs a person's approval with a purpose. */
  register: boolean;
  /** The request carries personal information about a claimant, beneficiary or deceased person. */
  personal: boolean;
  request: readonly FieldSpec[];
  response: readonly FieldSpec[];
  /** Cost per check in cents when a reference price exists in this repo; null when the price comes from the provider contract. */
  cost_cents: number | null;
  cost_note: string;
  /** Why a worrying answer can still be innocent. Shown beside every answer. */
  innocent: string;
};

const s = (name: string, note: string, required = false): FieldSpec => ({ name, type: 'string', required, note });
const b = (name: string, note: string): FieldSpec => ({ name, type: 'boolean', required: true, note });
const n = (name: string, note: string, required = true): FieldSpec => ({ name, type: 'number', required, note });
const e = (name: string, values: readonly string[], note: string): FieldSpec => ({ name, type: 'enum', required: true, values, note });

export const PROVIDER_SPECS: Record<ProviderKind, ProviderSpec> = {
  home_affairs: {
    kind: 'home_affairs', label: 'Home Affairs identity and death status',
    checks: 'Is this ID number real, and is the person recorded as alive or dead, on which date?',
    used_by: 'Death corroboration, living-person check, verification costs',
    register: true, personal: true,
    request: [s('id_number', '13-digit South African ID number', true), s('date_of_death', 'Date of death on the claim (YYYY-MM-DD)')],
    response: [
      b('id_valid', 'The ID number exists on the population register'),
      e('status', ['alive', 'deceased', 'not_found'], 'Status on the register'),
      s('date_of_death', 'Recorded date of death, when deceased'),
      b('death_date_matches', 'Recorded date equals the claim date (false when no date was given)'),
    ],
    cost_cents: 1000, cost_note: 'Home Affairs reference price R10 per real-time check (R1 per field in batch), from 1 July 2025. Who pays is set in the contract.',
    innocent: 'Registers lag: a recent death may not show yet, and capture errors happen at the office. A mismatch is a reason to ask for the death certificate, not a finding.',
  },
  doctor_register: {
    kind: 'doctor_register', label: 'Doctor registration (licensed data)',
    checks: 'Is the certifying doctor registered, and is the registration active?',
    used_by: 'Rules b, j and l, death corroboration',
    register: true, personal: false,
    request: [s('practice_number', 'Practice or registration number'), s('name', 'Doctor name as written on the certificate')],
    response: [
      b('found', 'A registration matched'),
      e('status', ['active', 'suspended', 'erased', 'not_found'], 'Registration status'),
      s('category', 'Registration category, when found'),
    ],
    cost_cents: null, cost_note: 'Price from the data provider contract. No register website is opened by software.',
    innocent: 'Names are written many ways on certificates, and recently qualified doctors may not appear yet. A person confirms on the register.',
  },
  company_register: {
    kind: 'company_register', label: 'Company registration (licensed data)',
    checks: 'Is the funeral parlour or payee company registered and active, since when, and is the claimant a director?',
    used_by: 'Parlour checks (rule c), payout checks',
    register: true, personal: true,
    request: [s('registration_number', 'Company registration number'), s('name', 'Trading name'), s('director_id_number', 'ID number to compare with the directors (optional)')],
    response: [
      b('found', 'A company matched'),
      e('status', ['active', 'deregistered', 'in_business_rescue', 'not_found'], 'Company status'),
      n('age_days', 'Days since registration (0 when not found)'),
      b('director_id_match', 'The given ID number is a director (false when none was given)'),
    ],
    cost_cents: null, cost_note: 'Price from the data provider contract.',
    innocent: 'Small family parlours often trade under a name that differs from the registered one, and a relative can be both a director and a beneficiary.',
  },
  bank_verification: {
    kind: 'bank_verification', label: 'Bank account verification',
    checks: 'Does the payout account exist, is it open, is it held under the claimant\'s ID number, and is it older than three months?',
    used_by: 'Payment safety, rule d (shared bank account), payout checks',
    register: false, personal: true,
    request: [s('account_number', 'Payout account number', true), s('branch_code', 'Universal branch code', true), s('id_number', 'Claimant ID number', true), s('account_holder', 'Name on the account')],
    response: [
      b('account_exists', 'The bank found the account'),
      b('account_open', 'The account is open and accepts credits'),
      b('id_matches', 'The account is held under the given ID number'),
      b('name_matches', 'The name matches (false when no name was given)'),
      b('older_than_3_months', 'The account was opened more than three months ago'),
    ],
    cost_cents: null, cost_note: 'Price from the bank verification contract.',
    innocent: 'A family often uses one trusted relative\'s account, and a new account is normal when someone opens one to receive a payout.',
  },
  telecom: {
    kind: 'telecom', label: 'Phone line, SIM owner, SIM swap and RICA',
    checks: 'Prepaid or contract, is the SIM registered (RICA) to the claimant, when was the SIM last swapped, was the number moved recently?',
    used_by: 'SIM and RICA screen, payment safety (account takeover)',
    register: false, personal: true,
    request: [s('msisdn', 'Phone number in +27 form', true), s('id_number', 'Claimant ID number to compare with the SIM owner', true)],
    response: [
      e('line_type', ['prepaid', 'contract', 'unknown'], 'Line type'),
      b('rica_registered', 'The SIM is RICA-registered'),
      b('owner_id_matches', 'The SIM is registered to the given ID number'),
      n('last_sim_swap_hours', 'Hours since the last SIM swap (-1 when none on record)'),
      b('ported_last_30_days', 'The number moved to another network in the last 30 days'),
    ],
    cost_cents: null, cost_note: 'Price from the mobile network or aggregator contract.',
    innocent: 'Lost and broken phones lead to SIM swaps, families share phones, and many prepaid SIMs were registered by a relative.',
  },
  court_records: {
    kind: 'court_records', label: 'Court records (licensed data)',
    checks: 'Are there civil or criminal court records under this name or ID number?',
    used_by: 'Investigator research, legal escalation',
    register: true, personal: true,
    request: [s('name', 'Full name', true), s('id_number', 'ID number, when known')],
    response: [n('matches', 'Number of records found'), { name: 'records', type: 'list', required: true, note: 'Each record: court, year, case type' }],
    cost_cents: null, cost_note: 'Price from the data provider contract. Published judgments on SAFLII are searched by a person.',
    innocent: 'Many people share a name. A record is a lead only after a person confirms it is the same person.',
  },
  person_search: {
    kind: 'person_search', label: 'Public-record person search',
    checks: 'Public profiles and listings under a name or phone number.',
    used_by: 'Investigator research (a second person approves each search in Claim Intelligence)',
    register: true, personal: true,
    request: [s('name', 'Full name', true), s('msisdn', 'Phone number, when known')],
    response: [n('profiles', 'Number of public profiles found'), { name: 'items', type: 'list', required: true, note: 'Each item: source and a short label' }],
    cost_cents: 0, cost_note: 'Runs on the separate research worker. No paid service.',
    innocent: 'Public profiles are often out of date or belong to someone else with the same name.',
  },
  media_check: {
    kind: 'media_check', label: 'Photo and video check (AI-made)',
    checks: 'How likely is it that a photo or video frame was made or changed by a machine?',
    used_by: 'Document and evidence checks, claimant portal selfie video',
    register: false, personal: true,
    request: [s('file_sha256', 'SHA-256 of the file (the file itself stays on the ClaimTrace server)', true), e('media_type', ['image', 'video'], 'Photo or video')],
    response: [n('score', 'Likelihood from 0 to 1 that the media is machine-made'), e('label', ['likely_real', 'unclear', 'likely_machine_made'], 'Plain band')],
    cost_cents: 0, cost_note: 'The open model runs on the ClaimTrace server (downloaded at setup). A certified provider would be priced by contract.',
    innocent: 'Phone cameras smooth faces and messaging apps recompress images, which can raise the score on genuine photos.',
  },
  geocode: {
    kind: 'geocode', label: 'Address to map point and distance',
    checks: 'Where is this address, and how far is it from a second address (for example the place of death)?',
    used_by: 'Address verification, rule l (deaths far from home)',
    register: false, personal: true,
    request: [s('address', 'Address to place', true), s('compare_to', 'Second address for the distance')],
    response: [
      b('found', 'The address was placed on the map'),
      n('lat', 'Latitude'), n('lng', 'Longitude'),
      e('precision', ['street', 'suburb', 'town', 'none'], 'How precisely the address was placed'),
      n('distance_km', 'Straight-line distance to the second address (-1 when none was given)'),
    ],
    cost_cents: 0, cost_note: 'Open map data. A commercial map key would be priced by contract and sends the address to that provider.',
    innocent: 'Rural and informal addresses often place only to the town, so distances are rough.',
  },
  messaging: {
    kind: 'messaging', label: 'Send a message (SMS, WhatsApp, email)',
    checks: 'Sends one approved message to a claimant or beneficiary. Synthetic mode writes it to an outbox and sends nothing.',
    used_by: 'Inquiries, consent requests, claimant portal updates, document requests',
    register: false, personal: true,
    request: [
      e('channel', ['sms', 'whatsapp', 'email'], 'How to send'),
      s('to', 'Phone number in +27 form, or email address', true),
      s('body', 'The approved wording (checked for tipping-off words before it leaves)', true),
      s('template_id', 'Template the wording came from'),
    ],
    response: [b('accepted', 'The provider accepted the message'), s('message_id', 'Provider reference', true), e('delivery', ['queued', 'sent', 'rejected'], 'Delivery state')],
    cost_cents: null, cost_note: 'Price per message from the messaging provider contract (WhatsApp templates are priced per conversation).',
    innocent: 'A message that is not delivered usually means a changed number or a phone that is off.',
  },
};

// ---------------- contract checks ----------------

/** Problems with a request or an answer against the contract. Empty when it fits. Unknown fields are refused. */
export function contractProblems(fields: readonly FieldSpec[], obj: unknown): string[] {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return ['Expected an object.'];
  const o = obj as Record<string, unknown>;
  const out: string[] = [];
  const known = new Set(fields.map((f) => f.name));
  for (const k of Object.keys(o)) if (!known.has(k)) out.push(`Unknown field ${k}.`);
  for (const f of fields) {
    const v = o[f.name];
    if (v === undefined || v === null || v === '') { if (f.required) out.push(`Missing ${f.name}.`); continue; }
    if (f.type === 'string' && (typeof v !== 'string' || v.length > 300)) out.push(`${f.name} must be text up to 300 characters.`);
    if (f.type === 'number' && (typeof v !== 'number' || !Number.isFinite(v))) out.push(`${f.name} must be a number.`);
    if (f.type === 'boolean' && typeof v !== 'boolean') out.push(`${f.name} must be true or false.`);
    if (f.type === 'enum' && !(f.values ?? []).includes(String(v))) out.push(`${f.name} must be one of ${(f.values ?? []).join(', ')}.`);
    if (f.type === 'list' && (!Array.isArray(v) || v.length > 50)) out.push(`${f.name} must be a list of up to 50 items.`);
  }
  return out;
}

// ---------------- synthetic answers ----------------

/** FNV-1a: a small stable hash so the same request always gets the same made-up answer, in the browser and on the server. */
export function stableHash(text: string): number {
  // A request body could carry a non-string with a huge .length: only real strings are looped, capped at 4096.
  if (typeof text !== 'string') return stableHash(String(text));
  const n = Math.min(text.length, 4096);
  let h = 0x811c9dc5;
  for (let i = 0; i < n; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
}
const canonical = (o: Record<string, unknown>) => JSON.stringify(Object.keys(o).sort().map((k) => [k, o[k]]));
/** The last digit of a value decides the synthetic answer, so a demo or a test can ask for each case on purpose. */
const lastDigit = (v: unknown, fallback: string) => { const d = String(v ?? '').replace(/\D/g, ''); return d ? Number(d[d.length - 1]) : stableHash(fallback) % 10; };

/**
 * A made-up answer that fits the contract. Same request, same answer.
 * Test cases by the last digit of the main value (see docs/integrations/PROVIDERS.md):
 * 1, 2 and 3 give the worrying answers; any other digit gives the ordinary one.
 * Company numbers use the serial before the type code (2026/000002/07 counts as 2).
 */
export function syntheticAnswer(kind: ProviderKind, req: Record<string, unknown>): Record<string, unknown> {
  const key = `${kind}|${canonical(req)}`;
  const h = stableHash(key);
  switch (kind) {
    case 'home_affairs': {
      const d = lastDigit(req.id_number, key);
      const given = typeof req.date_of_death === 'string' ? req.date_of_death : '';
      if (d === 2) return { id_valid: false, status: 'not_found', date_of_death: '', death_date_matches: false };
      if (d === 1) return { id_valid: true, status: 'alive', date_of_death: '', death_date_matches: false };
      const recorded = d === 3 && given ? shiftDate(given, 21) : given || '2026-06-01';
      return { id_valid: true, status: 'deceased', date_of_death: recorded, death_date_matches: Boolean(given) && recorded === given };
    }
    case 'doctor_register': {
      const d = lastDigit(req.practice_number, `${key}|${req.name ?? ''}`);
      if (d === 1) return { found: false, status: 'not_found', category: '' };
      if (d === 2) return { found: true, status: 'suspended', category: 'Medical practitioner' };
      if (d === 3) return { found: true, status: 'erased', category: 'Medical practitioner' };
      return { found: true, status: 'active', category: 'Medical practitioner' };
    }
    case 'company_register': {
      // South African company numbers end in a two-digit type code (e.g. /07); the serial before it decides.
      const d = lastDigit(String(req.registration_number ?? '').replace(/\/\d{2}$/, ''), `${key}|${req.name ?? ''}`);
      if (d === 1) return { found: true, status: 'deregistered', age_days: 2900 + (h % 900), director_id_match: false };
      if (d === 2) return { found: true, status: 'active', age_days: 20 + (h % 60), director_id_match: false };
      return { found: true, status: 'active', age_days: 1200 + (h % 4000), director_id_match: d === 3 && Boolean(req.director_id_number) };
    }
    case 'bank_verification': {
      const d = lastDigit(req.account_number, key);
      const named = Boolean(req.account_holder);
      return { account_exists: true, account_open: d !== 2, id_matches: d !== 1, name_matches: named && d !== 1, older_than_3_months: d !== 3 };
    }
    case 'telecom': {
      const d = lastDigit(req.msisdn, key);
      return {
        line_type: d % 2 === 0 ? 'contract' : 'prepaid',
        rica_registered: d !== 3,
        owner_id_matches: d !== 2 && d !== 3,
        last_sim_swap_hours: d === 1 ? 12 : d === 4 ? 400 : -1,
        ported_last_30_days: d === 4,
      };
    }
    case 'court_records': {
      const d = lastDigit(req.id_number, `${key}|${req.name ?? ''}`);
      const records = d === 1 ? [{ court: 'SYN Magistrate Court', year: 2019, case_type: 'civil (debt)' }] : [];
      return { matches: records.length, records };
    }
    case 'person_search': {
      const k = h % 3;
      const items = Array.from({ length: k }, (_, i) => ({ source: ['SYN social site', 'SYN business listing', 'SYN community page'][(h + i) % 3], label: `Synthetic profile ${i + 1}` }));
      return { profiles: items.length, items };
    }
    case 'media_check': {
      const hex = String(req.file_sha256 ?? '').toLowerCase();
      const last = hex ? parseInt(hex[hex.length - 1], 16) : h % 16;
      const score = last >= 14 ? 0.91 : last >= 12 ? 0.55 : 0.08;
      return { score, label: score >= 0.7 ? 'likely_machine_made' : score >= 0.4 ? 'unclear' : 'likely_real' };
    }
    case 'messaging': {
      const d = lastDigit(req.to, key);
      return { accepted: d !== 0, message_id: `SYN-MSG-${(h % 1_000_000).toString().padStart(6, '0')}`, delivery: d === 0 ? 'rejected' : 'queued' };
    }
    case 'geocode': {
      const place = (text: string) => { const x = stableHash(text.toLowerCase().trim()); return { lat: -34 + ((x % 1200) / 100), lng: 17 + (((x >>> 12) % 1400) / 100) }; };
      const a = place(String(req.address ?? ''));
      const out: Record<string, unknown> = { found: true, lat: round(a.lat, 4), lng: round(a.lng, 4), precision: /\d/.test(String(req.address ?? '')) ? 'street' : 'town', distance_km: -1 };
      if (req.compare_to) { const c = place(String(req.compare_to)); out.distance_km = round(haversineKm(a.lat, a.lng, c.lat, c.lng), 1); }
      return out;
    }
  }
}

function shiftDate(iso: string, days: number): string {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? new Date(t + days * 86_400_000).toISOString().slice(0, 10) : iso;
}
const round = (x: number, d: number) => Math.round(x * 10 ** d) / 10 ** d;
export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const r = (x: number) => (x * Math.PI) / 180;
  const a = Math.sin(r(lat2 - lat1) / 2) ** 2 + Math.cos(r(lat1)) * Math.cos(r(lat2)) * Math.sin(r(lng2 - lng1) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(a));
}

// ---------------- what an answer means ----------------

export type Indicator = { level: 'check' | 'note'; text: string };

/** Plain-English indicators from an answer. "check" means a person should look before payment; never a decision. */
export function indicatorsFor(kind: ProviderKind, a: Record<string, unknown>): Indicator[] {
  const out: Indicator[] = [];
  const check = (text: string) => out.push({ level: 'check', text });
  const note = (text: string) => out.push({ level: 'note', text });
  switch (kind) {
    case 'home_affairs':
      if (a.status === 'alive') check('Home Affairs shows this person as alive.');
      if (a.status === 'not_found' || a.id_valid === false) check('The ID number was not found on the register.');
      if (a.status === 'deceased' && a.death_date_matches === false && a.date_of_death) check(`Recorded date of death (${a.date_of_death}) differs from the claim.`);
      break;
    case 'doctor_register':
      if (a.status === 'not_found') check('No registration found for this doctor.');
      if (a.status === 'suspended' || a.status === 'erased') check(`The doctor's registration is ${a.status}.`);
      break;
    case 'company_register':
      if (a.status === 'deregistered') check('The company is deregistered.');
      if (a.status === 'not_found') check('No company found.');
      if (typeof a.age_days === 'number' && a.found && a.age_days < 90) check(`The company was registered ${a.age_days} days ago.`);
      if (a.director_id_match === true) check('The claimant is a director of this company.');
      break;
    case 'bank_verification':
      if (a.account_exists === false) check('The bank could not find the account.');
      if (a.account_open === false) check('The account is closed or does not accept payments.');
      if (a.id_matches === false) check('The account is not held under the claimant\'s ID number.');
      if (a.older_than_3_months === false) check('The account was opened in the last three months.');
      break;
    case 'telecom':
      if (typeof a.last_sim_swap_hours === 'number' && a.last_sim_swap_hours >= 0 && a.last_sim_swap_hours <= 72) check(`The SIM was swapped ${a.last_sim_swap_hours} hours ago.`);
      if (a.rica_registered === false) check('The SIM is not RICA-registered.');
      else if (a.owner_id_matches === false) check('The SIM is registered to someone else.');
      if (a.ported_last_30_days === true) note('The number moved to another network in the last 30 days.');
      if (a.line_type === 'prepaid') note('Prepaid line.');
      break;
    case 'court_records':
      if (typeof a.matches === 'number' && a.matches > 0) note(`${a.matches} court record(s) under a similar name. Confirm it is the same person before using it.`);
      break;
    case 'person_search':
      if (typeof a.profiles === 'number' && a.profiles > 0) note(`${a.profiles} public profile(s) found. Confirm each belongs to this person.`);
      break;
    case 'media_check':
      if (a.label === 'likely_machine_made') check('The photo or video may be machine-made or edited.');
      if (a.label === 'unclear') note('The check could not tell whether the media is genuine.');
      break;
    case 'messaging':
      if (a.accepted === false || a.delivery === 'rejected') check('The message was not accepted. Check the number or address.');
      break;
    case 'geocode':
      if (a.found === false || a.precision === 'none') check('The address could not be placed on the map.');
      if (typeof a.distance_km === 'number' && a.distance_km > 300) note(`The two addresses are about ${a.distance_km} km apart.`);
      break;
  }
  return out;
}
