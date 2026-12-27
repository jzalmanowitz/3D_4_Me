import { Matrix4, Quaternion, Vector3 } from 'three';
import { bounds, boundsOf, GeometryError, localSolid, meshStore, nodeMatrix, session, surfaceFrom, wasm, worldSolid, regroup } from './engine';
import { textContours } from './fonts';
import { defaultParams, shapeDef, type ShapeDef } from './shapes';
import { uid, WORLD, type Frame, type MeshData, type Node, type Params, type Quat, type Vec3 } from './types';

const V = (v: Vec3) => new Vector3(...v), Q = (q: Quat) => new Quaternion(...q);
const v3 = (v: Vector3): Vec3 => [v.x, v.y, v.z], q4 = (q: Quaternion): Quat => [q.x, q.y, q.z, q.w];
const round = (x: number) => { const r = Math.round(x * 1e6) / 1e6; return r === 0 ? 0 : r; };
export const tidy = (v: Vec3) => v.map(round) as Vec3;
export const frameAxis = (f: Frame, i: number) => new Vector3(+(i === 0), +(i === 1), +(i === 2)).applyQuaternion(Q(f.quat));
export const toFrame = (f: Frame, p: Vec3): Vec3 => v3(V(p).applyMatrix4(nodeMatrix(f).invert()));
export const fromFrame = (f: Frame, p: Vec3): Vec3 => v3(V(p).applyMatrix4(nodeMatrix(f)));

/** New shape resting on the workplane at (x, y) in workplane coordinates. */
export function createNode(def: ShapeDef, frame: Frame = WORLD, at: Vec3 = [0, 0, 0], extra: Partial<Node> = {}): Node {
  let n: Node = { id: uid(), name: def.label, kind: def.kind, pos: [0, 0, 0], quat: frame.quat, size: def.size, color: def.color, hole: !!def.cuts?.(defaultParams(def)), params: defaultParams(def), ...extra };
  if (def.kind === 'text') n = { ...n, size: naturalSize(n, n.size) };
  else if (!extra.size) n = { ...n, size: sized(n, n.size, []) };
  return { ...n, pos: tidy(fromFrame(frame, [at[0], at[1], at[2] + n.size[2] / 2])) };
}
/** Keep letter proportions: width follows the text at the current letter height. */
function naturalSize(n: Node, size: Vec3): Vec3 {
  const lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
  for (const c of textContours(String(n.params.text ?? ''), String(n.params.font), typeof n.params.spacing === 'number' ? n.params.spacing : 0)) for (const p of c) for (const i of [0, 1]) { lo[i] = Math.min(lo[i], p[i]); hi[i] = Math.max(hi[i], p[i]); }
  if (!(hi[0] > lo[0] && hi[1] > lo[1])) throw new GeometryError('Type at least one character');
  return tidy([(size[1] * (hi[0] - lo[0])) / (hi[1] - lo[1]), size[1], size[2]]);
}
/** Let the shape have its say about a new size (threads must stay true, for example). */
export function sized(n: Node, size: Vec3, changed: string[] | null): Vec3 { const d = shapeDef(n.kind); return d?.natural ? tidy(d.natural(wasm(), n.params, size, changed)) : size; }
export function setParams(n: Node, p: Params): Node {
  const next = { ...n, params: { ...n.params, ...p } };
  if (n.kind !== 'text') {
    const def = shapeDef(n.kind), size = sized(next, n.size, Object.keys(p).filter(k => p[k] !== n.params[k])); if (!def?.natural) return next;
    const cut = def.cuts?.(next.params), was = def.cuts?.(n.params), up = new Vector3(0, 0, (size[2] - n.size[2]) / 2);
    // A cutter that lies on an edge stays on that edge.
    if (def.anchor && next.params.form === n.params.form) { up.copy(V(def.anchor(wasm(), n.params, n.size)).sub(V(def.anchor(wasm(), next.params, size)))); if (n.flip) up.x *= -1; } up.applyQuaternion(Q(n.quat));
    return { ...next, size, pos: tidy(v3(V(n.pos).add(up))), hole: cut === was ? n.hole : !!cut };
  }
  const before = naturalSize(n, n.size), after = naturalSize(next, n.size);
  return { ...next, size: tidy([(n.size[0] * after[0]) / before[0], n.size[1], n.size[2]]) };
}

