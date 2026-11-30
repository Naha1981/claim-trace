import express from 'express';

/**
 * Relay for a Slack incoming webhook. The browser cannot call Slack directly (no CORS),
 * so the page sends the webhook address and the text here, and this posts it once.
 * The address is a secret: it is never stored, logged or echoed back. Only real Slack
 * webhook addresses are accepted, so this cannot be used to reach any other host.
 * allowLocalTestHost is for automated tests against a stand-in receiver only.
 */
const REAL_ID = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b|\b\d{9,}\b/i;
const PATH = /^\/services\/T[A-Z0-9]+\/B[A-Z0-9]+\/[A-Za-z0-9]{8,}$/;

export function checkWebhook(raw: unknown, allowLocalTestHost = false): URL | null {
  if (typeof raw !== 'string' || raw.length > 300) return null;
  let u: URL; try { u = new URL(raw.trim()); } catch { return null; }
  if (u.username || u.password || u.search || u.hash) return null;
  if (!PATH.test(u.pathname)) return null;
  if (u.protocol === 'https:' && u.hostname === 'hooks.slack.com' && !u.port) return u;
  if (allowLocalTestHost && u.protocol === 'http:' && u.hostname === '127.0.0.1') return u;
  return null;
}

export function slackRelayRoutes(opts: { allowLocalTestHost?: boolean; fetchImpl?: typeof fetch } = {}) {
  const r = express.Router(); const doFetch = opts.fetchImpl ?? fetch;
  const limits = new Map<string, { at: number; n: number }>();
  r.use((_q, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });
  r.post('/', async (q, res) => {
    if (q.headers.origin !== `${q.protocol}://${q.get('host')}`) return res.status(403).json({ error: 'Same-origin required' });
    const hook = checkWebhook(q.body?.webhook_url, opts.allowLocalTestHost === true);
    if (!hook) return res.status(400).json({ error: 'That is not a Slack incoming-webhook address. It looks like https://hooks.slack.com/services/T.../B.../...' });
    if (q.body?.approved !== true) return res.status(400).json({ error: 'Approve the post first. Nothing is sent without your approval.' });
    const text = typeof q.body?.text === 'string' ? q.body.text.trim() : '';
    if (text.length < 3 || text.length > 3000) return res.status(400).json({ error: 'The message must be 3 to 3,000 characters.' });
    if (REAL_ID.test(text)) return res.status(400).json({ error: 'The message must not contain emails, phone numbers or ID or account numbers. Use fictional labels.' });
    const ip = q.ip || 'local'; let l = limits.get(ip);
    if (!l || Date.now() - l.at > 3600000) { l = { at: Date.now(), n: 0 }; limits.set(ip, l); }
    if (l.n >= 20) return res.status(429).json({ error: 'Hourly limit of 20 Slack posts reached. Try later.' });
    l.n++;
    try {
      const r2 = await doFetch(hook.toString(), { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000), headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) });
      const body = (await r2.text()).slice(0, 120);
      if (!r2.ok) return res.status(502).json({ error: `Slack did not accept it (status ${r2.status}${body ? ': ' + body.replace(/[<>]/g, '') : ''}). Check the webhook address.`, slack_status: r2.status });
      return res.json({ ok: true, slack_status: r2.status, slack_reply: body, posted_by_us_only_after_approval: true });
    } catch { return res.status(502).json({ error: 'Could not reach Slack. Nothing was posted.' }); }
  });
  return r;
}
