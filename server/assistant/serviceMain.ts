// Start-up for one insurer's ClaimTrace Assistant service (a private service with no public address).
//   ASSISTANT_TENANT           the one insurer this copy serves, e.g. ten_demo
//   ASSISTANT_SERVICE_SECRET   shared only with ClaimTrace's server (platform secret store)
//   ASSISTANT_DATA_DIR         this insurer's own disk, e.g. /data/assistant
//   PORT                       listening port (Render sets it)
//   ASSISTANT_LOOKUPS          'on' turns on register lookups (sandboxed browser, six sites only). Off by default.
//   ASSISTANT_LOOKUP_CHROME    optional path to the Chromium the lookups use
//   ASSISTANT_LOOKUP_FIXTURE_PORT  TESTS ONLY (refused when NODE_ENV=production): local register stand-ins
//   ASSISTANT_LOOKUP_DAILY_CHECK   'off' stops the daily start-page check (on whenever lookups are on)
// Only registers whose exact page the owner has confirmed (registerPages.ts) can be looked up.
// The outbound guard goes on before anything else: from here on, this process can reach
// only the six approved lookup sites. No telemetry, no icons, no model calls.
import { installEgressGuard } from './egressGuard';
import { createAssistantService, type LookupStarter } from './service';
import { standInBackend } from './backend';
import { readyRegisterPage, STAND_IN_PAGES } from './registerPages';

const fixturePort = process.env.NODE_ENV !== 'production' && process.env.ASSISTANT_LOOKUP_FIXTURE_PORT ? Number(process.env.ASSISTANT_LOOKUP_FIXTURE_PORT) : undefined;
installEgressGuard({ allowLoopback: false, ...(fixturePort ? { allowLoopbackPorts: [fixturePort] } : {}) });

const tenant = String(process.env.ASSISTANT_TENANT ?? '');
const secret = String(process.env.ASSISTANT_SERVICE_SECRET ?? '');
const dataDir = String(process.env.ASSISTANT_DATA_DIR ?? '/data/assistant');
const port = Number(process.env.PORT ?? 10000);

// Register lookups: loaded only when switched on. The browser's only way out is the lookup proxy.
const lookups: LookupStarter | undefined = String(process.env.ASSISTANT_LOOKUPS ?? 'off').toLowerCase() === 'on'
  ? async (args) => {
    const [{ chromium }, { runLookup }] = await Promise.all([import('playwright-core'), import('./lookupRunner')]);
    const executablePath = process.env.ASSISTANT_LOOKUP_CHROME || undefined;
    return runLookup({ ...args, chromium, ...(executablePath ? { executablePath } : {}), ...(fixturePort ? { fixturePort } : {}) });
  }
  : undefined;

// Which page each register opens: the owner-confirmed real pages, or (tests only) the local stand-ins.
const pageFor = fixturePort ? (id: keyof typeof STAND_IN_PAGES) => STAND_IN_PAGES[id] : readyRegisterPage;
const dailyCheckMs = lookups && String(process.env.ASSISTANT_LOOKUP_DAILY_CHECK ?? 'on').toLowerCase() !== 'off' ? 15 * 60_000 : 0;

try {
  const app = createAssistantService({ tenant, secret, dataDir, backend: standInBackend(), pageFor, dailyCheckMs, ...(lookups ? { lookups } : {}) });
  app.listen(port, '0.0.0.0', () => console.log(`[assistant-service] ready tenant=${tenant} port=${port} backend=stand-in-rules outbound=allowlist-only lookups=${lookups ? 'on' : 'off'} daily-check=${dailyCheckMs ? 'on' : 'off'}`));
} catch (e) {
  // Configuration messages only; they never contain chat text or secrets.
  console.error(`[assistant-service] not started: ${(e as Error).message.replace(/[^A-Za-z0-9_ .,()-]/g, '')}`);
  process.exit(1);
}
