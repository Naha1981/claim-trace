import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SEARCH_TOOLS, allowlistIsReadOnly, checkQuery, firstObjectArray, normaliseResults, RateLimiter } from './composioSearch';

test('allowlist holds only read-only search slugs', () => {
  assert.equal(allowlistIsReadOnly(), true);
  assert.deepEqual(Object.values(SEARCH_TOOLS).map((t) => t.slug).sort(), [
    'GMAIL_FETCH_EMAILS', 'GOOGLECALENDAR_FIND_EVENT', 'GOOGLEDRIVE_FIND_FILE', 'NOTION_SEARCH_NOTION_PAGE', 'OUTLOOK_SEARCH_MESSAGES', 'SLACK_SEARCH_MESSAGES',
  ]);
  // The guard itself catches a write slug.
  assert.equal(allowlistIsReadOnly({ x: { toolkit: 'gmail', slug: 'GMAIL_SEND_EMAIL', label: 'x', args: () => ({}) } }), false);
  assert.equal(allowlistIsReadOnly({ x: { toolkit: 'slack', slug: 'SLACK_CHAT_POST_MESSAGE', label: 'x', args: () => ({}) } }), false);
});

test('tool arguments: gmail never asks for full payloads; outlook size capped at 25', () => {
  assert.deepEqual(SEARCH_TOOLS.gmail.args('CLM-1', 5), { query: 'CLM-1', max_results: 5, verbose: false, include_payload: false });
  assert.equal((SEARCH_TOOLS.outlook.args('x', 99) as any).size, 25);
  assert.deepEqual(SEARCH_TOOLS.googledrive.args('claim pack', 5), { q: 'claim pack' });
});

test('checkQuery refuses ID numbers and account-sized numbers but allows claim refs and SA phones', () => {
  assert.deepEqual(checkQuery('CLM-2026-00887'), { ok: true, query: 'CLM-2026-00887' });
  assert.deepEqual(checkQuery('  Sample   Broker\nCo '), { ok: true, query: 'Sample Broker Co' });
  assert.equal(checkQuery('0821234567').ok, true);
  assert.equal(checkQuery('+27 82 123 4567').ok, true);
  assert.deepEqual(checkQuery('6001015009088'), { ok: false, error: 'QUERY_HAS_ID_OR_ACCOUNT_NUMBER' });
  assert.deepEqual(checkQuery('ID 600101 5009 089'), { ok: false, error: 'QUERY_HAS_ID_OR_ACCOUNT_NUMBER' });
  assert.deepEqual(checkQuery('acc 62123456789'), { ok: false, error: 'QUERY_HAS_ID_OR_ACCOUNT_NUMBER' });
  assert.deepEqual(checkQuery('4111-1111-1111-1111'), { ok: false, error: 'QUERY_HAS_ID_OR_ACCOUNT_NUMBER' });
  assert.deepEqual(checkQuery(''), { ok: false, error: 'QUERY_REQUIRED' });
  assert.deepEqual(checkQuery(42), { ok: false, error: 'QUERY_REQUIRED' });
  assert.deepEqual(checkQuery('x'.repeat(201)), { ok: false, error: 'QUERY_TOO_LONG' });
});

test('normalise gmail: short text, safe link, attachment count', () => {
  const data = { messages: [{ subject: 'Re: CLM-1', messageText: '<p>Hello&nbsp;there</p> ' + 'x'.repeat(800), sender: 'broker@example.com', messageTimestamp: '2026-11-01T10:00:00Z', display_url: 'https://mail.google.com/mail/u/0/#all/abc', attachmentList: [{}, {}] }] };
  const [r] = normaliseResults('gmail', data);
  assert.equal(r.title, 'Re: CLM-1');
  assert.ok(r.text.startsWith('Hello there'));
  assert.ok(r.text.length <= 500);
  assert.equal(r.link, 'https://mail.google.com/mail/u/0/#all/abc');
  assert.equal(r.attachments, 2);
  assert.equal(r.from, 'broker@example.com');
});

test('normalise drops javascript: links and finds nested arrays (Slack matches, Notion results)', () => {
  const slack = { messages: { matches: [{ text: 'SIM swap note', permalink: 'javascript:alert(1)', username: 'siu', ts: '1700000000.1' }] } };
  const [s] = normaliseResults('slack', slack);
  assert.equal(s.text, 'SIM swap note');
  assert.equal(s.link, undefined);
  const notion = { response_data: { results: [{ url: 'https://www.notion.so/p1', last_edited_time: '2026-11-02', properties: { Name: { type: 'title', title: [{ plain_text: 'Brief ' }, { plain_text: 'CLM-1' }] } } }] } };
  const [n] = normaliseResults('notion', notion);
  assert.equal(n.title, 'Brief CLM-1');
  assert.equal(n.link, 'https://www.notion.so/p1');
});

test('normalise caps the number of rows and copes with empty data', () => {
  const many = { files: Array.from({ length: 30 }, (_, i) => ({ name: `f${i}`, webViewLink: 'https://drive.google.com/x' })) };
  assert.equal(normaliseResults('googledrive', many, 10).length, 10);
  assert.deepEqual(normaliseResults('gmail', null), []);
  assert.deepEqual(firstObjectArray({ a: { b: { c: { d: { e: { f: [{ x: 1 }] } } } } } }), []); // too deep
});

test('rate limiter: 20 per minute per user', () => {
  const l = new RateLimiter(20, 60_000);
  for (let i = 0; i < 20; i++) assert.equal(l.allow('u', 1000), true);
  assert.equal(l.allow('u', 1000), false);
  assert.equal(l.allow('other', 1000), true);
  assert.equal(l.allow('u', 61_001), true);
});
