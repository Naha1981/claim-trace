import test from 'node:test';
import assert from 'node:assert/strict';
import { openMausBotConfig, readMcpToolValue, safeOpenMausBotBotId } from './openmausbotMcp';

const base = {
  CLAIMTRACE_OPENMAUSBOT_TENANT: 'ten_liberty',
  CLAIMTRACE_OPENMAUSBOT_URL: 'https://bots.insurer.example',
  CLAIMTRACE_OPENMAUSBOT_TOKEN: 'omb_sess_0123456789_abcdefghijklmnopqrstuvwxyz',
};

test('OpenMausBot configuration is tied to the authenticated insurer deployment', () => {
  assert.equal(openMausBotConfig(base, 'ten_liberty')?.host, 'bots.insurer.example');
  assert.equal(openMausBotConfig(base, 'ten_other'), null);
  assert.equal(openMausBotConfig({ ...base, CLAIMTRACE_OPENMAUSBOT_TENANT: '' }, 'ten_liberty'), null);
});

test('OpenMausBot refuses public plain HTTP and URLs with credentials or paths', () => {
  assert.equal(openMausBotConfig({ ...base, CLAIMTRACE_OPENMAUSBOT_URL: 'http://bots.insurer.example' }, 'ten_liberty'), null);
  assert.equal(openMausBotConfig({ ...base, CLAIMTRACE_OPENMAUSBOT_URL: 'https://user:pass@bots.insurer.example' }, 'ten_liberty'), null);
  assert.equal(openMausBotConfig({ ...base, CLAIMTRACE_OPENMAUSBOT_URL: 'https://bots.insurer.example/private' }, 'ten_liberty'), null);
});

test('private HTTP is opt-in and limited to private or loopback hosts', () => {
  const local = { ...base, CLAIMTRACE_OPENMAUSBOT_URL: 'http://192.168.1.20:8799', CLAIMTRACE_OPENMAUSBOT_ALLOW_PRIVATE_HTTP: 'true' };
  assert.equal(openMausBotConfig(local, 'ten_liberty')?.host, '192.168.1.20:8799');
  assert.equal(openMausBotConfig({ ...local, CLAIMTRACE_OPENMAUSBOT_URL: 'http://example.com' }, 'ten_liberty'), null);
  assert.equal(openMausBotConfig({ ...local, CLAIMTRACE_OPENMAUSBOT_ALLOW_PRIVATE_HTTP: 'false' }, 'ten_liberty'), null);
});

test('OpenMausBot MCP output prefers structured content and safely parses bounded text', () => {
  assert.deepEqual(readMcpToolValue({ result: { structuredContent: { bots: [{ id: 'b1' }] } } }), { bots: [{ id: 'b1' }] });
  assert.deepEqual(readMcpToolValue({ result: { content: [{ type: 'text', text: '{"ok":true}' }] } }), { ok: true });
  assert.deepEqual(readMcpToolValue({ result: { content: [{ type: 'text', text: 'ready' }] } }), { text: 'ready' });
});

test('bot IDs are validated before being placed in MCP arguments', () => {
  assert.equal(safeOpenMausBotBotId('bot_123'), 'bot_123');
  assert.equal(safeOpenMausBotBotId('../etc/passwd'), null);
  assert.equal(safeOpenMausBotBotId('x'.repeat(101)), null);
});
