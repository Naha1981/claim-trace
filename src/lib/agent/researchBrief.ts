/**
 * Cited research: the research agent looks a fictional question up in open
 * public sources (Wikipedia today - free, no key, CORS-open) and composes a
 * draft brief where every finding cites its source and access time. A draft
 * for human review, never verification and never a claim decision.
 */

export interface ResearchFinding {
  title: string;
  url: string;
  extract: string;
  accessedAt: string;
}

export interface ResearchBrief {
  question: string;
  findings: ResearchFinding[];
  briefMarkdown: string;
  accessedAt: string;
  publicSourcesOnly: true;
}

export function validateResearchQuestion(q: string): string {
  const t = q.trim();
  if (t.length < 8) throw Error('QUESTION_TOO_SHORT');
  if (t.length > 300) throw Error('QUESTION_TOO_LONG');
  return t;
}

/** Compose the draft brief markdown with numbered citations. Pure. */
export function buildBrief(question: string, findings: ResearchFinding[], accessedAt: string): string {
  if (!findings.length) throw Error('NO_FINDINGS');
  const lines: string[] = [];
  lines.push('# Draft research brief (sample)');
  lines.push('');
  lines.push('Question: ' + question);
  lines.push('Prepared: ' + accessedAt + ' by the Authorised Public-Source Research Analyst (sample run).');
  lines.push('');
  lines.push('## Findings');
  findings.forEach((f, i) => {
    lines.push('');
    lines.push(`${i + 1}. ${f.extract} [${i + 1}]`);
  });
  lines.push('');
  lines.push('## Sources');
  findings.forEach((f, i) => {
    lines.push(`[${i + 1}] ${f.title} - ${f.url} (accessed ${f.accessedAt})`);
  });
  lines.push('');
  lines.push('## Limits');
  lines.push('Public open sources only. A starting point for a human reviewer, not verification of any person, address or claim. No claim decision, no sealed evidence, nothing sent anywhere.');
  return lines.join('\n');
}

async function getJson(url: string): Promise<unknown> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 12000);
  try {
    const r = await fetch(url, { signal: ctrl.signal, headers: { accept: 'application/json' } });
    if (!r.ok) throw Error('SOURCE_HTTP_' + r.status);
    return r.json();
  } finally {
    clearTimeout(t);
  }
}

/** Live: search Wikipedia and return up to `limit` cited findings. */
export async function researchWikipedia(question: string, limit = 3): Promise<ResearchFinding[]> {
  const accessedAt = new Date().toISOString();
  const search = (await getJson(
    'https://en.wikipedia.org/w/api.php?action=opensearch&format=json&origin=*&limit=' + limit + '&search=' + encodeURIComponent(question),
  )) as [string, string[], string[], string[]];
  const titles = search[1] || [];
  const urls = search[3] || [];
  const findings: ResearchFinding[] = [];
  for (let i = 0; i < titles.length && findings.length < limit; i++) {
    const title = titles[i];
    const url = urls[i];
    if (!title || !url) continue;
    try {
      const s = (await getJson('https://en.wikipedia.org/api/rest_v1/page/summary/' + encodeURIComponent(title))) as { extract?: string };
      const extract = (s.extract || '').trim().slice(0, 600);
      if (extract) findings.push({ title, url, extract, accessedAt });
    } catch {
      /* skip an unreadable page, keep the others */
    }
  }
  if (!findings.length) throw Error('NO_PUBLIC_SOURCE_MATCH');
  return findings;
}

export async function runResearch(question: string): Promise<ResearchBrief> {
  const q = validateResearchQuestion(question);
  const findings = await researchWikipedia(q);
  const accessedAt = new Date().toISOString();
  return { question: q, findings, briefMarkdown: buildBrief(q, findings, accessedAt), accessedAt, publicSourcesOnly: true };
}
