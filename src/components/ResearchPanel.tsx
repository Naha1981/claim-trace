import React from 'react';
import { Search, Download, Loader2, BookOpen } from 'lucide-react';
import { runResearch, type ResearchBrief } from '../lib/agent/researchBrief';
import { safeErrorText } from '../lib/friendlyError';
import { useDataMode } from '../lib/uiSettings';

const STARTER = 'What is a funeral insurance waiting period in South Africa?';

/**
 * Research a fictional question against open public sources and get a draft
 * brief with numbered citations. Runs in the browser against free public
 * APIs; a draft for human review, never verification.
 */
export function ResearchPanel() {
  // Phase 2 F-31: on insurer data the question is not "fictional"; the tick still keeps claim details out of a public search.
  const insurer = useDataMode() === 'insurer';
  const [text, setText] = React.useState(STARTER);
  const [confirmed, setConfirmed] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const [brief, setBrief] = React.useState<ResearchBrief | null>(null);

  const run = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBrief(null);
    setBusy(true);
    try {
      setBrief(await runResearch(text));
    } catch (err) {
      setError(safeErrorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-xl border border-emerald-800 bg-slate-900 p-5 text-slate-100 space-y-4" aria-label="Research a question">
      <header>
        <p className="text-sm text-emerald-300 font-semibold">{insurer ? 'RESEARCH · PUBLIC SOURCES' : 'RESEARCH · SAMPLE'}</p>
        <h2 className="text-2xl font-bold mt-1 flex items-center gap-2"><BookOpen size={22} /> Research a question, get a cited brief</h2>
        <p className="text-slate-300 mt-1">The research analyst checks open public sources and drafts a brief. Every finding carries its source and access time.</p>
        <p className="text-xs text-amber-200 mt-2">Public open sources only (Wikipedia today). Not verification of any person, address or claim. A person reviews before anything is used.</p>
      </header>

      <form onSubmit={run}>
        <label className="block">
          {insurer ? 'Your research question' : 'Your fictional research question'}
          <textarea aria-label={insurer ? 'Your research question' : 'Your fictional research question'} className="block w-full rounded bg-slate-800 p-3 mt-2" rows={2} maxLength={300} value={text} onChange={(e) => setText(e.target.value)} />
        </label>
        <label className="block mt-3 text-sm">
          <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} /> {insurer ? 'My question has no names, ID numbers or claim details (it goes to a public website).' : 'I am using fictional data only.'}
        </label>
        <button className="bg-emerald-700 hover:bg-emerald-600 rounded px-6 py-3 mt-3 font-bold flex items-center gap-2 disabled:opacity-40" disabled={busy || !confirmed || text.trim().length < 8}>
          {busy ? <Loader2 size={18} className="animate-spin" /> : <Search size={18} />}
          {busy ? 'Researching public sources...' : 'Run research'}
        </button>
        {error && <p role="alert" className="text-amber-200 mt-3">Research stopped: {error}. Try different wording.</p>}
      </form>

      {brief && (
        <div className="rounded-lg border border-emerald-700 bg-emerald-950 p-4 space-y-4">
          <h3 className="font-bold">Draft brief · {brief.findings.length} cited findings</h3>
          {brief.findings.map((f, i) => (
            <article key={i} className="rounded border border-slate-600 bg-slate-900 p-3">
              <p className="font-semibold text-sm">[{i + 1}] {f.title}</p>
              <p className="text-sm mt-1">{f.extract}</p>
              <p className="text-xs mt-2 text-slate-400">
                <a className="text-emerald-300 underline break-all" href={f.url} target="_blank" rel="noreferrer">{f.url}</a>
                {' · accessed ' + new Date(f.accessedAt).toLocaleString()}
              </p>
            </article>
          ))}
          <details className="rounded border border-slate-600 bg-slate-900 p-3">
            <summary className="font-semibold">Full draft brief (markdown)</summary>
            <pre className="text-xs whitespace-pre-wrap mt-2">{brief.briefMarkdown}</pre>
          </details>
          <a
            className="inline-flex items-center gap-2 bg-emerald-700 hover:bg-emerald-600 rounded px-5 py-3 font-semibold"
            href={'data:text/markdown;charset=utf-8,' + encodeURIComponent(brief.briefMarkdown)}
            download="draft-research-brief.md"
          >
            <Download size={16} /> Download draft brief
          </a>
          <p className="text-xs text-slate-400">Stays in this browser. Nothing sealed, sent or decided.</p>
        </div>
      )}
    </section>
  );
}
