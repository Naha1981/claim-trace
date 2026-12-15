import React from 'react';
import { PILOT_BANNER, SYNTHETIC_BANNER, type LabScanResult } from '../../lib/lookbackReport';
import { UploadMapPanel } from './UploadMapPanel';
import { BoardResults } from './BoardResults';
import { BlindTestPanel, type BlindResult } from './BlindTestPanel';
import { PlantPanel } from './PlantPanel';
import { StoryPanel } from './StoryPanel';
import { FairnessPanel } from './FairnessPanel';
import { LanePanel } from './LanePanel';
import { SavingsPanel } from './SavingsPanel';
import { WhatThisShows } from './WhatThisShows';
import { usePracticeHidden, PRACTICE_LAB_TABS } from '../../lib/practiceScreens';

// Six-month check: the look-back built for a meeting. Upload and map a file,
// see board-ready results, and run the synthetic demonstrations. Every screen
// carries the synthetic-data label and the pilot banner.

export const LAB_TABS = [
  ['upload', '1. Upload and map'],
  ['results', '2. Results'],
  ['blind', 'Blind test'],
  ['plant', 'Plant a pattern'],
  ['story', 'Story case'],
  ['fairness', 'Fairness'],
  ['lane', '4-hour lane'],
  ['savings', 'Savings calculator'],
  ['proves', 'What this proves'],
] as const;
export type LabTab = (typeof LAB_TABS)[number][0];
const isTab = (x: string): x is LabTab => LAB_TABS.some(([k]) => k === x);
/** The tab named in the address, unless it is a practice tab on an insurer's own data. */
function tabFromHash(practice: boolean): LabTab {
  const h = window.location.hash.replace('#', '');
  return isTab(h) && !(practice && PRACTICE_LAB_TABS.includes(h)) ? h : 'upload';
}

export function SixMonthCheckView() {
  // Insurer data: the demonstrations on a generated made-up book are not part of the workspace.
  const practice = usePracticeHidden();
  const shownTab = (k: string) => !practice || !PRACTICE_LAB_TABS.includes(k);
  const [tab, setTab] = React.useState<LabTab>(() => tabFromHash(practice));
  const [upload, setUpload] = React.useState<LabScanResult | null>(null);
  const [blind, setBlind] = React.useState<BlindResult | null>(null);
  const [latest, setLatest] = React.useState<LabScanResult | null>(null);
  React.useEffect(() => {
    const on = () => setTab(tabFromHash(practice));
    on(); // also when the data mode arrives after the page opened on a practice tab
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, [practice]);
  const go = (t: LabTab) => { setTab(t); if (window.location.hash !== `#${t}`) window.history.replaceState(null, '', `#${t}`); };
  const onUpload = (r: LabScanResult) => { setUpload(r); setLatest(r); go('results'); };
  const onBlind = (r: BlindResult) => { setBlind(r); setLatest(r); };

  return (
    <div className="ct-lab" data-testid="six-month-check">
      {!practice && <div className="ct-lab-banner" role="note" data-testid="lab-banner">
        <strong>{SYNTHETIC_BANNER}</strong>
        <span>{PILOT_BANNER}</span>
      </div>}
      <header className="ct-lab-head">
        <h1>Six-month check</h1>
        <p className="ct-muted">Check six months of paid claims for patterns across claims. Every result is a lead for a person to check.</p>
      </header>
      <nav className="ct-lab-tabs" aria-label="Six-month check sections">
        {LAB_TABS.filter(([k]) => shownTab(k)).map(([k, label]) => (
          <button key={k} type="button" className={`ct-lab-tab ${tab === k ? 'is-on' : ''}`} aria-current={tab === k ? 'page' : undefined} onClick={() => go(k)} data-testid={`tab-${k}`}>{label}</button>
        ))}
      </nav>
      {tab === 'upload' && <UploadMapPanel onResult={onUpload} />}
      {tab === 'results' && (upload ? <BoardResults result={upload} /> : blind ? <BoardResults result={blind} title="Results (hidden-pattern test book)" /> : (
        <section className="ct-lab-panel"><h2>Results</h2><p>{practice ? 'Upload a file to see results here.' : 'Upload a file, or run the blind test, to see results here.'}</p></section>
      ))}
      {tab === 'blind' && shownTab('blind') && <BlindTestPanel result={blind} onResult={onBlind} />}
      {tab === 'plant' && shownTab('plant') && <PlantPanel seed={blind?.seed ?? null} />}
      {tab === 'story' && shownTab('story') && <StoryPanel />}
      {tab === 'fairness' && shownTab('fairness') && <FairnessPanel result={blind} onResult={onBlind} />}
      {tab === 'lane' && <LanePanel result={latest} />}
      {tab === 'savings' && <SavingsPanel />}
      {tab === 'proves' && shownTab('proves') && <WhatThisShows />}
    </div>
  );
}
