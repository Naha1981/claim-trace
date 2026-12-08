// Bot builder: insurers compose their own bots from reviewed tools.
// Approval floors are fixed by the contract; there is no full-access level.
import React from 'react';
import type { ApprovalMode, BrowserStep, ToolId } from '../../lib/agent/taskContract';
import type { CustomBot, CustomBotSpec } from '../../lib/agent/customBots';
import { Chip, when, type Overview } from './useAgentOps';
import { ROLE_LABELS } from '../../utils/format';
import type { RoleId } from '../../lib/engine/types';

const LENSES: Array<[string, string]> = [
  ['investigator_lead', 'Lead investigator'], ['claims_sla_coordinator', 'Deadlines'], ['document_evidence_analyst', 'Documents'],
  ['entity_geospatial_analyst', 'People and places'], ['network_payout_analyst', 'Payments'], ['tool_integration_auditor', 'Systems'],
];
const EMPTY: CustomBotSpec = { name: '', purpose: '', instructions: '', tools: ['claim_brief'], approval_mode: 'auto_read_only', roles_allowed: ['head_of_forensics'], lens: 'investigator_lead' };

export function BotBuilder({ ov, busy, post, onRun }: {
  ov: Overview; busy: boolean; post: <T>(path: string, body: unknown) => Promise<T | null>; onRun: (agentId: string) => void;
}) {
  const [spec, setSpec] = React.useState<CustomBotSpec>(EMPTY);
  const [open, setOpen] = React.useState(false);
  const bots = ov.agents.filter((a) => a.agent_kind === 'custom_bot').map((a) => a.bot!).filter(Boolean);
  const set = <K extends keyof CustomBotSpec>(k: K, v: CustomBotSpec[K]) => setSpec((s) => ({ ...s, [k]: v }));
  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const acts = spec.tools.some((t) => ov.tool_catalog.find((c) => c.id === t)?.effect !== 'read_only');
  const create = async () => {
    const body: Record<string, unknown> = { ...spec };
    if (!spec.tools.includes('browser_fill')) delete body.playbook;
    const out = await post<{ bot: CustomBot }>('/bots', body);
    if (out) { setSpec(EMPTY); setOpen(false); }
  };
  return (
    <div className="ao">
      <section className="ao-card" aria-label="Start from a template">
        <h3>Build a bot for your team</h3>
        <p className="ao-sub">Pick a template or start blank. Bots use reviewed tools only and never submit, send, pay or decide.</p>
        <div className="ao-grid2">
          {ov.templates.map((t) => (
            <button key={t.key} className="ao-check" style={{ flexDirection: 'column', alignItems: 'flex-start', textAlign: 'left' }} disabled={!ov.can_build_bots}
              onClick={() => { setSpec({ ...t.spec }); setOpen(true); }} data-testid={`ao-template-${t.key}`}>
              <strong>{t.spec.name}</strong><span className="ao-muted">{t.spec.purpose}</span>
            </button>
          ))}
        </div>
        <div className="ao-actions" style={{ marginTop: 12 }}>
          <button className="ao-btn ghost" disabled={!ov.can_build_bots} onClick={() => { setSpec(EMPTY); setOpen(true); }}>Start blank</button>
          {!ov.can_build_bots && <span className="ao-muted">Head of Forensics or Compliance builds bots.</span>}
        </div>
      </section>

      {open && ov.can_build_bots && (
        <section className="ao-card" aria-label="Bot details" data-testid="ao-bot-form">
          <h3>Bot details</h3>
          <div className="ao-form">
            <label>Name<input value={spec.name} maxLength={60} onChange={(e) => set('name', e.target.value)} data-testid="ao-bot-name" /></label>
            <label>Rules it applies<select value={spec.lens} onChange={(e) => set('lens', e.target.value as CustomBotSpec['lens'])}>{LENSES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
            <label className="full">Purpose<input value={spec.purpose} maxLength={280} onChange={(e) => set('purpose', e.target.value)} data-testid="ao-bot-purpose" /></label>
            <label className="full">Instructions (optional)<textarea value={spec.instructions} maxLength={2000} onChange={(e) => set('instructions', e.target.value)} /></label>
            <div className="full"><span className="ao-muted">Tools (up to 4)</span>
              <div className="ao-checks" style={{ marginTop: 6 }}>{ov.tool_catalog.map((t) => (
                <label key={t.id} className="ao-check" data-on={spec.tools.includes(t.id)} title={t.summary}>
                  <input type="checkbox" checked={spec.tools.includes(t.id)} onChange={() => set('tools', toggle<ToolId>(spec.tools, t.id))} />{t.label}
                  {t.effect !== 'read_only' && <span className="ao-chip warn">Needs OK</span>}
                </label>
              ))}</div>
            </div>
            <label>Approval<select value={spec.approval_mode} onChange={(e) => set('approval_mode', e.target.value as ApprovalMode)}>
              <option value="auto_read_only">Read-only runs freely</option><option value="ask_every_step">Ask before every task</option>
            </select></label>
            <div><span className="ao-muted">Who may run it</span>
              <div className="ao-checks" style={{ marginTop: 6 }}>{(Object.keys(ROLE_LABELS) as RoleId[]).map((r) => (
                <label key={r} className="ao-check" data-on={spec.roles_allowed.includes(r)}><input type="checkbox" checked={spec.roles_allowed.includes(r)} onChange={() => set('roles_allowed', toggle(spec.roles_allowed, r))} />{ROLE_LABELS[r]}</label>
              ))}</div>
            </div>
            {spec.tools.includes('browser_fill') && (
              <div className="full ao-note">
                <strong>Browser playbook</strong>
                <ol className="ao-steps" style={{ marginTop: 6 }}>{(spec.playbook ?? defaultSteps).map((s, i) => <li key={i}>{s.action.replace(/_/g, ' ')}: {s.target}</li>)}</ol>
                <p className="ao-muted" style={{ margin: '6px 0 0' }}>Steps use visible field names. The last step always stops before submit.</p>
              </div>
            )}
          </div>
          {acts && <p className="ao-muted">This bot drafts, fills forms or requests OSINT, so a second person must activate it.</p>}
          <div className="ao-actions" style={{ marginTop: 12 }}>
            <button className="ao-btn" disabled={busy || !spec.name.trim() || !spec.purpose.trim() || !spec.tools.length} onClick={create} data-testid="ao-bot-create">Create bot</button>
            <button className="ao-btn ghost" onClick={() => setOpen(false)}>Cancel</button>
          </div>
        </section>
      )}

      <section className="ao-card" aria-label="Your bots">
        <h3>Your bots</h3>
        {bots.length === 0 ? <p className="ao-sub" style={{ margin: 0 }}>No bots yet.</p> : (
          <div className="ao-scroll"><table className="ao-table" data-testid="ao-bots">
            <thead><tr><th>Bot</th><th>Tools</th><th>Status</th><th>Updated</th><th /></tr></thead>
            <tbody>{bots.map((b) => (
              <tr key={b.id}>
                <td><strong>{b.name}</strong><div className="ao-muted">{b.purpose}</div></td>
                <td className="ao-muted">{b.tools.map((t) => ov.tool_catalog.find((c) => c.id === t)?.label ?? t).join(', ')}</td>
                <td><Chip status={b.status} /></td>
                <td className="ao-muted">{when(b.updated_at)} · v{b.version}</td>
                <td><div className="ao-actions">
                  {b.status === 'active' && b.roles_allowed.includes(ov.actor_role) && <button className="ao-btn ghost" onClick={() => onRun(b.id)}>Run</button>}
                  {ov.can_build_bots && b.status !== 'active' && <button className="ao-btn" disabled={busy} onClick={() => post(`/bots/${b.id}/status`, { status: 'active' })} data-testid="ao-bot-activate">Activate</button>}
                  {ov.can_build_bots && b.status === 'active' && <button className="ao-btn ghost" disabled={busy} onClick={() => post(`/bots/${b.id}/status`, { status: 'paused' })}>Pause</button>}
                </div></td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </section>
    </div>
  );
}

const defaultSteps: BrowserStep[] = [
  { action: 'open', target: 'Register public search page' }, { action: 'find', target: 'Search field' },
  { action: 'fill', target: 'Search field', value_from: 'query' }, { action: 'capture', target: 'Filled form screenshot' },
  { action: 'stop_before_submit', target: 'Search button (not pressed)' },
];
