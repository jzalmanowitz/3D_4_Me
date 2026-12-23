import type { ManifoldToplevel, Manifold } from 'manifold-3d';
import { Matrix4, Quaternion, Vector3 } from 'three';
import { shapeDef } from './shapes';
import { applyTexture } from './texture';
import type { Frame, MeshData, Node, Vec3 } from './types';

let M: ManifoldToplevel;
export const initEngine = (m: ManifoldToplevel) => { M = m; };
export const wasm = () => M;

/** Imported meshes by id. Append-only while a design is open. */
export const meshStore = new Map<string, MeshData>();

// Which colour each original surface had. null means "use the group's colour".
const surfaceColor = new Map<number, string | null>();

// Manifold objects live in WASM memory and must be freed by hand, so results
// sit in an LRU cache that is only trimmed between top-level calls.
const cache = new Map<string, Manifold>();
const MAX_CACHE = 300;
let depth = 0;
function cached(key: string, make: () => Manifold): Manifold {
  const hit = cache.get(key);
  if (hit) { cache.delete(key); cache.set(key, hit); return hit; }
  const made = make();
  cache.set(key, made);
  return made;
}
function session<T>(fn: () => T): T {
  depth++;
  try { return fn(); } finally {
    if (--depth === 0) for (const [k, v] of cache) { if (cache.size <= MAX_CACHE) break; cache.delete(k); v.delete(); }
  }
}
const ids = new WeakMap<object, number>();
let nextId = 1;
const idOf = (o: object) => { let i = ids.get(o); if (!i) ids.set(o, (i = nextId++)); return i; };

export class GeometryError extends Error {}

/** Scale and centre a solid so its bounding box is exactly `size`. */
function fit(m: Manifold, size: Vec3): Manifold {
  if (m.isEmpty()) throw new GeometryError('That shape has no volume');
  const b = m.boundingBox();
  const s = size.map((v, i) => v / Math.max(b.max[i] - b.min[i], 1e-9)) as Vec3;
  const a = m.translate(b.min.map((v, i) => -(v + b.max[i]) / 2) as Vec3), out = a.scale(s);
  a.delete(); return out;
}

export const nodeMatrix = (n: { pos: Vec3; quat: number[] }) =>
  new Matrix4().compose(new Vector3(...n.pos), new Quaternion(...(n.quat as [number, number, number, number])), new Vector3(1, 1, 1));
const place = (m: Manifold, n: Node) => m.transform(nodeMatrix(n).elements as never);

/** Cache key of a node's solid before mirroring. Groups are kept at their original size and stretched afterwards. */
export function baseKey(n: Node): string {
  if (n.texture) return `tex|${n.kind}|${n.kind === 'group' ? `g${idOf(n.children!)}|${n.op}` : n.kind === 'mesh' ? n.mesh : JSON.stringify(n.params)}|${n.size}|${JSON.stringify(n.texture)}`;
  return n.kind === 'group' ? `g${idOf(n.children!)}|${n.op}` : `${n.kind}|${n.size}|${n.kind === 'mesh' ? n.mesh : JSON.stringify(n.params)}`;
}
function baseSolid(n: Node): Manifold {
  const key = baseKey(n);
  if (n.texture) return cached(key, () => { try { return applyTexture(M, localSolid({ ...n, texture: undefined, flip: false }), n.texture!, n.size, n.kind); } catch (e) { throw new GeometryError(`The surface pattern could not be made on "${n.name}" (${e instanceof Error ? e.message : e})`); } });
  if (n.kind === 'group') return cached(key, () => combine(n.children!, n.op ?? 'union'));
  return cached(key, () => {
    let raw: Manifold;
    if (n.kind === 'mesh') {
      const d = meshStore.get(n.mesh!);
      if (!d) throw new GeometryError(`The mesh for "${n.name}" is missing`);
      raw = new M.Manifold(new M.Mesh({ numProp: 3, vertProperties: d.v, triVerts: d.t }));
    } else {
      const def = shapeDef(n.kind);
      if (!def) throw new GeometryError(`"${n.name}" uses a shape this version does not know (${n.kind}). Refresh the page to get the newest version`);
      raw = def.build(M, n.params, n.size);
    }
    const out = fit(raw, n.size); raw.delete(); return out;
  });
}
/** The node's solid, centred on its own origin, before rotation and position. Owned by the cache. */
export function localSolid(n: Node): Manifold {
  const base = baseSolid(n), scaled = n.kind === 'group' && !n.texture; if (!scaled && !n.flip) return base;
  return cached(`${baseKey(n)}|as|${scaled ? n.size : ''}|${n.flip ? 'f' : ''}`, () => {
    const k = (scaled ? n.size.map((v, i) => v / n.baseSize![i]) : [1, 1, 1]) as Vec3; if (n.flip) k[0] = -k[0]; return base.scale(k);
  });
}
/** Reuse a finished group after its parts were all moved by the same amount. */
export function regroup(from: Node, to: Node, by: Vec3) { const m = baseSolid(from); cached(baseKey(to), () => m.translate(by)); }

