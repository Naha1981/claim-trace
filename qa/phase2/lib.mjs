// Phase 2 QA harness helpers. Synthetic fixtures only; disposable local environment only.
// Tokens are kept in memory and in a /tmp state file, never in reports.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const BASE = process.env.P2_BASE || 'http://127.0.0.1:3320';
export const STATE_FILE = process.env.P2_STATE || '/tmp/p2-state.json';
export const FIX = JSON.parse(fs.readFileSync(path.join(HERE, 'data', 'claimtrace_synthetic_fixtures.json'), 'utf8'));

// Refuse anything that is not a local, disposable host.
const host = new URL(BASE).hostname;
if (!['127.0.0.1', 'localhost'].includes(host)) { console.error(`REFUSED: ${BASE} is not a local disposable environment`); process.exit(2); }

export const sha256 = (b) => createHash('sha256').update(b).digest('hex');
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** One HTTP call. Retries on 429 (rate limit) with back-off, so limits never hide a result. */
export async function call(method, p, { token, body, headers = {}, raw = false, retries = 6 } = {}) {
  for (let attempt = 0; ; attempt++) {
    const h = { origin: BASE, ...headers };
    if (token) h.authorization = `Bearer ${token}`;
    if (body !== undefined && !raw) h['content-type'] = 'application/json';
    if (method !== 'GET' && !h['idempotency-key']) h['idempotency-key'] = randomUUID();
    const t0 = Date.now();
    let r;
    try {
      r = await fetch(BASE + p, { method, headers: h, body: body === undefined ? undefined : raw ? body : JSON.stringify(body), redirect: 'manual' });
    } catch (e) { return { status: 0, text: String(e), json: null, ms: Date.now() - t0, headers: new Headers() }; }
    const buf = Buffer.from(await r.arrayBuffer());
    if (r.status === 429 && attempt < retries) { await sleep(Math.min(65000, 4000 * (attempt + 1))); continue; }
    const text = buf.toString('utf8');
    let json = null; try { json = JSON.parse(text); } catch { /* not json */ }
    return { status: r.status, text, json, bytes: buf, ms: Date.now() - t0, headers: r.headers };
  }
}

export const loadState = () => JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
export const saveState = (s) => fs.writeFileSync(STATE_FILE, JSON.stringify(s, null, 1), { mode: 0o600 });

/** Fixture role -> product role (see reports/fixture_mapping.md). */
export const ROLE_MAP = { tenant_admin: 'insurer_admin', claims_handler: 'assessor', investigator: 'investigator', finance_auditor: 'finance', read_only: 'executive' };
/** Extra product roles created so that every capability has a holder in each tenant (sweep coverage). */
export const EXTRA_ROLES = ['claims_manager', 'senior_investigator', 'head_of_recoveries', 'compliance', 'legal'];
export const PASSWORD = (tenant, role) => `P2-${tenant}-${role}-Synth#2026`;
