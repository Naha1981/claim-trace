// One design-token system: src/tokens.css is the only place shared stylesheets
// may write raw colours, font stacks or pixel radii. manager.css, unify.css,
// polish.css and redesign.css must read the --ct-* tokens instead.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const TOKENS = fs.readFileSync('src/tokens.css', 'utf8');
const SHARED = ['src/manager.css', 'src/unify.css', 'src/polish.css', 'src/redesign.css', 'src/shell.css', 'src/design.css', 'src/components/agentOps/agentOps.css', 'src/glance.css'];
const strip = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/url\("data:[^"]*"\)/g, 'url()');

test('tokens.css defines the light palette, dark palette and every family once', () => {
  for (const family of ['--ct-ground', '--ct-surface', '--ct-ink', '--ct-muted', '--ct-rule', '--ct-accent', '--ct-primary', '--ct-on-primary', '--ct-red', '--ct-amber', '--ct-green', '--ct-font-sans', '--ct-font-mono', '--ct-radius', '--ct-shadow-1', '--ct-space-4', '--ct-text-base']) {
    assert.match(TOKENS, new RegExp(`${family}\\s*:`), `${family} missing`);
  }
  assert.match(TOKENS, /html\[data-theme="dark"\]\s*\{[^}]*--ct-ground/, 'dark palette missing');
  for (const legacy of ['--ns-ink', '--ns-accent', '--ns-rule', '--enterprise-muted']) {
    assert.match(TOKENS, new RegExp(`${legacy}:\\s*var\\(--ct-`), `${legacy} must alias a --ct token`);
  }
});

test('shared stylesheets use tokens, not raw colours, font stacks or pixel radii', () => {
  for (const file of SHARED) {
    const css = strip(fs.readFileSync(file, 'utf8'));
    const colours = css.match(/#[0-9a-fA-F]{3,8}\b|rgba?\(/g) ?? [];
    assert.deepEqual(colours, [], `${file} has raw colours`);
    assert.doesNotMatch(css, /font-family:\s*['"]/, `${file} has a raw font stack`);
    assert.doesNotMatch(css, /border-radius:\s*[1-9]\d*px/, `${file} has a raw pixel radius`);
    assert.doesNotMatch(css, /--(ns|enterprise)-[a-z]+\s*:\s*#/, `${file} redefines a legacy palette colour`);
  }
});

test('tokens load after the legacy palettes and before the shared rules', () => {
  const main = fs.readFileSync('src/main.tsx', 'utf8');
  const order = ['./enterprise.css', './tokens.css', './redesign.css', './polish.css', './unify.css'].map((f) => main.indexOf(`'${f}'`));
  assert.ok(order.every((i) => i > 0), 'a stylesheet import is missing');
  assert.deepEqual([...order].sort((a, b) => a - b), order, 'stylesheet order changed');
});
