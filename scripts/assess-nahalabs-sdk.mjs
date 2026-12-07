#!/usr/bin/env node
// Offline, synthetic conformance probes against the actual pinned SDK source.
// No application route imports this file. No real model, network, secret,
// claimant data, payment, approval or production store is used by these probes.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { pathToFileURL, fileURLToPath } from 'node:url';
import ts from 'typescript';

const sha = value => createHash('sha256').update(value).digest('hex');
const defer = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const principal = { product: 'sdk-conformance-only', actor: 'synthetic-probe' };
const queueKey = 'nahalabs.queue.v1';
const store = () => ({ data: new Map(), async getItem(key) { return this.data.get(key) ?? null; }, async setItem(key, value) { this.data.set(key, value); } });
function provider(locality, available = true) {
  return { id: 'synthetic-' + locality, locality, calls: 0, checks: 0,
    async isAvailable() { this.checks++; return available; },
    async complete() { this.calls++; return { text: 'Synthetic unapproved draft only.', provider: this.id, model: 'synthetic-no-inference', locality, latencyMs: 0 }; } };
}
/** This report captures behaviour, not an acceptance bypass. Passing a probe
 * means its observation was reproduced, not that a blocked control is safe. */
export async function probeSdk(sdk, metadata) {
  const controls = [];
  const add = (id, safe, observation) => controls.push({ id, status: safe ? 'PASS' : 'BLOCKED', observation });
  const mitText = typeof metadata.licenseText === 'string' && /MIT License/.test(metadata.licenseText) && /Permission is hereby granted, free of charge/.test(metadata.licenseText) && /Copyright \(c\) 2026 NahaLabs/.test(metadata.licenseText);
  add('FOSS_LICENSE', metadata.license === 'MIT' && metadata.licenseFilePresent === true && mitText,
    { package_license: metadata.license, license_file_present: metadata.licenseFilePresent, reviewed_mit_notice_matches: mitText, rule: 'The actual pinned MIT notice and package metadata are reviewed together; model/runtime/transitive licences remain separate.' });
  let startCode = 'none', ai;
  try { sdk.createIntelligence({ product: 'claimtrace', providers: [], store: store() }); }
  catch (e) { startCode = e?.code ?? 'unexpected'; }
  if (startCode !== 'PRODUCT_FROZEN') ai = sdk.createIntelligence({ product: 'claimtrace', providers: [], store: store(), auditSink: { async append() {} } });
  add('CLAIMTRACE_ACTIVATION', startCode === 'AUDIT_REQUIRED' && ai?.product.status === 'building' && ai.product.requireDurableAudit === true && ai.product.routing.cloudAllowed === false,
    { built_in_claimtrace_frozen: startCode === 'PRODUCT_FROZEN', missing_sink_error: startCode, product_status: ai?.product.status ?? 'frozen', durable_sink_required: ai?.product.requireDurableAudit === true, cloud_allowed: ai?.product.routing.cloudAllowed ?? false, bypass_used: false, sink_kind: 'synthetic acknowledgment only, not production persistence' });

  const routes = [];
  for (const dataClass of ['internal', 'personal', 'special', 'evidence']) {
    const local = provider('local'), cloud = provider('cloud');
    const permissions = new sdk.PermissionPolicy([{ product: '*', actor: '*', action: 'provider:cloud', effect: 'allow' }]);
    const router = new sdk.ProviderRouter([local, cloud], { localOnlyClasses: ['internal', 'personal', 'special', 'evidence'], cloudAllowed: true, cloudForComplex: true }, permissions, new sdk.AuditLog());
    const result = await router.complete({ messages: [] }, { principal, dataClass, task: 'complex' });
    routes.push({ dataClass, local: result.locality === 'local', cloud_checks: cloud.checks, cloud_calls: cloud.calls });
  }
  add('SENSITIVE_LOCAL_ROUTING', routes.every(r => r.local && r.cloud_checks === 0 && r.cloud_calls === 0), { routes, limit: 'Injected providers only; this does not prove a real provider is local or telemetry-free.' });
  {
    const local = provider('local', false), cloud = provider('cloud');
    const router = new sdk.ProviderRouter([local, cloud], { localOnlyClasses: ['personal'], cloudAllowed: true, cloudForComplex: true }, new sdk.PermissionPolicy([{ product: '*', actor: '*', action: 'provider:cloud', effect: 'allow' }]), new sdk.AuditLog());
    let code;
    try { await router.complete({ messages: [] }, { principal, dataClass: 'personal' }); } catch (e) { code = e?.code; }
    add('NO_SENSITIVE_CLOUD_FAILOVER', code === 'LOCAL_REQUIRED' && cloud.calls === 0 && cloud.checks === 0, { unavailable_code: code ?? 'none', cloud_calls: cloud.calls, cloud_checks: cloud.checks });
  }
  {
    let approvals = 0;
    const product = { id: principal.product, name: 'Synthetic SDK conformance only', status: 'pilot', routing: { localOnlyClasses: ['internal', 'personal', 'special', 'evidence'], cloudAllowed: false, cloudForComplex: false }, agents: [{ id: 'draft', name: 'Synthetic draft', dataClass: 'personal', tools: [], systemPrompt: 'Synthetic probe only.' }], permissions: [], notes: 'Not a ClaimTrace product override.' };
    const ai = sdk.createIntelligence({ product, providers: [provider('local')], store: store(), approve: async () => { approvals++; return false; } });
    const result = await ai.runAgent('draft', 'Synthetic probe only.');
    add('CLAIM_RESULT_APPROVAL', approvals > 0, { plain_draft_returned: typeof result.text === 'string', approval_calls: approvals, limit: 'SDK tool approvals do not automatically gate model final answers. No claim effect was attempted.' });
  }
  {
    const pending = defer(); let durable = false, effects = 0;
    const audit = new sdk.AuditLog(() => new Date('2026-11-29T00:00:00Z'), { async append() { await pending.promise; durable = true; } });
    const permissions = new sdk.PermissionPolicy([{ product: '*', actor: '*', action: 'tool:synthetic', effect: 'allow' }]);
    const tools = new sdk.ToolRegistry(permissions, audit, async () => true);
    tools.register({ id: 'synthetic', description: 'Increment a synthetic in-memory counter only', dataClass: 'internal', requiresApproval: true, claimDecision: true, args: {}, async run() { effects++; return null; } });
    const invocation = tools.invoke(principal, 'synthetic', {});
    await new Promise(resolve => setImmediate(resolve));
    const ranBeforeDurability = effects === 1 && !durable;
    pending.resolve(); await invocation; await pending.promise; await Promise.resolve();
    add('DURABLE_APPROVAL_AUDIT_BARRIER', !ranBeforeDurability, { synthetic_effects_before_audit_ack: ranBeforeDurability ? 1 : 0, sdk_chain_verifies: audit.verify() === -1, claim_decision_flag: true, limit: 'Pending sink acknowledgment blocks the marked tool. This synthetic sink is not production persistence.' });
  }
  {
    let approvedSummary = '';
    const tools = new sdk.ToolRegistry(new sdk.PermissionPolicy([{ product: '*', actor: '*', action: 'tool:review', effect: 'allow' }]), new sdk.AuditLog(), async req => { approvedSummary = req.summary; return false; });
    tools.register({ id: 'review', description: 'Review a synthetic draft', dataClass: 'personal', requiresApproval: true, args: { result_digest: { type: 'string', required: true } }, async run() { throw Error('Denied tool must not run'); } });
    const digest = 'a'.repeat(64); let denied = false;
    try { await tools.invoke(principal, 'review', { result_digest: digest }); } catch (e) { denied = e?.code === 'APPROVAL_DENIED'; }
    add('EXACT_RESULT_REVIEW_BINDING', approvedSummary.includes(digest) && denied, { denial_blocks_tool: denied, summary_contains_result_digest_value: approvedSummary.includes(digest), limit: 'Summary lists argument names, not reviewed values/source revision. Application-bound review data is required.' });
  }
  {
    const memory = store(); memory.data.set(queueKey, '{corrupt-synthetic');
    const original = memory.data.get(queueKey), queue = new sdk.OfflineQueue({ store: memory });
    let refused = false;
    try { await queue.list(); await queue.enqueue('capture', { synthetic: true }, 'synthetic-capture'); } catch { refused = true; }
    add('CORRUPT_QUEUE_HOLD', refused && memory.data.get(queueKey) === original, { corrupt_queue_refused: refused, original_bytes_preserved: memory.data.get(queueKey) === original, quarantined_bytes_stored: [...memory.data].some(([key, value]) => key.includes('.corrupt.') && value === original) });
  }
  {
    const queue = new sdk.OfflineQueue({ store: store() });
    await queue.enqueue('capture', { synthetic: true }, 'synthetic-concurrent');
    const gate = defer(); let invocations = 0;
    const handlers = { capture: async () => { invocations++; await gate.promise; } };
    const first = queue.process(handlers, true), second = queue.process(handlers, true);
    // Let both handlers reach their shared synthetic barrier before release.
    await new Promise(resolve => setImmediate(resolve));
    gate.resolve(); await Promise.all([first, second]);
    add('QUEUE_CONCURRENT_LEASE', invocations === 1, { synthetic_handler_invocations_for_one_task: invocations });
  }
  {
    const memory = store(), queue = new sdk.OfflineQueue({ store: memory });
    await queue.enqueue('capture', { synthetic: true }, 'synthetic-ambiguous');
    const saved = new Map(memory.data); let effects = 0;
    memory.setItem = async () => { throw Error('Synthetic persistence failure'); };
    let saveRejected = false, stopped = false;
    try { const out = await queue.process({ capture: async () => { effects++; } }, true); stopped = typeof out.stopped === 'string'; } catch { saveRejected = true; }
    const restarted = new sdk.OfflineQueue({ store: { getItem: async key => saved.get(key) ?? null, setItem: async () => {} } });
    await restarted.process({ capture: async () => { effects++; } }, true);
    add('AMBIGUOUS_CAPTURE_RECONCILIATION', effects === 1, { initial_save_rejected: saveRejected, initial_process_stopped: stopped, synthetic_effects_after_restart: effects, server_idempotency_receipt_tested: false });
  }
  {
    const memory = store(), queue = new sdk.OfflineQueue({ store: memory });
    await queue.enqueue('capture', { marker: 'SYNTHETIC_PRIVATE_PAYLOAD' }, 'synthetic-encryption');
    add('ENCRYPTED_CAPTURE_STORAGE', !memory.data.get(queueKey).includes('SYNTHETIC_PRIVATE_PAYLOAD'), { default_store_retains_plaintext_payload: memory.data.get(queueKey).includes('SYNTHETIC_PRIVATE_PAYLOAD'), limit: 'An encrypted store adapter is needed; no real personal data was stored.' });
  }
  {
    let completions = 0;
    const local = new sdk.LocalLlamaProvider({ runtime: { async initLlama() { return { async completion() { completions++; return { text: 'Synthetic cancelled result' }; }, async release() {}, async stopCompletion() {} }; } }, modelPath: '/synthetic/no-model-installed.gguf', modelName: 'synthetic-no-inference' });
    const available = await local.isAvailable(), controller = new AbortController(); controller.abort();
    let refused = false;
    try { await local.complete({ messages: [], signal: controller.signal }); } catch { refused = true; }
    add('LOCAL_RUNTIME_READINESS_AND_ABORT', !available && refused && completions === 0, { default_availability_without_file_verification: available, already_aborted_completion_invocations: completions, limit: 'Injected runtime only; no GGUF, native runtime or device performance tested.' });
  }
  {
    const cases = [];
    for (const answer of [false, 'yes', undefined, 'throw', true]) {
      let effects = 0, error = 'none';
      const audit = new sdk.AuditLog(undefined, { async append() {} });
      const tools = new sdk.ToolRegistry(new sdk.PermissionPolicy([{ product: '*', actor: '*', action: 'tool:synthetic-decision', effect: 'allow' }]), audit, async () => { if (answer === 'throw') throw Error('Synthetic approval UI failure'); return answer; });
      tools.register({ id: 'synthetic-decision', description: 'Synthetic counter only', dataClass: 'evidence', claimDecision: true, args: {}, async run() { effects++; return null; } });
      try { await tools.invoke(principal, 'synthetic-decision', {}); } catch (e) { error = e?.code ?? 'unexpected'; }
      cases.push({ input: answer === undefined ? 'undefined' : String(answer), effects, error });
    }
    add('MARKED_DECISION_STRICT_HUMAN_GATE', cases.every(c => c.input === 'true' ? c.effects === 1 && c.error === 'none' : c.effects === 0 && c.error === 'APPROVAL_DENIED'), { cases, limit: 'Marked tools only. ClaimTrace must mark decision-affecting operations and supply a trusted, exact-result human review gate.' });
  }
  {
    const outcomes = [];
    for (const failOn of ['before', 'after']) {
      let effects = 0, resultReturned = false, error = 'none';
      const audit = new sdk.AuditLog(undefined, { async append(entry) { if (failOn === 'before' || entry.outcome === 'ok') throw Error('Synthetic audit disk failure'); } });
      const tools = new sdk.ToolRegistry(new sdk.PermissionPolicy([{ product: '*', actor: '*', action: 'tool:synthetic-effect', effect: 'allow' }]), audit, async () => true);
      tools.register({ id: 'synthetic-effect', description: 'Synthetic counter only', dataClass: 'evidence', claimDecision: true, args: {}, async run() { effects++; return null; } });
      try { await tools.invoke(principal, 'synthetic-effect', {}); resultReturned = true; } catch (e) { error = e?.code ?? 'unexpected'; }
      outcomes.push({ phase: failOn, effects, result_returned: resultReturned, error, pending_retained: typeof audit.pending === 'function' && audit.pending().length > 0 });
    }
    const before = outcomes[0], after = outcomes[1];
    add('PRE_EFFECT_AUDIT_FAILURE', before.effects === 0 && !before.result_returned && before.error === 'AUDIT_FAILED' && before.pending_retained, before);
    add('POST_EFFECT_AUDIT_FAILURE', after.effects === 1 && !after.result_returned && after.error === 'AUDIT_FAILED' && after.pending_retained, { ...after, limit: 'The synthetic effect happened before the outcome write failed. Withholding the result is not rollback; reconcile before any retry.' });
  }
  {
    const memory = store(); memory.data.set(queueKey, '{corrupt-synthetic');
    const queue = new sdk.OfflineQueue({ store: memory }); await queue.list();
    add('DURABLE_CORRUPT_QUEUE_COPY', [...memory.data].some(([key, value]) => key.includes('.corrupt.') && value === '{corrupt-synthetic'), { quarantine_raw_copy_stored: [...memory.data].some(([key, value]) => key.includes('.corrupt.') && value === '{corrupt-synthetic'), limit: 'Successful quarantine write only; failure/corrupt partial recovery still needs a product hold.' });
  }
  return { schema_version: 1, source_commit: metadata.commit, status: controls.some(c => c.status === 'BLOCKED') ? 'BLOCKED' : 'REVIEW_REQUIRED', runtime_activation_authorised: false, live_model_executed: false, network_requests: 0, real_claim_effects: 0, sdk_native_tests: metadata.upstreamTests ?? null, controls };
}

