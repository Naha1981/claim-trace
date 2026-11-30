// Sample connector panels. Fictional feeds, read-only scope, every outward action needs a human approval.
export interface Item { id: string; title: string; claim: string; claimant: string; policy: string; broker: string; agent: string; text: string; attachment?: string }
export interface Connector { key: string; name: string; via: string; scope: string; gated: string; items: Item[] }
const base = { claim: 'CLM-2026-00887', claimant: 'Sample Claimant One', policy: 'POL-SYN-4411', broker: 'Sample Broker Co', agent: 'AGT-001' };
const mk = (key: string, name: string, via: string, scope: string, gated: string, rows: [string, string, string?][]): Connector => ({ key, name, via, scope, gated, items: rows.map(([title, text, attachment], i) => ({ id: `${key}-${i + 1}`, title, text, attachment, ...base })) });
export const CONNECTORS: Connector[] = [
  mk('gmail', 'Gmail', 'Composio (sample feed)', 'read-only: search and read threads', 'Send reply', [['Re: claim CLM-2026-00887 documents', 'Broker sent the death certificate and a bank letter.', 'bank-letter-sample.pdf bytes'], ['Proposer asks for status', 'Third-party proposer asks why payout is not done yet.']]),
  mk('calendar', 'Google Calendar', 'Composio (sample feed)', 'read-only: list events', 'Create event', [['Call with broker, 2 Nov', 'Meeting link and 3 attendees listed. Held 1 day before the claim.']]),
  mk('whatsapp', 'WhatsApp', 'Composio (sample feed)', 'read-only: chats shared with the investigator', 'Send reply', [['Family group note', 'Relative says the claimant moved house in October.']]),
  mk('drive', 'Google Drive', 'Composio (sample feed)', 'read-only: files in the claim folder', 'Share file', [['Claim pack folder', 'Contains the death certificate scan and the bank letter.', 'death-certificate-sample.pdf bytes']]),
  mk('slack', 'Slack', 'Composio (sample feed)', 'read-only: SIM and SIU channels', 'Post message', [['#siu-review thread', 'Investigator notes a SIM swap 40 hours before the bank change.']]),
  mk('teams', 'Microsoft Teams', 'Composio (sample feed)', 'read-only: investigation threads', 'Post message', [['Investigation thread', 'Manager asks for the account verification result.']]),
  mk('outlook', 'Outlook', 'Composio (sample feed)', 'read-only: mail and calendar', 'Send reply or create event', [['Mail from underwriter', 'Cover was raised 21 days before the event.'], ['Calendar: review meeting', 'Review set for 3 Nov.']]),
  mk('onedrive', 'OneDrive', 'Composio (sample feed)', 'read-only: files', 'Share file', [['Underwriting file', 'Application form with a third-party proposer.', 'application-sample.pdf bytes']]),
  mk('salesforce', 'Salesforce', 'Composio (sample feed)', 'read-only: broker, policy, claim, commission, complaint records', 'Update record', [['Broker record', 'Commission paid on 6 new policies in 30 days.'], ['Complaint record', 'No complaints on file.']]),
  mk('hubspot', 'HubSpot', 'Composio (sample feed)', 'read-only: contacts and deals', 'Update record', [['Contact record', 'Broker contact last logged a call on 28 Oct.']]),
  mk('jira', 'Jira', 'Composio (sample feed)', 'read-only: investigation project', 'Create task', [['SIU-12 Verify bank account', 'Open, unassigned, no due date.']]),
  mk('trello', 'Trello', 'Composio (sample feed)', 'read-only: investigation board', 'Create card', [['Card: duplicate fingerprint', 'Same document hash seen on another claim.']]),
  mk('notion', 'Notion', 'Composio (sample feed)', 'read-only: investigator briefs', 'Share brief', [['Investigator brief draft', 'Lists the leads and the innocent explanations to rule out.']]),
];
export function search(c: Connector, q: string): Item[] {
  const s = q.trim().toLowerCase(); if (!s) return c.items;
  return c.items.filter(i => [i.claim, i.claimant, i.policy, i.broker, i.agent, i.title, i.text].some(f => f.toLowerCase().includes(s)));
}
export async function sha256(text: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(d)).map(b => b.toString(16).padStart(2, '0')).join('');
}
export const INNOCENT = ['Family members often share a phone or move house.', 'Brokers legitimately send documents on a customer\'s behalf.', 'A recent SIM swap can follow a lost or stolen phone.'];
export interface Draft { id: number; connector: string; action: string; status: 'awaiting approval' | 'approved (sample only, nothing sent)' | 'rejected' }
export function correlate(keys: string[]): { sources: string[]; lines: string[]; recommendation: string } {
  const picked = CONNECTORS.filter(c => keys.includes(c.key));
  return { sources: picked.map(c => c.name), lines: picked.flatMap(c => c.items.map(i => `${c.name}: ${i.title} (${i.claim})`)), recommendation: picked.length ? 'Human review recommended. These are leads only. Rule out the innocent explanations first. Nothing is sent, held or rejected automatically.' : 'Pick at least one source.' };
}
