import express from 'express';
import {
  BUILT_IN_PROFILES,
  getProfile,
  normaliseProfile,
  validateProfile,
  type InsurerProfile,
} from '../src/lib/engine/insurerProfiles';
import {
  ConnectorError,
  handleWebhookPayload,
  pullClaims,
  pullClaimsFile,
  testConnection,
  type ConnectorPullResult,
} from './insurerConnector';
import type { PullForQueue } from './uploadStore';
import { ingestClaimRows } from '../src/lib/engine/claimsFileIngest';
import { analyseRows } from '../src/lib/engine/leakageEngine';
import { documentToRows, extractPdfText } from './documentClaimsParse';
import { assessExtractedDocuments, extractDocument, serialMismatchFindings } from '../src/lib/document-intelligence/extract';
import { loginRequired } from './loginPolicy';
import { rateLimit } from 'express-rate-limit';
import { authUserOf, sameSecret } from './auth';
import { strictBase64, BAD_BASE64 } from './strictBase64';

// Insurer intake: file drops (CSV, Excel, PDF, scans), REST pulls, webhook
// pushes and connection tests, all driven by connector profiles. Every event
// is logged in plain language WITHOUT personal data: counts, rands and status
// only, never names, references or account numbers.

export type IntakeEvent = {
  at: string;
  /** The delivering user's organisation, from their sign-in. null when no one signed in delivered it
   *  (a webhook push authenticates with a shared secret, not a user): such events are shown to no one. */
  tenant_id: string | null;
  kind: 'file' | 'api-pull' | 'webhook' | 'test-connection';
  source: string; // profile label or file extension, never a file name
  status: 'ok' | 'error';
  claims: number;
  findings: number;
  flagged_zar: number;
  message: string;
};

const intakeLog: IntakeEvent[] = [];
const MAX_LOG = 100;

/** Webhook replay guard (Phase 2 F-24). With a secret configured, every push must carry
 *  X-Webhook-Id (8-128 letters, digits, - or _; new for every push) and X-Webhook-Timestamp (Unix
 *  seconds, within 5 minutes of the server clock). An id seen in the last 10 minutes is refused. */
export const WEBHOOK_SKEW_MS = 5 * 60_000;
const WEBHOOK_ID_TTL_MS = 10 * 60_000;
const seenWebhookIds = new Map<string, number>();
export function checkWebhookFreshness(profileId: string, idHeader: unknown, tsHeader: unknown, now = Date.now()): { status: number; code: string; message: string } | null {
  const id = typeof idHeader === 'string' ? idHeader.trim() : '';
  const ts = typeof tsHeader === 'string' && /^\d{9,11}$/.test(tsHeader.trim()) ? Number(tsHeader.trim()) * 1000 : NaN;
  if (!/^[A-Za-z0-9_-]{8,128}$/.test(id) || !Number.isFinite(ts)) return { status: 400, code: 'WEBHOOK_REPLAY_HEADERS', message: 'Each push needs X-Webhook-Id (a new id for every push) and X-Webhook-Timestamp (Unix seconds).' };
  if (Math.abs(now - ts) > WEBHOOK_SKEW_MS) return { status: 401, code: 'WEBHOOK_STALE', message: 'This push is too old or its clock is wrong (more than 5 minutes out). Send a fresh push.' };
  for (const [k, at] of seenWebhookIds) { if (now - at > WEBHOOK_ID_TTL_MS) seenWebhookIds.delete(k); else break; }
  const key = profileId + '|' + id;
  if (seenWebhookIds.has(key)) return { status: 409, code: 'WEBHOOK_REPLAYED', message: 'This push was already received. A push is never processed twice.' };
  if (seenWebhookIds.size >= 50_000) seenWebhookIds.delete(seenWebhookIds.keys().next().value!);
  seenWebhookIds.set(key, now);
  return null;
}
/** Test hook. */
export function resetWebhookReplayGuard(): void { seenWebhookIds.clear(); }

export function logIntakeEvent(tenantId: string | null, e: Omit<IntakeEvent, 'at' | 'tenant_id'>): void {
  intakeLog.unshift({ at: new Date().toISOString(), tenant_id: tenantId, ...e });
  if (intakeLog.length > MAX_LOG) intakeLog.length = MAX_LOG;
}

