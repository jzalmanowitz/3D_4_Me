import { Matrix4, Quaternion, Vector3 } from 'three';
import { CORNER, flatPhase, formOf, FRAME, HOLE, insideName, isRim, ROUND, STRAIGHT, TOP } from './cutter';
import { quickBounds, wasm, worldSurface, type Surface } from './engine';
import { setParams, tidy } from './ops';
import { shapeDef } from './shapes';
import { WORLD, type Node, type Params, type Vec3 } from './types';

/* Finds the edge of a part nearest to a point, and lays a fillet or chamfer cutter on it. */

interface Edge { a: number; b: number; n: [Vector3, Vector3]; /** Points from the edge into each face. */ into: [Vector3, Vector3]; convex: boolean }
interface Shape { p: Vector3[]; edges: Edge[]; at: Map<number, Edge[]> }
/** Curved surfaces are made of flat strips. Only a clear bend counts as an edge. */
const SHARP = Math.cos((25 * Math.PI) / 180), SAME = 0.99995;

function sharpEdges(s: Surface): Shape {
  const ids = new Map<string, number>(), p: Vector3[] = [], id = (i: number) => { const x = s.v[i * 3], y = s.v[i * 3 + 1], z = s.v[i * 3 + 2], k = `${Math.round(x * 5000)},${Math.round(y * 5000)},${Math.round(z * 5000)}`; let j = ids.get(k); if (j === undefined) { ids.set(k, (j = p.length)); p.push(new Vector3(x, y, z)); } return j; };
  const weld = Array.from({ length: s.v.length / 3 }, (_, i) => id(i)), first = new Map<number, { n: Vector3; c: number }>(), edges: Edge[] = [], at = new Map<number, Edge[]>(), N = p.length;
  for (let f = 0; f < s.t.length; f += 3) {
    const c = [weld[s.t[f]], weld[s.t[f + 1]], weld[s.t[f + 2]]]; if (c[0] === c[1] || c[1] === c[2] || c[2] === c[0]) continue;
    const n = p[c[1]].clone().sub(p[c[0]]).cross(p[c[2]].clone().sub(p[c[0]])); if (n.length() < 1e-9) continue; n.normalize();
    for (let i = 0; i < 3; i++) {
      const a = c[i], b = c[(i + 1) % 3], o = c[(i + 2) % 3], back = first.get(b * N + a); if (!back) { first.set(a * N + b, { n, c: o }); continue; }
      if (n.dot(back.n) > SHARP) continue;
      const d = p[b].clone().sub(p[a]).normalize(), into = (nn: Vector3, q: number) => { const v = nn.clone().cross(d); return v.dot(p[q].clone().sub(p[a])) < 0 ? v.negate() : v; };
      const e: Edge = { a, b, n: [n, back.n], into: [into(n, o), into(back.n, back.c)], convex: back.n.dot(p[o].clone().sub(p[a])) < 0 }; edges.push(e); for (const v of [a, b]) at.set(v, [...(at.get(v) ?? []), e]);
    }
  }
  return { p, edges, at };
}
const other = (e: Edge, v: number) => (e.a === v ? e.b : e.a);
function distance(q: Vector3, a: Vector3, b: Vector3) { const d = b.clone().sub(a), t = Math.min(1, Math.max(0, q.clone().sub(a).dot(d) / d.lengthSq())); return a.clone().addScaledVector(d, t).distanceTo(q); }

