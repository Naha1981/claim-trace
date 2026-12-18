import test from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { JSDOM } from 'jsdom';
import { ClaimantPortalView } from './ClaimantPortalView';
import { AiGovernanceView, governancePackHtml } from './AiGovernanceView';

async function withDom(fn: (dom: JSDOM, root: HTMLElement) => Promise<void>) {
  const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'https://example.test' });
  const saved = new Map<string, PropertyDescriptor | undefined>();
  for (const [k, v] of Object.entries({ window: dom.window, document: dom.window.document, navigator: dom.window.navigator, HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true })) {
    saved.set(k, Object.getOwnPropertyDescriptor(globalThis, k));
    Object.defineProperty(globalThis, k, { configurable: true, writable: true, value: v });
  }
  try { await fn(dom, dom.window.document.getElementById('root')!); }
  finally { for (const [k, d] of saved) d ? Object.defineProperty(globalThis, k, d) : delete (globalThis as Record<string, unknown>)[k]; }
}

const settle = () => new Promise((r) => setTimeout(r, 30));

test('claimant journey: start, OTP consent, sealed documents, selfie video, status — nothing decided for them', async () => {
  await withDom(async (dom, el) => {
    const { createRoot } = await import('react-dom/client');
    const root = createRoot(el);
    await act(async () => root.render(React.createElement(ClaimantPortalView)));
    const btn = (text: string | RegExp) => [...el.querySelectorAll('button')].find((b) => (typeof text === 'string' ? b.textContent?.trim() === text : text.test(b.textContent ?? '')))!;
    const click = async (b: Element) => { await act(async () => { b.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })); await settle(); }); };
    const q = (id: string) => el.querySelector(`[data-testid="${id}"]`);

    await click(q('cp-start')!);
    assert.match(el.querySelector('[role=alert]')!.textContent!, /first name/);
    await click(btn('Fill with sample'));
    await click(q('cp-start')!);
    assert.ok(q('cp-consent'));
    assert.match(q('cp-whatsapp')!.textContent!, /6-digit code/);

    await click(q('cp-send-code')!);
    const code = q('cp-sample-code')!.querySelector('b')!.textContent!;
    assert.match(code, /^\d{6}$/);
    const input = el.querySelector('input[aria-label="6-digit code"]') as HTMLInputElement;
    const type = async (v: string) => {
      await act(async () => {
        const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value')!.set!;
        setter.call(input, v);
        input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
      });
    };
    await type(code === '000000' ? '111111' : '000000');
    await click(q('cp-agree')!);
    assert.match(q('cp-otp-msg')!.textContent!, /2 tries left/);
    await type(code);
    await click(q('cp-agree')!);
    assert.match(q('cp-receipt')!.textContent!, /Consent recorded/);

    await click(btn('Next: documents'));
    assert.match(q('cp-docs')!.textContent!, /0 of 5 needed/);
    assert.match(q('cp-draft')!.textContent!, /Death notification \(BI-1663\)/);
    await click(q('cp-sample-docs')!);
    await act(async () => { await settle(); await settle(); });
    assert.match(q('cp-docs')!.textContent!, /5 of 5 needed/);
    assert.match(q('cp-doc-death_certificate')!.textContent!, /Sealed · [0-9a-f]{8}/);

    await click(btn('Next: selfie video'));
    assert.match(q('cp-challenge')!.textContent!, /say the number \d \d \d \d/);
    await click(q('cp-sample-video')!);
    await act(async () => { await settle(); });
    assert.match(q('cp-live-done')!.textContent!, /does not score liveness/);
    await click(btn('See my claim status'));
    const status = q('cp-status')!.textContent!;
    assert.match(status, /Decision due within 4[78] hours/);
    assert.doesNotMatch(status, /approved|declined|rejected/i);
    assert.match(q('cp-whatsapp')!.textContent!, /Everything is in/);
    await act(async () => root.unmount());
  });
});

test('AI governance page lists every use and the downloadable pack has the sign-off sheet', async () => {
  const html = governancePackHtml(new Date('2026-12-11T08:00:00Z'));
  assert.match(html, /Staff training record/);
  assert.match(html, /Developer test agent/);
  assert.equal((html.match(/<tr><td><\/td>/g) ?? []).length, 8);
  await withDom(async (_dom, el) => {
    const { createRoot } = await import('react-dom/client');
    const root = createRoot(el);
    await act(async () => root.render(React.createElement(AiGovernanceView)));
    // Six uses plus 'AI drafts with your own key' (13 Dec 2026) plus 'Find similar notes (not switched on)' (18 Dec 2026).
    assert.equal(el.querySelectorAll('[data-testid=ag-register] > li').length, 8);
    assert.match(el.querySelector('[data-testid=ag-register]')!.textContent!, /AI drafts with your own key/);
    assert.match(el.querySelector('[data-testid=ag-open]')!.textContent!, /liveness/i);
    await act(async () => root.unmount());
  });
});