/** One organisation's events only. An event with no organisation is never returned. */
export function getIntakeLog(tenantId: string): IntakeEvent[] {
  return intakeLog.filter((e) => e.tenant_id !== null && e.tenant_id === tenantId);
}

/** For tests only. */
export function resetIntakeLog(): void { intakeLog.length = 0; }

/** The delivering user's organisation, from the sign-in only (never a header or the request body). */
const tenantOf = (req: express.Request): string | null => authUserOf(req)?.user.tenant_id ?? null;

// Custom profiles added at runtime (in-memory; a restart returns to the
// built-ins). A profile is configuration, not code.
// F-36: kept per organisation. One insurer's connector (name, notes, address) is
// never listed to, or usable by, another; the organisation comes from the sign-in.
const customProfilesByTenant = new Map<string, InsurerProfile[]>();
const customProfilesOf = (tenant: string | null): InsurerProfile[] => (tenant ? customProfilesByTenant.get(tenant) ?? [] : []);
/** Test hook: forget every organisation's custom connectors. */
export function resetCustomProfiles(): void { customProfilesByTenant.clear(); }
/** A webhook has no signed-in user: built-ins, or a custom id that exactly one organisation uses.
 *  The owning organisation comes back with the profile, so a push is logged to its owner only (F-36). */
function webhookProfile(id: string): { profile: InsurerProfile; tenant: string | null } | null {
  const builtIn = getProfile(id, []);
  if (builtIn) return { profile: builtIn, tenant: null };
  const owners: Array<{ profile: InsurerProfile; tenant: string }> = [];
  for (const [tenant, list] of customProfilesByTenant) {
    const found = list.find((p) => p.id === id);
    if (found) owners.push({ profile: found, tenant });
  }
  return owners.length === 1 ? owners[0] : null;
}

function resolveProfile(body: { profile_id?: string; profile?: unknown }, tenant: string | null): InsurerProfile | null {
  if (body?.profile && typeof body.profile === 'object') {
    const problems = validateProfile(body.profile);
    if (problems.length) throw new ConnectorError('Connector settings need fixing: ' + problems.join(' '));
    return normaliseProfile(body.profile as InsurerProfile);
  }
  const id = String(body?.profile_id ?? 'generic');
  return getProfile(id, customProfilesOf(tenant));
}

function resultPayload(result: ConnectorPullResult, sourceLabel: string, synthetic: boolean, format: string) {
  return {
    file_name: sourceLabel,
    synthetic,
    format,
    ingest_report: result.report,
    pages_read: result.pages_read,
    ...result.analysis,
  };
}

// ---- Mock insurer feeds (fully sample) proving the profiles work. ----