/** One long edge is often stored in pieces. */
function wholeEdge(s: Shape, e: Edge): [Vector3, Vector3] {
  const d = s.p[e.b].clone().sub(s.p[e.a]).normalize();
  const walk = (v: number): Vector3 => { const seen = new Set([e]); for (;;) { const next = s.at.get(v)!.find(x => !seen.has(x) && Math.abs(s.p[x.b].clone().sub(s.p[x.a]).normalize().dot(d)) > SAME && [0, 1].every(i => x.n.some(n => n.dot(e.n[i]) > SAME))); if (!next) return s.p[v]; seen.add(next); v = other(next, v); } };
  return [walk(e.a), walk(e.b)];
}
/** The closed outline of the flat face on one side of an edge, or null. */
function rim(s: Shape, e: Edge, side: number): Vector3[] | null {
  const up = e.n[side], level = up.dot(s.p[e.a]), flat = (x: Edge) => x.convex && x.n.some(n => n.dot(up) > SAME) && Math.abs(up.dot(s.p[x.a]) - level) < 0.01 && Math.abs(up.dot(s.p[x.b]) - level) < 0.01;
  const ring = [e.a]; let v = e.b, was = e; while (v !== e.a) { const next = s.at.get(v)!.filter(x => x !== was && flat(x)); if (next.length !== 1 || ring.length > 5000) return null; ring.push(v); was = next[0]; v = other(was, v); }
  const pts = ring.map(i => s.p[i]);
  return pts.filter((q, i) => { const a = pts[(i + pts.length - 1) % pts.length], b = pts[(i + 1) % pts.length]; return q.clone().sub(a).normalize().dot(b.clone().sub(q).normalize()) < 0.999999; });
}
function circle(q: Vector3[]) {
  const mean = q.reduce((s, v) => s.add(v), new Vector3()).divideScalar(q.length), side = q.map((v, i) => v.distanceTo(q[(i + 1) % q.length])), even = Math.max(...side) - Math.min(...side) < 0.03 * Math.max(...side) + 0.002;
  let c = mean;
  if (!even && q.length < 12) return null; // A rectangle also has its corners on a circle
  if (!even) { // Through three far-apart points
    const a = q[0], u = q[Math.floor(q.length / 3)].clone().sub(a), v = q[Math.floor((2 * q.length) / 3)].clone().sub(a), w = u.clone().cross(v), l = 2 * w.lengthSq(); if (l < 1e-9) return null;
    c = a.clone().add(w.clone().cross(u).multiplyScalar(v.lengthSq() / l)).add(v.clone().cross(w).multiplyScalar(u.lengthSq() / l));
  }
  const r = q.map(v => v.distanceTo(c)), R = Math.max(...r); return R - Math.min(...r) < 0.004 * R + 0.003 ? { c, R, even } : null;
}

