// Runs one insurer's Assistant service and the ClaimTrace gateway in this process, with their
// real (default) logging, asks two questions containing a marker (one answered, one failing),
// then exits. The parent test reads everything this process printed: that is what Render shows.
// SYNTHETIC DATA, no real people.
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { createAssistantService } from '../../server/assistant/service';
import { standInBackend, type AgentBackend } from '../../server/assistant/backend';
import { assistantGateway } from '../../server/assistant/gateway';
import { NahaShieldStore } from '../../server/store';

const marker = process.argv[2] ?? 'MISSING-MARKER';
const tmp = (n: string) => fs.mkdtempSync(path.join(os.tmpdir(), `ct-logprobe-${n}-`));
const listen = (app: express.Express) => new Promise<{ url: string; server: http.Server }>((resolve) => {
  const server = http.createServer(app).listen(0, '127.0.0.1', () => resolve({ url: `http://127.0.0.1:${(server.address() as { port: number }).port}`, server }));
});

const store = new NahaShieldStore('ws_' + 'b9'.repeat(16));
(store as unknown as { stateFile: string }).stateFile = path.join(tmp('store'), 'state.json');
await store.init();
const caseId = store.getSnapshot().claims_preview[0].claim_id;

const failing: AgentBackend = { id: 'fails', standIn: true, ask: async (i) => { throw new Error(`backend broke on: ${i.question}`); } };
const a = await listen(createAssistantService({ tenant: 'ten_demo', secret: 'a'.repeat(40), dataDir: tmp('a'), backend: standInBackend() }));
const b = await listen(createAssistantService({ tenant: 'ten_other', secret: 'b'.repeat(40), dataDir: tmp('b'), backend: failing }));
const app = express();
app.use((req, _res, next) => {
  const tenant = String(req.headers['x-probe-tenant']);
  (req as unknown as { authUser: unknown }).authUser = { user: { user_id: 'usr_probe', role: 'claims_manager', tenant_id: tenant }, via: 'token' };
  req.headers['x-tenant-id'] = tenant;
  next();
});
app.use('/api/assistant', assistantGateway({
  env: { CLAIMTRACE_DATA_MODE: 'synthetic', CLAIMTRACE_ASSISTANT_URL_TEN_DEMO: a.url, CLAIMTRACE_ASSISTANT_SECRET_TEN_DEMO: 'a'.repeat(40), CLAIMTRACE_ASSISTANT_URL_TEN_OTHER: b.url, CLAIMTRACE_ASSISTANT_SECRET_TEN_OTHER: 'b'.repeat(40) },
  loginOn: () => true, dataDir: tmp('ledger'),
  caseContext: () => store.getClaimAgentContext(caseId) as never,
  actor: () => ({ role: 'head_of_forensics', userId: 'usr_probe', displayName: 'Probe' }),
  audit: (_req, row) => store.logAudit(row as never),
}));
const gw = await listen(app);
const statuses: number[] = [];
for (const tenant of ['ten_demo', 'ten_other']) {
  const r = await fetch(`${gw.url}/api/assistant/ask`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-probe-tenant': tenant }, body: JSON.stringify({ case_id: caseId, question: `Tell me about ${marker}` }) });
  statuses.push(r.status);
  await r.text();
}
// Status codes only: the parent checks one answered (200) and one failed safely (502).
process.stdout.write(`PROBE-STATUSES ${statuses.join(',')}\n`);
for (const s of [gw.server, a.server, b.server]) { s.closeAllConnections(); s.close(); }
process.exit(0);
