import { defineConfig } from '@playwright/test';

// E2E against a local server, synthetic data only (spec §5).
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 45_000,
  retries: 0,
  reporter: [['list'], ['html', { outputFolder: 'docs/acceptance/report/playwright', open: 'never' }]],
  use: {
    baseURL: process.env.CT_URL || 'http://127.0.0.1:3100',
    screenshot: 'only-on-failure',
    ...(process.env.CT_CHROME ? { launchOptions: { executablePath: process.env.CT_CHROME, args: ['--no-sandbox'] } } : {}),
  },
  webServer: process.env.CT_URL ? undefined : {
    command: 'PORT=3100 NAHASHIELD_SCHEDULER=off SLACK_RELAY_ALLOW_LOCAL_TEST=1 CLAIMTRACE_SAMPLE_MODEL_STUB=1 MAPS_ADAPTER=nominatim npm run dev',
    url: 'http://127.0.0.1:3100',
    reuseExistingServer: false,
    timeout: 90_000,
  },
});
