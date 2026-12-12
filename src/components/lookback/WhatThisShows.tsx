import React from 'react';

// One page: what this demonstration shows, what it does not, and known limits.

export function WhatThisShows() {
  return (
    <section className="ct-lab-panel" aria-label="What this proves and what it does not" data-testid="lab-proves">
      <h2>What this proves, and what it does not</h2>
      <div className="ct-lab-cols">
        <div>
          <h3>What it proves</h3>
          <ul>
            <li>The logic finds the patterns it was built for, in a six-month book of up to 100,000 synthetic claims, in seconds.</li>
            <li>Every lead is explained: what matched, the most likely innocent explanation, and the next check.</li>
            <li>It leaves innocent look-alikes alone: busy doctors, large parlours, big households, burial societies, busy agents and slow offices.</li>
            <li>Rules that lack a column are skipped and say so. Nothing is guessed.</li>
            <li>Only two patterns can hold a payment; everything else stays in the 4-hour lane.</li>
          </ul>
        </div>
        <div>
          <h3>What it does not prove</h3>
          <ul>
            <li>Real-world detection rates. Synthetic data shows the logic works; only a pilot on your own six months shows the numbers.</li>
            <li>Savings. The calculator multiplies your own assumptions; it is not our estimate.</li>
            <li>That the thresholds suit your book. They are illustrative, not calibrated, and are set on your past claims in a pilot.</li>
          </ul>
          <h3>Known limits</h3>
          <ul>
            <li>Genuine-looking policies: a real policy, a real death and the right beneficiary look correct on paper.</li>
            <li>Corrupt insiders: an official or doctor whose records look correct.</li>
            <li>False causes of death on an otherwise genuine certificate.</li>
            <li>Other insurers' claims are not used without a data-sharing agreement.</li>
          </ul>
        </div>
      </div>
      <p className="ct-lab-big">Synthetic data proves the logic; a pilot on your six months proves the numbers.</p>
      <p className="ct-muted">Pilot on real claims starts after the data-sharing agreement and POPIA sign-off.</p>
    </section>
  );
}
