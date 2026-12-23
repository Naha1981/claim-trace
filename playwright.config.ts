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
      // The sample organisation's private ClaimTrace Assistant copy (its own folder; outbound guard on).
      command: 'ASSISTANT_TENANT=ten_demo ASSISTANT_SERVICE_SECRET=synthetic-e2e-assistant-shared-value ASSISTANT_DATA_DIR=$(mktemp -d) PORT=3312 npx tsx server/assistant/serviceMain.ts',
      url: 'http://127.0.0.1:3312/v1/health',
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      // Its own empty data folder (same pattern as the sign-in server below), so a
      // locally running preview on the default store cannot block the e2e boot.
      command: 'D=$(mktemp -d) && PORT=3100 NAHASHIELD_DATA_DIR=$D CLAIMTRACE_ASSISTANT_URL_TEN_DEMO=http://127.0.0.1:3312 CLAIMTRACE_ASSISTANT_SECRET_TEN_DEMO=synthetic-e2e-assistant-shared-value NAHASHIELD_SCHEDULER=off SLACK_RELAY_ALLOW_LOCAL_TEST=1 CLAIMTRACE_SAMPLE_MODEL_STUB=1 MAPS_ADAPTER=nominatim NOMINATIM_URL=http://127.0.0.1:3199 OVERPASS_URL=http://127.0.0.1:3199/api/interpreter PANORAMAX_URL=http://127.0.0.1:3199 npm run dev',
      url: 'http://127.0.0.1:3100',
      reuseExistingServer: false,
      timeout: 90_000,
    },
    {
      // The same app with sign-in ON, for flows that need a real signed-in organisation (adding claims to a queue).
      // Its own empty data folder; no hot reload, so it does not share the dev server's reload port.
      command: 'D=$(mktemp -d) && PORT=3101 NAHASHIELD_LOGIN=on NAHASHIELD_SCHEDULER=off DISABLE_HMR=true NAHASHIELD_DATA_DIR=$D NAHASHIELD_AUTH_SECRET=synthetic-e2e-signin-secret-only-0123456789 npx tsx server.ts',
      url: 'http://127.0.0.1:3101',
      reuseExistingServer: false,
      timeout: 90_000,
    },
    {
      // Sign-in ON with the pilot UX v2 screens (import → workspace → printable dossier),
      // for the imported-claims workspace flow. Its own empty data folder.
      command: 'D=$(mktemp -d) && PORT=3102 NAHASHIELD_LOGIN=on CLAIMTRACE_UI_V2=on NAHASHIELD_SCHEDULER=off DISABLE_HMR=true NAHASHIELD_DATA_DIR=$D NAHASHIELD_AUTH_SECRET=synthetic-e2e-signin-secret-only-0123456789 npx tsx server.ts',
      url: 'http://127.0.0.1:3102',
      reuseExistingServer: false,
      timeout: 90_000,
    },
  ],
});
