import React from 'react';
import * as d3 from 'd3';
import type {Entity, Link} from '../../server/syntheticGraph';

type SimNode = d3.SimulationNodeDatum & Entity;
type SimLink = d3.SimulationLinkDatum<SimNode> & Link;

const TYPE_COLORS: Record<string, string> = {
  person: '#087863',
  policy: '#1d6fb8',
  claim: '#b0561d',
  bank_account: '#6d4fa8',
  phone: '#6d4fa8',
  device: '#6d4fa8',
  address: '#6d4fa8',
  agent: '#8a6d1d',
  funeral_parlour: '#8a6d1d',
  doctor: '#8a6d1d',
  document: '#5a6771',
};

// Breadth-first neighborhood ids within `hops` of the selected entity.
function neighborhood(edges: Link[], start: string, hops: number): Set<string> {
  const seen = new Set([start]);
  let frontier = [start];
  for (let h = 0; h < hops; h++) {
    const next: string[] = [];
    for (const e of edges) {
      if (frontier.includes(e.source) && !seen.has(e.target)) { seen.add(e.target); next.push(e.target); }
      if (frontier.includes(e.target) && !seen.has(e.source)) { seen.add(e.source); next.push(e.source); }
    }
    frontier = next;
  }
  return seen;
}

export function ForceGraph(props: {
  nodes: Entity[];
  edges: Link[];
  selection: string;
  hops: number; // 0 = full graph
  flaggedIds: Set<string>;
  onSelect: (id: string) => void;
}) {
  const {nodes, edges, selection, hops, flaggedIds, onSelect} = props;
  const ref = React.useRef<SVGSVGElement | null>(null);

  React.useEffect(() => {
    const svgEl = ref.current;
    if (!svgEl) return;
    const width = svgEl.clientWidth || 360;
    const height = 430;

    const visibleIds = hops > 0 ? neighborhood(edges, selection, hops) : new Set(nodes.map(n => n.id));
    const simNodes: SimNode[] = nodes.filter(n => visibleIds.has(n.id)).map(n => ({...n}));
    const simLinks: SimLink[] = edges
      .filter(e => visibleIds.has(e.source) && visibleIds.has(e.target))
      .map(e => ({...e}));

    const svg = d3.select(svgEl);
    svg.selectAll('*').remove();
    svg.attr('viewBox', `0 0 ${width} ${height}`);

    const root = svg.append('g');
    svg.call(
      d3.zoom<SVGSVGElement, unknown>()
        .scaleExtent([0.4, 3])
        .on('zoom', (ev) => root.attr('transform', ev.transform.toString()))
    );

    const simulation = d3.forceSimulation<SimNode>(simNodes)
      .force('link', d3.forceLink<SimNode, SimLink>(simLinks).id(d => d.id).distance(90))
      .force('charge', d3.forceManyBody().strength(-220))
      .force('center', d3.forceCenter(width / 2, height / 2))
      .force('collide', d3.forceCollide(34));

    const link = root.append('g')
      .selectAll('line')
      .data(simLinks)
      .join('line')
      .attr('stroke', '#8bbdaf')
      .attr('stroke-width', 1.5)
      .attr('opacity', 0.8);

    const node = root.append('g')
      .selectAll<SVGGElement, SimNode>('g')
      .data(simNodes)
      .join('g')
      .attr('cursor', 'pointer')
      .on('click', (_ev, d) => onSelect(d.id))
      .call(
        d3.drag<SVGGElement, SimNode>()
          .on('start', (ev, d) => { if (!ev.active) simulation.alphaTarget(0.3).restart(); d.fx = d.x; d.fy = d.y; })
          .on('drag', (ev, d) => { d.fx = ev.x; d.fy = ev.y; })
          .on('end', (ev, d) => { if (!ev.active) simulation.alphaTarget(0); d.fx = null; d.fy = null; })
      );

    node.append('circle')
      .attr('r', d => (d.id === selection ? 26 : 20))
      .attr('fill', d => TYPE_COLORS[d.type] || '#5a6771')
      .attr('stroke', d => (flaggedIds.has(d.id) ? '#c0392b' : d.id === selection ? '#123c32' : '#ffffff'))
      .attr('stroke-width', d => (flaggedIds.has(d.id) ? 3.5 : d.id === selection ? 3 : 1.5));

    node.append('text')
      .attr('text-anchor', 'middle')
      .attr('y', d => (d.id === selection ? 40 : 32))
      .attr('font-size', 11)
      .attr('fill', 'currentColor')
      .text(d => d.id);

    node.append('title').text(d => `${d.id} · ${d.label} · ${d.type.replaceAll('_', ' ')}${flaggedIds.has(d.id) ? ' · in investigation leads' : ''}`);

    simulation.on('tick', () => {
      link
        .attr('x1', d => (d.source as SimNode).x ?? 0)
        .attr('y1', d => (d.source as SimNode).y ?? 0)
        .attr('x2', d => (d.target as SimNode).x ?? 0)
        .attr('y2', d => (d.target as SimNode).y ?? 0);
      node.attr('transform', d => `translate(${d.x ?? 0},${d.y ?? 0})`);
    });

    return () => { simulation.stop(); };
  }, [nodes, edges, selection, hops, flaggedIds, onSelect]);

  return (
    <svg
      ref={ref}
      role="img"
      aria-label={hops > 0 ? `Force-directed graph, ${hops} hop${hops > 1 ? 's' : ''} around ${selection}` : 'Force-directed graph of all fictional entities'}
      style={{width: '100%', height: 430, touchAction: 'none', display: 'block'}}
    />
  );
}
