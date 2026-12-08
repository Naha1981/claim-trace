import React from 'react';
import { BarChart3, Bot, Crown, FileText, Folder, Globe, Mail, MapPin, Scale, Search, ShieldCheck, Smartphone, User } from 'lucide-react';
import { agentFor, initialsOf, type AgentIconKey, type AgentIdentity } from '../../lib/agent/agentIdentity';

const GLYPH: Record<Exclude<AgentIconKey, 'rand'>, React.ComponentType<{ size?: number; strokeWidth?: number; 'aria-hidden'?: boolean }>> = {
  search: Search, folder: Folder, crown: Crown, robot: Bot, person: User, pin: MapPin, scales: Scale, globe: Globe, mail: Mail, file: FileText, shield: ShieldCheck, bars: BarChart3, phone: Smartphone,
};

/** Round coloured agent icon. Pass an agent id, or any agent/task name. */
export function AgentIcon({ agent, size = 40, label, ring = false }: { agent: string | AgentIdentity; size?: number; label?: string; ring?: boolean }) {
  const a = typeof agent === 'string' ? agentFor(agent) : agent;
  const g = Math.round(size * 0.45);
  const Glyph = a.icon === 'rand' ? null : GLYPH[a.icon];
  return (
    <span
      className={`ct-agent-icon${ring ? ' is-ring' : ''}`}
      style={{ width: size, height: size, background: a.color, ['--ct-agent' as string]: a.color }}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      data-agent={a.id}
    >
      {Glyph ? <Glyph size={g} strokeWidth={2.2} aria-hidden /> : <span className="ct-agent-rand" style={{ fontSize: Math.round(size * 0.42) }}>R</span>}
    </span>
  );
}

/** Round initials avatar for a person. */
export function PersonAvatar({ name, size = 40, color = '#2F6FE4' }: { name: string; size?: number; color?: string }) {
  return (
    <span className="ct-person-avatar" style={{ width: size, height: size, background: color, fontSize: Math.round(size * 0.36) }} aria-hidden>
      {initialsOf(name)}
    </span>
  );
}

const PERSON_COLORS = ['#2F6FE4', '#0E9AAE', '#7C5CD6', '#1E8A55', '#C2410C', '#BE185D'];
export function personColor(name: string): string {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PERSON_COLORS[h % PERSON_COLORS.length];
}