function mockLibertyClaims(): Array<Record<string, unknown>> {
  const rows: Array<Record<string, unknown>> = [];
  for (let i = 1; i <= 12; i++) {
    const n = String(i).padStart(3, '0');
    rows.push({
      claimNumber: `LIB-SYN-${n}`,
      policyNumber: `LPOL-SYN-${n}`,
      lifeAssured: `Fictional life ${n}`,
      insuredIdNumber: `LID-SYN-${n}`,
      claimant: `Fictional claimant ${n}`,
      beneficiary: `Fictional beneficiary ${n}`,
      payoutAccount: `LACC-SYN-${n}`,
      contactNumber: `LPH-SYN-${n}`,
      certificateNumber: `LCERT-SYN-${n}`,
      funeralDirector: `Fictional Parlour ${n}`,
      certifyingDoctor: `Fictional Dr ${n}`,
      adviserCode: i > 8 ? 'ADV-SYN-R' : `ADV-SYN-${i % 3}`,
      paidAmount: 120000 + i * 8000,
      lossDate: `2026-${String(6 + (i % 6)).padStart(2, '0')}-${String((i % 27) + 1).padStart(2, '0')}`,
      policyStartDate: `2024-0${(i % 9) + 1}-15`,
      claimStatus: i === 5 ? 'declined' : 'paid',
    });
  }
  // Duplicate payment and a shared account so the mock proves findings.
  rows.push(
    { claimNumber: 'LIB-SYN-013', policyNumber: 'LPOL-SYN-013', lifeAssured: 'Fictional life 013', insuredIdNumber: 'LID-SYN-013', claimant: 'Fictional claimant 013', beneficiary: 'Fictional beneficiary 013', payoutAccount: 'LACC-SYN-013', contactNumber: 'LPH-SYN-013', certificateNumber: 'LCERT-SYN-013', funeralDirector: 'Fictional Parlour A', certifyingDoctor: 'Fictional Dr A', adviserCode: 'ADV-SYN-1', paidAmount: 250000, lossDate: '2026-10-05', policyStartDate: '2024-01-20', claimStatus: 'paid' },
    { claimNumber: 'LIB-SYN-013', policyNumber: 'LPOL-SYN-013', lifeAssured: 'Fictional life 013', insuredIdNumber: 'LID-SYN-013', claimant: 'Fictional claimant 013', beneficiary: 'Fictional beneficiary 013', payoutAccount: 'LACC-SYN-013', contactNumber: 'LPH-SYN-013', certificateNumber: 'LCERT-SYN-013', funeralDirector: 'Fictional Parlour A', certifyingDoctor: 'Fictional Dr A', adviserCode: 'ADV-SYN-1', paidAmount: 250000, lossDate: '2026-10-06', policyStartDate: '2024-01-20', claimStatus: 'paid' },
    { claimNumber: 'LIB-SYN-014', policyNumber: 'LPOL-SYN-014', lifeAssured: 'Fictional life 014', insuredIdNumber: 'LID-SYN-014', claimant: 'Fictional claimant 014', beneficiary: 'Fictional beneficiary 014', payoutAccount: 'LACC-SYN-MULE', contactNumber: 'LPH-SYN-014', certificateNumber: 'LCERT-SYN-014', funeralDirector: 'Fictional Parlour B', certifyingDoctor: 'Fictional Dr B', adviserCode: 'ADV-SYN-2', paidAmount: 180000, lossDate: '2026-08-14', policyStartDate: '2023-06-01', claimStatus: 'paid' },
    { claimNumber: 'LIB-SYN-015', policyNumber: 'LPOL-SYN-015', lifeAssured: 'Fictional life 015', insuredIdNumber: 'LID-SYN-015', claimant: 'Fictional claimant 015', beneficiary: 'Fictional beneficiary 015', payoutAccount: 'LACC-SYN-MULE', contactNumber: 'LPH-SYN-015', certificateNumber: 'LCERT-SYN-015', funeralDirector: 'Fictional Parlour C', certifyingDoctor: 'Fictional Dr C', adviserCode: 'ADV-SYN-1', paidAmount: 199000, lossDate: '2026-10-30', policyStartDate: '2022-11-19', claimStatus: 'paid' },
  );
  return rows;
}

