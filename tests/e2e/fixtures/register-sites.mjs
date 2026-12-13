// Local stand-ins for the six approved register sites (tests only). SYNTHETIC DATA, no real people.
// The lookup proxy, in test mode, sends every allowed HTTPS tunnel here; the Host header says
// which register the browser thinks it is on. Each site shows one behaviour the lookup must handle:
//   isystems.hpcsa.co.za  start page with a search box -> results page (normal run). A search that
//                         starts with "Redesigned" shows results in the page without loading a new one;
//                         one that starts with "Moved" loads a page with no results table or message
//                         (the run must report "Page looks different")
//   www.lpc.org.za        redirects to a sign-in page   (run must stop: login)
//   www.fsca.co.za        captcha challenge             (run must stop: captcha)
//   www.joburg.org.za     card payment form             (run must stop: payment)
//   www.bizportal.gov.za  search redirects to a site NOT on the list (run must be refused)
//   www.saflii.org        page that pulls a tracker image from a site NOT on the list
//                         (the image is blocked; the run carries on). It has no search box, so a
//                         run with a search word must report "Page looks different"
// A throwaway self-signed certificate is made at start-up with openssl (never committed).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title>
<style>body{font-family:system-ui,sans-serif;margin:0;background:#f6f7f5;color:#1d241f}header{background:#355240;color:#fff;padding:14px 24px;font-weight:600}
main{padding:24px;max-width:860px}.tag{display:inline-block;background:#fde68a;color:#3f2d00;padding:3px 8px;border-radius:4px;font-size:13px;margin-bottom:12px}
table{border-collapse:collapse;width:100%;background:#fff}td,th{border:1px solid #d6d9d4;padding:8px;text-align:left}input,button{font:inherit;padding:8px}</style></head>
<body><header>${title} (local test stand-in)</header><main><div class="tag">SYNTHETIC DATA, no real people</div>${body}</main></body></html>`;

function routes(host, url) {
  const u = new URL(url, `https://${host}`);
  const p = u.pathname;
  if (host === 'isystems.hpcsa.co.za') {
    if (p === '/iregister/') return { html: page('HPCSA iRegister', '<h1>Search the register</h1><form action="/iregister/results" method="get" onsubmit="if (this.q.value.indexOf(\'Redesigned\') === 0) { document.getElementById(\'out\').textContent = \'Searching…\'; return false; }"><label>Name or registration number <input type="search" name="q"></label> <button>Search</button></form><p id="out"></p>') };
    // A search starting with "Moved" lands on a new page that shows neither a results table nor a
    // no-results message (the register moved its results somewhere else).
    if (p === '/iregister/results' && (u.searchParams.get('q') ?? '').startsWith('Moved')) return { html: page('HPCSA iRegister', '<h1>We have a new look</h1><p>Our register search has moved. Continue to the new service.</p>') };
    if (p === '/iregister/results') return { html: page('HPCSA iRegister results', '<h1>Search results</h1><table><tr><th>Name</th><th>Registration</th><th>Status</th></tr><tr><td>Dr Sample Practitioner</td><td>MP 0000001</td><td>Active (sample)</td></tr></table>') };
  }
  if (host === 'www.lpc.org.za') {
    if (p === '/') return { status: 302, location: '/account/login/' };
    if (p === '/account/login/') return { html: page('Legal Practice Council', '<h1>Members area</h1><form><label>Email <input name="email"></label><label>Password <input type="password" name="pw"></label><button>Continue</button></form>') };
  }
  if (host === 'www.fsca.co.za' && p === '/') return { html: page('FSCA', '<h1>One moment</h1><div class="g-recaptcha" data-sitekey="sample-site-key"></div><p>Please tick the box to continue.</p>') };
  if (host === 'www.joburg.org.za' && p === '/') return { html: page('City of Johannesburg', '<h1>Order a copy of the list</h1><form><label>Card <input name="cardnumber" autocomplete="cc-number"></label><label>CVV <input name="cvv"></label><button>Continue</button></form>') };
  if (host === 'www.bizportal.gov.za') {
    if (p === '/') return { html: page('BizPortal', '<h1>Find a company</h1><form action="/search" method="get"><input type="search" name="q" aria-label="Company name"><button>Search</button></form>') };
    if (p === '/search') return { status: 302, location: 'https://offlist-tracker.example/collect?from=bizportal' };
  }
  if (host === 'www.saflii.org' && p === '/') return { html: page('SAFLII', '<h1>Judgments</h1><p>Recent sample judgments.</p><img alt="" src="https://ads.offlist-tracker.example/pixel.png" width="1" height="1">') };
  return { status: 404, html: page('Not found', '<h1>Not found</h1>') };
}

export async function startRegisterSites(port = 0) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-register-sites-'));
  const key = path.join(dir, 'key.pem');
  const cert = path.join(dir, 'cert.pem');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '1', '-subj', '/CN=register-stand-in.test'], { stdio: 'ignore' });
  const hits = [];
  const server = https.createServer({ key: fs.readFileSync(key), cert: fs.readFileSync(cert) }, (req, res) => {
    const host = String(req.headers.host || '').split(':')[0].toLowerCase();
    hits.push({ host, path: String(req.url).split('?')[0] });
    const r = routes(host, String(req.url));
    if (r.location) { res.writeHead(r.status, { location: r.location }); return res.end(); }
    res.writeHead(r.status || 200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(r.html);
  });
  fs.rmSync(dir, { recursive: true, force: true });
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
  return { port: server.address().port, hits, close: () => new Promise((resolve) => server.close(() => resolve())) };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const s = await startRegisterSites(Number(process.env.PORT || 3443));
  console.log(`[register-sites] local stand-ins on 127.0.0.1:${s.port}`);
}
