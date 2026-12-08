import test from 'node:test';
import assert from 'node:assert/strict';
import { plainBankCheck, plainClock, plainStatus, plainText } from '../plainLabels';

test('statuses read as plain words and unknown codes pass through', () => {
  assert.equal(plainStatus('Pre-EFT Gate Hold'), 'Held before payment');
  assert.equal(plainStatus('Green Lane (<48h)'), 'Fast track');
  assert.equal(plainStatus('NEW_CODE'), 'NEW CODE');
  assert.equal(plainStatus(undefined), 'Unknown');
});

test('bank check never shows the internal AVS-R code', () => {
  for (const code of ['MATCHED', 'MISMATCH', 'PENDING', 'UNVERIFIED', undefined]) {
    assert.doesNotMatch(plainBankCheck(code), /AVS|MATCHED|MISMATCH/);
  }
});

test('deadline labels drop rule names and SLA shorthand', () => {
  assert.equal(plainClock('2-day initial SLA breached (Basdeo notice required)'), 'Late: notice due');
  assert.equal(plainClock('14-day dispute clock: 4 biz day(s) left'), '4 working days left');
  assert.equal(plainClock('14-day dispute SLA breached'), 'Dispute deadline missed');
  assert.doesNotMatch(plainClock('Assessor SLA'), /SLA|Basdeo/);
});
test('missing deadline label is safe', () => { assert.equal(plainClock(undefined), 'Not set'); });

test('plainText removes internal codes from agent summaries', () => {
  const out = plainText('Reviews AVS-R pre-EFT matches, inception-to-death intervals and voluntary Rule 2A.10 parlour elections. Audits 2 + 14 business-day clocks and Basdeo deferment status. Inspects Evidence Vault SHA-256 chain custody, BI-1663 Box 2.4 flags.');
  assert.doesNotMatch(out, /AVS|EFT|2A\.10|Basdeo|BI-1663|Vault|SHA/);
  assert.match(out, /bank account check/);
  assert.equal(plainText('A2UI · CURRENT SOURCES'), 'CURRENT SOURCES');
  assert.equal(plainText(undefined), '');
});
test('plainText names the death notice form instead of showing two form codes', () => {
  const step = plainText("Require the original DHA-1663 / BI-1663 death report and confirm it with Home Affairs through the insurer's accredited channel.");
  assert.match(step, /Home Affairs death notice \(form DHA-1663\)/);
  assert.doesNotMatch(step, /BI-1663/);
  assert.equal(plainText('Death Notice / BI-1663'), 'Death notice (DHA-1663)');
  assert.equal(plainText('BI-1663 box 24 word-of-mouth'), 'death reported by word of mouth');
});
