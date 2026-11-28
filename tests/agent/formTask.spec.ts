// Form-fill plan tests.
// Proves: a form ask becomes a value proposal; payment/login/banking/card
// asks are refused outright; external URLs are refused (same-origin only);
// non-form asks propose nothing; the plan can never submit by itself.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { planFormFill } from '../../src/lib/agent/formTask';

describe('approved form fill plan', () => {
  it('plans a fill of the sample call-back form with declared values', () => {
    const p = planFormFill('Please fill the call-back form on the practice portal');
    assert.ok(p);
    assert.equal(p.submitForbidden, true);
    assert.equal(p.fields.length, 3);
    for (const f of p.fields) {
      assert.ok(f.value.length > 0, 'every field has a proposed value');
      assert.match(f.value + ' ', /sample|SYNTHETIC|000/i);
    }
  });

  it('refuses payment, login, banking and card asks', () => {
    assert.throws(() => planFormFill('fill the payment form'), /FORM_FILL_REFUSED/);
    assert.throws(() => planFormFill('fill the login form'), /FORM_FILL_REFUSED/);
    assert.throws(() => planFormFill('fill the banking details form'), /FORM_FILL_REFUSED/);
    assert.throws(() => planFormFill('fill the card form'), /FORM_FILL_REFUSED/);
  });

  it('refuses external URLs (same-origin practice forms only)', () => {
    assert.throws(() => planFormFill('fill the form at https://example.com/contact'), /FORM_FILL_REFUSED/);
  });

  it('proposes nothing for non-form asks', () => {
    assert.equal(planFormFill('What is a waiting period?'), null);
    assert.equal(planFormFill('fetch the claims register from the portal'), null);
  });
});
