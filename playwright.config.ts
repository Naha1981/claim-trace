import { defineConfig } from '@playwright/test';
import chromium, { inflate, setupLambdaEnvironment } from '@sparticuz/chromium';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const libraries = await inflate(fileURLToPath(new URL('./node_modules/@sparticuz/chromium/bin/al2023.tar.br', import.meta.url)));
setupLambdaEnvironment(path.join(libraries, 'lib'));

// Bundled Chromium comes from the locked npm dependency: no unpinned browser
// download, hardcoded system Chrome path, live insurer host or credentials.
export default defineConfig({
  testDir: './tests/browser',
  timeout: 45_000,
  expect: { timeout: 15_000 },
  workers: 1,
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: 'http://127.0.0.1:3100',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions: {
      executablePath: await chromium.executablePath(),
      args: chromium.args.filter(arg => !['--disable-web-security', '--allow-running-insecure-content', '--disable-site-isolation-trials'].includes(arg) && !arg.includes('IsolateOrigins')),
    },
  },
  webServer: {
    command: 'npm start',
    url: 'http://127.0.0.1:3100/api/health',
    reuseExistingServer: false,
    timeout: 60_000,
    env: {
      NODE_ENV: 'production', PORT: '3100', DATABASE_URL: '',
      NAHASHIELD_LOGIN: 'off', NAHASHIELD_DATA_DIR: '.data/browser-tests',
      GEMINI_API_KEY: '', COMPOSIO_API_KEY: '', GROQ_API_KEY: '', OPENROUTER_API_KEY: '', GROQ_FREE_TIER_CONFIRMED: 'false',
      NAHASHIELD_AUTH_SECRET: 'synthetic-browser-signing-secret-not-for-deployment',
      NAHASHIELD_USERS_JSON: JSON.stringify([{ user_id: 'synthetic-admin', email: 'synthetic-admin@example.invalid', password: 'SYNTHETIC-browser-test-only', role: 'insurer_admin', tenant_id: 'synthetic-browser-tenant' }, { user_id: 'synthetic-reviewer', email: 'synthetic-reviewer@example.invalid', password: 'SYNTHETIC-browser-test-only', role: 'insurer_admin', tenant_id: 'synthetic-browser-tenant' }]),
    },
  },
});
