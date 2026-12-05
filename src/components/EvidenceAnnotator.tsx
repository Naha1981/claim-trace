// Evidence annotation workspace (Fabric.js).
// Draw on a COPY of an evidence image: pen, highlight, arrow, rectangle, text.
// Drafts save to this browser only (localStorage). Nothing here seals, uploads
// or changes evidence: the Vault original is untouched and a person decides.
import React from 'react';
import { Canvas, FabricImage, Rect, IText, Line, Triangle, PencilBrush } from 'fabric';

type Tool = 'select' | 'pen' | 'highlight' | 'arrow' | 'rect' | 'text';
type Draft = { id: string; caseRef: string; savedAt: string; objects: number; json: string };

const DRAFTS_KEY = 'ct-annotate-drafts';
const COLORS = ['#c0392b', '#d97706', '#1d4ed8', '#047857', '#111827'];
const CANVAS_W = 340;
const CANVAS_H = 430;

function loadDrafts(): Draft[] {
  try { return JSON.parse(localStorage.getItem(DRAFTS_KEY) || '[]'); } catch { return []; }
}

function makeSampleImage(): string {
  const c = document.createElement('canvas');
  c.width = 640; c.height = 800;
  const x = c.getContext('2d')!;
  x.fillStyle = '#ffffff'; x.fillRect(0, 0, 640, 800);
  x.strokeStyle = '#94a3b8'; x.strokeRect(20, 20, 600, 760);
  x.fillStyle = '#1e293b'; x.font = 'bold 30px sans-serif';
  x.fillText('SYNTHETIC CLAIM FORM', 60, 80);
  x.font = '20px sans-serif'; x.fillStyle = '#475569';
  const lines = [
    'Claim ref: SYN-CLM-0042 (fictional)',
    'Policy: SYN-POL-09 · Burial society plan',
    'Amount: R 18,750.00',
    'Date of death: 2026-10-14',
    'Funeral parlour: Example Parlour (sample)',
    'Deceased: Fictional Person A',
    'Beneficiary: Fictional Person B',
    'Signature: ______________________',
  ];
  lines.forEach((t, i) => x.fillText(t, 60, 150 + i * 48));
  x.save();
  x.translate(430, 560); x.rotate(-0.28);
  x.strokeStyle = '#c0392b'; x.lineWidth = 4; x.strokeRect(-10, -50, 190, 80);
  x.fillStyle = '#c0392b'; x.font = 'bold 28px sans-serif'; x.fillText('SAMPLE', 4, 0);
  x.restore();
  return c.toDataURL('image/png');
}

