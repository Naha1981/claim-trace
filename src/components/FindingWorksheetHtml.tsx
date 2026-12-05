import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { FindingWorksheetContents, parseFindingWorksheet } from './FindingReviewWorksheet';

// Loaded only on explicit download. Same validated snapshot/view as JSON and UI;
// never refetches, authenticates sources, changes history or approves a report.
export function findingWorksheetHtml(value: unknown, claimId: string): string {
  const worksheet = parseFindingWorksheet(value, claimId);
  const content = renderToStaticMarkup(<main>
    <h1>DRAFT — human finding-review worksheet</h1>
    <p>Not a final insurer report, source verification or court-ready submission. Human review and authorised disclosure and retention controls are required. This is a point-in-time snapshot; prepare a fresh worksheet to check later changes.</p>
    <FindingWorksheetContents worksheet={worksheet} />
    <footer>DRAFT ONLY · No claim decision, payment approval, final report release or source authentication.</footer>
  </main>);
  // Only fixed React-generated details tags are modified. All case text was
  // escaped by React; no raw HTML, remote assets, scripts or clickable case URLs.
  const expanded = content.replace(/<details(?=[\s>])/g, '<details open');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>DRAFT — finding-review worksheet</title>
<style>
:root { color-scheme: light; font: 16px/1.5 system-ui, sans-serif; color: #18232b; background: #fff; }
body { margin: 0 auto; max-width: 58rem; padding: 2rem; }
h1 { font-size: 1.6rem; } h4 { font-size: 1.2rem; } h5 { font-size: 1rem; }
p, li, summary { overflow-wrap: anywhere; white-space: pre-wrap; }
article { border: 1px solid #55636d; padding: 1rem; margin: 1rem 0; }
[role="alert"] { border-left: 4px solid #704500; padding-left: .75rem; font-weight: bold; }
details { margin: .75rem 0; } summary { font-weight: bold; }
footer { border-top: 2px solid #18232b; margin-top: 2rem; padding-top: 1rem; font-weight: bold; }
@page { margin: 18mm; }
@media print { body { max-width: none; padding: 0; } h1, h4, h5, summary { break-after: avoid; } footer { position: static; } }
</style></head><body>${expanded}</body></html>\n`;
}