function mockMomentumClaims(): Array<Record<string, unknown>> {
  const rows: Array<Record<string, unknown>> = [];
  for (let i = 1; i <= 10; i++) {
    const n = String(i).padStart(3, '0');
    rows.push({
      ClaimReference: `MOM-SYN-${n}`,
      PolicyRef: `MPOL-SYN-${n}`,
      DeceasedName: `Fictional life ${n}`,
      InsuredId: `MID-SYN-${n}`,
      ClaimantName: `Fictional claimant ${n}`,
      BeneficiaryName: `Fictional beneficiary ${n}`,
      BankAccountNumber: `MACC-SYN-${n}`,
      CellphoneNumber: `MPH-SYN-${n}`,
      DeathCertificateNo: i >= 8 ? 'MCERT-SYN-REUSED' : `MCERT-SYN-${n}`,
      FuneralParlour: `Fictional Parlour ${n}`,
      DoctorName: `Fictional Dr ${n}`,
      BrokerCode: `BRK-SYN-${i % 4}`,
      AmountPaid: `${130000 + i * 9000}.00`,
      DateOfLoss: `${String((i % 28) + 1).padStart(2, '0')}/${String(6 + (i % 6)).padStart(2, '0')}/2026`,
      InceptionDate: `2024-${String((i % 9) + 1).padStart(2, '0')}-15`,
      Status: 'Paid',
    });
  }
  // Three claims reusing one certificate number.
  rows.push(
    { ClaimReference: 'MOM-SYN-011', PolicyRef: 'MPOL-SYN-011', DeceasedName: 'Fictional life 011', InsuredId: 'MID-SYN-011', ClaimantName: 'Fictional claimant 011', BeneficiaryName: 'Fictional beneficiary 011', BankAccountNumber: 'MACC-SYN-011', CellphoneNumber: 'MPH-SYN-011', DeathCertificateNo: 'MCERT-SYN-REUSED', FuneralParlour: 'Fictional Parlour A', DoctorName: 'Fictional Dr A', BrokerCode: 'BRK-SYN-1', AmountPaid: '150000.00', DateOfLoss: '25/08/2026', InceptionDate: '2024-05-05', Status: 'Paid' },
    { ClaimReference: 'MOM-SYN-012', PolicyRef: 'MPOL-SYN-012', DeceasedName: 'Fictional life 012', InsuredId: 'MID-SYN-012', ClaimantName: 'Fictional claimant 012', BeneficiaryName: 'Fictional beneficiary 012', BankAccountNumber: 'MACC-SYN-012', CellphoneNumber: 'MPH-SYN-012', DeathCertificateNo: 'MCERT-SYN-REUSED', FuneralParlour: 'Fictional Parlour B', DoctorName: 'Fictional Dr B', BrokerCode: 'BRK-SYN-2', AmountPaid: '175000.00', DateOfLoss: '29/09/2026', InceptionDate: '2024-07-07', Status: 'Paid' },
  );
  return rows;
}

function mockGenericClaims(): Array<Record<string, unknown>> {
  const rows: Array<Record<string, unknown>> = [];
  for (let i = 1; i <= 10; i++) {
    const n = String(i).padStart(3, '0');
    rows.push({
      'Claim No': `GEN-SYN-${n}`,
      'Policy #': `GPOL-SYN-${n}`,
      'Deceased Name': `Fictional life ${n}`,
      'Claimant Full Name': `Fictional claimant ${n}`,
      Beneficiary: `Fictional beneficiary ${n}`,
      'Acc No': `GACC-SYN-${n}`,
      Cell: `GPH-SYN-${n}`,
      'Death Certificate No': `GCERT-SYN-${n}`,
      Broker: `Fictional Broker ${i % 3}`,
      'Amount Paid (R)': `R ${140000 + i * 6000}`,
      'Date of Loss': `2026-${String(6 + (i % 6)).padStart(2, '0')}-${String((i % 27) + 1).padStart(2, '0')}`,
      'Policy Start': `2024-0${(i % 9) + 1}-15`,
      'Claim Status': 'Paid',
    });
  }
  rows.push({
    'Claim No': 'GEN-SYN-011', 'Policy #': 'GPOL-SYN-011', 'Deceased Name': 'Fictional life 011', 'Claimant Full Name': 'Fictional claimant 011', Beneficiary: 'Fictional beneficiary 011', 'Acc No': 'GACC-SYN-011', Cell: 'GPH-SYN-011', 'Death Certificate No': 'GCERT-SYN-011', Broker: 'Fictional Broker 1', 'Amount Paid (R)': 'R 300 000', 'Date of Loss': '2026-10-05', 'Policy Start': '2026-08-01', 'Claim Status': 'Paid',
  });
  return rows;
}

const MOCK_FEEDS: Record<string, (page: number, size: number) => { key: string; rows: Array<Record<string, unknown>>; total: number }> = {
  'harbour-mutual': (page, size) => {
    const all = mockLibertyClaims();
    return { key: 'claims', rows: all.slice((page - 1) * size, page * size), total: all.length };
  },
  'summit-life': (page, size) => {
    const all = mockMomentumClaims();
    return { key: 'data', rows: all.slice((page - 1) * size, page * size), total: all.length };
  },
  generic: (page, size) => {
    const all = mockGenericClaims();
    return { key: '', rows: all.slice((page - 1) * size, page * size), total: all.length };
  },
};

const MAX_FILE_BASE64_CHARS = 14_000_000;