export function addMesh(d: MeshData): string { const id = uid(); meshStore.set(id, d); return id; }
/** Bake a mesh given in world space into a node. */
export function meshNode(d: MeshData, name: string, color = '#7a86d6', hole = false): Node {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < d.v.length; i++) { const k = i % 3; lo[k] = Math.min(lo[k], d.v[i]); hi[k] = Math.max(hi[k], d.v[i]); }
  const c = lo.map((v, i) => (v + hi[i]) / 2) as Vec3, v = new Float32Array(d.v.length);
  for (let i = 0; i < v.length; i++) v[i] = d.v[i] - c[i % 3];
  return { id: uid(), name, kind: 'mesh', mesh: addMesh({ v, t: d.t }), pos: c, quat: [0, 0, 0, 1], size: lo.map((x, i) => hi[i] - x) as Vec3, color, hole, params: {} };
}

export const translate = (n: Node, d: Vec3): Node => ({ ...n, pos: tidy(n.pos.map((v, i) => v + d[i]) as Vec3) });
export const translateIn = (n: Node, f: Frame, d: Vec3) => translate(n, v3(V(d).applyQuaternion(Q(f.quat))));
/** Where a selection turns. Unlike the middle of its bounds, this point stays put while things turn, so turning back really goes back. */
export const pivot = (nodes: Node[]): Vec3 => [0, 1, 2].map(i => nodes.reduce((s, n) => s + n.pos[i], 0) / nodes.length) as Vec3;
export function rotateAbout(n: Node, axis: Vector3, angle: number, centre: Vec3): Node {
  const q = new Quaternion().setFromAxisAngle(axis, angle), c = V(centre);
  return { ...n, pos: tidy(v3(V(n.pos).sub(c).applyQuaternion(q).add(c))), quat: q4(q.multiply(Q(n.quat)).normalize()) };
}
export function scaleAbout(n: Node, k: number, anchor: Vec3): Node {
  return { ...n, pos: tidy(n.pos.map((v, i) => anchor[i] + (v - anchor[i]) * k) as Vec3), size: tidy(n.size.map(v => v * k) as Vec3) };
}
/** Resize along local axes, keeping the side opposite `sign` where it is (0 keeps the centre). */
export function resize(n: Node, size: Vec3, sign: Vec3): Node {
  const s = sized(n, tidy(size.map(v => Math.max(0.01, v)) as Vec3), null);
  const d = V(s.map((v, i) => ((v - n.size[i]) / 2) * sign[i]) as Vec3).applyQuaternion(Q(n.quat));
  return { ...n, size: s, pos: tidy(v3(V(n.pos).add(d))) };
}
export function dropToPlane(n: Node, f: Frame): Node { return translateIn(n, f, [0, 0, -bounds(n, f).min[2]]); }

/** Reflect across the plane through `centre` that is square to workplane axis `axis`. */
export function mirror(n: Node, f: Frame, axis: number, centre: Vec3): Node {
  const a = frameAxis(f, axis), refl = (v: Vector3) => v.addScaledVector(a, -2 * v.dot(a));
  // R' = M R Fx is a proper rotation; the leftover Fx goes into `flip`.
  const cols = [0, 1, 2].map(i => refl(new Vector3(+(i === 0), +(i === 1), +(i === 2)).applyQuaternion(Q(n.quat))));
  cols[0].negate();
  const q = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(cols[0], cols[1], cols[2]));
  return { ...n, quat: q4(q), flip: !n.flip, pos: tidy(v3(refl(V(n.pos).sub(V(centre))).add(V(centre)))) };
}
/** Move each node so its min / centre / max on one workplane axis matches the selection's. */
export function align(nodes: Node[], f: Frame, axis: number, where: 0 | 1 | 2, target = boundsOf(nodes, f)): Node[] {
  const at = (b: { min: Vec3; max: Vec3 }) => [b.min[axis], (b.min[axis] + b.max[axis]) / 2, b.max[axis]][where];
  return nodes.map(n => { const d: Vec3 = [0, 0, 0]; d[axis] = at(target) - at(bounds(n, f)); return translateIn(n, f, d); });
}

