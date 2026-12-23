import { BufferAttribute, BufferGeometry, Color, EdgesGeometry } from 'three';
import { localSurface, type Surface } from './engine';
import type { Node } from './types';

/** Everything the screen needs to show a shape, as plain arrays, so the worker can prepare it. */
export interface Drawn { pos: Float32Array; nor: Float32Array; col?: Float32Array; edges?: Float32Array }
/** Above this many triangles, outlines cost more than they help. */
const EDGE_LIMIT = 60000;
const CREASE = Math.cos((32 * Math.PI) / 180);
/** Flat faces stay flat and curves look smooth: average normals only across shallow edges. */
function shade(s: Surface, fallback: string | null): Drawn {
  const { v, t } = s, nt = t.length / 3, fn = new Float32Array(t.length), area = new Float32Array(nt), start = new Uint32Array(v.length / 3 + 1);
  for (let f = 0; f < nt; f++) {
    const a = t[f * 3] * 3, b = t[f * 3 + 1] * 3, c = t[f * 3 + 2] * 3;
    const ux = v[b] - v[a], uy = v[b + 1] - v[a + 1], uz = v[b + 2] - v[a + 2], wx = v[c] - v[a], wy = v[c + 1] - v[a + 1], wz = v[c + 2] - v[a + 2];
    const x = uy * wz - uz * wy, y = uz * wx - ux * wz, z = ux * wy - uy * wx, l = Math.hypot(x, y, z) || 1;
    fn[f * 3] = x / l; fn[f * 3 + 1] = y / l; fn[f * 3 + 2] = z / l; area[f] = l;
    for (let j = 0; j < 3; j++) start[t[f * 3 + j] + 1]++;
  }
  for (let i = 1; i < start.length; i++) start[i] += start[i - 1];
  const fill = start.slice(), faces = new Uint32Array(t.length);
  for (let i = 0; i < t.length; i++) faces[fill[t[i]]++] = (i / 3) | 0;
  const pos = new Float32Array(t.length * 3), nor = new Float32Array(t.length * 3);
  for (let i = 0; i < t.length; i++) {
    const p = t[i], f = ((i / 3) | 0) * 3, a = fn[f], b = fn[f + 1], c = fn[f + 2]; let x = 0, y = 0, z = 0;
    for (let k = start[p]; k < start[p + 1]; k++) { const g = faces[k] * 3; if (fn[g] * a + fn[g + 1] * b + fn[g + 2] * c >= CREASE) { const w = area[faces[k]]; x += fn[g] * w; y += fn[g + 1] * w; z += fn[g + 2] * w; } }
    const l = Math.hypot(x, y, z) || 1; nor.set([x / l, y / l, z / l], i * 3); pos.set([v[p * 3], v[p * 3 + 1], v[p * 3 + 2]], i * 3);
  }
  const d: Drawn = { pos, nor };
  if (s.triColor) {
    const col = new Float32Array(t.length * 3), memo = new Map<string, Color>();
    for (let i = 0; i < t.length; i++) { const k = s.triColor[(i / 3) | 0] ?? fallback ?? '#888888'; let c = memo.get(k); if (!c) memo.set(k, (c = new Color(k))); col.set([c.r, c.g, c.b], i * 3); }
    d.col = col;
  }
  return d;
}
const oid = new WeakMap<object, number>(); let next = 1;
const ref = (o: object) => { let i = oid.get(o); if (!i) oid.set(o, (i = next++)); return i; };
export const geometryKey = (n: Node): string => n.texture ? `${geometryKey({ ...n, texture: undefined })}|${n.size}|${JSON.stringify(n.texture)}` : n.kind === 'group' ? `g${ref(n.children!)}|${n.multicolor ? n.color : ''}|${n.op}` : n.kind === 'mesh' ? `m${n.mesh}` : `${n.kind}|${n.size}|${JSON.stringify(n.params)}`;
export const drawnBuffers = (d: Drawn) => [d.pos, d.nor, d.col, d.edges].flatMap(a => (a ? [a.buffer as ArrayBuffer] : []));
const size = (d: Drawn) => drawnBuffers(d).reduce((s, b) => s + b.byteLength, 0), ROOM = 160e6;
const kept = new Map<string, Drawn>(); let used = 0;
/** Holds the most recent ones, so undo and copies are instant too. */
export function keepDrawn(n: Node, d: Drawn) {
  const k = geometryKey(n), old = kept.get(k); if (old) { used -= size(old); kept.delete(k); }
  kept.set(k, d); used += size(d); for (const [o, x] of kept) { if (used <= ROOM || o === k) break; kept.delete(o); used -= size(x); }
}
export function draw(n: Node): Drawn {
  const base: Node = { ...n, flip: false, size: n.texture ? n.size : n.kind === 'group' ? n.baseSize! : n.kind === 'mesh' ? [1, 1, 1] : n.size }, d = shade(localSurface(base), n.color);
  if (!n.texture && d.pos.length / 9 < EDGE_LIMIT) { const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(d.pos, 3)); d.edges = new EdgesGeometry(g, 32).attributes.position.array as Float32Array; }
  return d;
}
export const drawn = (n: Node): Drawn => kept.get(geometryKey(n)) ?? draw(n);
