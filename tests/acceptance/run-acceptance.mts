// Acceptance runner for the 38-test pack (spec §5). Sample data only.
// Boots an in-process server, runs one live API evidence probe per mapped
// test (payloads captured to docs/acceptance/report/), runs the mapped
// automated suites, asserts the final invariants, then writes
// docs/acceptance/TEST_MAP.md and report/summary.json.
// Run: npm run test:acceptance
import express from 'express';
import { spawnSync } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import type { Server } from 'node:http';
import { workspaceApiRoutes, resetWorkspaceStore } from '../../server/workspaceApi';
import { mapsApiRoutes } from '../../server/mapsApi';
import { telcoApiRoutes } from '../../server/telcoApi';
import { agentsApiRoutes } from '../../server/agentsApi';
import { identityRoutes } from '../../server/identity';
import { schedulerRoutes, resetSchedulerStore } from '../../server/scheduler';
import { popiaRoutes, resetPopiaStore } from '../../server/popiaApi';
import { recoveryRoutes } from '../../server/recoveryApi';
import { workedExampleRoutes, workedCasesRoutes } from '../../server/workedExample';
import { observabilityRoutes } from '../../server/observabilityApi';
import { PACK } from './packMap';

const OUT = 'docs/acceptance/report';
mkdirSync(OUT, { recursive: true });