export function EvidenceAnnotator() {
  const canvasEl = React.useRef<HTMLCanvasElement>(null);
  const fab = React.useRef<Canvas | null>(null);
  const [tool, setTool] = React.useState<Tool>('pen');
  const [color, setColor] = React.useState(COLORS[0]);
  const [caseRef, setCaseRef] = React.useState('SYN-CLM-0042');
  const [imageLoaded, setImageLoaded] = React.useState(false);
  const [drafts, setDrafts] = React.useState<Draft[]>([]);
  const [message, setMessage] = React.useState('');
  const drawing = React.useRef<{ kind: Tool; startX: number; startY: number; obj: Rect | Line | null } | null>(null);

  React.useEffect(() => {
    setDrafts(loadDrafts());
    const cv = new Canvas(canvasEl.current!, { width: CANVAS_W, height: CANVAS_H, selection: true, preserveObjectStacking: true });
    cv.backgroundColor = '#f8fafc';
    fab.current = cv;
    return () => { cv.dispose(); fab.current = null; };
  }, []);

  React.useEffect(() => {
    const cv = fab.current;
    if (!cv) return;
    cv.isDrawingMode = tool === 'pen';
    if (tool === 'pen') {
      const brush = new PencilBrush(cv);
      brush.color = color;
      brush.width = 3;
      cv.freeDrawingBrush = brush;
    }
    cv.defaultCursor = tool === 'text' ? 'text' : tool === 'select' ? 'default' : 'crosshair';
    cv.skipTargetFind = tool !== 'select';
  }, [tool, color]);

  React.useEffect(() => {
    const cv = fab.current;
    if (!cv) return;
    const down = (opt: any) => {
      const t = tool;
      if (t === 'select' || t === 'pen') return;
      const p = cv.getScenePoint(opt.e);
      if (t === 'text') {
        const it = new IText('Note', { left: p.x, top: p.y, fontSize: 18, fill: color, fontFamily: 'sans-serif' });
        cv.add(it); cv.setActiveObject(it); it.enterEditing(); cv.requestRenderAll();
        return;
      }
      if (t === 'rect' || t === 'highlight') {
        const r = new Rect({ left: p.x, top: p.y, width: 1, height: 1,
          fill: t === 'highlight' ? color + '44' : 'transparent',
          stroke: color, strokeWidth: t === 'highlight' ? 0 : 3 });
        cv.add(r); drawing.current = { kind: t, startX: p.x, startY: p.y, obj: r };
        return;
      }
      if (t === 'arrow') {
        const ln = new Line([p.x, p.y, p.x, p.y], { stroke: color, strokeWidth: 3 });
        cv.add(ln); drawing.current = { kind: t, startX: p.x, startY: p.y, obj: ln };
      }
    };
    const move = (opt: any) => {
      const d = drawing.current;
      if (!d || !d.obj) return;
      const p = cv.getScenePoint(opt.e);
      if (d.kind === 'arrow') {
        (d.obj as Line).set({ x2: p.x, y2: p.y });
      } else {
        (d.obj as Rect).set({
          left: Math.min(d.startX, p.x), top: Math.min(d.startY, p.y),
          width: Math.abs(p.x - d.startX), height: Math.abs(p.y - d.startY),
        });
      }
      cv.requestRenderAll();
    };
    const up = (opt: any) => {
      const d = drawing.current;
      if (d && d.kind === 'arrow' && d.obj) {
        const p = cv.getScenePoint(opt.e);
        const angle = Math.atan2(p.y - d.startY, p.x - d.startX);
        const head = new Triangle({ left: p.x, top: p.y, width: 14, height: 14, fill: color,
          angle: (angle * 180) / Math.PI + 90, originX: 'center', originY: 'center' });
        cv.add(head);
      }
      drawing.current = null;
      cv.requestRenderAll();
    };
    cv.on('mouse:down', down);
    cv.on('mouse:move', move);
    cv.on('mouse:up', up);
    return () => { cv.off('mouse:down', down); cv.off('mouse:move', move); cv.off('mouse:up', up); };
  }, [tool, color]);

  async function placeImage(dataUrl: string) {
    const cv = fab.current;
    if (!cv) return;
    const img = await FabricImage.fromURL(dataUrl);
    const scale = Math.min(CANVAS_W / (img.width || CANVAS_W), CANVAS_H / (img.height || CANVAS_H));
    img.scale(scale);
    img.set({ left: (CANVAS_W - (img.width || 0) * scale) / 2, top: (CANVAS_H - (img.height || 0) * scale) / 2, selectable: false, evented: false });
    cv.remove(...cv.getObjects());
    cv.add(img);
    cv.sendObjectToBack(img);
    cv.requestRenderAll();
    setImageLoaded(true);
    setMessage('Image loaded as a working copy. The original file is unchanged.');
  }

  function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    if (!/^image\//.test(f.type)) { setMessage('Only image files can be annotated here.'); return; }
    if (f.size > 5 * 1024 * 1024) { setMessage('Image is over 5 MB. Use a smaller copy.'); return; }
    const rd = new FileReader();
    rd.onload = () => placeImage(String(rd.result));
    rd.readAsDataURL(f);
    e.target.value = '';
  }

  function undo() {
    const cv = fab.current;
    if (!cv) return;
    const objs = cv.getObjects().filter(o => o.evented !== false || o.selectable !== false);
    const last = cv.getObjects()[cv.getObjects().length - 1];
    if (last && (last.selectable !== false || last.evented !== false)) { cv.remove(last); cv.requestRenderAll(); }
    else if (objs.length) { cv.remove(objs[objs.length - 1]); cv.requestRenderAll(); }
  }

  function eraseSelected() {
    const cv = fab.current;
    if (!cv) return;
    const act = cv.getActiveObjects();
    if (!act.length) { setMessage('Tap a drawn shape first, then Erase.'); return; }
    act.forEach(o => { if (o.selectable !== false) cv.remove(o); });
    cv.discardActiveObject(); cv.requestRenderAll();
  }

  function clearAll() {
    const cv = fab.current;
    if (!cv) return;
    cv.remove(...cv.getObjects().filter(o => o.selectable !== false));
    cv.requestRenderAll();
  }

  function saveDraft() {
    const cv = fab.current;
    if (!cv) return;
    const json = JSON.stringify(cv.toJSON());
    const d: Draft = { id: 'draft-' + Date.now(), caseRef: caseRef.trim() || 'unlinked', savedAt: new Date().toISOString(), objects: cv.getObjects().length, json };
    const next = [d, ...drafts].slice(0, 10);
    try { localStorage.setItem(DRAFTS_KEY, JSON.stringify(next)); } catch { setMessage('Draft could not be saved in this browser.'); return; }
    setDrafts(next);
    setMessage('Draft saved in this browser only. It is a note on a copy, never sealed evidence.');
  }

  async function loadDraft(d: Draft) {
    const cv = fab.current;
    if (!cv) return;
    await cv.loadFromJSON(d.json);
    cv.requestRenderAll();
    setImageLoaded(true);
    setMessage('Draft restored from this browser.');
  }

  function exportPng() {
    const cv = fab.current;
    if (!cv) return;
    const url = cv.toDataURL({ format: 'png', multiplier: 2 });
    const a = document.createElement('a');
    a.href = url; a.download = 'annotated-copy.png'; a.click();
    setMessage('Downloaded an annotated copy. The sealed original is unchanged.');
  }

  const btn = (t: Tool, label: string) => (
    <button key={t} type="button" onClick={() => setTool(t)} aria-pressed={tool === t}
      className={`rounded-lg px-3 py-2 text-sm font-semibold border ${tool === t ? 'bg-emerald-800 text-white border-emerald-800' : 'bg-white text-slate-800 border-slate-300'}`}>{label}</button>
  );

  return (
    <section className="p-4 max-w-xl mx-auto text-slate-900" aria-label="Evidence annotation workspace">
      <span className="text-xs font-bold tracking-wide text-emerald-900">SAMPLE RESEARCH PREVIEW</span>
      <h2 className="text-2xl font-bold mt-1">Evidence annotation workspace</h2>
      <p className="text-sm mt-1 text-slate-600">Mark up a <strong>copy</strong> of an evidence image: pen, highlight, arrow, box, note. Drafts stay in this browser. Nothing is sealed or uploaded here, and a person decides what anything means.</p>

      <div className="mt-4 rounded-xl border border-slate-300 bg-white p-3">
        <div className="flex flex-wrap gap-2 items-center">
          <label className="rounded-lg bg-emerald-800 text-white text-sm font-semibold px-3 py-2 cursor-pointer">
            Open image
            <input type="file" accept="image/*" className="hidden" onChange={onFile} aria-label="Open an image to annotate" />
          </label>
          <button type="button" onClick={() => placeImage(makeSampleImage())} className="rounded-lg bg-white border border-slate-300 text-sm font-semibold px-3 py-2">Load synthetic sample</button>
        </div>
        <label className="block mt-3 text-sm">Case / claim reference (draft label only)
          <input value={caseRef} onChange={e => setCaseRef(e.target.value)} className="mt-1 block w-full rounded border border-slate-300 p-2 text-sm" aria-label="Case or claim reference for this draft" />
        </label>
      </div>

      <div className="mt-3 flex flex-wrap gap-2" role="toolbar" aria-label="Annotation tools">
        {btn('pen', 'Pen')}
        {btn('highlight', 'Highlight')}
        {btn('arrow', 'Arrow')}
        {btn('rect', 'Box')}
        {btn('text', 'Note')}
        {btn('select', 'Move')}
      </div>
      <div className="mt-2 flex flex-wrap gap-2 items-center" aria-label="Colours">
        {COLORS.map(c => (
          <button key={c} type="button" aria-label={'Colour ' + c} aria-pressed={color === c} onClick={() => setColor(c)}
            style={{ background: c, width: 28, height: 28, borderRadius: 9999, border: color === c ? '3px solid #0f172a' : '2px solid #cbd5e1' }} />
        ))}
        <span className="flex-1" />
        <button type="button" onClick={undo} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">Undo</button>
        <button type="button" onClick={eraseSelected} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">Erase picked</button>
        <button type="button" onClick={clearAll} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">Clear marks</button>
      </div>

      <div className="mt-3 rounded-xl border border-slate-300 bg-white p-2 overflow-hidden">
        <canvas ref={canvasEl} style={{ touchAction: 'none', display: 'block', maxWidth: '100%' }} aria-label="Annotation canvas" />
        {!imageLoaded && <p className="text-sm text-slate-500 p-2">Open an image or load the synthetic sample, then draw on it.</p>}
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" onClick={saveDraft} disabled={!imageLoaded} className="rounded-lg bg-emerald-800 text-white text-sm font-semibold px-3 py-2 disabled:opacity-40">Save draft note</button>
        <button type="button" onClick={exportPng} disabled={!imageLoaded} className="rounded-lg border border-emerald-800 text-emerald-900 text-sm font-semibold px-3 py-2 disabled:opacity-40">Download annotated copy</button>
      </div>
      {message && <p role="status" className="mt-2 text-sm text-emerald-900">{message}</p>}

      <div className="mt-4 rounded-xl border border-slate-300 bg-white p-3">
        <h3 className="font-semibold text-sm">Draft notes in this browser ({drafts.length})</h3>
        {drafts.length === 0 && <p className="text-sm text-slate-500 mt-1">No drafts yet. Drafts are notes on copies; they are not sealed evidence and never leave this browser.</p>}
        <ul className="mt-2 space-y-2">
          {drafts.map(d => (
            <li key={d.id} className="flex items-center justify-between gap-2 text-sm">
              <span>{d.caseRef} · {d.objects} marks · {new Date(d.savedAt).toLocaleString()}</span>
              <span className="flex gap-2">
                <button type="button" onClick={() => loadDraft(d)} className="rounded border border-slate-300 px-2 py-1">Open</button>
                <button type="button" onClick={() => { const next = drafts.filter(x => x.id !== d.id); setDrafts(next); try { localStorage.setItem(DRAFTS_KEY, JSON.stringify(next)); } catch {} }} className="rounded border border-slate-300 px-2 py-1">Delete</button>
              </span>
            </li>
          ))}
        </ul>
      </div>

      <p className="mt-4 text-xs text-slate-500">Annotations here are draft investigator notes on a copy. They do not change the sealed original, the custody chain, any claim, or any payment. Leads are not verdicts: a person decides.</p>
    </section>
  );
}
