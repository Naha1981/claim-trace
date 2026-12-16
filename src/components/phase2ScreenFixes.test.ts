// Phase 2 F-27, F-29, F-31, F-33: screen fixes, checked in source here and live in a browser
// (qa/phase2/evidence/small_fixes_ui.json).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const read = (f: string) => fs.readFileSync(f, 'utf8');

test('F-27: the logo link has a name on every screen size (its text is hidden on phones)', () => {
  assert.match(read('src/components/LayoutShell.tsx'), /<a href="\/" className="ct-brand" aria-label="ClaimTrace home"/);
});

test('F-29: dark theme blue link text uses the theme link colour', () => {
  assert.match(read('src/shell.css'), /html\.dark \.ct-app :is\(\.text-blue-600, \.text-blue-700, \.text-blue-800\) \{ color: var\(--ct-link\) !important; \}/);
});

test('F-31: signed-in people get no role switcher, and insurer data gets no "fictional" wording in the agents room', () => {
  const view = read('src/components/AIAgentsView.tsx');
  assert.match(view, /\{needsData && !signedIn && \(\s*<label className="ao-viewas">View as/);
  const room = read('src/components/BotGroupChat.tsx');
  assert.match(room, /insurer \? 'Your question to the room' : 'Your fictional question to the room'/);
  assert.match(room, /insurer \? 'I have not typed names, ID numbers or bank details into the question\.' : 'I am using fictional data only\.'/);
  assert.match(read('src/components/AgentChatHub.tsx'), /insurer \? 'Twelve specialists for questions about your claims\.'/);
  assert.match(read('src/components/CasePicker.tsx'), /insurer \? 'Choose the case' : 'Choose the sample case'/);
});

test('F-33: the "not for your role" page highlights no menu item', () => {
  assert.match(read('src/App.tsx'), /if \(!routeShown\(dataMode, route\)\) return <LayoutShell activeRoute=\{'\/'\} highlight=\{false\}/);
  const shell = read('src/components/LayoutShell.tsx');
  assert.match(shell, /const current = highlight \? canonicalRoute\(activeRoute\)/);
  assert.match(shell, /const active = highlight && s\.id === section\.id;/);
});

test('F-31: the research panel drops "fictional" wording on insurer data but keeps the privacy tick', () => {
  const src = fs.readFileSync('src/components/ResearchPanel.tsx', 'utf8');
  assert.match(src, /useDataMode\(\) === 'insurer'/);
  assert.match(src, /insurer \? 'My question has no names, ID numbers or claim details/);
  assert.match(src, /disabled=\{busy \|\| !confirmed/, 'the tick is still required before anything is sent');
});