export function group(nodes: Node[], op: 'union' | 'intersect' = 'union'): Node {
  const kids = nodes.map(n => ({ ...n, locked: false, hidden: false }));
  const allHoles = kids.every(n => n.hole), first = kids.find(n => !n.hole) ?? kids[0];
  const multicolor = !allHoles && new Set(kids.filter(n => !n.hole).map(n => n.color)).size > 1 || kids.some(n => !n.hole && n.multicolor);
  const probe: Node = { id: uid(), name: 'Group', kind: 'group', pos: [0, 0, 0], quat: [0, 0, 0, 1], size: [1, 1, 1], baseSize: [1, 1, 1], color: first.color, hole: allHoles, params: {}, children: kids, op, multicolor };
  const b = session(() => { const m = localSolid(probe); return m.isEmpty() ? null : m.boundingBox(); });
  if (!b) throw new GeometryError(op === 'intersect' ? 'Those shapes do not overlap, so nothing would be left' : 'The holes remove everything, so nothing would be left');
  const c = b.min.map((v, i) => (v + b.max[i]) / 2) as Vec3, size = b.min.map((v, i) => b.max[i] - v) as Vec3;
  const out: Node = { ...probe, pos: c, size, baseSize: size, children: kids.map(k => ({ ...k, pos: k.pos.map((v, i) => v - c[i]) as Vec3 })) };
  regroup(probe, out, c.map(v => -v) as Vec3); return out;
}

/** Undo a group, carrying any resize, rotation or mirror of the group over to its parts. */
export function ungroup(g: Node): Node[] {
  const s = g.size.map((v, i) => v / g.baseSize![i]) as Vec3, Rg = Q(g.quat);
  const uniform = Math.max(...s) - Math.min(...s) < 1e-6 * Math.max(...s);
  return g.children!.map(c => {
    let pos = V(c.pos).multiply(V(s)), quat = Q(c.quat), flip = !!c.flip;
    const e = new Matrix4().makeRotationFromQuaternion(quat).elements;
    // Which group axis each of the child's axes runs along, or -1 if it is tilted.
    const along = [0, 1, 2].map(i => [0, 1, 2].findIndex(r => Math.abs(Math.abs(e[i * 4 + r]) - 1) < 1e-6));
    if (!uniform && along.includes(-1)) {
      // Stretching a tilted part skews it, which size + rotation cannot express: bake it.
      return session(() => {
        const a = worldSolid(c), k = [...s] as Vec3; if (g.flip) k[0] = -k[0];
        const b = a.scale(k), w = b.transform(nodeMatrix(g).elements as never), surf = surfaceFrom(w);
        a.delete(); b.delete(); w.delete();
        return { ...meshNode({ v: surf.v, t: surf.t }, c.name, c.color, c.hole), was: c.id };
      });
    }
    const size = c.size.map((v, i) => v * (uniform ? s[0] : s[along[i]])) as Vec3;
    if (g.flip) { pos.x = -pos.x; quat = new Quaternion(quat.x, -quat.y, -quat.z, quat.w); flip = !flip; }
    pos = pos.applyQuaternion(Rg).add(V(g.pos));
    return { ...c, id: uid(), was: c.id, pos: tidy(v3(pos)), quat: q4(Rg.clone().multiply(quat).normalize()), size: tidy(size), flip: flip || undefined };
  });
}

export const clone = (n: Node): Node => ({ ...n, id: uid(), was: undefined });
/** Apply the change that took `from` to `to` onto `to` again (smart repeat). */
export function repeat(from: Node[], to: Node[]): Node[] {
  const a = from[0], b = to[0], dq = Q(b.quat).multiply(Q(a.quat).invert()), k = b.size.map((v, i) => v / a.size[i]);
  return to.map(n => ({ ...clone(n), quat: q4(dq.clone().multiply(Q(n.quat)).normalize()), size: tidy(n.size.map((v, i) => v * k[i]) as Vec3),
    pos: tidy(v3(V(n.pos).sub(V(a.pos)).applyQuaternion(dq).add(V(b.pos)))) }));
}
