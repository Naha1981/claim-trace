import { defineConfig } from '@playwright/test';

// E2E against a local server, synthetic data only (spec §5).
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 45_000,
  retries: 0,
  // On GitHub, failures are also posted as notes on the run, readable without downloading logs.
  reporter: [['list'], ['html', { outputFolder: 'docs/acceptance/report/playwright', open: 'never' }], ...(process.env.GITHUB_ACTIONS ? [['github'] as ['github']] : [])],
  use: {
    baseURL: process.env.CT_URL || 'http://127.0.0.1:3100',
    screenshot: 'only-on-failure',
    ...(process.env.CT_CHROME ? { launchOptions: { executablePath: process.env.CT_CHROME, args: ['--no-sandbox'] } } : {}),
  },
  // The address tests talk to a local stand-in for the open map services, so CI
  // does not depend on public OpenStreetMap servers. The app itself is unchanged.
  webServer: process.env.CT_URL ? undefined : [
    {
      command: 'node tests/e2e/fixtures/fake-open-maps.mjs',
      url: 'http://127.0.0.1:3199',
      reuseExistingServer: false,
      timeout: 30_000,
    },
    {
      // Local stand-ins for the six approved register sites (self-signed, made at start-up).
      command: 'PORT=3443 node tests/e2e/fixtures/register-sites.mjs',
      port: 3443,
      reuseExistingServer: false,
      timeout: 30_000,
    },
    {
      // The sample organisation's private ClaimTrace Assistant copy (its own folder; outbound guard on).
      // Register lookups on, pointed at the local stand-ins (test mode; refused when NODE_ENV=production).
      // The daily start-page check is off here (the stand-ins that show a stop would pause on purpose);
      // it has its own tests.
      command: 'ASSISTANT_LOOKUPS=on ASSISTANT_LOOKUP_DAILY_CHECK=off ASSISTANT_LOOKUP_FIXTURE_PORT=3443 ASSISTANT_LOOKUP_CHROME=${CT_CHROME:-} ASSISTANT_TENANT=ten_demo ASSISTANT_SERVICE_SECRET=synthetic-e2e-assistant-shared-value ASSISTANT_DATA_DIR=$(mktemp -d) PORT=3312 npx tsx server/assistant/serviceMain.ts',
      url: 'http://127.0.0.1:3312/v1/health',
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: 'PORT=3100 CLAIMTRACE_ASSISTANT_URL_TEN_DEMO=http://127.0.0.1:3312 CLAIMTRACE_ASSISTANT_SECRET_TEN_DEMO=synthetic-e2e-assistant-shared-value NAHASHIELD_SCHEDULER=off SLACK_RELAY_ALLOW_LOCAL_TEST=1 CLAIMTRACE_SAMPLE_MODEL_STUB=1 MAPS_ADAPTER=nominatim NOMINATIM_URL=http://127.0.0.1:3199 OVERPASS_URL=http://127.0.0.1:3199/api/interpreter PANORAMAX_URL=http://127.0.0.1:3199 npm run dev',
      url: 'http://127.0.0.1:3100',
      reuseExistingServer: false,
      timeout: 90_000,
    },
  ],
});
