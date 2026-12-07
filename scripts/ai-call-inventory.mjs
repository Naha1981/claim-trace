#!/usr/bin/env node
// Read-only source inventory. Does not execute providers, load models, read env
// values, inspect secret files, contact a service or certify SDK integration.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const sha = body => createHash('sha256').update(body).digest('hex');
const literal = node => node && ts.isStringLiteralLike(node) ? node.text : null;
const roots = /^(?:server\.ts$|server\/|src\/|scripts\/|portal-runner\/|staging-synthetic\/src\/|public\/(?:sw|service-worker)\.js$)/;
/** Known source-level invocation shapes, not a guarantee against obfuscated,
 * dependency-internal, dynamically injected or off-repository model calls.
 * Every owned source file is hashed so shape-scan limitations remain visible. */
export function scanAiCalls(files) {
  const calls = [];
  for (const [file, body] of Object.entries(files).sort(([a], [b]) => a.localeCompare(b))) {
    if (file.endsWith('.py')) {
      body.split('\n').forEach((line, index) => {
        if (/^\s*llm\s*=\s*LLM\(/.test(line)) calls.push({ file, line: index + 1, kind: 'developer_agent_model', anchor: 'LLM(', target: 'QA_MODEL / OpenHands (default cloud Gemini); development-only, tool outputs may include workspace data' });
      });
      continue;
    }
    if (!/\.[cm]?[jt]sx?$/.test(file)) continue;
    const source = ts.createSourceFile(file, body, ts.ScriptTarget.Latest, true, file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    function visit(node) {
      if (ts.isCallExpression(node)) {
        const callee = node.expression.getText(source), arg = literal(node.arguments[0]);
        let kind, target;
        if (callee.endsWith('.generateContent')) { kind = 'text_generation_transport'; target = 'Google SDK generateContent'; }
        else if (['fetch', 'fetcher'].includes(callee)) {
          if (arg?.includes('generativelanguage.googleapis.com') && arg.includes('chat/completions')) { kind = 'text_generation_transport'; target = 'Gemini OpenAI-compatible endpoint'; }
          else if (file === 'server/freeModelChain.ts' && node.arguments[0]?.getText(source) === 'option.url') { kind = 'text_generation_transport'; target = 'Groq / OpenRouter loop (two provider configurations, one transport site)'; }
          else if (file === 'server/modelPolicy.ts' && node.arguments[0]?.getText(source) === 'url.toString()') { kind = 'text_generation_transport'; target = 'Operator-approved OpenAI-compatible endpoint; can be remote'; }
          else if (arg?.includes('generativelanguage.googleapis.com')) { kind = 'provider_metadata_probe'; target = 'Gemini model metadata only, not generation'; }
        }
        else if (callee === 'session.run' && file === 'server/mediaCheck.ts') { kind = 'local_media_inference'; target = 'ONNX CPU model over decoded image/video frames'; }
        else if (callee === 'worker.recognize') { kind = 'local_ocr_inference'; target = 'Tesseract worker OCR; language/worker asset provisioning must be checked'; }
        else if (callee === 'recognizer.acceptWaveform') { kind = 'local_speech_inference'; target = 'Vosk browser recognizer, same-origin vendored engine/model'; }
        else if (callee.endsWith('speechSynthesis.speak')) { kind = 'browser_speech_output'; target = 'Browser-selected voice; local-only voice is not enforced'; }
        if (kind) calls.push({ file, line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1, kind, anchor: callee + '(', target });
      }
      ts.forEachChild(node, visit);
    }
    visit(source);
  }
  return calls.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
}
export function buildAiCallInventory(root = process.cwd()) {
  const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean);
  const owned = tracked.filter(file => roots.test(file) && /\.(?:[cm]?[jt]sx?|py)$/.test(file) && !/\/(?:tests|vendor)\//.test(file) && !/\.(?:test|spec)\./.test(file));
  const files = Object.fromEntries(owned.sort().map(file => [file, fs.readFileSync(path.join(root, file), 'utf8')]));
  const calls = scanAiCalls(files);
  return {
    schema_version: 1,
    purpose: 'Step 1 source inventory before NahaLabs Intelligence SDK migration; not a model runtime test or approval',
    coverage: 'Tracked, application-owned JS/TS/Python in server/src/scripts/portal-runner/staging-synthetic/src and the two service workers. Excludes tests, vendor bundles, build outputs, caches, docs and dependencies; transitive/off-repository services need separate inspection.',
    sdk_replacement_complete: false,
    personal_data_local_only_proven: false,
    sdk_human_approval_integrated: false,
    offline_field_capture_complete: false,
    provider_calls_executed_by_inventory: 0,
    counts: Object.fromEntries([...new Set(calls.map(c => c.kind))].sort().map(kind => [kind, calls.filter(c => c.kind === kind).length])),
    calls,
    source_sha256: Object.fromEntries(Object.entries(files).map(([file, body]) => [file, sha(body)])),
    limitations: [
      'Static known-shape review aid, not proof that an arbitrary or future dynamic network call cannot be a model. Every owned source file is pinned to make review drift visible.',
      'One shared fetch site has two destinations; this counts transport source sites, not requests/providers/available models.',
      'Existing regex redaction and synthetic flags do not prove exclusion of names, medical or bank data from all configured cloud paths.',
      'NahaLabs SDK source is now accessible and separately assessed at pinned commit8c8e136a17f61279322f545273cbb61659690d47; see nahalabs-sdk-assessment.json. MIT licence and building/local-only ClaimTrace profile with mandatory audit sink are verified. Product review binding, queue receipts/encryption and real runtime integration remain; no SDK application integration is claimed.',
      'Local engine inference does not prove model assets are installed, cleared, cached offline, or supported on field hardware.',
    ],
  };
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length !== 2) { console.error('No arguments supported; read-only local inventory to stdout.'); process.exitCode = 1; }
  else console.log(JSON.stringify(buildAiCallInventory(), null, 2));
}
