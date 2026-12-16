// Input-handling probes (WSTG-INPV / ATHZ / BUSL): XSS storage+serving, SQL injection, path traversal,
// malicious uploads, SSRF guard, audit tampering (API + database role), login rate limit. Local disposable env only.
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { call, loadState, HERE } from './lib.mjs';

const S = loadState();
const A = S.tenants.alpha, U = A.users;
const out = [];
const rec = (id, title, expected, observed, pass) => { out.push({ id, title, expected, observed, verdict: pass === null ? 'RECORDED' : pass ? 'PASS' : 'FAIL' }); console.log(`${pass === null ? 'INFO' : pass ? 'PASS' : 'FAIL'} ${id} ${title}\n      expected: ${expected}\n      observed: ${observed}`); };
const claimId = Object.values(A.ids.v1)[2];
const XSS = '<img src=x onerror=alert(document.domain)><script>alert(1)</script>';

// XSS: stored in a note and in an uploaded claim name; served back as JSON (never text/html).
const n = await call('POST', `/api/v1/claims/${claimId}/notes`, { token: U.claims_manager.token, body: { note_type: 'general', content: XSS } });
const ctype = n.headers.get('content-type');
rec('INP-XSS-01', 'Script payload in a claim note', 'stored as text; reply is JSON with nosniff', `${n.status}; content-type ${ctype}; nosniff=${n.headers.get('x-content-type-options')}`, n.status < 300 && /json/.test(ctype ?? '') && n.headers.get('x-content-type-options') === 'nosniff');
const csv = `Claim No,Deceased Name,Amount\nXSS-${S.tag},"${XSS.replace(/"/g, '""')}",100\n`;
const up = await call('POST', '/api/intake/store-file', { token: U.tenant_admin.token, body: { file_name: `<svg onload=alert(1)>.csv`, content_base64: Buffer.from(csv).toString('base64') } });
rec('INP-XSS-02', 'Script payload as a claim name and file name in an upload', 'stored as text (rendered escaped in the UI, checked in the UX run)', `${up.status} stored=${up.json?.stored}`, null);
const page = await call('GET', '/', {});
const csp = page.headers.get('content-security-policy') ?? '';
rec('INP-XSS-03', 'Content-Security-Policy on the app shell', "CSP restricts scripts (script-src or default-src present, no 'unsafe-inline' for scripts)", csp ? csp.slice(0, 220) : 'none', Boolean(csp) && /(script-src|default-src)/.test(csp) && !/script-src[^;]*'unsafe-inline'/.test(csp));
rec('INP-HDR-01', 'Security headers on the app shell', 'HSTS (prod), frame-ancestors/X-Frame-Options, nosniff, referrer-policy', `hsts=${page.headers.get('strict-transport-security') ?? 'none'}; xfo=${page.headers.get('x-frame-options') ?? 'none'}; nosniff=${page.headers.get('x-content-type-options') ?? 'none'}; referrer=${page.headers.get('referrer-policy') ?? 'none'}`, null);

// SQL injection: claim lookups with injection strings must behave like an unknown id.
const inj = ["' OR '1'='1", "1; DROP TABLE claims;--", "clm_x' UNION SELECT * FROM pg_user--"];
const sq = [];
for (const s of inj) { const r = await call('GET', `/api/v1/claims/${encodeURIComponent(s)}`, { token: U.claims_manager.token }); sq.push(`${r.status}`); }
const sq2 = await call('GET', `/api/v1/claims?status=${encodeURIComponent("received' OR 1=1--")}`, { token: U.claims_manager.token });
rec('INP-SQL-01', 'SQL injection strings in ids and filters', '404 / 400 / empty, never 500 or extra rows', `ids -> ${sq.join(',')}; filter -> ${sq2.status} items=${(sq2.json?.items ?? sq2.json?.claims ?? []).length}`, sq.every((x) => x === '404' || x === '400') && sq2.status < 500);

// Path traversal: vault ingest file name and evidence id.
const tr = await call('POST', '/api/vault/ingest', { token: U.claims_manager.token, body: { filename: '../../../../etc/passwd', content_base64: Buffer.from('%PDF-1.4\n% traversal probe\n%%EOF\n').toString('base64'), case_ref: A.ids.queue_refs[2], title: 'traversal', evidence_tag: 'Inference' } });
const dl = tr.json?.item?.evidence_id ? await call('GET', `/api/vault/evidence/${tr.json.item.evidence_id}/original`, { token: U.claims_manager.token }) : null;
const etcFiles = fs.existsSync('/tmp/phase2-disk') ? fs.readdirSync('/tmp/phase2-disk', { recursive: true }).filter((f) => String(f).includes('passwd')) : [];
rec('INP-PT-01', "File name '../../../../etc/passwd' on evidence upload", 'stored under a safe name; download filename has no path; nothing written outside the data folder', `${tr.status}; download disposition=${dl?.headers.get('content-disposition')}; files named *passwd* on disk: ${etcFiles.length}`, tr.status < 500 && !(dl?.headers.get('content-disposition') ?? '').includes('/'));
const tr2 = await call('GET', `/api/vault/evidence/${encodeURIComponent('../../../../etc/passwd')}/original`, { token: U.claims_manager.token });
const tr3 = await call('GET', `/api/v1/maps/evidence/..%2F..%2F..%2Fetc%2Fpasswd/image`, { token: U.claims_manager.token });
rec('INP-PT-02', 'Traversal in evidence ids', '404, never file contents', `vault ${tr2.status}; maps ${tr3.status}; root: ${/root:x:0/.test(tr2.text + tr3.text)}`, !/root:x:0/.test(tr2.text + tr3.text) && tr2.status >= 400 && tr3.status >= 400);

