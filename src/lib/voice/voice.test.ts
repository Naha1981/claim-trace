import test from 'node:test';
import assert from 'node:assert/strict';
import { redactPii } from './piiRedact';
import { resolveVoiceCommand, VOICE_COMMANDS } from './voiceCommands';

test('redaction: SA ID, phone, bank account, email hidden before preview', () => {
  const r = redactPii('Call me on 0821234567 or +27 82 123 4567, my ID is 8001015009087, pay into 12345678901, email sipho.dlamini@example.co.za');
  assert.ok(!r.redacted.includes('8001015009087'));
  assert.ok(!r.redacted.includes('0821234567'));
  assert.ok(!r.redacted.includes('sipho.dlamini@example.co.za'));
  assert.ok(!r.redacted.includes('12345678901'));
  const types = r.pii_found.map((p) => p.type);
  assert.ok(types.includes('sa_id') && types.includes('phone') && types.includes('bank_account') && types.includes('email'));
  const clean = redactPii('open documents');
  assert.equal(clean.redacted, 'open documents');
  assert.equal(clean.pii_found.length, 0);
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
