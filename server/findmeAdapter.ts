import { spawn } from 'node:child_process';
import { DeskError } from './forensicStore';
export interface FindmeLead { platform: 'GitHub'; url: string; collected_at: string; state: 'POSSIBLE_PROFILE' | 'NOT_FOUND' | 'INCONCLUSIVE'; verification: 'UNVERIFIED'; method: string; upstream_commit: string }
const COMMIT = '85a860357f9b6a0df2dfb16ccd495fef93a5dfa1';
/** Executes original upstream function, not a rewritten success heuristic. */
export function classifyFindme(username: string, status: number, body: string): Promise<{ found: boolean; method: string; commit: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn('python3', ['-I', 'scripts/findme-classify.py'], { cwd: process.cwd(), env: { PATH: process.env.PATH ?? '/usr/bin:/bin', LANG: 'C.UTF-8' }, stdio: ['pipe', 'pipe', 'pipe'] });
    let output = ''; const timer = setTimeout(() => { child.kill('SIGKILL'); reject(Error('FINDME_CLASSIFIER_TIMEOUT')); }, 3000);
    child.stdout.on('data', chunk => { output += chunk; if (output.length > 4096) child.kill('SIGKILL'); });
    child.stderr.resume(); child.once('error', reject); child.stdin.on('error', () => {});
    child.once('close', code => { clearTimeout(timer); try { if (code !== 0) throw Error(); const result = JSON.parse(output); if (result.commit !== COMMIT || typeof result.found !== 'boolean') throw Error(); resolve(result); } catch { reject(Error('FINDME_CLASSIFIER_FAILED')); } });
    child.stdin.end(JSON.stringify({ platform: 'GitHub', username, status, body }));
  });
}
export async function searchFindme(username: string, fetcher: typeof fetch = fetch, signal?: AbortSignal): Promise<FindmeLead> {
  if (!/^[a-zA-Z0-9](?:[a-zA-Z0-9]|-(?=[a-zA-Z0-9])){0,38}$/.test(username)) throw new DeskError(400, 'Enter a valid public GitHub username, not an email, address or URL.');
  // Canonical GitHub host avoids catalogue www.github.com's redirect. No
  // caller URLs, catalogue expansion, cookies, proxy, API keys or auth supplied.
  const url = `https://github.com/${encodeURIComponent(username)}`;
  const base = { platform: 'GitHub' as const, url, collected_at: new Date().toISOString(), verification: 'UNVERIFIED' as const, method: 'Actual FindME check_username; canonical GitHub HTTP transport', upstream_commit: COMMIT };
  const controller = new AbortController(); const cancel = () => controller.abort();
  const timer = setTimeout(cancel, 5000); signal?.addEventListener('abort', cancel, { once: true });
  try {
    signal?.throwIfAborted();
    const response = await fetcher(url, { redirect: 'error', credentials: 'omit', signal: controller.signal, headers: { 'user-agent': 'ClaimTrace-public-source-review/1.0', accept: 'text/html' } });
    if (![200, 404].includes(response.status) || response.redirected || !response.body) { await response.body?.cancel(); return { ...base, state: 'INCONCLUSIVE' }; }
    const reader = response.body.getReader(); const chunks: Uint8Array[] = []; let size = 0;
    const stop = () => { void reader.cancel().catch(() => {}); }; controller.signal.addEventListener('abort', stop, { once: true });
    try { for (;;) { controller.signal.throwIfAborted(); const part = await reader.read(); if (part.done) break; size += part.value.length; if (size > 512 * 1024) throw Error('LIMIT'); chunks.push(part.value); } }
    finally { controller.signal.removeEventListener('abort', stop); await reader.cancel().catch(() => {}); }
    controller.signal.throwIfAborted();
    // Status-only catalogue check needs no retained page text. HTML/body is
    // discarded, so public profiles do not silently become personal dossiers.
    const result = await classifyFindme(username, response.status, '');
    return { ...base, state: result.found ? 'POSSIBLE_PROFILE' : 'NOT_FOUND' };
  } catch { return { ...base, state: 'INCONCLUSIVE' }; }
  finally { clearTimeout(timer); signal?.removeEventListener('abort', cancel); }
}