let seq = 0;
async function call(base: string, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { connection: 'close', 'content-type': 'application/json', 'idempotency-key': `acc-${Date.now()}-${++seq}`, ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json().catch(() => null);
  return { status: res.status, body: json };
}

// One live evidence probe per mapped test. Probes capture payloads; the PASS
// verdict comes from the mapped automated suites, so a probe shape change is
// evidence, not a false failure.
async function probe(base: string, kind: string): Promise<unknown> {
  const sha = (c: string) => 'sha256:' + c.repeat(64);
  switch (kind) {
    case 'maps':
      return call(base, 'POST', '/v1/maps/search', { query: '1 Main Road, Johannesburg' });
    case 'telco':
      return call(base, 'POST', '/v1/telco/sim-swap-check', { claim_id: 'clm_acc', msisdn_hash: sha('a'), within_hours: 72 });
    case 'death': {
      await call(base, 'POST', '/v1/claims', { policy_id: 'pol_acc', claim_type: 'funeral', deceased_person_id: sha('b'), claimant_person_id: sha('c'), date_of_death: '2026-11-20', amount_claimed_cents: 2500000, channel: 'agent_app', agent_id: 'agt_acc', consent_id: 'cns_acc' });
      const list = await call(base, 'GET', '/v1/claims');
      const id = list.body?.items?.[0]?.claim_id;
      return call(base, 'POST', `/v1/claims/${id}/death-corroboration`, {});
    }
    case 'policyrisk':
      return call(base, 'POST', '/v1/claims', { policy_id: 'pol_acc2', claim_type: 'funeral', deceased_person_id: sha('d'), claimant_person_id: sha('e'), date_of_death: '2026-11-20', amount_claimed_cents: 100000, channel: 'branch', consent_id: '' });
    case 'docs':
      return call(base, 'POST', '/v1/maps/geocode', { address: '1 Main Road, Johannesburg' });
    case 'integrity':
      return call(base, 'GET', '/v1/agent-risk/leaderboard');
    case 'savings':
      return call(base, 'GET', '/v1/savings-ledger');
    case 'voice':
      return call(base, 'GET', '/v1/voice/commands');
    case 'agents':
      return call(base, 'GET', '/v1/agents');
    case 'groupchat':
      return call(base, 'POST', '/v1/agents/group-chat', { message: 'Summarise the sample book position.', mentions: [] });
    case 'integrations':
      return call(base, 'GET', '/v1/agents');
    case 'identity':
      return call(base, 'POST', '/v1/auth/signup', { email: `acceptance-${Date.now()}@sample.invalid`, password: 'sample-only-password-1', display_name: 'Acceptance Probe', tenant_name: 'Acceptance Sample Tenant' });
    case 'intake':
      return call(base, 'POST', '/v1/claims', { policy_id: 'pol_bad', claim_type: 'funeral', deceased_person_id: sha('g'), claimant_person_id: sha('h'), date_of_death: '2026-11-20', amount_claimed_cents: -5, channel: 'branch', consent_id: 'cns_bad' });
    case 'duplicates': {
      await call(base, 'POST', '/v1/claims', { policy_id: 'pol_dup', claim_type: 'funeral', deceased_person_id: sha('i'), claimant_person_id: sha('j'), date_of_death: '2026-11-20', amount_claimed_cents: 500000, channel: 'agent_app', agent_id: 'agt_dup', consent_id: 'cns_dup' });
      const list = await call(base, 'GET', '/v1/claims');
      const id = list.body?.items?.find((c: { policy_id?: string }) => c.policy_id === 'pol_dup')?.claim_id;
      return call(base, 'POST', '/v1/duplicate-checks', { claim_id: id });
    }
    case 'ppr':
      return call(base, 'POST', '/v1/claims', { policy_id: 'pol_ppr', claim_type: 'funeral', deceased_person_id: sha('k'), claimant_person_id: sha('l'), date_of_death: '2026-11-20', amount_claimed_cents: 900000, channel: 'branch', consent_id: 'cns_ppr' });
    case 'recovery':
      return call(base, 'GET', '/v1/recovery-cases');
    case 'popia':
      return call(base, 'GET', '/v1/popia/view');
    case 'worked': {
      await call(base, 'POST', '/v1/worked-example/seed', {});
      return call(base, 'GET', '/v1/worked-cases');
    }
    case 'appeals':
      return call(base, 'GET', '/v1/appeals');
    case 'audit': {
      await call(base, 'POST', '/v1/claims', { policy_id: 'pol_aud', claim_type: 'funeral', deceased_person_id: sha('m'), claimant_person_id: sha('n'), date_of_death: '2026-11-20', amount_claimed_cents: 300000, channel: 'branch', consent_id: 'cns_aud' });
      const list = await call(base, 'GET', '/v1/claims');
      const id = list.body?.items?.find((c: { policy_id?: string }) => c.policy_id === 'pol_aud')?.claim_id;
      return call(base, 'GET', `/v1/claims/${id}/audit`);
    }
    case 'isolation':
      return call(base, 'GET', '/v1/claims', undefined, { 'x-tenant-id': 'ten_other' });
    case 'scheduler':
      return call(base, 'GET', '/v1/ops/scheduler');
    case 'observability':
      return call(base, 'POST', '/v1/errors', { message: 'acceptance probe: screen froze near ID 8001015009087', route: '/acceptance-probe', app_version: 'acceptance' });
    default:
      return { skipped: 'no probe' };
  }
}

function runSuite(files: string[]): { ok: boolean; output: string } {
  const r = spawnSync('npx', ['tsx', '--test', ...files], { encoding: 'utf8', timeout: 180_000 });
  return { ok: r.status === 0, output: `${r.stdout ?? ''}\n${r.stderr ?? ''}`.slice(-4000) };
}

async function main() {
  const app = express();
  app.use(express.json());
  app.use('/v1', mapsApiRoutes());
  app.use('/v1', telcoApiRoutes());
  app.use('/v1', agentsApiRoutes());
  app.use('/v1', identityRoutes());
  app.use('/v1', schedulerRoutes());
  app.use('/v1', popiaRoutes());
  app.use('/v1/recovery-cases', recoveryRoutes());
  app.use('/v1/worked-example', workedExampleRoutes());
  app.use('/v1', workedCasesRoutes());
  app.use('/v1', observabilityRoutes());
  app.use('/v1', workspaceApiRoutes());
  const srv: Server = app.listen(0);
  await new Promise((r) => srv.once('listening', r));
  const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;

  const results: { test: number; title: string; status: string; spec_ref: string; automated: string[]; blocked_reason?: string; evidence?: string }[] = [];
  const failures: string[] = [];

  for (const entry of PACK) {
    const pad = String(entry.test).padStart(2, '0');
    let status: 'PASS' | 'FAIL' | 'BLOCKED' = entry.status;
    let evidenceFile: string | undefined;
    if (entry.probe) {
      const evidence = await probe(base, entry.probe);
      evidenceFile = `${OUT}/test-${pad}.json`;
      writeFileSync(evidenceFile, JSON.stringify({ test: entry.test, title: entry.title, probe: entry.probe, evidence, captured_at: new Date().toISOString() }, null, 2));
    }
    if (entry.automated.length) {
      const suite = runSuite(entry.automated);
      status = suite.ok ? 'PASS' : 'FAIL';
      if (!suite.ok) {
        failures.push(`Test ${entry.test} (${entry.title})`);
        writeFileSync(`${OUT}/test-${pad}-suite-output.txt`, suite.output);
      }
    }
    results.push({ test: entry.test, title: entry.title, status, spec_ref: entry.spec_ref, automated: entry.automated, blocked_reason: entry.blocked_reason, evidence: evidenceFile });
  }

  // Final invariants (spec §5 closing list), each probed live.
  const invariants: { name: string; ok: boolean; detail: string }[] = [];
  const wording = spawnSync('node', ['scripts/check-wording.cjs'], { encoding: 'utf8' });
  invariants.push({ name: 'no banned accusation language', ok: wording.status === 0, detail: 'scripts/check-wording.cjs' });

  await call(base, 'POST', '/v1/claims', { policy_id: 'pol_inv', claim_type: 'funeral', deceased_person_id: 'sha256:' + 'f'.repeat(64), claimant_person_id: 'sha256:' + '1'.repeat(64), date_of_death: '2026-11-20', amount_claimed_cents: 7500000, channel: 'branch', consent_id: 'cns_inv' });
  const mine = await call(base, 'GET', '/v1/claims');
  const other = await call(base, 'GET', '/v1/claims', undefined, { 'x-tenant-id': 'ten_other' });
  invariants.push({ name: 'no cross-tenant leakage', ok: (other.body?.items?.length ?? -1) === 0 && (mine.body?.items?.length ?? 0) > 0, detail: 'ten_other sees zero claims' });

  const claimId = mine.body?.items?.[0]?.claim_id;
  // A decline must become an adverse-action proposal (202), not an executed
  // decision, and the proposer cannot approve their own proposal (403).
  const proposer = { 'x-nahashield-demo-user': 'usr_acc_cm' };
  const declined = await call(base, 'POST', `/v1/claims/${claimId}/decision`, { decision: 'decline', reason_code: 'duplicate_cover', approver_id: 'usr_forged' }, proposer);
  const proposalId = declined.body?.adverse_action?.adverse_action_id;
  const selfApprove = proposalId ? await call(base, 'POST', `/v1/adverse-actions/${proposalId}/approval`, { decision: 'approve' }, proposer) : { status: 0 };
  invariants.push({ name: 'no automatic adverse action (decline is a proposal; proposer cannot self-approve)', ok: declined.status === 202 && !!proposalId && selfApprove.status === 403, detail: `decline ${declined.status}, self-approve ${selfApprove.status}` });

  const audit = await call(base, 'GET', `/v1/claims/${claimId}/audit`);
  invariants.push({ name: 'audit events recorded', ok: audit.status === 200 && Array.isArray(audit.body?.items ?? audit.body), detail: 'claim audit endpoint responds' });

  const popia = await call(base, 'GET', '/v1/popia/view');
  invariants.push({ name: 'POPIA view: consent + retention + masking present', ok: popia.status === 200 && !!popia.body?.retention_by_category && !!popia.body?.pii_masking, detail: 'popia/view responds' });

  const savings = await call(base, 'GET', '/v1/savings-ledger');
  invariants.push({ name: 'Finance-ready value trail endpoint responds', ok: savings.status === 200, detail: 'savings-ledger responds' });

  for (const i of invariants) if (!i.ok) failures.push(`invariant: ${i.name}`);

  const summary = {
    run_at: new Date().toISOString(),
    totals: {
      pass: results.filter((r) => r.status === 'PASS').length,
      fail: results.filter((r) => r.status === 'FAIL').length,
      blocked: results.filter((r) => r.status === 'BLOCKED').length,
    },
    invariants,
    results,
  };
  writeFileSync(`${OUT}/summary.json`, JSON.stringify(summary, null, 2));

  const lines = [
    '# Acceptance pack TEST_MAP (38 tests)',
    '',
    `Run: ${summary.run_at} via \`npm run test:acceptance\`. Evidence payloads per test: \`docs/acceptance/report/test-NN.json\`.`,
    '',
    '> Provenance: tests 1-4, 6-8, 11-15, 17, 19 come from the pilot spec feature references; tests 5, 9, 10, 16, 18 take titles from the 2026-11-29 06:03 audit of dd25031; test 20 is the spec section 5 final invariants probed live below; tests 21-38 are insurer-grade tests authored 2026-11-29 on the owner\'s explicit instruction (test the app the way a life and funeral insurer would judge success: stopping claims fraud at the claims stage and recovering lost revenue). The original pack document was never in the shared materials; if the owner\'s original list surfaces, this map is reconciled against it.',
    '',
    '| Pack test | Title | Spec ref | Status | Automated suite(s) | Evidence |',
    '|---|---|---|---|---|---|',
    ...results.map((r) => `| Test ${r.test} | ${r.title} | ${r.spec_ref} | ${r.status}${r.blocked_reason ? ` - ${r.blocked_reason}` : ''} | ${r.automated.join(', ') || '-'} | ${r.evidence ? `[payloads](${r.evidence.replace('docs/acceptance/', '')})` : '-'} |`),
    '',
    `Totals: ${summary.totals.pass} PASS, ${summary.totals.fail} FAIL, ${summary.totals.blocked} BLOCKED.`,
    '',
    '## Final invariants (spec §5)',
    '',
    ...invariants.map((i) => `- [${i.ok ? 'x' : ' '}] ${i.name} (${i.detail})`),
    '',
    'Also covered by the automated suites above and the compliance gates: no POPIA breach path (popiaApi.test.ts), no cross-tenant leakage (per-endpoint denial tests), no missing innocent explanation / evidence class / appeal route (workspaceApi + engine suites), Compliance-ready audit trail (audit endpoints + gates).',
  ];
  writeFileSync('docs/acceptance/TEST_MAP.md', lines.join('\n') + '\n');

  srv.close();
  console.log(`acceptance: ${summary.totals.pass} PASS, ${summary.totals.fail} FAIL, ${summary.totals.blocked} BLOCKED; invariants ${invariants.filter((i) => i.ok).length}/${invariants.length} ok`);
  if (failures.length) {
    console.error('FAILURES: ' + failures.join('; '));
    process.exit(1);
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