/* ---- working in the background: see remote.ts ---- */
export const isReady = (n: Node) => cache.has(baseKey(n));
/** Would building this be noticeable? */
export const isSlow = (n: Node): boolean => !!n.texture || n.kind === 'group' || shapeDef(n.kind)?.family === 'Organic' || (n.kind === 'text' && String(n.params.text).length > 40);
export const triangles = (n: Node) => (isReady(n) ? baseSolid(n).numTri() : Infinity);
export interface Packed { v: Float32Array; t: Uint32Array; from: Uint32Array; to: Uint32Array; runs: Uint32Array; ids: Uint32Array; faces: Uint32Array; colors: (string | null | undefined)[]; numProp: number }
/** A finished solid as plain arrays that can be sent to another thread. */
export function pack(n: Node): Packed {
  return session(() => {
    const g = baseSolid(n).getMesh(), seen = new Map<number, number>(), colors: Packed['colors'] = [];
    const ids = Uint32Array.from(g.runOriginalID, id => { let i = seen.get(id); if (i === undefined) { seen.set(id, (i = seen.size)); colors.push(surfaceColor.get(id)); } return i; });
    return { v: g.vertProperties.slice(), t: g.triVerts.slice(), from: g.mergeFromVert.slice(), to: g.mergeToVert.slice(), runs: g.runIndex.slice(), ids, faces: g.faceID.slice(), colors, numProp: g.numProp };
  });
}
export function adopt(n: Node, p: Packed) {
  if (isReady(n)) return;
  session(() => cached(baseKey(n), () => {
    const first = M.Manifold.reserveIDs(Math.max(1, p.colors.length)); p.colors.forEach((c, i) => { if (c !== undefined) surfaceColor.set(first + i, c); });
    const m = new M.Manifold(new M.Mesh({ numProp: p.numProp, vertProperties: p.v, triVerts: p.t, mergeFromVert: p.from, mergeToVert: p.to, runIndex: p.runs, runOriginalID: p.ids.map(i => i + first), faceID: p.faces }));
    if (String(m.status()) !== 'NoError') { m.delete(); throw new GeometryError(`"${n.name}" could not be built`); } return m;
  }));
}

/** A placed copy that remembers its colour through later cuts. Caller deletes. */
function tagged(n: Node, asHole: boolean): Manifold {
  const base = localSolid(n);
  if (n.kind === 'group' && n.multicolor && !asHole) return place(base, n);
  const o = base.asOriginal();
  surfaceColor.set(o.originalID(), asHole ? null : n.color);
  const r = place(o, n); o.delete(); return r;
}

function combine(children: Node[], op: 'union' | 'intersect'): Manifold {
  let solids = children.filter(c => !c.hole), holes = children.filter(c => c.hole);
  if (!solids.length) { solids = holes; holes = []; }
  const a = solids.map(c => tagged(c, false)), b = holes.map(c => tagged(c, true));
  let r = op === 'intersect' ? M.Manifold.intersection(a) : M.Manifold.union(a);
  if (b.length) { const u = M.Manifold.union(b), d = r.subtract(u); u.delete(); r.delete(); r = d; }
  const err = r.status();
  a.forEach(x => x.delete()); b.forEach(x => x.delete());
  if (String(err) !== 'NoError') throw new GeometryError('Those shapes could not be combined');
  return r;
}

