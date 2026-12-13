// Start-up for one insurer's ClaimTrace Assistant service (a private service with no public address).
//   ASSISTANT_TENANT           the one insurer this copy serves, e.g. ten_demo
//   ASSISTANT_SERVICE_SECRET   shared only with ClaimTrace's server (platform secret store)
//   ASSISTANT_DATA_DIR         this insurer's own disk, e.g. /data/assistant
//   PORT                       listening port (Render sets it)
// The outbound guard goes on before anything else: from here on, this process can reach
// only the six approved lookup sites. No telemetry, no icons, no model calls.
import { installEgressGuard } from './egressGuard';
import { createAssistantService } from './service';
import { standInBackend } from './backend';

installEgressGuard({ allowLoopback: false });

const tenant = String(process.env.ASSISTANT_TENANT ?? '');
const secret = String(process.env.ASSISTANT_SERVICE_SECRET ?? '');
const dataDir = String(process.env.ASSISTANT_DATA_DIR ?? '/data/assistant');
const port = Number(process.env.PORT ?? 10000);

try {
  const app = createAssistantService({ tenant, secret, dataDir, backend: standInBackend() });
  app.listen(port, '0.0.0.0', () => console.log(`[assistant-service] ready tenant=${tenant} port=${port} backend=stand-in-rules outbound=allowlist-only`));
} catch (e) {
  // Configuration messages only; they never contain chat text or secrets.
  console.error(`[assistant-service] not started: ${(e as Error).message.replace(/[^A-Za-z0-9_ .,()-]/g, '')}`);
  process.exit(1);
}
