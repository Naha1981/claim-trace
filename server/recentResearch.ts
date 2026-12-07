import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { DeskError } from './forensicStore';
const repos = { findme: '0xSaikat/findme', last30days: 'mvanhorn/last30days-skill', sdk: 'Naha1981/nahalabs-intelligence' } as const;
export async function last30DaysWindow(asOf: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(asOf)) throw new DeskError(400, 'Invalid research date.');
  const out = await promisify(execFile)('python3', ['-I', 'scripts/last30days-window.py', asOf], { timeout: 3000, maxBuffer: 4096, env: { PATH: process.env.PATH ?? '/usr/bin:/bin' } });
  return JSON.parse(out.stdout) as { from_date: string; to_date: string; commit: string };
}
/** Restricted technical research, not identity/claim research or the full
 * Last30Days social suite. Static public topics cannot export claimant text. */
export async function recentTechnicalResearch(repository: string, asOf: string, fetcher: typeof fetch = fetch) {
  if (!Object.hasOwn(repos, repository)) throw new DeskError(400, 'Choose a reviewed public technology repository.');
  const repo = repos[repository as keyof typeof repos], window = await last30DaysWindow(asOf);
  const until = new Date(Date.parse(window.to_date + 'T00:00:00Z') + 86400000).toISOString();
  const url = `https://api.github.com/repos/${repo}/commits?since=${window.from_date}T00:00:00Z&until=${until}&per_page=20`;
  const timeout = AbortSignal.timeout(8000);
  const response = await fetcher(url, { headers: { accept: 'application/vnd.github+json' }, redirect: 'error', credentials: 'omit', signal: timeout });
  if (!response.ok || response.redirected || !response.body) { await response.body?.cancel(); throw new DeskError(503, 'Public research source unavailable or rate-limited; no report fabricated.'); }
  const reader = response.body.getReader(), chunks: Uint8Array[] = []; let size = 0;
  const cancel = () => { void reader.cancel().catch(() => {}); }; timeout.addEventListener('abort', cancel, { once: true });
  try { for (;;) { timeout.throwIfAborted(); const part = await reader.read(); if (part.done) break; size += part.value.length; if (size > 512 * 1024) throw Error('RESEARCH_LIMIT'); chunks.push(part.value); } } finally { timeout.removeEventListener('abort', cancel); await reader.cancel().catch(() => {}); }
  timeout.throwIfAborted();
  const rows = JSON.parse(Buffer.concat(chunks).toString()); if (!Array.isArray(rows)) throw Error('RESEARCH_SHAPE');
  return { repository: repo, source: 'GitHub public commits', window, method: 'Actual pinned Last30Days date-window utility + restricted ClaimTrace retrieval (not upstream full search/synthesis)', collected_at: new Date().toISOString(), results: rows.slice(0, 20).filter(r => /^[a-f0-9]{40}$/.test(r.sha) && typeof r.commit?.committer?.date === 'string' && r.commit.committer.date.slice(0, 10) >= window.from_date && r.commit.committer.date.slice(0, 10) <= window.to_date).map(r => ({ url: `https://github.com/${repo}/commit/${r.sha}`, sha: r.sha, published_at: r.commit.committer.date, title: String(r.commit.message).split('\n')[0].slice(0, 200), verification: 'UNVERIFIED_PUBLIC_SOURCE' })) };
}
