/** Client side of "Post to Slack": formats the message and calls our relay. The webhook address is a secret. */
import { actionsToText, type MeetingResult } from './meetingActions';

type StoreLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const KEY = 'claimtrace-slack-webhook-v1';

export function loadWebhook(storage?: StoreLike): string { try { return (storage ?? window.localStorage).getItem(KEY) ?? ''; } catch { return ''; } }
export function saveWebhook(url: string, storage?: StoreLike): void { try { (storage ?? window.localStorage).setItem(KEY, url.trim()); } catch { /* blocked storage: not remembered */ } }
export function forgetWebhook(storage?: StoreLike): void { try { (storage ?? window.localStorage).removeItem(KEY); } catch { /* nothing to forget */ } }

export function slackMessage(r: MeetingResult): string {
  return ('ClaimTrace meeting action points (fictional test data, a person must check them)\n' + actionsToText(r)).slice(0, 3000);
}

export async function postToSlack(webhookUrl: string, text: string, approved: boolean, fetchImpl: typeof fetch = fetch): Promise<{ ok: boolean; message: string }> {
  if (!approved) return { ok: false, message: 'Tick the approval first. Nothing is sent without it.' };
  const url = webhookUrl.trim(); if (url.length < 10) return { ok: false, message: 'Paste your Slack incoming-webhook address first.' };
  try {
    const r = await fetchImpl('/api/slack-relay', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ webhook_url: url, text, approved: true }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return { ok: false, message: String(j.error || 'The post failed. Nothing was posted.') };
    return { ok: true, message: `Posted. Slack replied "${String(j.slack_reply ?? 'ok')}" (status ${j.slack_status}).` };
  } catch { return { ok: false, message: 'Could not reach the server. Nothing was posted.' }; }
}
