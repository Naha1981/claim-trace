/** Application-owned constrained A2UI 1.0 receiver, NOT the upstream renderer.
 * Layout only. The host owns current case/data, disclaimers, navigation and all
 * authority. No generic A2UI functions/actions/bindings/remote catalog loading. */
export const INVESTIGATION_CATALOG = 'claimtrace:investigation-readonly-v1';
export const INVESTIGATION_PANELS = ['overview', 'explanation', 'comparison', 'relationships', 'recovery'] as const;
export type InvestigationPanel = typeof INVESTIGATION_PANELS[number];
const panel = (v: unknown): v is InvestigationPanel => typeof v === 'string' && (INVESTIGATION_PANELS as readonly string[]).includes(v);
function exact(v: unknown, keys: string[]): asserts v is Record<string, unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v) || Object.keys(v).sort().join('|') !== [...keys].sort().join('|')) throw Error('Unsupported investigation layout');
}
function unique(v: unknown): asserts v is string[] { if (!Array.isArray(v) || v.some(x => typeof x !== 'string') || new Set(v).size !== v.length) throw Error('Invalid panel list'); }
/** Accept wire text only: parsing precedes every inspection; no getters or
 * executable objects. Reject unsupported envelope/props, not silently ignore. */
export function readInvestigationSurface(wire: string, expectedSurfaceId: string): InvestigationPanel[] {
  if (typeof wire !== 'string' || new TextEncoder().encode(wire).byteLength > 8192 || !/^ct-investigation-[A-Za-z0-9_-]{1,64}$/.test(expectedSurfaceId)) throw Error('Investigation layout exceeds policy');
  const m: unknown = JSON.parse(wire); exact(m, ['version', 'createSurface']);
  if (m.version !== '1.0') throw Error('Unsupported A2UI version');
  const s = m.createSurface; exact(s, ['surfaceId', 'catalogId', 'sendDataModel', 'components']);
  if (s.surfaceId !== expectedSurfaceId || s.catalogId !== INVESTIGATION_CATALOG || s.sendDataModel !== false) throw Error('Surface binding refused');
  if (!Array.isArray(s.components) || s.components.length < 2 || s.components.length > 6) throw Error('Invalid component count');
  const [root, ...components] = s.components; exact(root, ['id', 'component', 'children']); unique(root.children);
  if (root.id !== 'root' || root.component !== 'CTStack' || root.children.length !== components.length || root.children[0] !== 'overview') throw Error('Invalid root');
  const ids = components.map(c => { exact(c, ['id', 'component', 'panel']); if (!panel(c.panel) || c.id !== c.panel || c.component !== 'CTPanel') throw Error('Unsupported component'); return c.panel; });
  if (new Set(ids).size !== ids.length || root.children.some((id, i) => id !== ids[i])) throw Error('Invalid component tree');
  return [...ids];
}
export function investigationSurfaceMessage(surfaceId: string, panels: readonly InvestigationPanel[]): string {
  const wire = JSON.stringify({ version: '1.0', createSurface: { surfaceId, catalogId: INVESTIGATION_CATALOG, sendDataModel: false,
    components: [{ id: 'root', component: 'CTStack', children: [...panels] }, ...panels.map(panel => ({ id: panel, component: 'CTPanel', panel }))] } });
  readInvestigationSurface(wire, surfaceId); return wire;
}
/** Deterministic local keyword planner, NOT an AI/model response or adjudicator.
 * Question text is neither saved nor sent to a server/model. */
export function planInvestigationPanels(question: string): InvestigationPanel[] {
  if (typeof question !== 'string' || question.length > 600) throw Error('Keep the layout request within 600 characters');
  const q = question.toLowerCase(); const selected = new Set<InvestigationPanel>(['overview']);
  if (/why|flag|reason|explain|confidence|risk/.test(q)) selected.add('explanation');
  if (/document|compare|conflict|name|date|identity/.test(q)) selected.add('comparison');
  if (/relationship|network|graph|beneficiar|entit|bank account/.test(q)) selected.add('relationships');
  if (/recover|money|finance|payment|cash|protect/.test(q)) selected.add('recovery');
  return selected.size === 1 ? [...INVESTIGATION_PANELS] : [...INVESTIGATION_PANELS].filter(p => selected.has(p));
}
