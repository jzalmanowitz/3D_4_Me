import { SVGLoader } from 'three/addons/loaders/SVGLoader.js';
import { wasm } from '../core/engine';
import { parseModel, repair } from '../core/io';
import * as ops from '../core/ops';
import { SKETCH } from '../core/shapes';
import { imageStore } from '../core/texture';
import { uid, type Node } from '../core/types';
import { toast } from './dom';

export const MODEL_TYPES = '.stl,.obj,.3mf,.svg';
const MAX_TRIS = 1_500_000;

/** Sketch node from outlines in mm, resting on the world plane. */
export function sketchNode(contours: number[][][], name = 'Sketch'): Node {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const c of contours) for (const [x, y] of c) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  if (!(x1 - x0 > 1e-6 && y1 - y0 > 1e-6)) throw new Error('That outline has no area');
  return ops.createNode(SKETCH, undefined, [(x0 + x1) / 2, (y0 + y1) / 2, 0], { name, size: ops.tidy([x1 - x0, y1 - y0, 5]), params: { contours } });
}
function readSVG(text: string, name: string): Node {
  const root = new DOMParser().parseFromString(text, 'image/svg+xml').documentElement;
  if (root.nodeName !== 'svg') throw new Error('The SVG file could not be read');
  const box = root.getAttribute('viewBox')?.trim().split(/[\s,]+/).map(Number), w = /^([\d.]+)\s*(mm|cm|in|pt|px)?$/.exec(root.getAttribute('width')?.trim() ?? '');
  const unit = { mm: 1, cm: 10, in: 25.4, pt: 25.4 / 72, px: 25.4 / 96 }[w?.[2] ?? 'px']!, k = w && box?.[2] ? (+w[1] * unit) / box[2] : 25.4 / 96;
  const { CrossSection } = wasm(); let all = new CrossSection([]);
  for (const p of new SVGLoader().parse(text).paths) {
    const style = (p.userData as { style?: { fill?: string; fillRule?: string } } | undefined)?.style;
    const c = p.subPaths.map(s => s.getPoints(16).map(q => [q.x * k, -q.y * k] as [number, number])).filter(s => s.length > 2); if (!c.length) continue;
    const part = style?.fillRule === 'evenodd' || style?.fill === 'none' ? CrossSection.evenOdd(c) : CrossSection.nonZero(c), sum = all.add(part); all.delete(); part.delete(); all = sum;
  }
  const out = all.toPolygons().map(c => c.map(([x, y]) => [x, y])); all.delete();
  if (!out.length) throw new Error('The SVG has no closed shapes. Convert text and lines to paths first');
  return sketchNode(out, name);
}
/** A picture as a height map: light is high, see-through is low. */
export async function readHeights(file: File): Promise<string> {
  let b: ImageBitmap; try { b = await createImageBitmap(file); } catch { throw new Error('That picture could not be read. Use PNG or JPG'); }
  const k = Math.min(1, 256 / Math.max(b.width, b.height)), w = Math.max(1, Math.round(b.width * k)), hh = Math.max(1, Math.round(b.height * k)), c = document.createElement('canvas'); c.width = w; c.height = hh; const x = c.getContext('2d')!; x.fillStyle = '#000'; x.fillRect(0, 0, w, hh); x.drawImage(b, 0, 0, w, hh); b.close();
  const d = x.getImageData(0, 0, w, hh).data, px = new Uint8Array(w * hh); for (let i = 0; i < px.length; i++) px[i] = Math.round(0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]); const id = uid(); imageStore.set(id, { w, h: hh, px }); return id;
}
/** Read a model file into nodes, centred on the plane as one arrangement. */
export async function importFile(file: File): Promise<Node[]> {
  const name = file.name.replace(/\.[^.]+$/, '') || 'Import'; let nodes: Node[];
  if (/\.svg$/i.test(file.name)) nodes = [readSVG(await file.text(), name)];
  else {
    const parts = parseModel(file.name, await file.arrayBuffer());
    if (parts.reduce((s, p) => s + p.t.length / 3, 0) > MAX_TRIS) throw new Error(`${file.name} has more than ${MAX_TRIS / 1e6} million triangles. Reduce it in a slicer first`);
    nodes = parts.map((p, i) => { const r = repair(p.v, p.t); if (r.notes.length) toast(`${file.name}: ${r.notes.join(', ')}`); return ops.meshNode(r.mesh, p.name || (parts.length > 1 ? `${name} ${i + 1}` : name), p.color); });
  }
  const min = [0, 1, 2].map(i => Math.min(...nodes.map(n => n.pos[i] - n.size[i] / 2))), max = [0, 1].map(i => Math.max(...nodes.map(n => n.pos[i] + n.size[i] / 2)));
  return nodes.map(n => ops.translate(n, [-(min[0] + max[0]) / 2, -(min[1] + max[1]) / 2, -min[2]]));
}
