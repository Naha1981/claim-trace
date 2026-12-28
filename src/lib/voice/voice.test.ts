import test from 'node:test';
import assert from 'node:assert/strict';
import { redactPii } from './piiRedact';
import { resolveVoiceCommand, VOICE_COMMANDS } from './voiceCommands';

test('redaction: SA ID, phone, bank account, email hidden before preview', () => {
  const r = redactPii('Call me on 0821234567 or +27 82 123 4567, my ID is 8001015009088, pay into 12345678901, email sipho.dlamini@example.co.za');
  assert.ok(!r.redacted.includes('8001015009088'));
  assert.ok(!r.redacted.includes('0821234567'));
  assert.ok(!r.redacted.includes('sipho.dlamini@example.co.za'));
  assert.ok(!r.redacted.includes('12345678901'));
  const types = r.pii_found.map((p) => p.type);
  assert.ok(types.includes('sa_id') && types.includes('phone') && types.includes('bank_account') && types.includes('email'));
  const clean = redactPii('open documents');
  assert.equal(clean.redacted, 'open documents');
  assert.equal(clean.pii_found.length, 0);
});

test('redaction: supplied names and structured name fields hidden, ordinary text untouched', () => {
  const named = redactPii('Deceased alias Sipho Dlamini; parlour Eternal Rest. Call SIPHO DLAMINI back.', { names: ['Sipho Dlamini', 'Eternal Rest'] });
  assert.ok(!named.redacted.includes('Sipho Dlamini') && !named.redacted.includes('SIPHO DLAMINI') && !named.redacted.includes('Eternal Rest'), named.redacted);
  assert.ok(named.pii_found.some((p) => p.type === 'name'));
  const structured = redactPii('{"claim_id":"CLM-1","deceased_alias":"Jane Citizen","beneficiary_name":"John Citizen","amount":5000}');
  assert.ok(!structured.redacted.includes('Jane Citizen') && !structured.redacted.includes('John Citizen'), structured.redacted);
  assert.ok(structured.redacted.includes('CLM-1') && structured.redacted.includes('5000'), 'non-name fields stay readable');
  // A one-letter "name" is ignored (would mangle ordinary words); empty field values stay as-is.
  const tiny = redactPii('a cat', { names: ['a'] });
  assert.equal(tiny.redacted, 'a cat');
});

test('registry: exactly 12 commands; navigation resolves; claim commands need a ref', () => {
  assert.equal(VOICE_COMMANDS.length, 12);
  for (const name of ['documents', 'vault', 'claims', 'consent', 'recovery', 'agents']) {
    const v = resolveVoiceCommand(`open ${name}`);
    assert.ok(v?.href, name);
  }
  assert.equal(resolveVoiceCommand('check claim status CLM-2026-00421')?.claim_ref, 'CLM-2026-00421');
  assert.equal(resolveVoiceCommand('summarise claim CLM-2026-00887')?.command.command_id, 'claim_summary');
  assert.equal(resolveVoiceCommand('read audit for clm-2026-00421')?.command.command_id, 'claim_audit');
  assert.equal(resolveVoiceCommand('list my tasks')?.command.command_id, 'my_tasks');
  assert.equal(resolveVoiceCommand('draft a callback request for CLM-2026-00421')?.command.kind, 'draft');
  assert.equal(resolveVoiceCommand('start an investigation brief for CLM-2026-00421')?.command.command_id, 'investigation_brief');
  // Claim commands without a ref resolve to nothing (never guess a claim).
  assert.equal(resolveVoiceCommand('check claim status'), null);
});

test('voice can never approve, pay, send, hold or delete', () => {
  for (const bad of ['approve claim CLM-2026-00421', 'pay the claim', 'send the letter', 'delete the document', 'hold CLM-2026-00421', 'reject this']) {
    assert.equal(resolveVoiceCommand(bad), null, bad);
  }
});

test('extra phrases open the new pages and lists, and never act', async () => {
  const { resolveVoiceCommand: r, EXTRA_VOICE_COMMANDS: X } = await import('./voiceCommands');
  assert.equal(r('claims due tomorrow')?.href, '/claims');
  assert.equal(r('show high risk claims')?.href, '/manager');
  assert.equal(r('open SIM swap check')?.href, '/sim-rica');
  assert.equal(r('check CLM-2026-00887')?.href, '/checks');
  assert.equal(r('agent risk and provider risk leaderboard')?.href, '/checks');
  assert.equal(r('check Stand 909 building footprints')?.href, '/map-check');
  assert.equal(r('check Eternal Rest Funeral Parlours on CIPC')?.href, '/browser-agent');
  assert.equal(r('open the AI group chat')?.href, '/ai-chat');
  assert.equal(r('approve claim CLM-2026-00887'), null);
  for (const c of X) assert.ok(r(c.example), c.example);
});