// Real insurer data only moves once sign-in is ON and Thabiso agrees. Mock
// feeds stay open in every mode so connectors can always be proven first.
function realDataGate(baseUrl: string): { ok: true } | { ok: false; message: string } {
  if (/\/mock-insurer\//.test(baseUrl)) return { ok: true };
  if (loginRequired()) return { ok: true }; // auth enforced by the global middleware
  return { ok: false, message: 'Sign-in is off on this host. Real insurer data only comes in once the login switch is ON and the account owner agrees. Test with the mock feed.' };
}

export function intakeRoutes() {
  const r = express.Router();

  r.get('/profiles', (req, res) => {
    res.json({
      profiles: [...BUILT_IN_PROFILES, ...customProfilesOf(tenantOf(req))].map((p) => ({
        id: p.id,
        label: p.label,
        insurer: p.insurer,
        protocol: p.protocol,
        status: p.status,
        auth_type: p.auth.type,
        paging: p.paging.style,
        schedule: p.schedule,
        webhook_path: `/api/intake/webhook/${p.id}`,
        webhook_secret_configured: Boolean(process.env[p.webhook_secret_env]),
        notes: p.notes,
        custom: !BUILT_IN_PROFILES.some((b) => b.id === p.id),
      })),
    });
  });

  r.post('/profiles', (req, res) => {
    const problems = validateProfile(req.body?.profile);
    if (problems.length) return res.status(400).json({ error: problems.join(' ') });
    const tenant = tenantOf(req);
    if (!tenant) return res.status(401).json({ error: 'Sign in to add a connector for your organisation.' });
    const profile = normaliseProfile(req.body.profile as InsurerProfile);
    if (getProfile(profile.id, customProfilesOf(tenant))) {
      return res.status(409).json({ error: `A connector with id "${profile.id}" already exists.` });
    }
    customProfilesByTenant.set(tenant, [...customProfilesOf(tenant), { ...profile, tenant_id: tenant }]);
    logIntakeEvent(tenantOf(req), { kind: 'api-pull', source: profile.label, status: 'ok', claims: 0, findings: 0, flagged_zar: 0, message: `Connector "${profile.label}" added by configuration.` });
    res.status(201).json({ ok: true, profile_id: profile.id });
  });

  // Sign-in required, and only the caller's own organisation's events (Phase 2 F-08).
  r.get('/log', (req, res) => {
    const tenant = tenantOf(req);
    if (!tenant) return res.status(401).json({ error: 'Sign in to see your organisation\'s intake log.' });
    res.json({ events: getIntakeLog(tenant), note: 'Counts and rands only: no names, claim numbers or account details are logged.' });
  });

  r.post('/test-connection', async (req, res) => {
    let profile: InsurerProfile | null = null;
    try {
      profile = resolveProfile(req.body ?? {}, tenantOf(req));
      if (!profile) return res.status(404).json({ error: 'Unknown connector profile.' });
      const baseUrl = String(req.body?.base_url ?? '');
      const gate = realDataGate(baseUrl);
      if (!gate.ok) return res.status(403).json({ error: gate.message });
      const result = await testConnection(profile, baseUrl, fetch, process.env, `${req.protocol}://${req.get('host') ?? ''}`);
      logIntakeEvent(tenantOf(req), { kind: 'test-connection', source: profile.label, status: result.ok ? 'ok' : 'error', claims: 0, findings: 0, flagged_zar: 0, message: result.message });
      res.json(result);
    } catch (e) {
      const message = e instanceof ConnectorError ? e.plain : (e as Error).message;
      if (profile) logIntakeEvent(tenantOf(req), { kind: 'test-connection', source: profile.label, status: 'error', claims: 0, findings: 0, flagged_zar: 0, message });
      res.status(400).json({ error: message });
    }
  });

  r.post('/fetch', async (req, res) => {
    let profile: InsurerProfile | null = null;
    try {
      profile = resolveProfile(req.body ?? {}, tenantOf(req));
      if (!profile) return res.status(404).json({ error: 'Unknown connector profile.' });
      const baseUrl = String(req.body?.base_url ?? '');
      const gate = realDataGate(baseUrl);
      if (!gate.ok) return res.status(403).json({ error: gate.message });
      const ownOrigin = `${req.protocol}://${req.get('host') ?? ''}`;
      const result = profile.protocol === 'file_url'
        ? await pullClaimsFile(profile, baseUrl, fetch, process.env, ownOrigin)
        : await pullClaims(profile, baseUrl, fetch, process.env, ownOrigin);
      const sample = /mock-insurer/.test(baseUrl);
      logIntakeEvent(tenantOf(req), {
        kind: 'api-pull',
        source: profile.label,
        status: 'ok',
        claims: result.report.rows_used,
        findings: result.analysis.summary.findings_count,
        flagged_zar: result.analysis.summary.flagged_paid_zar,
        message: `Pulled ${result.report.rows_used} claims in ${result.pages_read} page(s) from ${profile.label}.`,
      });
      res.json(resultPayload(result, `${profile.label} API`, sample, profile.protocol));
    } catch (e) {
      const message = e instanceof ConnectorError ? e.plain : (e as Error).message;
      if (profile) logIntakeEvent(tenantOf(req), { kind: 'api-pull', source: profile.label, status: 'error', claims: 0, findings: 0, flagged_zar: 0, message });
      res.status(400).json({ error: message });
    }
  });

  // The webhook is reachable from outside without a session (the shared secret is the
  // check), so it is rate limited per caller like the other open routes.
  const webhookLimit = rateLimit({ windowMs: 60_000, limit: 1200, standardHeaders: 'draft-8', legacyHeaders: false, message: { error: 'Too many pushes. Wait a minute and try again.' } });
  r.post('/webhook/:profileId', webhookLimit, (req, res) => {
    const resolved = webhookProfile(String(req.params.profileId));
    if (!resolved) return res.status(404).json({ error: 'Unknown connector profile.' });
    const { profile, tenant } = resolved;
    const expectedSecret = process.env[profile.webhook_secret_env];
    if (loginRequired() && !expectedSecret) {
      return res.status(503).json({ error: 'Sign-in is ON but this connector has no webhook secret configured. Set the secret env var before receiving real pushes.' });
    }
    if (expectedSecret) {
      const got = String(req.headers['x-webhook-secret'] ?? '');
      // F-24: constant-time compare, so timing does not reveal how much of the secret matched.
      if (!sameSecret(got, expectedSecret)) {
        logIntakeEvent(tenant, { kind: 'webhook', source: profile.label, status: 'error', claims: 0, findings: 0, flagged_zar: 0, message: 'Webhook rejected: wrong or missing secret.' });
        return res.status(401).json({ error: 'Webhook secret missing or wrong.' });
      }
      // F-24: a captured push cannot be replayed. Each push carries a fresh id and the time it was sent.
      const replay = checkWebhookFreshness(profile.id, req.headers['x-webhook-id'], req.headers['x-webhook-timestamp']);
      if (replay) {
        logIntakeEvent(tenant, { kind: 'webhook', source: profile.label, status: 'error', claims: 0, findings: 0, flagged_zar: 0, message: `Webhook rejected: ${replay.message}` });
        return res.status(replay.status).json({ error: replay.message, code: replay.code });
      }
    }
    try {
      const result = handleWebhookPayload(profile, req.body);
      logIntakeEvent(tenant, {
        kind: 'webhook',
        source: profile.label,
        status: 'ok',
        claims: result.report.rows_used,
        findings: result.analysis.summary.findings_count,
        flagged_zar: result.analysis.summary.flagged_paid_zar,
        message: `Webhook push: ${result.report.rows_used} claim(s) received${expectedSecret ? '' : ' (no secret configured: sample mode)'}.`,
      });
      res.json(resultPayload(result, `${profile.label} webhook`, false, 'webhook'));
    } catch (e) {
      const message = (e as Error).message;
      logIntakeEvent(tenant, { kind: 'webhook', source: profile.label, status: 'error', claims: 0, findings: 0, flagged_zar: 0, message });
      res.status(400).json({ error: message });
    }
  });

  // Claim-document reading (fictional-pack finding 6/7, Jan 2027): recognises
  // each uploaded document, pulls its named fields, and runs the existing
  // pack-consistency + ID checks on the extracted facts. Stateless by design:
  // nothing is stored, no claim is created — the caller gets back what was
  // read so a person can review it against the originals.
  const assessLimit = rateLimit({ windowMs: 10 * 60_000, limit: 60, standardHeaders: 'draft-8', legacyHeaders: false, message: { error: 'Too many documents. Wait a few minutes and try again.' } });
  r.post('/documents/assess', assessLimit, async (req, res) => {
    if (loginRequired() && !tenantOf(req)) return res.status(401).json({ error: 'Sign in to read claim documents here.', code: 'SIGN_IN_REQUIRED' });
    const docsIn = (req.body as { documents?: unknown })?.documents;
    if (!Array.isArray(docsIn) || !docsIn.length || docsIn.length > 8) return res.status(400).json({ error: 'Send between 1 and 8 documents.' });
    const documents: Array<{ file_name: string; type: string; fields: Record<string, string>; transactions: number; error?: string; pages_read?: number; chars_extracted?: number }> = [];
    const assessed: Array<{ label: string; doc: ReturnType<typeof extractDocument> }> = [];
    const pageFindings: ReturnType<typeof serialMismatchFindings> = [];
    for (const entry of docsIn as Array<{ file_name?: unknown; content_base64?: unknown }>) {
      const fileName = String(entry?.file_name ?? 'document').slice(0, 160);
      const b64 = String(entry?.content_base64 ?? '');
      if (!b64) return res.status(400).json({ error: 'File content is required' });
      if (b64.length > MAX_FILE_BASE64_CHARS) return res.status(413).json({ error: 'File too large (10 MB)' });
      const buffer = strictBase64(b64);
      if (!buffer) return res.status(400).json(BAD_BASE64);
      let text: string;
      let pages: string[] | null = null;
      let pagesRead: number | undefined;
      let charsExtracted: number | undefined;
      try {
        if (/\.pdf$/i.test(fileName)) {
          // A real extraction pass over every page. Accepted when any page
          // yields a non-whitespace run of more than 40 characters; the
          // counts ride along so an empty result is diagnosable, and a
          // thrown error is reported as itself — never inferred as a scan.
          const extracted = await extractPdfText(buffer, 10);
          pages = extracted.pages;
          pagesRead = extracted.pages.length;
          charsExtracted = extracted.totalChars;
          text = pages.join('\n');
          if (!extracted.readable) {
            documents.push({ file_name: fileName, type: 'unknown', fields: {}, transactions: 0, pages_read: pagesRead, chars_extracted: charsExtracted, error: `This PDF has no readable text layer: extraction returned no readable text on any of the ${pagesRead} page(s) read (${charsExtracted} characters extracted in total). Nothing was read from it.` });
            continue;
          }
        }
        else if (/\.txt$/i.test(fileName)) text = buffer.toString('utf8');
        else { documents.push({ file_name: fileName, type: 'unknown', fields: {}, transactions: 0, error: 'Only PDF or text documents can be read here.' }); continue; }
      } catch (e) {
        const msg = (e as Error).message === 'PDF_PAGE_LIMIT'
          ? 'This PDF has more than 10 pages, the limit for reading here. Split it into smaller PDFs.'
          : `This PDF could not be read: ${(e as Error).message}`;
        documents.push({ file_name: fileName, type: 'unknown', fields: {}, transactions: 0, pages_read: pagesRead ?? 0, chars_extracted: charsExtracted ?? 0, error: msg });
        continue;
      }
      const doc = extractDocument(text.slice(0, 64_000));
      assessed.push({ label: fileName, doc });
      if (pages) pageFindings.push(...serialMismatchFindings(fileName, pages));
      documents.push({ file_name: fileName, type: doc.type, fields: doc.values, transactions: doc.transactions.length, ...(pagesRead !== undefined ? { pages_read: pagesRead, chars_extracted: charsExtracted } : {}) });
    }
    const { pack, findings } = assessExtractedDocuments(assessed);
    res.json({ documents, pack, findings: [...findings, ...pageFindings] });
  });

  r.post('/file', async (req, res) => {
    const fileName = String(req.body?.file_name ?? 'document');
    const b64 = String(req.body?.content_base64 ?? '');
    const ext = (fileName.match(/\.([a-z0-9]+)$/i)?.[1] ?? 'file').toLowerCase();
    if (!b64) return res.status(400).json({ error: 'File content is required' });
    if (b64.length > MAX_FILE_BASE64_CHARS) return res.status(413).json({ error: 'File too large (10 MB)' });
    const buffer = strictBase64(b64);
    if (!buffer) return res.status(400).json(BAD_BASE64);
    try {
      const parsed = await documentToRows(buffer, fileName);
      const { rows, report } = ingestClaimRows(parsed.headers, parsed.rows, fileName);
      const analysis = analyseRows(rows);
      logIntakeEvent(tenantOf(req), {
        kind: 'file',
        source: `${ext.toUpperCase()} (${parsed.pages_or_engine})`,
        status: 'ok',
        claims: report.rows_used,
        findings: analysis.summary.findings_count,
        flagged_zar: analysis.summary.flagged_paid_zar,
        message: `Document read: ${report.rows_used} claims via ${parsed.pages_or_engine}.`,
      });
      res.json({ file_name: fileName, synthetic: false, format: parsed.kind, ingest_report: report, ...analysis });
    } catch (e) {
      const message = (e as Error).message;
      logIntakeEvent(tenantOf(req), { kind: 'file', source: ext.toUpperCase(), status: 'error', claims: 0, findings: 0, flagged_zar: 0, message });
      res.status(400).json({ error: message });
    }
  });

  // Mock insurer feeds, fully sample, so every profile can be tested with
  // no live connection: point base_url at <origin>/api/mock-insurer/<id>.
  const mockRouter = express.Router();
  mockRouter.get('/:profileId/claims', (req, res) => {
    const feed = MOCK_FEEDS[String(req.params.profileId)];
    if (!feed) return res.status(404).json({ error: 'No mock feed for this profile. Available: harbour-mutual, summit-life, generic.' });
    const page = Math.max(1, Number(req.query.page ?? 1) || 1);
    const offset = Math.max(0, Number(req.query.offset ?? 0) || 0);
    const size = Math.min(1000, Math.max(1, Number(req.query.pageSize ?? req.query.limit ?? 500) || 500));
    const effectivePage = req.query.offset !== undefined ? Math.floor(offset / size) + 1 : page;
    const batch = feed(effectivePage, size);
    const body: Record<string, unknown> = { total: batch.total, synthetic: true };
    if (batch.key) body[batch.key] = batch.rows;
    else Object.assign(body, {});
    res.json(batch.key ? body : batch.rows);
  });

  /**
   * Reads one connector again so its claims can go into the signed-in organisation's queue (the
   * "Add these claims to my queue" button under a pull). Same profile lookup, real-data gate and
   * readers as "Pull claims". The browser never sends claim rows: what is saved is what the
   * connector returns now. Saving is done by the caller (uploadStore), on the same path as files.
   */
  const pullForQueue: PullForQueue = async (body, tenantId) => {
    const profile = getProfile(String(body?.profile_id ?? ''), customProfilesOf(tenantId));
    if (!profile) throw new ConnectorError('Unknown connector profile.');
    const baseUrl = String(body?.base_url ?? '');
    const gate = realDataGate(baseUrl);
    if (!gate.ok) throw new ConnectorError(gate.message);
    const ownOrigin = typeof body?.ownOrigin === 'string' ? body.ownOrigin : undefined;
    const result = profile.protocol === 'file_url'
      ? await pullClaimsFile(profile, baseUrl, fetch, process.env, ownOrigin)
      : await pullClaims(profile, baseUrl, fetch, process.env, ownOrigin);
    logIntakeEvent(tenantId, {
      kind: 'api-pull', source: profile.label, status: 'ok', claims: result.report.rows_used, findings: 0, flagged_zar: 0,
      message: `Pulled ${result.report.rows_used} claims in ${result.pages_read} page(s) from ${profile.label} to add to a queue.`,
    });
    return { source: `${profile.label} API`, sample: /\/mock-insurer\//.test(baseUrl), rows: result.rows, report: result.report };
  };

  return { router: r, mockRouter, pullForQueue };
}