/** Solids that touch `part`. An inside corner is often between two of them, such as a post standing on a plate. */
export function touching(part: Node, nodes: Node[]): Node[] {
  const a = quickBounds(part, WORLD); return nodes.filter(n => { if (n === part) return true; if (n.hole || n.hidden || shapeDef(n.kind)?.anchor) return false; const b = quickBounds(n, WORLD); return a.min.every((v, i) => v <= b.max[i] + 0.01 && b.min[i] <= a.max[i] + 0.01); });
}
/** Turn, size and move a cutter so that it lies on the edge of `part` nearest to `near` (world coordinates). */
export function fitCutter(cutter: Node, part: Node, near: Vec3): Node {
  const def = shapeDef(cutter.kind), want = formOf(cutter.params), inside = cutter.kind === 'cove', named = (f: string) => (inside ? insideName(f) : f); if (!def?.anchor) throw new Error('Only a fillet or chamfer cutter can be put on an edge');
  const face = worldSurface(part); if (inside) face.t.reverse(); // Inside out, an inside corner is an outside edge
  const s = sharpEdges(face), q = new Vector3(...near); if (!s.edges.length) throw new Error(`"${part.name}" has no sharp edges`);
  const lay = (p: Params, x: Vector3, z: Vector3, edge: Vector3, length?: number): Node => {
    const y = z.clone().cross(x).normalize(), quat = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(y.clone().cross(z).normalize(), y, z)), n = setParams({ ...cutter, flip: false, texture: undefined }, p);
    const size = tidy(def.natural!(wasm(), n.params, length === undefined ? n.size : [n.size[0], length, n.size[2]], [])), off = new Vector3(...def.anchor!(wasm(), n.params, size)).applyQuaternion(quat), at = edge.clone().sub(off);
    return { ...n, size, quat: [quat.x, quat.y, quat.z, quat.w], pos: tidy([at.x, at.y, at.z]) };
  };
  if (want === CORNER) {
    let best: { v: number; n: Vector3[] } | null = null, far = Infinity;
    for (const [v, list] of s.at) { const n: Vector3[] = []; for (const e of list) for (const x of e.n) if (!n.some(o => o.dot(x) > SAME)) n.push(x); if (n.length !== 3 || list.some(e => !e.convex) || n.some((o, i) => Math.abs(o.dot(n[(i + 1) % 3])) > 0.001)) continue; const d = s.p[v].distanceTo(q); if (d < far) { far = d; best = { v, n }; } }
    if (!best) throw new Error(`No square ${inside ? 'inside ' : ''}corner here. This fits where three faces meet at right angles`);
    const [x, y, z] = best.n; return x.clone().cross(y).dot(z) > 0 ? lay({}, x, z, s.p[best.v]) : lay({}, y, z, s.p[best.v]);
  }
  let e = s.edges[0], far = Infinity; for (const x of s.edges) { const d = distance(q, s.p[x.a], s.p[x.b]); if (d < far - 1e-6) { far = d; e = x; } }
  if (!e.convex) throw new Error(inside ? 'That is an outside edge. Click where two faces meet in an inside corner, or use a Fillet cutter here' : 'That is an inside corner. Use an Inside fillet there, or pick an outside edge');
  const corner = +(180 - (e.n[0].angleTo(e.n[1]) * 180) / Math.PI).toFixed(3), loops = [0, 1].map(i => ({ i, pts: rim(s, e, i) })).filter((l): l is { i: number; pts: Vector3[] } => !!l.pts);
  const outward = (i: number, c: Vector3) => e.into[i].dot(c.clone().sub(s.p[e.a].clone().add(s.p[e.b]).multiplyScalar(0.5))) < 0;
  if (want === TOP || want === FRAME) {
    // Of the two faces at this edge, take the one that looks up the most.
    const l = loops.filter(l => l.pts.length === 4 && l.pts.every((v, i) => Math.abs(l.pts[(i + 1) % 4].clone().sub(v).normalize().dot(l.pts[(i + 2) % 4].clone().sub(l.pts[(i + 1) % 4]).normalize())) < 0.001) && outward(l.i, l.pts[0].clone().add(l.pts[2]).multiplyScalar(0.5)) === (want === FRAME)).sort((a, b) => (e.n[b.i].z - e.n[a.i].z) * (inside ? -1 : 1))[0];
    if (!l || Math.abs(corner - 90) > 0.1) throw new Error(want === FRAME ? 'This needs a box standing on a flat face. Try "Straight edge" for one side at a time' : `This needs a rectangular ${inside ? 'floor with upright walls' : 'face with square sides'}. Try "Straight edge" for one side at a time`);
    const x = l.pts[1].clone().sub(l.pts[0]), y = l.pts[2].clone().sub(l.pts[1]); return lay({ w: +x.length().toFixed(4), d: +y.length().toFixed(4) }, x.normalize(), e.n[l.i], l.pts[0].clone().add(l.pts[2]).multiplyScalar(0.5));
  }
  const best = loops.sort((a, b) => b.pts.length - a.pts.length)[0], c = best && circle(best.pts);
  if (c && best.pts.length >= (isRim({ form: want }) ? 3 : 12)) {
    const z = e.n[best.i], outer = !outward(best.i, c.c), k = c.even ? Math.min(360, best.pts.length) : 180, x = best.pts[0].clone().sub(c.c).normalize().applyAxisAngle(z, -flatPhase(k));
    return lay({ form: named(outer ? ROUND : HOLE), dia: +(2 * c.R * Math.cos(Math.PI / k)).toFixed(4), sides: k, corner }, x, z, c.c);
  }
  if (isRim({ form: want })) throw new Error('That edge is not a full circle around a flat face. Try "Straight edge"');
  const [a, b] = wholeEdge(s, e), i = e.n[0].z >= e.n[1].z ? 0 : 1; // A cutter is a hair longer than the edge, so the ends come out clean
  return lay({ form: STRAIGHT, corner }, e.into[i].clone().negate(), e.n[i], a.clone().add(b).multiplyScalar(0.5), a.distanceTo(b) + (inside ? 0 : 0.02));
}
