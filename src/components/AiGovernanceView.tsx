import React from 'react';
import { Download, ShieldCheck } from 'lucide-react';
import { personal_data_local_only_proven, offline_field_capture_complete, sdk_human_approval_integrated } from '../../docs/delivery/ai-call-inventory.json';
import { AI_CONTROLS, AI_REGISTER, AI_TRAINING, openItems } from '../lib/engine/aiRegister';

const OPEN = openItems({ personal_data_local_only_proven, offline_field_capture_complete, sdk_human_approval_integrated });

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));

export function governancePackHtml(date = new Date()): string {
  const rows = AI_REGISTER.map((u) => `<tr><td><b>${esc(u.name)}</b>${u.in_product ? '' : '<br><i>Not in the product</i>'}</td><td>${esc(u.what)}<br><small>${esc(u.technique)}</small></td><td>${esc(u.where_it_runs)}</td><td>${esc(u.data)}</td><td>${esc(u.who_decides)}</td><td>${esc(u.checks)}</td></tr>`).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>ClaimTrace AI governance pack</title>
<style>body{font-family:system-ui,sans-serif;color:#1d2433;max-width:1100px;margin:32px auto;padding:0 24px;line-height:1.45}h1{margin-bottom:4px}h2{margin-top:28px}table{border-collapse:collapse;width:100%;font-size:13px}td,th{border:1px solid #c9ced8;padding:6px 8px;vertical-align:top;text-align:left}th{background:#eef1f5}.sig td{height:28px}small{color:#5b6475}</style></head><body>
<h1>ClaimTrace AI governance pack</h1><p>Prepared ${esc(date.toLocaleDateString('en-ZA'))}. ClaimTrace gives leads; people decide. This pack lists every place automated scoring or a model is used.</p>
<h2>1. Where AI is used</h2><table><thead><tr><th>Use</th><th>What it does</th><th>Where it runs</th><th>Data it sees</th><th>Who decides</th><th>How it is checked</th></tr></thead><tbody>${rows}</tbody></table>
<h2>2. Controls</h2><ul>${AI_CONTROLS.map((c) => `<li><b>${esc(c.title)}.</b> ${esc(c.text)}</li>`).join('')}</ul>
<h2>3. Still open</h2><ul>${OPEN.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
<h2>4. Staff training record</h2><p>Each person reads the five points with their team lead and signs.</p><ol>${AI_TRAINING.map((t) => `<li><b>${esc(t.title)}.</b> ${esc(t.text)}</li>`).join('')}</ol>
<table class="sig"><thead><tr><th>Name</th><th>Role</th><th>Date</th><th>Signature</th><th>Team lead</th></tr></thead><tbody>${'<tr><td></td><td></td><td></td><td></td><td></td></tr>'.repeat(8)}</tbody></table>
</body></html>`;
}

function download() {
  const url = URL.createObjectURL(new Blob([governancePackHtml()], { type: 'text/html' }));
  const a = document.createElement('a');
  a.href = url; a.download = 'claimtrace-ai-governance-pack.html'; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function AiGovernanceView() {
  const [open, setOpen] = React.useState(AI_REGISTER[0].id);
  return (
    <section className="ag" aria-label="AI governance">
      <div className="ag-head">
        <p><ShieldCheck size={18} aria-hidden /> ClaimTrace gives leads; people decide. Nothing here declines, delays or pays a claim.</p>
        <button type="button" className="ct-btn ct-btn-primary" onClick={download} data-testid="ag-download"><Download size={16} aria-hidden /> Download pack</button>
      </div>

      <h2>Where AI is used</h2>
      <ul className="ag-list" data-testid="ag-register">
        {AI_REGISTER.map((u) => (
          <li key={u.id} className={open === u.id ? 'on' : ''}>
            <button type="button" className="ag-row" aria-expanded={open === u.id} onClick={() => setOpen(open === u.id ? '' : u.id)}>
              <b>{u.name}</b><span>{u.what}</span>{!u.in_product && <em className="ag-tag">Not in the product</em>}
            </button>
            {open === u.id && (
              <dl className="ag-detail">
                <dt>How</dt><dd>{u.technique}</dd>
                <dt>Where it runs</dt><dd>{u.where_it_runs}</dd>
                <dt>Data it sees</dt><dd>{u.data}</dd>
                <dt>Who decides</dt><dd>{u.who_decides}</dd>
                <dt>How it is checked</dt><dd>{u.checks}</dd>
              </dl>
            )}
          </li>
        ))}
      </ul>

      <h2>Controls</h2>
      <div className="ag-controls">
        {AI_CONTROLS.map((c) => <div key={c.title} className="ag-control"><b>{c.title}</b><p>{c.text}</p></div>)}
      </div>

      <h2>Still open</h2>
      <ul className="ag-open" data-testid="ag-open">{OPEN.map((t) => <li key={t}>{t}</li>)}</ul>

      <h2>Staff training</h2>
      <p className="ag-muted">Five points every user reads with their team lead. The downloaded pack has a sign-off sheet.</p>
      <ol className="ag-training">{AI_TRAINING.map((t) => <li key={t.id}><b>{t.title}</b><span>{t.text}</span></li>)}</ol>
    </section>
  );
}
