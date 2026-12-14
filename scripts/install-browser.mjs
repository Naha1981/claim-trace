// Downloads the small headless Chromium the property agent drives (server/propertyAgent.ts).
// Runs at the end of `npm run build`, only on Render (RENDER=true) or when CLAIMTRACE_INSTALL_BROWSER=true,
// so laptops and CI are not slowed down. The browser goes inside node_modules/playwright-core, so it ships
// with the deploy and needs no setting at run time. It never fails the build: without a browser, the
// property check still answers from the building sources and says no screenshots were taken.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const wanted = process.env.RENDER === 'true' || process.env.CLAIMTRACE_INSTALL_BROWSER === 'true';
if (!wanted) {
  console.log('[install-browser] skipped (not on Render; set CLAIMTRACE_INSTALL_BROWSER=true to download it here).');
  process.exit(0);
}
if (String(process.env.CLAIMTRACE_PROPERTY_AGENT ?? '').toLowerCase() === 'off') {
  console.log('[install-browser] skipped: CLAIMTRACE_PROPERTY_AGENT=off.');
  process.exit(0);
}
const cli = path.join(process.cwd(), 'node_modules', 'playwright-core', 'cli.js');
if (!fs.existsSync(cli)) {
  console.warn('[install-browser] playwright-core is not installed; the property agent will report that no browser is available.');
  process.exit(0);
}
const r = spawnSync(process.execPath, [cli, 'install', '--only-shell', 'chromium'], {
  stdio: 'inherit',
  env: { ...process.env, PLAYWRIGHT_BROWSERS_PATH: '0' },
  timeout: 10 * 60 * 1000,
});
if (r.status === 0) console.log('[install-browser] the property agent\'s browser is installed.');
else console.warn('[install-browser] the browser download did not finish; the property agent will report that no browser is available. The build continues.');
process.exit(0);
