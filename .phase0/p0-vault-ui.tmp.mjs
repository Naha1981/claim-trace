// Phase 0 temporary probe (synthetic, local :3200). Not committed.
import { chromium } from 'playwright';
import fs from 'node:fs';
const B = 'http://127.0.0.1:3200', OUT = '/tmp/p0/ui'; fs.mkdirSync(OUT, { recursive: true });
const r = await fetch(B + '/api/v1/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', origin: B }, body: JSON.stringify({ email: 'handler.a1@walk.test', password: 'Walkthrough#2026h' }) });
const j = await r.json();
const browser = await chromium.launch({ executablePath: '/tmp/spc/out/chromium', args: ['--no-sandbox', '--no-zygote', '--in-process-gpu'], env: { ...process.env, LD_LIBRARY_PATH: '/tmp/spc/out/lib', FONTCONFIG_PATH: '/tmp/spc/out', HOME: '/tmp/spc' } });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage();
const posts = [];
page.on('request', (q) => { if (q.method() === 'POST' && q.url().includes('/api/vault/')) posts.push({ url: q.url().replace(B, ''), body: (() => { try { const b = JSON.parse(q.postData() || '{}'); delete b.content_base64; return b; } catch { return {}; } })() }); });
await page.goto(B + '/login'); await page.evaluate((j) => { localStorage.setItem('nahashield-auth-session', JSON.stringify({ token: j.access_token, userId: j.user.user_id, email: j.user.email, name: j.user.email, role: j.user.role, expiresAt: Date.now() + 3600e3 })); localStorage.setItem('nahashield-refresh-token', j.refresh_token); }, j);
const log = [];
const fields = async (label) => { const ingest = await page.locator('#ingest-case-ref').inputValue().catch(() => '(ingest field not visible)'); const inputs = await page.locator('input').evaluateAll((els) => els.filter((e) => /SYN|CLM|POL/.test(e.value)).map((e) => `${e.id || e.name || e.placeholder || 'input'}=${e.value}`)); log.push(`${label}: ingest-case-ref=${ingest} | prefilled refs on page: ${inputs.join(', ')}`); };
// D: open a claim first, then the vault
await page.goto(B + '/case-workspace?claim=SYN-2007', { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(6000);
log.push('case workspace header: ' + (await page.locator('h1,h2').allInnerTexts()).filter((t) => /SYN-/.test(t)).join(' | '));
await page.goto(B + '/vault', { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(6000);
await page.screenshot({ path: `${OUT}/D-vault-after-claim-SYN-2007.png`, fullPage: false });
await fields('D: vault opened right after claim SYN-2007');
// Stage a neutral file so the ingest form appears
fs.writeFileSync('/tmp/p0/neutral.txt', 'Synthetic note. No reference inside. No real person.\n');
await page.locator('input[type=file]').first().setInputFiles('/tmp/p0/neutral.txt'); await page.waitForTimeout(2500);
await fields('D: after staging a neutral file');
// B1: handler types claim A into the upload form, then a document mentioning claim B is staged
await page.locator('#ingest-case-ref').fill('SYN-2001');
await fields('B: handler set upload form to SYN-2001');
fs.writeFileSync('/tmp/p0/statement-POL-SYN-2002.txt', 'Synthetic bank letter for policy POL-SYN-2002. No real person.\n');
await page.locator('input[type=file]').first().setInputFiles('/tmp/p0/statement-POL-SYN-2002.txt'); await page.waitForTimeout(2500);
await fields('B: after staging a document that mentions POL-SYN-2002');
await page.screenshot({ path: `${OUT}/B-ref-overwritten.png`, fullPage: false });
// Seal through the real button
const seal = page.getByRole('button', { name: /seal/i }).first();
log.push('seal button: ' + (await seal.innerText().catch(() => 'not found')));
await seal.click().catch((e) => log.push('seal click failed ' + e.message)); await page.waitForTimeout(4000);
log.push('alerts: ' + JSON.stringify(await page.locator('[role=alert]').allInnerTexts()));
// B2: the second form on the same page: change its ref and see whether the upload form follows
const appendRef = page.locator('form input').filter({ hasNot: page.locator('[type=file]') });
log.push('POSTs sent: ' + JSON.stringify(posts));
fs.writeFileSync(`${OUT}/log.txt`, log.join('\n') + '\n');
console.log(log.join('\n'));
await browser.close();
