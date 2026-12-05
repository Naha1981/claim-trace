import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { NotificationDraftReview, parseNotificationDraft } from './NotificationDraftReview';
const value = () => ({ notification_id: 'SYN-ntf', claim_id: 'SYN-claim', recipient_id: 'SYN-recipient', channel: 'sms', language: 'en', template_id: 'claim_documents_required_v1', rendered_body: 'SYN neutral document request', wording_warnings: [], status: 'draft_requires_human_approval', draft_sha256: 'a'.repeat(64), send_disabled: true, approval_integrity: 'not_recorded' });
test('draft parser accepts only bounded disabled-delivery snapshot with explicit integrity', () => {
  const v = value(); assert.deepEqual(parseNotificationDraft(v, 'SYN-ntf'), v);
  for (const p of [null, [], {}, { ...v, notification_id: 'other' }, { ...v, send_disabled: false }, { ...v, channel: 'email' }, { ...v, language: 'zu' }, { ...v, draft_sha256: null }, { ...v, wording_warnings: [null] }, { ...v, status: 'sent' }, { ...v, approval_integrity: 'verified' }, { ...v, rendered_body: '' }, { ...v, recipient_id: {} }]) assert.throws(() => parseNotificationDraft(p, 'SYN-ntf'));
});
test('draft parser refuses contradictory approval promotion but retains explicit review-required state', () => {
  const v = { ...value(), status: 'draft_approved_not_sent', approval_integrity: 'recorded_metadata_matches', approved_by: 'SYN-reviewer', approved_at: '2026-11-29T12:00:00.000Z', approved_draft_sha256: 'a'.repeat(64), approval_receipt_sha256: 'b'.repeat(64) };
  assert(parseNotificationDraft(v, 'SYN-ntf'));
  for (const patch of [{ approved_by: null }, { approved_at: 'bad' }, { approved_draft_sha256: 'b'.repeat(64) }, { approval_receipt_sha256: undefined }, { wording_warnings: ['fraud'] }, { status: 'draft_requires_human_approval' }, { approval_integrity: 'not_recorded' }]) assert.throws(() => parseNotificationDraft({ ...v, ...patch }, 'SYN-ntf'));
  assert(parseNotificationDraft({ ...v, approval_integrity: 'review_required' }, 'SYN-ntf'));
});
test('draft review starts empty and never offers delivery, sample records or automatic approval', () => {
  const html = renderToStaticMarkup(React.createElement(NotificationDraftReview, { role: 'head_of_forensics' }));
  for (const text of ['Read notification draft', 'independent notification API ID', 'never sends', 'not a claim decision', 'Signed-in identity']) assert(html.includes(text));
  for (const text of ['Notification draft snapshot', 'type="checkbox"', 'Record wording approval — do not send', 'SYN-ntf']) assert(!html.includes(text));
});