/** Compile the hash-pinned source using this checkout's TypeScript, without
 * npm install, lifecycle hooks, SDK package scripts or unreviewed entry points. */
export async function assessPinnedSdk(sourceRoot, pin, workspace = process.cwd()) {
  const root = fs.realpathSync(sourceRoot), workspaceRoot = fs.realpathSync(workspace);
  if (!root.startsWith(workspaceRoot + path.sep)) throw Error('SDK source must be inside the workspace');
  for (const [relative, expected] of Object.entries(pin.source_sha256)) {
    if (path.isAbsolute(relative) || relative.split(/[\\/]/).includes('..')) throw Error('Invalid pinned source path');
    const target = fs.realpathSync(path.join(root, relative));
    if (!target.startsWith(root + path.sep) || fs.lstatSync(path.join(root, relative)).isSymbolicLink() || sha(fs.readFileSync(target)) !== expected) throw Error('SDK source differs from reviewed pin: ' + relative);
  }
  const sources = Object.keys(pin.source_sha256).filter(file => file.startsWith('src/') && file.endsWith('.ts')).map(file => path.join(root, file));
  const output = fs.mkdtempSync(path.join(workspaceRoot, '.cache/nahalabs-sdk-compiled-'));
  const options = { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.NodeNext, moduleResolution: ts.ModuleResolutionKind.NodeNext, rootDir: root, outDir: output, strict: true, skipLibCheck: true, declaration: false, types: ['node'] };
  const program = ts.createProgram(sources, options), diagnostics = ts.getPreEmitDiagnostics(program);
  if (diagnostics.length) throw Error('Reviewed SDK source did not typecheck with the product compiler');
  const emitted = program.emit(); if (emitted.emitSkipped) throw Error('SDK compilation failed');
  fs.writeFileSync(path.join(output, 'package.json'), '{"type":"module"}\n');
  const sdk = await import(pathToFileURL(path.join(output, 'src/index.js')).href);
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  return probeSdk(sdk, { commit: pin.commit, license: pkg.license, licenseFilePresent: Object.keys(pin.source_sha256).some(file => /^licen[cs]e(?:\.|$)/i.test(file)), licenseText: fs.existsSync(path.join(root, 'LICENSE')) && Object.hasOwn(pin.source_sha256, 'LICENSE') ? fs.readFileSync(path.join(root, 'LICENSE'), 'utf8') : '', upstreamTests: pin.upstream_tests });
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length !== 3) { console.error('Usage: node scripts/assess-nahalabs-sdk.mjs WORKSPACE_SDK_SOURCE_DIRECTORY'); process.exitCode = 1; }
  else {
    try {
      const pin = JSON.parse(fs.readFileSync('docs/delivery/nahalabs-sdk-source-pin.json', 'utf8'));
      const report = await assessPinnedSdk(process.argv[2], pin);
      console.log(JSON.stringify(report, null, 2)); process.exitCode = report.status === 'BLOCKED' ? 2 : 0;
    } catch { console.error('SDK assessment refused: missing, changed or unbuildable reviewed source. No runtime was activated.'); process.exitCode = 1; }
  }
}
