// Free banned-pattern audit for ClaimTrace screens (no install). Usage: node scripts/unslop-audit.mjs <baseURL> [out.json]
// Checks, per screen and viewport, from the rendered DOM: gradients, glow/large blur shadows, glass (backdrop-filter),
// text under 12px, words visible above the fold, repeated disclaimer lines, radius over 16px, distinct fonts, buttons under 44px tall on phone.
import { chromium } from '/downloads/ct-test/node_modules/playwright/index.mjs';
import fs from 'node:fs';
const base = process.argv[2]; const out = process.argv[3] || '/tmp/unslop.json';
const screens = [['/', 'Executive Value Board'], ['/manager', 'Manager view'], ['/case-workspace', 'Claims Workspace'], ['/document-forensics', 'Document forensics'], ['/workforce', 'AI team'], ['/ai-chat', 'AI team chat']];
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const res = [];
for (const [vw, vh, tag] of [[390, 780, 'phone'], [1440, 900, 'desktop']]) for (const [path, name] of screens) {
  const p = await b.newPage({ viewport: { width: vw, height: vh }, colorScheme: 'dark' });
  await p.goto(base + path, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(5000);
  const r = await p.evaluate((vh) => {
    const all = [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().width > 0);
    const cs = (e) => getComputedStyle(e);
    const grad = all.filter((e) => /gradient/.test(cs(e).backgroundImage)).length;
    const glow = all.filter((e) => { const s = cs(e).boxShadow; return s !== 'none' && /\s(\d{2,})px/.test(s.replace(/rgba?\([^)]*\)/g, '')) && parseInt((s.replace(/rgba?\([^)]*\)/g, '').match(/\d+px\s+\d+px\s+(\d+)px/) || [0, 0])[1]) >= 20; }).length;
    const glass = all.filter((e) => /blur/.test(cs(e).backdropFilter || '')).length;
    const small = all.filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && parseFloat(cs(e).fontSize) < 12).length;
    const bigRad = all.filter((e) => parseFloat(cs(e).borderTopLeftRadius) > 16 && e.getBoundingClientRect().width < 600).length;
    const fonts = new Set(all.map((e) => cs(e).fontFamily.split(',')[0].replace(/["']/g, '').trim()));
    const words = all.filter((e) => { const r = e.getBoundingClientRect(); return r.top < vh && [...e.childNodes].some((n) => n.nodeType === 3); }).map((e) => [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent.trim()).join(' ')).join(' ').split(/\s+/).filter(Boolean).length;
    const txt = document.body.innerText;
    const disc = (txt.match(/Sample data|sample only|fictional|synthetic|No live payments|Sample chat only/gi) || []).length;
    const tiny = [...document.querySelectorAll('button,a,[role=button],select,input')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.height < 44; }).length;
    return { gradients: grad, glow_shadows: glow, glass: glass, text_under_12px: small, radius_over_16: bigRad, fonts: [...fonts].slice(0, 6), words_above_fold: words, disclaimer_mentions: disc, controls_under_44px: tiny };
  }, vh);
  res.push({ screen: name, viewport: tag, ...r }); await p.close();
}
await b.close(); fs.writeFileSync(out, JSON.stringify(res, null, 1));
console.log('screen | vp | grad glow glass <12px rad>16 words disclaim <44px | fonts');
for (const r of res) console.log(`${r.screen} | ${r.viewport} | ${r.gradients} ${r.glow_shadows} ${r.glass} ${r.text_under_12px} ${r.radius_over_16} ${r.words_above_fold} ${r.disclaimer_mentions} ${r.controls_under_44px} | ${r.fonts.join('/')}`);