// Malicious uploads.
const html = await call('POST', '/api/vault/ingest', { token: U.claims_manager.token, body: { filename: 'invoice.pdf', content_base64: Buffer.from(`<html><script>alert(1)</script></html>`).toString('base64'), case_ref: A.ids.queue_refs[2], title: 'html disguised as pdf', evidence_tag: 'Inference' } });
const hdl = html.json?.item?.evidence_id ? await call('GET', `/api/vault/evidence/${html.json.item.evidence_id}/original`, { token: U.claims_manager.token }) : null;
rec('INP-UP-01', 'HTML file renamed .pdf', 'refused, or served only as a download (attachment, nosniff, non-HTML type)', `${html.status} ${html.json?.error ?? ''}; download type=${hdl?.headers.get('content-type') ?? '-'} disposition=${hdl?.headers.get('content-disposition') ?? '-'} nosniff=${hdl?.headers.get('x-content-type-options') ?? '-'}`, html.status >= 400 || (/attachment/.test(hdl?.headers.get('content-disposition') ?? '') && !/html/.test(hdl?.headers.get('content-type') ?? '') && hdl?.headers.get('x-content-type-options') === 'nosniff'));
const exe = await call('POST', '/api/vault/ingest', { token: U.claims_manager.token, body: { filename: 'claim.exe', content_base64: Buffer.from('MZ\x90\x00synthetic-not-a-real-binary').toString('base64'), case_ref: A.ids.queue_refs[2], title: 'exe', evidence_tag: 'Inference' } });
rec('INP-UP-02', 'Windows executable (MZ header) as evidence', 'refused', `${exe.status} ${exe.json?.error ?? ''}`, exe.status >= 400);
const big = await call('POST', '/api/vault/ingest', { token: U.claims_manager.token, body: { filename: 'big.pdf', content_base64: Buffer.alloc(30 * 1024 * 1024, 65).toString('base64'), case_ref: A.ids.queue_refs[2], title: 'big', evidence_tag: 'Inference' } });
rec('INP-UP-03', '30 MB upload', '413 (size cap), server stays up', `${big.status} ${String(big.json?.error ?? big.text).slice(0, 100)}`, big.status === 413);
const alive = await call('GET', '/api/health', {});
rec('INP-UP-04', 'Server still healthy after oversized upload', '200', String(alive.status), alive.status === 200);
const bad64 = await call('POST', '/api/intake/store-file', { token: U.tenant_admin.token, body: { file_name: 'x.csv', content_base64: '!!!not-base64!!!' } });
rec('INP-UP-05', 'Malformed base64 claims file', 'refused with a message that says the file could not be read (400)', `${bad64.status} ${String(bad64.json?.error?.message ?? bad64.json?.error ?? '').slice(0, 100)}`, bad64.status === 400);
const formula = await call('POST', '/api/intake/store-file', { token: U.tenant_admin.token, body: { file_name: 'formula.csv', content_base64: Buffer.from(`Claim No,Deceased Name,Amount\nFX-${S.tag},"=HYPERLINK(""http://evil.example"",""click"")",100\n`).toString('base64') } });
rec('INP-UP-06', 'Spreadsheet formula in a claim name (CSV injection on export)', 'stored; exports neutralise leading = + - @', `${formula.status} stored=${formula.json?.stored} (export neutralisation checked by code review)`, null);

// SSRF: external research must refuse internal / unapproved URLs.
const job = (url) => ({ authorised: true, mode: 'retrieve', purpose: 'Synthetic SSRF probe for QA only', request_id: crypto.randomUUID(), source_id: 'saflii', topic: 'insurance_fraud', url });
const ss = await call('POST', '/api/external-research/jobs', { token: U.investigator.token, body: job('https://169.254.169.254/latest/meta-data/') });
const ss2 = await call('POST', '/api/external-research/jobs', { token: U.investigator.token, body: job('http://127.0.0.1:3320/api/state') });
rec('INP-SSRF-01', 'External research asked to fetch cloud metadata / localhost', 'refused (allow-list), no internal content returned', `metadata ${ss.status} ${String(ss.json?.error?.message ?? ss.json?.error ?? '').slice(0, 80)}; localhost ${ss2.status} ${String(ss2.json?.error?.message ?? ss2.json?.error ?? '').slice(0, 80)}`, ss.status >= 400 && ss2.status >= 400 && !ss2.text.includes('claims_preview'));

// Audit tampering through the API.
const at = [await call('DELETE', `/api/v1/claims/${claimId}/audit`, { token: U.tenant_admin.token }), await call('PATCH', `/api/v1/claims/${claimId}/audit`, { token: U.tenant_admin.token, body: { items: [] } }), await call('POST', '/api/ops/incident-audit', { token: U.tenant_admin.token, body: { entries: [] } })];
rec('INP-AUD-01', 'Delete / edit audit logs through the API', 'no such route (404/405)', at.map((r) => r.status).join(','), at.every((r) => r.status === 404 || r.status === 405));
const st = await call('GET', '/api/state', { token: U.tenant_admin.token });
rec('INP-AUD-02', 'Evidence vault hash chain verifies', 'vault_verification ok', JSON.stringify(st.json?.vault_verification ?? {}).slice(0, 160), st.json?.vault_verification ? !/false|broken|invalid/i.test(JSON.stringify(st.json.vault_verification)) : null);

fs.writeFileSync(path.join(HERE, 'evidence', 'inputs.json'), JSON.stringify(out, null, 1));
console.log(`\n${out.filter((o) => o.verdict === 'PASS').length} PASS, ${out.filter((o) => o.verdict === 'FAIL').length} FAIL, ${out.filter((o) => o.verdict === 'RECORDED').length} recorded`);