/** Placed solid in world space. Caller deletes. */
export const worldSolid = (n: Node): Manifold => session(() => place(localSolid(n), n));

export interface Box3 { min: Vec3; max: Vec3 }
const boxes = new WeakMap<Node, Map<string, Box3>>();
/** Exact bounds of a node, measured along the axes of `frame`. */
export function bounds(n: Node, frame: Frame): Box3 {
  let m = boxes.get(n); if (!m) boxes.set(n, (m = new Map()));
  const k = `${frame.pos}|${frame.quat}`; let b = m.get(k);
  if (!b) {
    b = session(() => {
      const t = nodeMatrix(frame).invert().multiply(nodeMatrix(n));
      const p = localSolid(n).transform(t.elements as never), bb = p.boundingBox(); p.delete();
      return { min: [...bb.min] as Vec3, max: [...bb.max] as Vec3 };
    });
    m.set(k, b);
  }
  return b;
}
/** Bounds good enough to place handles, without waiting for a slow shape that is still being built. */
export function quickBounds(n: Node, frame: Frame): Box3 {
  if (isReady(n) || !isSlow(n)) return bounds(n, frame);
  const e = nodeMatrix(frame).invert().multiply(nodeMatrix(n)).elements, half = [0, 1, 2].map(r => [0, 1, 2].reduce((s, c) => s + (Math.abs(e[c * 4 + r]) * n.size[c]) / 2, 0));
  return { min: half.map((h, r) => e[12 + r] - h) as Vec3, max: half.map((h, r) => e[12 + r] + h) as Vec3 };
}
export const quickBoundsOf = (nodes: Node[], frame: Frame) => boundsOf(nodes, frame, quickBounds);
export function boundsOf(nodes: Node[], frame: Frame, each = bounds): Box3 {
  const r: Box3 = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
  for (const n of nodes) { const b = each(n, frame); for (let i = 0; i < 3; i++) { r.min[i] = Math.min(r.min[i], b.min[i]); r.max[i] = Math.max(r.max[i], b.max[i]); } }
  return r;
}

/** Welded triangles plus a colour per triangle (null: the node's own colour). */
export interface Surface { v: Float32Array; t: Uint32Array; triColor: (string | null)[] | null }
export function surfaceFrom(m: Manifold): Surface {
  const g = m.getMesh();
  let v = g.vertProperties;
  if (g.numProp !== 3) { const nv = g.numVert, w = new Float32Array(nv * 3); for (let i = 0; i < nv; i++) for (let j = 0; j < 3; j++) w[i * 3 + j] = v[i * g.numProp + j]; v = w; }
  const t = new Uint32Array(g.triVerts);
  if (g.mergeFromVert?.length) {
    const map = new Map<number, number>();
    g.mergeFromVert.forEach((f, i) => map.set(f, g.mergeToVert[i]));
    for (let i = 0; i < t.length; i++) { let x = t[i], y; while ((y = map.get(x)) !== undefined && y !== x) x = y; t[i] = x; }
  }
  let triColor: (string | null)[] | null = null;
  if (g.runOriginalID?.length) {
    const cols = [...g.runOriginalID].map(id => surfaceColor.get(id) ?? null);
    if (cols.some(c => c)) {
      triColor = new Array(t.length / 3).fill(null);
      cols.forEach((c, r) => triColor!.fill(c, g.runIndex[r] / 3, g.runIndex[r + 1] / 3));
    }
  }
  return { v: new Float32Array(v), t, triColor };
}
export function localSurface(n: Node): Surface {
  return session(() => { const s = surfaceFrom(localSolid(n)); if (!(n.kind === 'group' && n.multicolor)) s.triColor = null; return s; });
}
export function worldSurface(n: Node): Surface {
  const m = worldSolid(n), s = surfaceFrom(m); m.delete();
  if (!(n.kind === 'group' && n.multicolor)) s.triColor = null;
  return s;
}
export const volume = (n: Node) => session(() => localSolid(n).volume());
export { session };
