import { dialog, h } from './dom';
type P = [number, number];
const NS = 'http://www.w3.org/2000/svg', W = 100, H = 70;
const el = (t: string, a: Record<string, string | number>) => { const e = document.createElementNS(NS, t); for (const [k, v] of Object.entries(a)) e.setAttribute(k, String(v)); return e; };
/** Closed Catmull-Rom curve through the points. */
function smooth(p: P[]): P[] {
  const n = p.length, out: P[] = [];
  for (let i = 0; i < n; i++) { const [a, b, c, d] = [p[(i + n - 1) % n], p[i], p[(i + 1) % n], p[(i + 2) % n]]; for (let s = 0; s < 10; s++) { const t = s / 10; out.push([0, 1].map(k => 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t ** 3)) as P); } }
  return out;
}
/** Draw outlines on millimetre paper. An outline inside another becomes a hole. */
export function openSketch(done: (contours: number[][][]) => void, start: number[][][] = []) {
  const loops: { p: P[]; closed: boolean }[] = start.map(c => ({ p: c.map(q => [...q] as P), closed: true })); let drag: P | null = null;
  const svg = el('svg', { viewBox: `${-W / 2} ${-H / 2} ${W} ${H}`, class: 'sketch', tabindex: 0 }) as SVGSVGElement, curve = h('input', { type: 'checkbox' });
  const shape = (l: { p: P[] }) => (curve.checked && l.p.length > 2 ? smooth(l.p) : l.p), path = (p: P[], z: boolean) => p.map((q, i) => `${i ? 'L' : 'M'}${q[0]} ${-q[1]}`).join('') + (z ? 'Z' : '');
  const at = (e: PointerEvent): P => { const m = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM()!.inverse()); return [Math.round(m.x), Math.round(-m.y)]; };
  const draw = () => {
    svg.replaceChildren(); let g = '', b = ''; for (let x = -W / 2; x <= W / 2; x++) { const s = `M${x} ${-H / 2}V${H / 2}`; if (x % 10) g += s; else b += s; } for (let y = -H / 2; y <= H / 2; y++) { const s = `M${-W / 2} ${y}H${W / 2}`; if (y % 10) g += s; else b += s; }
    svg.append(el('path', { d: g, class: 'fine' }), el('path', { d: b, class: 'bold' }), el('path', { d: loops.filter(l => l.closed).map(l => path(shape(l), true)).join(''), class: 'fill' }));
    for (const l of loops) { if (!l.closed) svg.append(el('path', { d: path(l.p, false), class: 'open' })); l.p.forEach((q, i) => svg.append(el('circle', { cx: q[0], cy: -q[1], r: !l.closed && !i ? 1.4 : 0.9, class: 'pt' }))); }
  };
  svg.addEventListener('pointerdown', e => {
    e.preventDefault(); const q = at(e), near = (p: P) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1.6, cur = loops.find(l => !l.closed); svg.setPointerCapture(e.pointerId);
    if (cur && cur.p.length > 2 && near(cur.p[0])) cur.closed = true; else { const hit = loops.flatMap(l => l.p).find(near); if (hit) drag = hit; else if (cur) cur.p.push(q); else loops.push({ p: [q], closed: false }); } draw();
  });
  svg.addEventListener('pointermove', e => { if (drag) { [drag[0], drag[1]] = at(e); draw(); } }); svg.addEventListener('pointerup', () => { drag = null; }); curve.addEventListener('change', draw); draw();
  dialog('Draw a shape', [h('p', { class: 'hint' }, 'Click to add corners, then click the first corner to close the outline. Drag corners to adjust. An outline drawn inside another makes a hole. Small squares are 1 mm.'), svg, h('div', { class: 'row' }, h('label', { class: 'check' }, curve, 'Curved'),
    h('button', { type: 'button', onclick: () => { const l = loops.at(-1); if (l) { if (l.closed && !start.length) l.closed = false; else l.p.pop(); if (!l.p.length) loops.pop(); } draw(); } }, 'Undo corner'), h('button', { type: 'button', onclick: () => { loops.length = 0; draw(); } }, 'Clear'))],
    [{ label: 'Cancel' }, { label: 'Make shape', primary: true, run: () => { const l = loops.filter(x => x.p.length > 2); if (!l.length) throw new Error('Draw an outline with at least three corners'); done(l.map(shape)); } }], 'wide');
}
